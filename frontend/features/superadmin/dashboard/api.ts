import { apiClient, unwrapData } from "@/lib/api-client";
import { env } from "@/lib/env";
import {
  getMockDashboardOverview,
  getMockDemandForecast,
  getMockFeedbackDrilldown,
  getMockFinanceExpenseDrilldown,
  getMockFinanceIncomeDrilldown,
  getMockPriceHistoryDrilldown,
  getMockProductDrilldown,
} from "./mock-engine";
import type {
  ChannelKind,
  DashboardOverviewData,
  DashboardPeriodFilter,
  DemandForecastData,
  ExpenseScopeType,
  ExpenseTreatment,
  FeedbackDrilldownData,
  FeedbackRatingFilter,
  FinanceExpenseDrilldown,
  FinanceIncomeDrilldown,
  ForecastPredictionMode,
  ParetoTier,
  PaymentMethod,
  PriceHistoryDrilldownData,
  ProductDrilldownData,
  TrendGranularity,
} from "./types";

function toNum(value: string | number | null | undefined): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function toNullableNum(
  value: string | number | null | undefined,
): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

function shortenLabel(name: string, maxLen = 13): string {
  const clean = name.trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function buildPeriodQuery(
  filter: DashboardPeriodFilter,
): Record<string, string | number> {
  const params: Record<string, string | number> = {
    period: filter.period,
  };
  if (filter.period === "year") {
    params.year = filter.year;
  } else if (filter.period === "custom" && filter.fromDate && filter.toDate) {
    params.from_date = filter.fromDate;
    params.to_date = filter.toDate;
  }
  return params;
}

// =============================================================================
// 1. GET /api/v1/reports/dashboard-overview
// =============================================================================

interface BackendDashboardOverview {
  meta: {
    period: DashboardPeriodFilter["period"];
    trend_granularity: TrendGranularity;
    resolved_range: {
      from_date: string | null;
      to_date: string | null;
      label: string;
    };
    comparison_range: {
      from_date: string | null;
      to_date: string | null;
      label: string;
    } | null;
    available_years: number[];
  };
  kpi_groups: {
    finance: {
      cashflow: {
        net_cashflow: string | number;
        total_income: string | number;
        total_expense: string | number;
        active_transactions: number;
        net_cashflow_delta_pct: number | null;
        income_delta_pct: number | null;
        expense_delta_pct: number | null;
      };
      operating_profit: {
        estimated_operating_profit: string | number;
        estimated_gross_profit: string | number;
        gross_margin_pct: number | null;
        total_hpp: string | number;
        operating_expense: string | number;
        unclassified_expense_count: number;
        unclassified_expense_amount: string | number;
        operating_profit_delta_pct: number | null;
      };
    };
    product_and_snackbox: {
      product_volume: {
        total_real_units: number;
        standalone_units: number;
        snackbox_component_units: number;
        delta_pct: number | null;
        top_product: {
          product_id: string;
          product_name: string;
          real_units: number;
        } | null;
      };
      snackbox_volume: {
        total_packages_sold: number;
        delta_pct: number | null;
        top_snackbox: {
          snackbox_id: string;
          snackbox_name: string;
          packages_sold: number;
        } | null;
      };
    };
    customer_satisfaction: {
      average_rating: number | null;
      total_reviews: number;
      low_rating_count: number;
      delta_points: number | null;
    };
  };
  income_expense_trend: {
    granularity: TrendGranularity;
    total_income: string | number;
    total_expense: string | number;
    series: Array<{
      bucket_key: string;
      label: string;
      from_date: string;
      to_date: string;
      income: string | number;
      expense: string | number;
      net_cashflow: string | number;
    }>;
  };
  channel_revenue_share: {
    total_revenue: string | number;
    slices: Array<{
      channel_key: string;
      channel_kind: ChannelKind | null;
      label: string;
      revenue: string | number;
      share_pct: number;
      gross_profit: string | number;
      gross_margin_pct: number | null;
      tx_count: number;
      is_others: boolean;
    }>;
  };
  top_expense_categories: {
    total_expense: string | number;
    items: Array<{
      category_id: string;
      category_name: string;
      report_treatment: ExpenseTreatment | null;
      amount: string | number;
      share_pct: number;
      tx_count: number;
      avg_per_tx: string | number;
    }>;
  };
  product_pareto: {
    threshold_pct: number;
    total_real_units: number;
    cutoff_rank: number | null;
    cutoff_product_name: string | null;
    cutoff_cum_pct: number | null;
    items: Array<{
      rank: number;
      product_id: string;
      product_name: string;
      real_units: number;
      standalone_units: number;
      snackbox_component_units: number;
      share_pct: number;
      cum_pct: number;
      tier: ParetoTier;
    }>;
  };
  snackbox_performance: {
    total_packages_sold: number;
    total_revenue: string | number;
    items: Array<{
      rank: number;
      snackbox_id: string;
      snackbox_name: string;
      packages_sold: number;
      revenue: string | number;
      gross_profit: string | number;
      gross_margin_pct: number | null;
      tx_count: number;
      avg_packages_per_tx: number;
    }>;
  };
  recent_price_changes: {
    items: Array<{
      price_history_id: string;
      product_id: string;
      product_name: string;
      effective_at: string;
      old_retail_price: string | number;
      new_retail_price: string | number;
      old_hpp: string | number;
      new_hpp: string | number;
      hpp_change_pct: number | null;
      old_margin_pct: number | null;
      new_margin_pct: number | null;
      margin_delta_pp: number | null;
    }>;
  };
  customer_feedback: {
    total_reviews: number;
    rating_distribution: Array<{
      rating: number;
      count: number;
      share_pct: number;
    }>;
    event_vs_general: {
      event: { avg_rating: number | null; count: number };
      general: { avg_rating: number | null; count: number };
    };
    sources: {
      donut_slices: Array<{
        source_label: string;
        count: number;
        share_pct: number;
        avg_rating: number;
        is_others: boolean;
      }>;
      table_rows: Array<{
        source_label: string;
        count: number;
        share_pct: number;
        avg_rating: number;
      }>;
    };
  };
  drilldown_options: {
    consignment_branches: Array<{
      branch_id: string;
      branch_name: string;
      branch_city: string | null;
    }>;
    event_periods: Array<{
      period_id: string;
      event_id: string;
      event_name: string;
      period_location: string;
      starts_at: string;
      ends_at: string;
    }>;
    online_direct_channels: Array<{
      channel_kind: "ONLINE" | "DIRECT";
      channel_name: string;
    }>;
    product_categories: Array<{
      category_id: string;
      category_name: string;
    }>;
    expense_categories: Array<{
      category_id: string;
      category_name: string;
    }>;
    feedback_sources: string[];
  };
}

export async function fetchDashboardOverview(
  filter: DashboardPeriodFilter,
  granularity: TrendGranularity,
  todayKey: string,
): Promise<DashboardOverviewData> {
  if (env.dataSource === "mock") {
    return getMockDashboardOverview(filter, granularity, todayKey);
  }

  const { data } = await apiClient.get<BackendDashboardOverview>(
    "/reports/dashboard-overview",
    {
      params: {
        ...buildPeriodQuery(filter),
        trend_granularity: granularity,
      },
    },
  );
  const raw = unwrapData<BackendDashboardOverview>(data);

  const totalIncome = toNum(raw.kpi_groups.finance.cashflow.total_income);
  const totalExpense = toNum(raw.kpi_groups.finance.cashflow.total_expense);
  const netCashflow = toNum(raw.kpi_groups.finance.cashflow.net_cashflow);
  const operatingExpense = toNum(
    raw.kpi_groups.finance.operating_profit.operating_expense,
  );

  // Hitung komposisi strip mini Arus Kas dari data kategori pengeluaran teratas & laba
  let cogsAmt = 0;
  let pettyAmt = 0;
  for (const item of raw.top_expense_categories.items) {
    if (item.report_treatment === "COGS_PURCHASE") {
      cogsAmt += toNum(item.amount);
    } else if (item.report_treatment === "OWNER_DRAW_OR_PETTY_CASH") {
      pettyAmt += toNum(item.amount);
    }
  }
  const cashBase = Math.max(1, totalIncome, totalExpense);

  const series = raw.income_expense_trend.series.map((pt) => ({
    bucketKey: pt.bucket_key,
    label: pt.label,
    fromDate: pt.from_date,
    toDate: pt.to_date,
    income: toNum(pt.income),
    expense: toNum(pt.expense),
    netCashflow: toNum(pt.net_cashflow),
  }));

  const miniProfitBars = series
    .slice(-4)
    .map((p) => Math.max(1, p.income - p.expense));

  const snackboxBars = raw.snackbox_performance.items
    .slice(0, 4)
    .map((i) => Math.max(1, i.packages_sold))
    .reverse();

  return {
    meta: {
      period: raw.meta.period,
      trendGranularity: raw.meta.trend_granularity,
      resolvedRange: {
        fromDate: raw.meta.resolved_range.from_date,
        toDate: raw.meta.resolved_range.to_date,
        label: raw.meta.resolved_range.label,
      },
      comparisonRange: raw.meta.comparison_range
        ? {
            fromDate: raw.meta.comparison_range.from_date,
            toDate: raw.meta.comparison_range.to_date,
            label: raw.meta.comparison_range.label,
          }
        : null,
      availableYears:
        raw.meta.available_years.length > 0
          ? raw.meta.available_years
          : [Number(todayKey.slice(0, 4)) || 2026],
    },
    kpiGroups: {
      finance: {
        cashflow: {
          netCashflow,
          totalIncome,
          totalExpense,
          activeTransactions: raw.kpi_groups.finance.cashflow.active_transactions,
          netCashflowDeltaPct:
            raw.kpi_groups.finance.cashflow.net_cashflow_delta_pct,
          incomeDeltaPct: raw.kpi_groups.finance.cashflow.income_delta_pct,
          expenseDeltaPct: raw.kpi_groups.finance.cashflow.expense_delta_pct,
          expenseShareRatio: {
            cogs: Math.min(100, Math.round((cogsAmt / cashBase) * 100)),
            operating: Math.min(
              100,
              Math.round((operatingExpense / cashBase) * 100),
            ),
            pettyCash: Math.min(100, Math.round((pettyAmt / cashBase) * 100)),
            netPositive: Math.max(
              0,
              Math.round((Math.max(0, netCashflow) / cashBase) * 100),
            ),
          },
        },
        operatingProfit: {
          estimatedOperatingProfit: toNum(
            raw.kpi_groups.finance.operating_profit.estimated_operating_profit,
          ),
          estimatedGrossProfit: toNum(
            raw.kpi_groups.finance.operating_profit.estimated_gross_profit,
          ),
          grossMarginPct:
            raw.kpi_groups.finance.operating_profit.gross_margin_pct,
          totalHpp: toNum(raw.kpi_groups.finance.operating_profit.total_hpp),
          operatingExpense,
          unclassifiedExpenseCount:
            raw.kpi_groups.finance.operating_profit.unclassified_expense_count,
          unclassifiedExpenseAmount: toNum(
            raw.kpi_groups.finance.operating_profit.unclassified_expense_amount,
          ),
          operatingProfitDeltaPct:
            raw.kpi_groups.finance.operating_profit.operating_profit_delta_pct,
          miniBars: miniProfitBars.length > 0 ? miniProfitBars : [1, 2, 3, 4],
        },
      },
      productAndSnackbox: {
        productVolume: {
          totalRealUnits:
            raw.kpi_groups.product_and_snackbox.product_volume.total_real_units,
          standaloneUnits:
            raw.kpi_groups.product_and_snackbox.product_volume.standalone_units,
          snackboxComponentUnits:
            raw.kpi_groups.product_and_snackbox.product_volume
              .snackbox_component_units,
          deltaPct:
            raw.kpi_groups.product_and_snackbox.product_volume.delta_pct,
          topProduct: raw.kpi_groups.product_and_snackbox.product_volume
            .top_product
            ? {
                productId:
                  raw.kpi_groups.product_and_snackbox.product_volume.top_product
                    .product_id,
                productName:
                  raw.kpi_groups.product_and_snackbox.product_volume.top_product
                    .product_name,
                realUnits:
                  raw.kpi_groups.product_and_snackbox.product_volume.top_product
                    .real_units,
              }
            : null,
        },
        snackboxVolume: {
          totalPackagesSold:
            raw.kpi_groups.product_and_snackbox.snackbox_volume
              .total_packages_sold,
          deltaPct:
            raw.kpi_groups.product_and_snackbox.snackbox_volume.delta_pct,
          topSnackbox: raw.kpi_groups.product_and_snackbox.snackbox_volume
            .top_snackbox
            ? {
                snackboxId:
                  raw.kpi_groups.product_and_snackbox.snackbox_volume
                    .top_snackbox.snackbox_id,
                snackboxName:
                  raw.kpi_groups.product_and_snackbox.snackbox_volume
                    .top_snackbox.snackbox_name,
                packagesSold:
                  raw.kpi_groups.product_and_snackbox.snackbox_volume
                    .top_snackbox.packages_sold,
              }
            : null,
          miniBars: snackboxBars.length > 0 ? snackboxBars : [1, 2, 3, 4],
        },
      },
      customerSatisfaction: {
        averageRating: raw.kpi_groups.customer_satisfaction.average_rating,
        totalReviews: raw.kpi_groups.customer_satisfaction.total_reviews,
        lowRatingCount: raw.kpi_groups.customer_satisfaction.low_rating_count,
        deltaPoints: raw.kpi_groups.customer_satisfaction.delta_points,
      },
    },
    incomeExpenseTrend: {
      granularity: raw.income_expense_trend.granularity,
      totalIncome: toNum(raw.income_expense_trend.total_income),
      totalExpense: toNum(raw.income_expense_trend.total_expense),
      series,
    },
    channelRevenueShare: {
      totalRevenue: toNum(raw.channel_revenue_share.total_revenue),
      slices: raw.channel_revenue_share.slices.map((s) => ({
        channelKey: s.channel_key,
        channelKind: s.channel_kind,
        label: s.label,
        revenue: toNum(s.revenue),
        sharePct: s.share_pct,
        grossProfit: toNum(s.gross_profit),
        grossMarginPct: s.gross_margin_pct,
        txCount: s.tx_count,
        isOthers: s.is_others,
      })),
    },
    topExpenseCategories: {
      totalExpense: toNum(raw.top_expense_categories.total_expense),
      items: raw.top_expense_categories.items.map((i) => ({
        categoryId: i.category_id,
        categoryName: i.category_name,
        reportTreatment: i.report_treatment ?? "UNCLASSIFIED",
        amount: toNum(i.amount),
        sharePct: i.share_pct,
        txCount: i.tx_count,
        avgPerTx: toNum(i.avg_per_tx),
      })),
    },
    productPareto: {
      thresholdPct: raw.product_pareto.threshold_pct,
      totalRealUnits: raw.product_pareto.total_real_units,
      cutoffRank: raw.product_pareto.cutoff_rank,
      cutoffProductName: raw.product_pareto.cutoff_product_name
        ? shortenLabel(raw.product_pareto.cutoff_product_name, 16)
        : null,
      cutoffCumPct: raw.product_pareto.cutoff_cum_pct,
      items: raw.product_pareto.items.map((i) => ({
        rank: i.rank,
        productId: i.product_id,
        productName: i.product_name,
        shortName: shortenLabel(i.product_name),
        realUnits: i.real_units,
        standaloneUnits: i.standalone_units,
        snackboxComponentUnits: i.snackbox_component_units,
        sharePct: i.share_pct,
        cumPct: i.cum_pct,
        tier: i.tier,
      })),
    },
    snackboxPerformance: {
      totalPackagesSold: raw.snackbox_performance.total_packages_sold,
      totalRevenue: toNum(raw.snackbox_performance.total_revenue),
      items: raw.snackbox_performance.items.map((i) => ({
        rank: i.rank,
        snackboxId: i.snackbox_id,
        snackboxName: i.snackbox_name,
        packagesSold: i.packages_sold,
        revenue: toNum(i.revenue),
        grossProfit: toNum(i.gross_profit),
        grossMarginPct: i.gross_margin_pct,
        txCount: i.tx_count,
        avgPackagesPerTx: i.avg_packages_per_tx,
      })),
    },
    recentPriceChanges: {
      items: raw.recent_price_changes.items.map((i) => ({
        priceHistoryId: i.price_history_id,
        productId: i.product_id,
        productName: i.product_name,
        effectiveAt: i.effective_at,
        oldRetailPrice: toNum(i.old_retail_price),
        newRetailPrice: toNum(i.new_retail_price),
        oldHpp: toNum(i.old_hpp),
        newHpp: toNum(i.new_hpp),
        hppChangePct: i.hpp_change_pct,
        oldMarginPct: i.old_margin_pct,
        newMarginPct: i.new_margin_pct,
        marginDeltaPp: i.margin_delta_pp,
      })),
    },
    customerFeedback: {
      totalReviews: raw.customer_feedback.total_reviews,
      ratingDistribution: raw.customer_feedback.rating_distribution.map((r) => ({
        rating: r.rating,
        count: r.count,
        sharePct: r.share_pct,
      })),
      eventVsGeneral: {
        event: {
          avgRating: raw.customer_feedback.event_vs_general.event.avg_rating,
          count: raw.customer_feedback.event_vs_general.event.count,
        },
        general: {
          avgRating: raw.customer_feedback.event_vs_general.general.avg_rating,
          count: raw.customer_feedback.event_vs_general.general.count,
        },
      },
      sources: {
        donutSlices: raw.customer_feedback.sources.donut_slices.map((s) => ({
          sourceLabel: s.source_label,
          count: s.count,
          sharePct: s.share_pct,
          avgRating: s.avg_rating,
          isOthers: s.is_others,
        })),
        tableRows: raw.customer_feedback.sources.table_rows.map((r) => ({
          sourceLabel: r.source_label,
          count: r.count,
          sharePct: r.share_pct,
          avgRating: r.avg_rating,
        })),
      },
    },
    drilldownOptions: {
      consignmentBranches: raw.drilldown_options.consignment_branches.map(
        (b) => ({
          branchId: b.branch_id,
          branchName: b.branch_name,
          branchCity: b.branch_city ?? "",
        }),
      ),
      eventPeriods: raw.drilldown_options.event_periods.map((ep) => ({
        periodId: ep.period_id,
        eventId: ep.event_id,
        eventName: ep.event_name,
        periodLocation: ep.period_location,
        startsAt: ep.starts_at,
        endsAt: ep.ends_at,
      })),
      onlineDirectChannels: raw.drilldown_options.online_direct_channels.map(
        (c) => ({
          channelKind: c.channel_kind,
          channelName: c.channel_name,
        }),
      ),
      productCategories: raw.drilldown_options.product_categories.map((c) => ({
        categoryId: c.category_id,
        categoryName: c.category_name,
      })),
      expenseCategories: raw.drilldown_options.expense_categories.map((c) => ({
        categoryId: c.category_id,
        categoryName: c.category_name,
      })),
      feedbackSources: raw.drilldown_options.feedback_sources,
    },
  };
}

// =============================================================================
// 2. Drill-Down #1A & #1B — Finance
// =============================================================================

export async function fetchFinanceIncomeDrilldown(
  filter: DashboardPeriodFilter,
  channelKind: ChannelKind,
  todayKey: string,
): Promise<FinanceIncomeDrilldown> {
  if (env.dataSource === "mock") {
    return getMockFinanceIncomeDrilldown(filter, channelKind, todayKey);
  }

  const { data } = await apiClient.get<{
    section: "income";
    channel_kind: ChannelKind;
    items: Array<{
      period_id: string | null;
      label: string;
      sublabel: string | null;
      revenue: string | number;
      gross_profit: string | number;
      gross_margin_pct: number | null;
      active_days: number | null;
      avg_daily_revenue: string | number | null;
      payment_mix?: Partial<Record<PaymentMethod, string | number>>;
    }>;
  }>("/reports/dashboard-overview/drilldown/finance", {
    params: {
      ...buildPeriodQuery(filter),
      section: "income",
      channel_kind: channelKind,
    },
  });
  const raw = unwrapData<{
    section: "income";
    channel_kind: ChannelKind;
    items: Array<{
      period_id: string | null;
      label: string;
      sublabel: string | null;
      revenue: string | number;
      gross_profit: string | number;
      gross_margin_pct: number | null;
      active_days: number | null;
      avg_daily_revenue: string | number | null;
      payment_mix?: Partial<Record<PaymentMethod, string | number>>;
    }>;
  }>(data);

  return {
    section: "income",
    channelKind: raw.channel_kind,
    items: (raw.items ?? []).map((item) => ({
      periodId: item.period_id ?? null,
      label: item.label,
      sublabel: item.sublabel ?? "",
      revenue: toNum(item.revenue),
      grossProfit: toNum(item.gross_profit),
      grossMarginPct: item.gross_margin_pct,
      activeDays: item.active_days,
      avgDailyRevenue: toNullableNum(item.avg_daily_revenue),
      paymentMix: {
        TUNAI: toNum(item.payment_mix?.TUNAI),
        QRIS: toNum(item.payment_mix?.QRIS),
        TRANSFER: toNum(item.payment_mix?.TRANSFER),
      },
    })),
  };
}

export async function fetchFinanceExpenseDrilldown(
  filter: DashboardPeriodFilter,
  categoryId: string | "ALL",
  scopeType: ExpenseScopeType,
  todayKey: string,
): Promise<FinanceExpenseDrilldown> {
  if (env.dataSource === "mock") {
    return getMockFinanceExpenseDrilldown(
      filter,
      categoryId,
      scopeType,
      todayKey,
    );
  }

  const params: Record<string, string | number> = {
    ...buildPeriodQuery(filter),
    section: "expense",
    scope_type: scopeType,
  };
  if (categoryId !== "ALL") {
    params.category_id = categoryId;
  }

  const { data } = await apiClient.get<{
    section: "expense";
    scope_breakdown: Array<{
      scope_type: string;
      scope_label: string;
      amount: string | number;
      share_pct: number;
      tx_count: number;
    }>;
    payment_summary: Array<{
      payment_method: PaymentMethod;
      amount: string | number;
      tx_count: number;
    }>;
    top_transactions: Array<{
      expense_id: string;
      transaction_date: string;
      category_name: string;
      scope_label: string;
      payment_method: PaymentMethod;
      description: string | null;
      amount: string | number;
    }>;
  }>("/reports/dashboard-overview/drilldown/finance", { params });

  const raw = unwrapData<{
    section: "expense";
    scope_breakdown: Array<{
      scope_type: string;
      scope_label: string;
      amount: string | number;
      share_pct: number;
      tx_count: number;
    }>;
    payment_summary: Array<{
      payment_method: PaymentMethod;
      amount: string | number;
      tx_count: number;
    }>;
    top_transactions: Array<{
      expense_id: string;
      transaction_date: string;
      category_name: string;
      scope_label: string;
      payment_method: PaymentMethod;
      description: string | null;
      amount: string | number;
    }>;
  }>(data);

  const payItems = (raw.payment_summary ?? [])
    .map((p) => ({
      paymentMethod: p.payment_method,
      amount: toNum(p.amount),
      txCount: p.tx_count,
    }))
    .filter((p) => p.amount > 0 || p.txCount > 0);
  const totalPay = payItems.reduce((s, p) => s + p.amount, 0);

  return {
    section: "expense",
    scopeBreakdown: (raw.scope_breakdown ?? []).map((s) => ({
      scopeType: s.scope_type,
      scopeLabel: s.scope_label,
      amount: toNum(s.amount),
      sharePct: s.share_pct,
      txCount: s.tx_count,
    })),
    paymentSummary: payItems.map((p) => ({
      ...p,
      sharePct: totalPay > 0 ? round1((p.amount / totalPay) * 100) : 0,
    })),
    topTransactions: (raw.top_transactions ?? []).map((tx) => ({
      expenseId: tx.expense_id,
      transactionDate: tx.transaction_date,
      categoryName: tx.category_name,
      scopeLabel: tx.scope_label,
      paymentMethod: tx.payment_method,
      description: tx.description?.trim() || tx.category_name,
      amount: toNum(tx.amount),
    })),
  };
}

// =============================================================================
// 3. Drill-Down #2A & #2B — Products & Price History
// =============================================================================

export async function fetchProductsDrilldown(
  filter: DashboardPeriodFilter,
  query: {
    channelKind: "ALL" | ChannelKind;
    locationKey: string;
    categoryId: string;
    limit: 5 | 10;
  },
  todayKey: string,
): Promise<ProductDrilldownData> {
  if (env.dataSource === "mock") {
    return getMockProductDrilldown(filter, query, todayKey);
  }

  const params: Record<string, string | number> = {
    ...buildPeriodQuery(filter),
    channel_kind: query.channelKind,
    limit: query.limit,
  };
  if (query.locationKey !== "ALL") {
    if (query.channelKind === "CONSIGNMENT") {
      params.branch_id = query.locationKey;
    } else if (query.channelKind === "EVENT") {
      params.period_id = query.locationKey;
    } else if (
      query.channelKind === "ONLINE" ||
      query.channelKind === "DIRECT"
    ) {
      params.channel_name = query.locationKey;
    }
  }
  if (query.categoryId !== "ALL") {
    params.category_id = query.categoryId;
  }

  const { data } = await apiClient.get<{
    total_scope_units: number;
    items: Array<{
      rank: number;
      product_id: string;
      product_name: string;
      category_name: string | null;
      real_units: number;
      standalone_units: number;
      snackbox_component_units: number;
      share_pct: number;
    }>;
  }>("/reports/dashboard-overview/drilldown/products", { params });

  const raw = unwrapData<{
    total_scope_units: number;
    items: Array<{
      rank: number;
      product_id: string;
      product_name: string;
      category_name: string | null;
      real_units: number;
      standalone_units: number;
      snackbox_component_units: number;
      share_pct: number;
    }>;
  }>(data);

  return {
    totalScopeUnits: raw.total_scope_units ?? 0,
    items: (raw.items ?? []).map((item) => ({
      rank: item.rank,
      productId: item.product_id,
      productName: item.product_name,
      categoryName: item.category_name?.trim() || "Produk",
      realUnits: item.real_units,
      standaloneUnits: item.standalone_units,
      snackboxComponentUnits: item.snackbox_component_units,
      sharePct: item.share_pct,
    })),
  };
}

export async function fetchPriceHistoryDrilldown(
  filter: DashboardPeriodFilter,
  productId: string,
  todayKey: string,
): Promise<PriceHistoryDrilldownData> {
  if (env.dataSource === "mock") {
    return getMockPriceHistoryDrilldown(productId, todayKey);
  }

  const { data } = await apiClient.get<{
    product_id: string;
    product_name: string;
    history: Array<{
      effective_at: string;
      retail_price: string | number;
      hpp: string | number;
      margin_pct: number | null;
    }>;
  }>(
    `/reports/dashboard-overview/drilldown/price-history/${encodeURIComponent(productId)}`,
    { params: buildPeriodQuery(filter) },
  );

  const raw = unwrapData<{
    product_id: string;
    product_name: string;
    history: Array<{
      effective_at: string;
      retail_price: string | number;
      hpp: string | number;
      margin_pct: number | null;
    }>;
  }>(data);

  const entries = raw.history ?? [];
  return {
    productId: raw.product_id,
    productName: raw.product_name,
    history: entries.map((entry, idx) => {
      const prev = idx > 0 ? entries[idx - 1] : null;
      const delta =
        entry.margin_pct !== null && prev && prev.margin_pct !== null
          ? round1(entry.margin_pct - prev.margin_pct)
          : null;
      return {
        effectiveAt: entry.effective_at,
        retailPrice: toNum(entry.retail_price),
        hpp: toNum(entry.hpp),
        marginPct: entry.margin_pct,
        marginDeltaPp: delta,
      };
    }),
  };
}

// =============================================================================
// 4. Drill-Down #3A & #3B — Feedback
// =============================================================================

export async function fetchFeedbackDrilldown(
  filter: DashboardPeriodFilter,
  query: {
    viewMode: "event" | "source";
    ratingFilter: FeedbackRatingFilter;
    sourceLabel: string;
    periodId: string | null;
  },
  todayKey: string,
): Promise<FeedbackDrilldownData> {
  if (env.dataSource === "mock") {
    return getMockFeedbackDrilldown(filter, query, todayKey);
  }

  const params: Record<string, string | number> = {
    ...buildPeriodQuery(filter),
    view_mode: query.viewMode,
    rating_filter: query.ratingFilter,
    limit: 10,
  };
  if (query.sourceLabel !== "ALL") {
    params.source_label = query.sourceLabel;
  }
  if (query.periodId) {
    params.period_id = query.periodId;
  }

  const { data } = await apiClient.get<{
    view_mode: "event" | "source";
    comparison_bars: Array<{
      key: string;
      label: string;
      avg_rating: number;
      count: number;
    }>;
    reviews: Array<{
      feedback_id: string;
      submitted_at: string;
      customer_name: string;
      rating: number;
      source_label: string;
      event_label: string | null;
      review: string;
    }>;
  }>("/reports/dashboard-overview/drilldown/feedback", { params });

  const raw = unwrapData<{
    view_mode: "event" | "source";
    comparison_bars: Array<{
      key: string;
      label: string;
      avg_rating: number;
      count: number;
    }>;
    reviews: Array<{
      feedback_id: string;
      submitted_at: string;
      customer_name: string;
      rating: number;
      source_label: string;
      event_label: string | null;
      review: string;
    }>;
  }>(data);

  return {
    viewMode: raw.view_mode,
    comparisonBars: (raw.comparison_bars ?? []).map((b) => ({
      key: b.key,
      label: b.label,
      avgRating: b.avg_rating,
      count: b.count,
    })),
    reviews: (raw.reviews ?? []).map((r) => ({
      feedbackId: r.feedback_id,
      submittedAt: r.submitted_at,
      customerName: r.customer_name,
      rating: r.rating,
      sourceLabel: r.source_label,
      eventLabel: r.event_label ?? null,
      review: r.review,
    })),
  };
}

// =============================================================================
// 5. Tab 4 — POST /api/v1/forecasts/demand
// =============================================================================

interface BackendForecastResponse {
  model_name?: string | null;
  model_version?: string | null;
  channel_kind?: "CONSIGNMENT";
  week_definition?: "W-TUE";
  lead_time_days?: number;
  as_of_date: string;
  origin_week_start: string;
  origin_week_end: string;
  target_week_start: string;
  target_week_end: string;
  generated_at?: string;
  summary?: {
    total_predicted_qty: number;
    total_lower_p10: number;
    total_upper_p90: number;
    eligible_count: number;
    fallback_count: number;
    unsupported_count: number;
    top_sku: {
      product_id: string;
      product_name: string;
      predicted_weekly_qty_w4: number;
    } | null;
  };
  predictions: Array<{
    product_id: string;
    product_code: string | null;
    product_name: string;
    category_name?: string | null;
    target_week_start: string;
    target_week_end: string;
    eligible: boolean;
    prediction_mode: ForecastPredictionMode;
    predicted_weekly_qty_w4: number | null;
    lower_bound_p10: number | null;
    upper_bound_p90: number | null;
    note?: string | null;
    features?: {
      rolling_mean_4?: number | null;
    };
    recent_weekly_history?: Array<{
      week_start: string;
      week_end: string;
      actual_qty: number;
    }>;
  }>;
}

export async function fetchDemandForecast(
  todayKey: string,
): Promise<DemandForecastData> {
  if (env.dataSource === "mock") {
    return getMockDemandForecast(todayKey);
  }

  const { data } = await apiClient.post<BackendForecastResponse>(
    "/forecasts/demand",
    {},
    { timeout: 20_000 },
  );
  const raw = unwrapData<BackendForecastResponse>(data);

  const predictions = (raw.predictions ?? []).map((p) => ({
    productId: p.product_id,
    productCode: p.product_code ?? null,
    productName: p.product_name,
    categoryName: p.category_name?.trim() || "Produk",
    targetWeekStart: p.target_week_start || raw.target_week_start,
    targetWeekEnd: p.target_week_end || raw.target_week_end,
    eligible: Boolean(p.eligible),
    predictionMode: p.prediction_mode,
    predictedWeeklyQtyW4: p.predicted_weekly_qty_w4,
    lowerBoundP10: p.lower_bound_p10,
    upperBoundP90: p.upper_bound_p90,
    rollingMean4: p.features?.rolling_mean_4 ?? null,
    note: p.note?.trim() || "",
    recentWeeklyHistory: (p.recent_weekly_history ?? []).map((h) => ({
      weekStart: h.week_start,
      weekEnd: h.week_end,
      actualQty: h.actual_qty,
    })),
  }));

  const validItems = predictions.filter(
    (p) => p.predictedWeeklyQtyW4 !== null,
  );
  const computedTop = [...validItems].sort(
    (a, b) => (b.predictedWeeklyQtyW4 ?? 0) - (a.predictedWeeklyQtyW4 ?? 0),
  )[0];

  return {
    modelName: raw.model_name || "Model Prediksi Permintaan",
    modelVersion: raw.model_version || "1.0",
    channelKind: "CONSIGNMENT",
    weekDefinition: "W-TUE",
    leadTimeDays: raw.lead_time_days ?? 6,
    asOfDate: raw.as_of_date,
    originWeekStart: raw.origin_week_start,
    originWeekEnd: raw.origin_week_end,
    targetWeekStart: raw.target_week_start,
    targetWeekEnd: raw.target_week_end,
    generatedAt: raw.generated_at || new Date().toISOString(),
    summary: raw.summary
      ? {
          totalPredictedQty: raw.summary.total_predicted_qty,
          totalLowerP10: raw.summary.total_lower_p10,
          totalUpperP90: raw.summary.total_upper_p90,
          eligibleCount: raw.summary.eligible_count,
          fallbackCount: raw.summary.fallback_count,
          unsupportedCount: raw.summary.unsupported_count,
          topSku: raw.summary.top_sku
            ? {
                productId: raw.summary.top_sku.product_id,
                productName: raw.summary.top_sku.product_name,
                predictedWeeklyQtyW4: raw.summary.top_sku.predicted_weekly_qty_w4,
              }
            : null,
        }
      : {
          totalPredictedQty: round1(
            validItems.reduce(
              (s, p) => s + (p.predictedWeeklyQtyW4 ?? 0),
              0,
            ),
          ),
          totalLowerP10: round1(
            validItems.reduce((s, p) => s + (p.lowerBoundP10 ?? 0), 0),
          ),
          totalUpperP90: round1(
            validItems.reduce((s, p) => s + (p.upperBoundP90 ?? 0), 0),
          ),
          eligibleCount: predictions.filter(
            (p) => p.predictionMode === "ml_adaptive_ridge_fs02",
          ).length,
          fallbackCount: predictions.filter(
            (p) => p.predictionMode === "historical_median_fallback",
          ).length,
          unsupportedCount: predictions.filter(
            (p) => p.predictionMode === "not_supported_unknown_sku",
          ).length,
          topSku: computedTop
            ? {
                productId: computedTop.productId,
                productName: computedTop.productName,
                predictedWeeklyQtyW4: computedTop.predictedWeeklyQtyW4 ?? 0,
              }
            : null,
        },
    predictions,
  };
}
