"""Backtest one-week-ahead Transmart quantities for the 14 agreed products."""

from pathlib import Path

import numpy as np
import pandas as pd


PRODUCTS = (
    "P005", "P006", "P008", "P009", "P010", "P015", "P016", "P017",
    "P019", "P020", "P021", "P022", "P023", "P024",
)
WEEK = "target_week_start"
KEY = [WEEK, "product_id"]
LAGS = [f"lag_{offset}" for offset in range(1, 5)]
TRAINING_COLUMNS = [
    "product_id", WEEK, "forecast_origin", "label_usable_date", "target_status",
    "is_calendar_edge", "split", "target_qty", *LAGS, "rolling_mean_4",
    "rolling_count_4", "lag_1_missing", "lag_2_missing", "last_available_4",
]
FEATURE_SETS = {
    "A": LAGS[:2],
    "B": [*LAGS[:2], "rolling_mean_4"],
    "C": [*LAGS[:2], "rolling_mean_4", "rolling_count_4", "lag_1_missing", "lag_2_missing"],
}
BASELINES = {
    "Naif lag 1": "lag_1",
    "Catatan terbaru": "last_available_4",
    "Rata-rata 4 pekan": "rolling_mean_4",
}
INITIAL_TRAIN_WEEKS = 20
HOLDOUT_WEEKS = 8
LABEL_DELAY_DAYS = 7
DATA_SCIENCE = Path(__file__).resolve().parents[1]
SOURCE_CSV = DATA_SCIENCE / "datasets/processed/forecasting/income_transmart_dataset.csv"
TRAINING_CSV = SOURCE_CSV.with_name("transmart_weekly_forecast_training.csv")
REPORT_FILE = Path(__file__).with_name("consignment_forecasting_results.md")


def load_sales_calendar(source):
    sales = pd.read_csv(
        source,
        usecols=["product_id", "qty", "transaction_date", "invoice_date"],
        parse_dates=["transaction_date", "invoice_date"],
    )
    if sales.isna().any().any() or sales["qty"].lt(0).any():
        raise ValueError("Kolom sumber forecasting wajib terisi dan qty minimal nol.")
    if sales["invoice_date"].lt(sales["transaction_date"]).any():
        raise ValueError("Tanggal invoice mendahului tanggal order.")
    first_order, last_order = sales["transaction_date"].agg(["min", "max"])
    sales[WEEK] = sales["transaction_date"].dt.to_period("W-SUN").dt.start_time
    weeks = pd.date_range(sales[WEEK].min(), sales[WEEK].max(), freq="W-MON")
    if not set(PRODUCTS).issubset(sales["product_id"].unique()):
        raise ValueError("CSV harus mencakup semua 14 produk yang disepakati.")

    sales = sales.loc[sales["product_id"].isin(PRODUCTS)].copy()
    edge_weeks = weeks[(weeks < first_order) | (weeks + pd.Timedelta(days=6) > last_order)]
    return sales, weeks, edge_weeks


def build_weekly_sales_panel(sales, weeks, edge_weeks):
    label_usable_date = sales[WEEK] + pd.Timedelta(days=6 + LABEL_DELAY_DAYS)
    published_in_time = sales["invoice_date"].le(label_usable_date)
    quantities = sales.loc[published_in_time].groupby(KEY)["qty"].sum().rename("target_qty")
    calendar = pd.MultiIndex.from_product([weeks, PRODUCTS], names=KEY)
    weekly_sales = quantities.reindex(calendar).reset_index()
    weekly_sales["target_qty"] = weekly_sales["target_qty"].astype("Int64")
    weekly_sales["target_status"] = np.where(weekly_sales["target_qty"].isna(), "missing", "recorded")
    weekly_sales["is_calendar_edge"] = weekly_sales[WEEK].isin(edge_weeks)
    weekly_sales["label_usable_date"] = weekly_sales[WEEK] + pd.Timedelta(days=6 + LABEL_DELAY_DAYS)
    return weekly_sales, int((~published_in_time).sum())


def add_historical_features(weekly_sales, sales):
    weeks = weekly_sales[WEEK].drop_duplicates()
    products = weekly_sales["product_id"].drop_duplicates()
    edge_weeks = weekly_sales.loc[weekly_sales["is_calendar_edge"], WEEK].drop_duplicates()
    # Reconstruct weekly quantities from the invoices issued by that Sunday's cutoff.
    forecast_rows = []
    for target_week in weeks:
        origin_date = target_week - pd.Timedelta(days=1)
        history_weeks = [target_week - pd.Timedelta(weeks=offset) for offset in range(1, 5)]
        history = sales.loc[
            sales[WEEK].isin(history_weeks)
            & ~sales[WEEK].isin(edge_weeks)
            & sales["invoice_date"].le(origin_date)
        ]
        lags = history.groupby(["product_id", WEEK])["qty"].sum().unstack(WEEK)
        lags = lags.reindex(index=pd.Index(products, name="product_id"), columns=history_weeks)
        lags.columns = LAGS
        lags["rolling_count_4"] = lags[LAGS].notna().sum(axis=1)
        lags["rolling_mean_4"] = lags[LAGS].mean(axis=1).where(lags["rolling_count_4"].ge(3))
        lags["last_available_4"] = lags[LAGS].bfill(axis=1)["lag_1"]
        for column in LAGS[:2]:
            lags[f"{column}_missing"] = lags[column].isna().astype(int)
        lags[WEEK] = target_week
        lags["forecast_origin"] = origin_date + pd.Timedelta(hours=23, minutes=59, seconds=59)
        forecast_rows.append(lags.reset_index())

    features = pd.concat(forecast_rows, ignore_index=True)
    return weekly_sales.merge(features, on=KEY, how="left", validate="one_to_one")


def assign_temporal_split(panel, weeks):
    split = np.where(panel[WEEK].isin(weeks[-HOLDOUT_WEEKS:]), "holdout", "development")
    return panel.assign(split=split)


def build_panel(source):
    sales, weeks, edge_weeks = load_sales_calendar(source)
    weekly_sales, late_invoices = build_weekly_sales_panel(sales, weeks, edge_weeks)
    features = add_historical_features(weekly_sales, sales)
    panel = assign_temporal_split(features, weeks)
    return panel, weeks, late_invoices


def make_model(family, features):
    from sklearn.compose import ColumnTransformer
    from sklearn.impute import SimpleImputer
    from sklearn.linear_model import Ridge
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import OneHotEncoder, StandardScaler
    from xgboost import XGBRegressor

    numeric = "passthrough"
    if family == "Ridge":
        numeric = make_pipeline(SimpleImputer(strategy="median", keep_empty_features=True), StandardScaler())
        model = Ridge(alpha=10.0)
    else:
        model = XGBRegressor(
            n_estimators=80, max_depth=2, learning_rate=0.05, min_child_weight=5,
            reg_lambda=5.0, tree_method="hist", n_jobs=1, random_state=42,
        )
    transform = ColumnTransformer([
        ("product", OneHotEncoder(categories=[list(PRODUCTS)], handle_unknown="ignore", sparse_output=False), ["product_id"]),
        ("numeric", numeric, features),
    ])
    return make_pipeline(transform, model)


def walk_forward(panel, target_weeks, model_configs, baseline_names):
    results = []
    for target_week in target_weeks:
        future = panel.loc[panel[WEEK].eq(target_week)]
        cutoff = future["forecast_origin"].iloc[0]
        train = panel.loc[
            panel[WEEK].lt(target_week) & panel["label_usable_date"].le(cutoff)
            & panel["target_qty"].notna() & ~panel["is_calendar_edge"]
        ]
        fold = future[[*KEY, "target_qty", "is_calendar_edge"]].copy()
        fold["train_rows"] = len(train)
        for name in baseline_names:
            fold[name] = future[BASELINES[name]].astype(float)
        eligible = future["rolling_count_4"].gt(0) & future["product_id"].isin(train["product_id"])
        for name, (family, feature_set) in model_configs.items():
            fold[name] = np.nan
            if eligible.any():
                features = FEATURE_SETS[feature_set]
                model = make_model(family, features)
                model.fit(train[["product_id", *features]], train["target_qty"].astype(float))
                forecast = model.predict(future.loc[eligible, ["product_id", *features]])
                fold.loc[eligible, name] = np.maximum(forecast, 0)
        results.append(fold)
    return pd.concat(results, ignore_index=True)


def error_metrics(rows, name):
    if rows.empty:
        return np.nan, np.nan
    actual = rows["target_qty"].astype(float)
    error = (rows[name] - actual).abs()
    volume = actual.abs().sum()
    return error.mean(), 100 * error.sum() / volume if volume else np.nan


def compare(forecasts, names):
    observed = forecasts.loc[forecasts["target_qty"].notna() & ~forecasts["is_calendar_edge"]]
    matched = observed.dropna(subset=names)
    metrics = []
    for name in names:
        own = observed.dropna(subset=[name])
        mae, wape = error_metrics(matched, name)
        metrics.append({
            "Model": name, "Target sama": len(matched), "MAE": mae, "WAPE (%)": wape,
            "Prediksi tersedia": int(forecasts[name].notna().sum()),
            "Baris kalender": len(forecasts), "Target terukur": len(own), "Target tercatat": len(observed),
        })
    return pd.DataFrame(metrics), observed, matched


def markdown_table(frame):
    headings = list(frame.columns)
    def render(values):
        return "| " + " | ".join(str(value) for value in values) + " |"
    table = [render(headings), render(["---"] * len(headings))]
    table.extend(render(row) for row in frame.round(2).itertuples(index=False, name=None))
    return "\n".join(table)


def run_experiment(source=SOURCE_CSV, training_output=TRAINING_CSV, report_output=REPORT_FILE):
    import sklearn
    import xgboost

    panel, weeks, late_invoices = build_panel(source)
    valid_weeks = weeks[INITIAL_TRAIN_WEEKS:-HOLDOUT_WEEKS]
    test_weeks = weeks[-HOLDOUT_WEEKS:]
    if valid_weeks.empty:
        raise ValueError("Pekan historis tidak cukup untuk konfigurasi validasi dan holdout.")

    configs = {f"{family} {features}": (family, features) for family in ("Ridge", "XGBoost") for features in FEATURE_SETS}
    validation = walk_forward(panel, valid_weeks, configs, list(BASELINES))
    metrics, _, matched = compare(validation, [*BASELINES, *configs])
    if matched.empty:
        raise ValueError("Tidak ada target validasi bersama untuk membandingkan model.")
    ranked = metrics.sort_values(
        ["MAE", "Target terukur", "Prediksi tersedia"],
        ascending=[True, False, False],
        kind="stable",
    )
    best_baseline = ranked.loc[ranked["Model"].isin(BASELINES), "Model"].iloc[0]
    best_ml = ranked.loc[ranked["Model"].isin(configs), "Model"].iloc[0]
    selected = ranked["Model"].iloc[0]

    holdout = walk_forward(panel, test_weeks, {best_ml: configs[best_ml]}, [best_baseline])
    test_metrics, observed_test, matched_test = compare(holdout, [best_baseline, best_ml])
    availability = []
    usable = panel.loc[panel["target_qty"].notna() & ~panel["is_calendar_edge"]]
    periods = {
        "Semua": usable,
        "Validasi": usable.loc[usable[WEEK].isin(valid_weeks)],
        "Holdout": usable.loc[usable[WEEK].isin(test_weeks)],
    }
    for label, rows in periods.items():
        availability.append({
            "Periode": label, "Target tercatat": len(rows), "Lag 1 tersedia": rows["lag_1"].notna().sum(),
            "Lag 2 tersedia": rows["lag_2"].notna().sum(), "Rata-rata 4 pekan tersedia": rows["rolling_mean_4"].notna().sum(),
        })
    per_product = []
    for product in PRODUCTS:
        observed = observed_test.loc[observed_test["product_id"].eq(product)]
        matched_product = matched_test.loc[matched_test["product_id"].eq(product)]
        per_product.append({
            "Produk": product, "Target tercatat": len(observed), "Target sama": len(matched_product),
            f"MAE {best_baseline}": error_metrics(matched_product, best_baseline)[0],
            f"MAE {best_ml}": error_metrics(matched_product, best_ml)[0],
        })

    panel[TRAINING_COLUMNS].to_csv(training_output, index=False)
    report = f"""# Eksperimen forecasting konsinyasi Transmart

Eksperimen historis untuk 14 produk. Targetnya adalah unit yang tercatat per produk, dijumlahkan dari seluruh cabang, satu pekan ke depan.

## Data dan asumsi

- Kalender Senin–Minggu berdasarkan tanggal order. Waktu prediksi adalah Minggu pukul 23.59.59 WIB sebelum pekan target.
- Tanggal invoice menjadi perkiraan waktu ketersediaan. Fitur memakai volume dari invoice yang sudah terbit sampai batas itu. Ketersediaan dan kelengkapan laporan aktual masih perlu dikonfirmasi.
- Label memakai invoice sampai tujuh hari setelah akhir pekan target. Ini asumsi untuk simulasi pembaruan model. Ada {late_invoices} baris invoice kandidat yang terbit melewati batas label.
- Kalender memiliki {len(panel)} baris dan {panel['target_qty'].notna().sum()} target tercatat. Pekan batas dan target kosong dikeluarkan dari penilaian utama. Minggu batas terakhir tetap diprediksi dalam holdout.
- Validasi berjalan {len(valid_weeks)} putaran dari {valid_weeks[0].date()} sampai {valid_weeks[-1].date()}. Holdout mencakup {len(test_weeks)} pekan mulai {test_weeks[0].date()} sampai {test_weeks[-1].date()}. Model dilatih ulang setiap putaran dengan histori dan label yang sudah tersedia.
- Versi paket adalah pandas {pd.__version__}, scikit-learn {sklearn.__version__}, dan XGBoost {xgboost.__version__}.

## Ketersediaan fitur pada waktu prediksi

{markdown_table(pd.DataFrame(availability))}

## Validasi berdasarkan urutan waktu

Set A memakai ID produk, lag 1, dan lag 2. Set B menambah rata-rata empat pekan. Set C menambah jumlah nilai tersedia dan dua penanda lag kosong. Ridge mengisi fitur kosong dengan median data pelatihan tiap putaran. XGBoost menerima fitur kosong.

{markdown_table(ranked)}

Pilihan berdasarkan MAE validasi adalah **{selected}**. Jika MAE seri, pilih model dengan cakupan validasi lebih luas. Pembanding sederhana terbaik adalah **{best_baseline}**. Model ML terbaik adalah **{best_ml}**. Holdout memakai dua konfigurasi yang dipilih dari validasi.

## Evaluasi holdout

MAE adalah rata-rata selisih absolut dalam unit. WAPE adalah jumlah selisih absolut dibagi total unit aktual. Error dihitung pada target yang sama. Cakupan dilaporkan terpisah lewat jumlah prediksi dan target terukur.

{markdown_table(test_metrics)}

### Error per produk

{markdown_table(pd.DataFrame(per_product).fillna("Tidak terukur"))}

Hasil mengukur ketepatan terhadap volume tercatat. Cakupan laporan cabang belum bisa dipastikan dari CSV. Karena 14 produk dipilih setelah melihat histori penuh, hasil holdout ini merupakan evaluasi retrospektif.

## Reproduksi

Jalankan dari folder `data-science` memakai interpreter yang memiliki pandas, NumPy, scikit-learn, dan XGBoost.

```bash
python models/consignment_forecasting_experiment.py
```
"""
    Path(report_output).write_text(report, encoding="utf-8")
    print(report)
    return panel, validation, holdout


if __name__ == "__main__":
    run_experiment()
