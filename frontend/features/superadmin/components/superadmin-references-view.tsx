"use client";

import {
  Building2,
  Pencil,
  Plus,
  Power,
  Receipt,
  Share2,
  Store,
  Tag,
  Trash2,
  Wallet,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { Tabs } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { cn } from "@/lib/cn";
import { formatCategoryLabel } from "@/lib/format";
import { useSuperadminStore } from "../context/superadmin-store";
import { validateDuplicate, validateRequiredText } from "../lib/validators";
import type {
  ActionFeedback,
  ConsignmentBranch,
  ConsignmentPartner,
  ExpenseReportTreatment,
  IncomeClass,
  SalesChannelKind,
  SuperadminExpenseCategory,
  SuperadminIncomeCategory,
  SuperadminProductCategory,
  SuperadminSalesChannel,
} from "../types";
import {
  ConfirmActionDialog,
  FormModalDialog,
  SuperadminFeedbackBanner,
  type ConfirmActionConfig,
} from "./confirm-dialog";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";

const TREATMENT_LABELS: Record<ExpenseReportTreatment, string> = {
  OPERATING_EXPENSE: "Biaya Operasional",
  COGS_PURCHASE: "Pembelian Bahan (HPP)",
  OWNER_DRAW_OR_PETTY_CASH: "Prive / Kas Kecil",
  UNCLASSIFIED: "Belum Diklasifikasi",
};

const INCOME_CLASS_LABELS: Record<IncomeClass, string> = {
  OTHER_REVENUE: "Pendapatan Lain",
  CAPITAL: "Modal / Investasi",
};

const CHANNEL_KIND_LABELS: Record<SalesChannelKind, string> = {
  EVENT: "Event / Bazar",
  CONSIGNMENT: "Konsinyasi (Transmart)",
  ONLINE: "Online / Delivery",
  DIRECT: "Langsung / WhatsApp",
};

const VALID_TABS = new Set([
  "produk",
  "pengeluaran",
  "pemasukan",
  "cabang",
  "kanal",
]);

export function SuperadminReferencesView() {
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get("tab") ?? "produk";
  const defaultTabId = VALID_TABS.has(requestedTab) ? requestedTab : "produk";

  const {
    productCategories,
    expenseCategories,
    incomeCategories,
    salesChannelRecords,
    consignmentPartners,
    consignmentBranches,
    createProductCategory,
    updateProductCategory,
    deleteProductCategory,
    createExpenseCategory,
    updateExpenseCategory,
    createIncomeCategory,
    updateIncomeCategory,
    createConsignmentPartner,
    updateConsignmentPartner,
    createConsignmentBranch,
    updateConsignmentBranch,
    createSalesChannel,
    updateSalesChannel,
  } = useSuperadminStore();

  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmActionConfig | null>(null);

  // --- Modal Kategori Produk ---
  const [prodCatModalOpen, setProdCatModalOpen] = useState(false);
  const [editingProdCat, setEditingProdCat] =
    useState<SuperadminProductCategory | null>(null);
  const [prodCatName, setProdCatName] = useState("");
  const [prodCatError, setProdCatError] = useState<string | null>(null);

  // --- Modal Kategori Pengeluaran ---
  const [expCatModalOpen, setExpCatModalOpen] = useState(false);
  const [editingExpCat, setEditingExpCat] =
    useState<SuperadminExpenseCategory | null>(null);
  const [expCatForm, setExpCatForm] = useState({
    name: "",
    reportTreatment: "OPERATING_EXPENSE" as ExpenseReportTreatment,
  });
  const [expCatError, setExpCatError] = useState<string | null>(null);

  // --- Modal Kategori Pemasukan ---
  const [incCatModalOpen, setIncCatModalOpen] = useState(false);
  const [editingIncCat, setEditingIncCat] =
    useState<SuperadminIncomeCategory | null>(null);
  const [incCatForm, setIncCatForm] = useState({
    name: "",
    incomeClass: "OTHER_REVENUE" as IncomeClass,
  });
  const [incCatError, setIncCatError] = useState<string | null>(null);

  // --- Modal Mitra Konsinyasi ---
  const [partnerModalOpen, setPartnerModalOpen] = useState(false);
  const [editingPartner, setEditingPartner] =
    useState<ConsignmentPartner | null>(null);
  const [partnerName, setPartnerName] = useState("");
  const [partnerError, setPartnerError] = useState<string | null>(null);

  // --- Modal Cabang Konsinyasi ---
  const [branchModalOpen, setBranchModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<ConsignmentBranch | null>(
    null,
  );
  const [branchForm, setBranchForm] = useState({
    partnerId: "",
    name: "",
    city: "",
    branchCode: "",
    address: "",
  });
  const [branchErrors, setBranchErrors] = useState<Record<string, string>>({});

  // --- Modal Kanal Penjualan ---
  const [channelModalOpen, setChannelModalOpen] = useState(false);
  const [editingChannel, setEditingChannel] =
    useState<SuperadminSalesChannel | null>(null);
  const [channelForm, setChannelForm] = useState({
    name: "",
    channelKind: "ONLINE" as SalesChannelKind,
  });
  const [channelError, setChannelError] = useState<string | null>(null);

  const activePartners = useMemo(
    () => consignmentPartners.filter((p) => p.isActive),
    [consignmentPartners],
  );

  // --- HANDLERS: KATEGORI PRODUK ---
  function handleProdCatSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const err =
      validateRequiredText(prodCatName, "Nama kategori produk", 2, 60) ??
      validateDuplicate(
        prodCatName,
        productCategories
          .filter((c) => c.id !== editingProdCat?.id)
          .map((c) => c.name),
        "Kategori produk",
      );
    if (err) {
      setProdCatError(err);
      return;
    }

    const trimmed = prodCatName.trim();
    const existing = editingProdCat;
    setProdCatModalOpen(false);
    setConfirmConfig({
      title: existing
        ? `Ubah kategori produk menjadi "${trimmed}"?`
        : `Tambahkan kategori produk "${trimmed}"?`,
      description:
        "Kategori produk akan langsung tersedia saat membuat atau menyunting katalog roti.",
      confirmLabel: existing ? "Simpan Perubahan" : "Tambah Kategori",
      onBack: () => setProdCatModalOpen(true),
      changes: [
        {
          field: "Nama kategori",
          before: existing ? formatCategoryLabel(existing.name) : null,
          after: trimmed,
        },
      ],
      onConfirm: async () =>
        setFeedback(
          existing
            ? await updateProductCategory(existing.id, { name: trimmed })
            : await createProductCategory(trimmed),
        ),
    });
  }

  function requestToggleProdCat(cat: SuperadminProductCategory) {
    const next = !cat.isActive;
    setConfirmConfig({
      title: `${next ? "Aktifkan" : "Nonaktifkan"} kategori "${formatCategoryLabel(cat.name)}"?`,
      description: next
        ? "Kategori akan kembali muncul pada pilihan form produk."
        : "Kategori nonaktif tidak dapat dipilih untuk produk baru, namun produk lama tetap aman.",
      confirmLabel: next ? "Aktifkan" : "Nonaktifkan",
      tone: next ? "primary" : "danger",
      changes: [
        {
          field: "Status",
          before: cat.isActive ? "Aktif" : "Nonaktif",
          after: next ? "Aktif" : "Nonaktif",
        },
      ],
      onConfirm: async () =>
        setFeedback(await updateProductCategory(cat.id, { isActive: next })),
    });
  }

  function requestDeleteProdCat(cat: SuperadminProductCategory) {
    setConfirmConfig({
      title: `Hapus kategori produk "${formatCategoryLabel(cat.name)}"?`,
      description:
        "Kategori hanya dapat dihapus apabila tidak sedang dipakai oleh produk aktif.",
      confirmLabel: "Hapus",
      tone: "danger",
      changes: [
        {
          field: "Kategori produk",
          before: formatCategoryLabel(cat.name),
          after: "Dihapus",
        },
      ],
      onConfirm: async () =>
        setFeedback(await deleteProductCategory(cat.id)),
    });
  }

  // --- HANDLERS: KATEGORI PENGELUARAN ---
  function handleExpCatSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const err =
      validateRequiredText(expCatForm.name, "Nama kategori pengeluaran", 2, 80) ??
      validateDuplicate(
        expCatForm.name,
        expenseCategories
          .filter((c) => c.id !== editingExpCat?.id)
          .map((c) => c.name),
        "Kategori pengeluaran",
      );
    if (err) {
      setExpCatError(err);
      return;
    }

    const existing = editingExpCat;
    const payload = {
      name: expCatForm.name.trim(),
      reportTreatment: expCatForm.reportTreatment,
    };
    setExpCatModalOpen(false);
    setConfirmConfig({
      title: existing
        ? `Simpan perubahan kategori "${payload.name}"?`
        : `Tambahkan kategori pengeluaran "${payload.name}"?`,
      description:
        "Klasifikasi laporan menentukan pengelompokan biaya pada ekspor laporan keuangan PDF & Excel.",
      confirmLabel: existing ? "Simpan Perubahan" : "Tambah Kategori",
      onBack: () => setExpCatModalOpen(true),
      changes: [
        {
          field: "Nama kategori",
          before: existing ? formatCategoryLabel(existing.name) : null,
          after: payload.name,
        },
        {
          field: "Klasifikasi laporan",
          before: existing ? TREATMENT_LABELS[existing.reportTreatment] : null,
          after: TREATMENT_LABELS[payload.reportTreatment],
        },
      ],
      onConfirm: async () =>
        setFeedback(
          existing
            ? await updateExpenseCategory(existing.id, payload)
            : await createExpenseCategory(payload),
        ),
    });
  }

  function requestToggleExpCat(cat: SuperadminExpenseCategory) {
    const next = !cat.isActive;
    setConfirmConfig({
      title: `${next ? "Aktifkan" : "Nonaktifkan"} kategori "${formatCategoryLabel(cat.name)}"?`,
      description: next
        ? "Kategori akan kembali tersedia saat mencatat pengeluaran."
        : "Kategori nonaktif disembunyikan dari form pencatatan baru tanpa menghapus riwayat lama.",
      confirmLabel: next ? "Aktifkan" : "Nonaktifkan",
      tone: next ? "primary" : "danger",
      changes: [
        {
          field: "Status",
          before: cat.isActive ? "Aktif" : "Nonaktif",
          after: next ? "Aktif" : "Nonaktif",
        },
      ],
      onConfirm: async () =>
        setFeedback(await updateExpenseCategory(cat.id, { isActive: next })),
    });
  }

  // --- HANDLERS: KATEGORI PEMASUKAN ---
  function handleIncCatSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const err =
      validateRequiredText(incCatForm.name, "Nama kategori pemasukan", 2, 80) ??
      validateDuplicate(
        incCatForm.name,
        incomeCategories
          .filter((c) => c.id !== editingIncCat?.id)
          .map((c) => c.name),
        "Kategori pemasukan",
      );
    if (err) {
      setIncCatError(err);
      return;
    }

    const existing = editingIncCat;
    const payload = {
      name: incCatForm.name.trim(),
      incomeClass: incCatForm.incomeClass,
    };
    setIncCatModalOpen(false);
    setConfirmConfig({
      title: existing
        ? `Simpan perubahan kategori "${payload.name}"?`
        : `Tambahkan kategori pemasukan "${payload.name}"?`,
      description:
        "Kategori ini digunakan pada pencatatan pemasukan non-penjualan (DP, modal, pendapatan lain).",
      confirmLabel: existing ? "Simpan Perubahan" : "Tambah Kategori",
      onBack: () => setIncCatModalOpen(true),
      changes: [
        {
          field: "Nama kategori",
          before: existing ? formatCategoryLabel(existing.name) : null,
          after: payload.name,
        },
        {
          field: "Klasifikasi",
          before: existing ? INCOME_CLASS_LABELS[existing.incomeClass] : null,
          after: INCOME_CLASS_LABELS[payload.incomeClass],
        },
      ],
      onConfirm: async () =>
        setFeedback(
          existing
            ? await updateIncomeCategory(existing.id, payload)
            : await createIncomeCategory(payload),
        ),
    });
  }

  function requestToggleIncCat(cat: SuperadminIncomeCategory) {
    const next = !cat.isActive;
    setConfirmConfig({
      title: `${next ? "Aktifkan" : "Nonaktifkan"} kategori "${formatCategoryLabel(cat.name)}"?`,
      description: next
        ? "Kategori akan kembali tersedia pada form pemasukan non-penjualan."
        : "Kategori nonaktif tidak dapat dipilih untuk transaksi baru.",
      confirmLabel: next ? "Aktifkan" : "Nonaktifkan",
      tone: next ? "primary" : "danger",
      changes: [
        {
          field: "Status",
          before: cat.isActive ? "Aktif" : "Nonaktif",
          after: next ? "Aktif" : "Nonaktif",
        },
      ],
      onConfirm: async () =>
        setFeedback(await updateIncomeCategory(cat.id, { isActive: next })),
    });
  }

  // --- HANDLERS: MITRA & CABANG KONSINYASI ---
  function handlePartnerSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const err =
      validateRequiredText(partnerName, "Nama mitra konsinyasi", 2, 80) ??
      validateDuplicate(
        partnerName,
        consignmentPartners
          .filter((p) => p.id !== editingPartner?.id)
          .map((p) => p.name),
        "Mitra konsinyasi",
      );
    if (err) {
      setPartnerError(err);
      return;
    }

    const trimmed = partnerName.trim();
    const existing = editingPartner;
    setPartnerModalOpen(false);
    setConfirmConfig({
      title: existing
        ? `Ubah nama mitra menjadi "${trimmed}"?`
        : `Tambahkan mitra konsinyasi "${trimmed}"?`,
      description:
        "Mitra konsinyasi menaungi daftar cabang toko untuk pencatatan penjualan & biaya konsinyasi.",
      confirmLabel: existing ? "Simpan Perubahan" : "Tambah Mitra",
      onBack: () => setPartnerModalOpen(true),
      changes: [
        {
          field: "Nama mitra",
          before: existing ? existing.name : null,
          after: trimmed,
        },
      ],
      onConfirm: async () =>
        setFeedback(
          existing
            ? await updateConsignmentPartner(existing.id, { name: trimmed })
            : await createConsignmentPartner(trimmed),
        ),
    });
  }

  function requestTogglePartner(partner: ConsignmentPartner) {
    const next = !partner.isActive;
    setConfirmConfig({
      title: `${next ? "Aktifkan" : "Nonaktifkan"} mitra "${partner.name}"?`,
      description: next
        ? "Mitra dapat kembali dipilih saat menambah cabang baru."
        : "Mitra nonaktif tidak ditampilkan saat menambah cabang baru.",
      confirmLabel: next ? "Aktifkan" : "Nonaktifkan",
      tone: next ? "primary" : "danger",
      changes: [
        {
          field: "Status mitra",
          before: partner.isActive ? "Aktif" : "Nonaktif",
          after: next ? "Aktif" : "Nonaktif",
        },
      ],
      onConfirm: async () =>
        setFeedback(
          await updateConsignmentPartner(partner.id, { isActive: next }),
        ),
    });
  }

  function handleBranchSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!branchForm.partnerId) {
      errs.partnerId = "Pilih mitra konsinyasi terlebih dahulu.";
    }
    const nameErr =
      validateRequiredText(branchForm.name, "Nama cabang", 2, 100) ??
      validateDuplicate(
        branchForm.name,
        consignmentBranches
          .filter((b) => b.id !== editingBranch?.id)
          .map((b) => b.name),
        "Cabang konsinyasi",
      );
    if (nameErr) errs.name = nameErr;

    if (Object.keys(errs).length > 0) {
      setBranchErrors(errs);
      return;
    }

    const existing = editingBranch;
    const partner = consignmentPartners.find(
      (p) => p.id === branchForm.partnerId,
    );
    const payload = {
      partnerId: branchForm.partnerId,
      name: branchForm.name.trim(),
      city: branchForm.city.trim() || undefined,
      branchCode: branchForm.branchCode.trim() || undefined,
      address: branchForm.address.trim() || undefined,
    };
    setBranchModalOpen(false);
    setConfirmConfig({
      title: existing
        ? `Simpan perubahan cabang "${payload.name}"?`
        : `Tambahkan cabang "${payload.name}"?`,
      description:
        "Cabang aktif akan muncul pada pilihan kanal Transmart di halaman Pemasukan dan Pengeluaran.",
      confirmLabel: existing ? "Simpan Perubahan" : "Tambah Cabang",
      onBack: () => setBranchModalOpen(true),
      changes: [
        {
          field: "Mitra",
          before: existing ? existing.partnerName : null,
          after: partner?.name ?? "–",
        },
        {
          field: "Nama cabang",
          before: existing ? existing.name : null,
          after: payload.name,
        },
        ...(payload.city
          ? [
              {
                field: "Kota",
                before: existing ? existing.city || "–" : null,
                after: payload.city,
              },
            ]
          : []),
      ],
      onConfirm: async () =>
        setFeedback(
          existing
            ? await updateConsignmentBranch(existing.id, payload)
            : await createConsignmentBranch(payload),
        ),
    });
  }

  function requestToggleBranch(branch: ConsignmentBranch) {
    const next = !branch.isActive;
    setConfirmConfig({
      title: `${next ? "Aktifkan" : "Nonaktifkan"} cabang "${branch.name}"?`,
      description: next
        ? "Cabang akan kembali muncul pada pilihan form penjualan & pengeluaran Transmart."
        : "Cabang nonaktif disembunyikan dari pilihan form baru tanpa mengganggu data historis.",
      confirmLabel: next ? "Aktifkan" : "Nonaktifkan",
      tone: next ? "primary" : "danger",
      changes: [
        {
          field: "Status cabang",
          before: branch.isActive ? "Aktif" : "Nonaktif",
          after: next ? "Aktif" : "Nonaktif",
        },
      ],
      onConfirm: async () =>
        setFeedback(
          await updateConsignmentBranch(branch.id, { isActive: next }),
        ),
    });
  }

  // --- HANDLERS: KANAL PENJUALAN ---
  function handleChannelSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const err =
      validateRequiredText(channelForm.name, "Nama kanal penjualan", 2, 80) ??
      validateDuplicate(
        channelForm.name,
        salesChannelRecords
          .filter((c) => c.id !== editingChannel?.id)
          .map((c) => c.name),
        "Kanal penjualan",
      );
    if (err) {
      setChannelError(err);
      return;
    }

    const existing = editingChannel;
    const payload = {
      name: channelForm.name.trim(),
      channelKind: channelForm.channelKind,
    };
    setChannelModalOpen(false);
    setConfirmConfig({
      title: existing
        ? `Simpan perubahan kanal "${payload.name}"?`
        : `Tambahkan kanal penjualan "${payload.name}"?`,
      description:
        "Kanal aktif dapat digunakan pada pencatatan penjualan dan laporan analitik per kanal.",
      confirmLabel: existing ? "Simpan Perubahan" : "Tambah Kanal",
      onBack: () => setChannelModalOpen(true),
      changes: [
        {
          field: "Nama kanal",
          before: existing ? existing.name : null,
          after: payload.name,
        },
        {
          field: "Jenis kanal",
          before: existing ? CHANNEL_KIND_LABELS[existing.channelKind] : null,
          after: CHANNEL_KIND_LABELS[payload.channelKind],
        },
      ],
      onConfirm: async () =>
        setFeedback(
          existing
            ? await updateSalesChannel(existing.id, payload)
            : await createSalesChannel(payload),
        ),
    });
  }

  function requestToggleChannel(channel: SuperadminSalesChannel) {
    const next = !channel.isActive;
    setConfirmConfig({
      title: `${next ? "Aktifkan" : "Nonaktifkan"} kanal "${channel.name}"?`,
      description: next
        ? "Kanal penjualan akan aktif kembali untuk transaksi baru."
        : "Kanal nonaktif tidak disarankan untuk transaksi baru namun seluruh histori penjualannya tetap utuh.",
      confirmLabel: next ? "Aktifkan" : "Nonaktifkan",
      tone: next ? "primary" : "danger",
      changes: [
        {
          field: "Status kanal",
          before: channel.isActive ? "Aktif" : "Nonaktif",
          after: next ? "Aktif" : "Nonaktif",
        },
      ],
      onConfirm: async () =>
        setFeedback(await updateSalesChannel(channel.id, { isActive: next })),
    });
  }

  // --- TABLE COLUMNS ---
  const productCatColumns: DataTableColumn<SuperadminProductCategory>[] = [
    {
      id: "name",
      header: "Nama Kategori Produk",
      initialWidth: 280,
      sortValue: (c) => c.name,
      cell: (c) => (
        <span className="font-bold text-ink">{formatCategoryLabel(c.name)}</span>
      ),
    },
    {
      id: "status",
      header: "Status",
      initialWidth: 130,
      sortValue: (c) => (c.isActive ? "1" : "0"),
      cell: (c) => (
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
            c.isActive
              ? "bg-secondary text-cream"
              : "border border-ink/25 bg-surface-subtle text-muted",
          )}
        >
          {c.isActive ? "Aktif" : "Nonaktif"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 190,
      cell: (c) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <Tooltip label="Ubah nama kategori">
            <button
              type="button"
              onClick={() => {
                setEditingProdCat(c);
                setProdCatName(formatCategoryLabel(c.name));
                setProdCatError(null);
                setProdCatModalOpen(true);
              }}
              aria-label={`Ubah kategori ${c.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <Pencil aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label={c.isActive ? "Nonaktifkan kategori" : "Aktifkan kategori"}>
            <button
              type="button"
              onClick={() => requestToggleProdCat(c)}
              aria-label={`${c.isActive ? "Nonaktifkan" : "Aktifkan"} ${c.name}`}
              className={cn(
                "hit-target grid place-items-center rounded-control border bg-surface-card",
                c.isActive
                  ? "border-ink/25 text-ink hover:bg-surface-subtle"
                  : "border-secondary text-secondary hover:bg-secondary hover:text-cream",
              )}
            >
              <Power aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label="Hapus kategori (bila belum dipakai produk)">
            <button
              type="button"
              onClick={() => requestDeleteProdCat(c)}
              aria-label={`Hapus kategori ${c.name}`}
              className="hit-target grid place-items-center rounded-control border border-danger/35 bg-surface-card text-danger hover:bg-danger hover:text-cream"
            >
              <Trash2 aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
        </div>
      ),
    },
  ];

  const expenseCatColumns: DataTableColumn<SuperadminExpenseCategory>[] = [
    {
      id: "name",
      header: "Nama Kategori Pengeluaran",
      initialWidth: 250,
      sortValue: (c) => c.name,
      cell: (c) => (
        <span className="font-bold text-ink">{formatCategoryLabel(c.name)}</span>
      ),
    },
    {
      id: "treatment",
      header: "Klasifikasi Laporan Keuangan",
      initialWidth: 220,
      sortValue: (c) => c.reportTreatment,
      cell: (c) => (
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
            c.reportTreatment === "COGS_PURCHASE"
              ? "bg-primary/12 text-primary"
              : c.reportTreatment === "OWNER_DRAW_OR_PETTY_CASH"
                ? "bg-warning/75 text-ink"
                : "bg-surface-subtle text-ink",
          )}
        >
          {TREATMENT_LABELS[c.reportTreatment]}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      initialWidth: 120,
      sortValue: (c) => (c.isActive ? "1" : "0"),
      cell: (c) => (
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
            c.isActive
              ? "bg-secondary text-cream"
              : "border border-ink/25 bg-surface-subtle text-muted",
          )}
        >
          {c.isActive ? "Aktif" : "Nonaktif"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 140,
      cell: (c) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <Tooltip label="Ubah kategori atau klasifikasi">
            <button
              type="button"
              onClick={() => {
                setEditingExpCat(c);
                setExpCatForm({
                  name: formatCategoryLabel(c.name),
                  reportTreatment:
                    c.reportTreatment === "UNCLASSIFIED"
                      ? "OPERATING_EXPENSE"
                      : c.reportTreatment,
                });
                setExpCatError(null);
                setExpCatModalOpen(true);
              }}
              aria-label={`Ubah kategori pengeluaran ${c.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <Pencil aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label={c.isActive ? "Nonaktifkan" : "Aktifkan"}>
            <button
              type="button"
              onClick={() => requestToggleExpCat(c)}
              aria-label={`${c.isActive ? "Nonaktifkan" : "Aktifkan"} ${c.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <Power aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
        </div>
      ),
    },
  ];

  const incomeCatColumns: DataTableColumn<SuperadminIncomeCategory>[] = [
    {
      id: "name",
      header: "Nama Kategori Pemasukan",
      initialWidth: 260,
      sortValue: (c) => c.name,
      cell: (c) => (
        <span className="font-bold text-ink">{formatCategoryLabel(c.name)}</span>
      ),
    },
    {
      id: "incomeClass",
      header: "Klasifikasi",
      initialWidth: 190,
      sortValue: (c) => c.incomeClass,
      cell: (c) => (
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
            c.incomeClass === "CAPITAL"
              ? "bg-primary/12 text-primary"
              : "bg-surface-subtle text-ink",
          )}
        >
          {INCOME_CLASS_LABELS[c.incomeClass]}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      initialWidth: 120,
      sortValue: (c) => (c.isActive ? "1" : "0"),
      cell: (c) => (
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
            c.isActive
              ? "bg-secondary text-cream"
              : "border border-ink/25 bg-surface-subtle text-muted",
          )}
        >
          {c.isActive ? "Aktif" : "Nonaktif"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 140,
      cell: (c) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <Tooltip label="Ubah kategori pemasukan">
            <button
              type="button"
              onClick={() => {
                setEditingIncCat(c);
                setIncCatForm({
                  name: formatCategoryLabel(c.name),
                  incomeClass: c.incomeClass,
                });
                setIncCatError(null);
                setIncCatModalOpen(true);
              }}
              aria-label={`Ubah kategori pemasukan ${c.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <Pencil aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label={c.isActive ? "Nonaktifkan" : "Aktifkan"}>
            <button
              type="button"
              onClick={() => requestToggleIncCat(c)}
              aria-label={`${c.isActive ? "Nonaktifkan" : "Aktifkan"} ${c.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <Power aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
        </div>
      ),
    },
  ];

  const branchColumns: DataTableColumn<ConsignmentBranch>[] = [
    {
      id: "name",
      header: "Cabang & Kode",
      initialWidth: 240,
      sortValue: (b) => b.name,
      cell: (b) => (
        <div>
          <p className="font-bold text-ink">{b.name}</p>
          <p className="type-meta text-muted">
            {b.partnerName}
            {b.branchCode ? ` · Kode: ${b.branchCode}` : ""}
          </p>
        </div>
      ),
    },
    {
      id: "city",
      header: "Kota & Alamat",
      initialWidth: 250,
      sortValue: (b) => b.city,
      cell: (b) => (
        <div>
          <p className="type-secondary text-ink">{b.city || "–"}</p>
          {b.address && (
            <p className="truncate type-meta text-muted">{b.address}</p>
          )}
        </div>
      ),
    },
    {
      id: "status",
      header: "Status",
      initialWidth: 115,
      sortValue: (b) => (b.isActive ? "1" : "0"),
      cell: (b) => (
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
            b.isActive
              ? "bg-secondary text-cream"
              : "border border-ink/25 bg-surface-subtle text-muted",
          )}
        >
          {b.isActive ? "Aktif" : "Nonaktif"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 140,
      cell: (b) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <Tooltip label="Ubah data cabang">
            <button
              type="button"
              onClick={() => {
                setEditingBranch(b);
                setBranchForm({
                  partnerId:
                    b.partnerId ??
                    consignmentPartners.find(
                      (p) =>
                        p.name.toLowerCase() === b.partnerName.toLowerCase(),
                    )?.id ??
                    consignmentPartners[0]?.id ??
                    "",
                  name: b.name,
                  city: b.city ?? "",
                  branchCode: b.branchCode ?? "",
                  address: b.address ?? "",
                });
                setBranchErrors({});
                setBranchModalOpen(true);
              }}
              aria-label={`Ubah cabang ${b.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <Pencil aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label={b.isActive ? "Nonaktifkan cabang" : "Aktifkan cabang"}>
            <button
              type="button"
              onClick={() => requestToggleBranch(b)}
              aria-label={`${b.isActive ? "Nonaktifkan" : "Aktifkan"} ${b.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <Power aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
        </div>
      ),
    },
  ];

  const channelColumns: DataTableColumn<SuperadminSalesChannel>[] = [
    {
      id: "name",
      header: "Nama Kanal Penjualan",
      initialWidth: 240,
      sortValue: (c) => c.name,
      cell: (c) => <span className="font-bold text-ink">{c.name}</span>,
    },
    {
      id: "channelKind",
      header: "Jenis Kanal",
      initialWidth: 200,
      sortValue: (c) => c.channelKind,
      cell: (c) => (
        <span className="inline-block rounded-full bg-surface-subtle px-2.5 py-0.5 type-meta font-bold text-ink">
          {CHANNEL_KIND_LABELS[c.channelKind]}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      initialWidth: 115,
      sortValue: (c) => (c.isActive ? "1" : "0"),
      cell: (c) => (
        <span
          className={cn(
            "inline-block rounded-full px-2.5 py-0.5 type-meta font-bold",
            c.isActive
              ? "bg-secondary text-cream"
              : "border border-ink/25 bg-surface-subtle text-muted",
          )}
        >
          {c.isActive ? "Aktif" : "Nonaktif"}
        </span>
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 140,
      cell: (c) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <Tooltip label="Ubah kanal penjualan">
            <button
              type="button"
              onClick={() => {
                setEditingChannel(c);
                setChannelForm({
                  name: c.name,
                  channelKind: c.channelKind,
                });
                setChannelError(null);
                setChannelModalOpen(true);
              }}
              aria-label={`Ubah kanal ${c.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <Pencil aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label={c.isActive ? "Nonaktifkan kanal" : "Aktifkan kanal"}>
            <button
              type="button"
              onClick={() => requestToggleChannel(c)}
              aria-label={`${c.isActive ? "Nonaktifkan" : "Aktifkan"} kanal ${c.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <Power aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="type-heading text-ink">Master Referensi</h1>
        <p className="mt-1 type-secondary text-muted">
          Kelola daftar kategori produk, kategori pengeluaran, kategori
          pemasukan non-penjualan, serta mitra &amp; cabang konsinyasi
          (Transmart) secara terpusat.
        </p>
      </div>

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      {/* 5 Kartu Ringkasan */}
      <div className="grid grid-cols-2 gap-2.5 md:gap-3 lg:grid-cols-5">
        <div className="min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex items-center gap-1.5 type-meta font-bold text-muted">
            <Tag aria-hidden="true" className="size-4 shrink-0 text-primary" />
            <span className="truncate">Kategori Produk</span>
          </p>
          <p className="mt-1.5 text-lg font-bold tabular-nums text-ink md:text-2xl">
            {productCategories.filter((c) => c.isActive).length}{" "}
            <span className="type-meta font-normal text-muted">
              / {productCategories.length}
            </span>
          </p>
        </div>
        <div className="min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex items-center gap-1.5 type-meta font-bold text-muted">
            <Receipt
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span className="truncate">Kategori Biaya</span>
          </p>
          <p className="mt-1.5 text-lg font-bold tabular-nums text-ink md:text-2xl">
            {expenseCategories.filter((c) => c.isActive).length}{" "}
            <span className="type-meta font-normal text-muted">
              / {expenseCategories.length}
            </span>
          </p>
        </div>
        <div className="min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex items-center gap-1.5 type-meta font-bold text-muted">
            <Wallet
              aria-hidden="true"
              className="size-4 shrink-0 text-success"
            />
            <span className="truncate">Kategori Masuk</span>
          </p>
          <p className="mt-1.5 text-lg font-bold tabular-nums text-ink md:text-2xl">
            {incomeCategories.filter((c) => c.isActive).length}{" "}
            <span className="type-meta font-normal text-muted">
              / {incomeCategories.length}
            </span>
          </p>
        </div>
        <div className="min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex items-center gap-1.5 type-meta font-bold text-muted">
            <Store
              aria-hidden="true"
              className="size-4 shrink-0 text-secondary"
            />
            <span className="truncate">Cabang Mitra</span>
          </p>
          <p className="mt-1.5 text-lg font-bold tabular-nums text-ink md:text-2xl">
            {consignmentBranches.filter((b) => b.isActive).length}{" "}
            <span className="type-meta font-normal text-muted">
              cabang
            </span>
          </p>
        </div>
        <div className="col-span-2 min-w-0 rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4 lg:col-span-1">
          <p className="flex items-center gap-1.5 type-meta font-bold text-muted">
            <Share2
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span className="truncate">Kanal Penjualan</span>
          </p>
          <p className="mt-1.5 text-lg font-bold tabular-nums text-ink md:text-2xl">
            {salesChannelRecords.filter((c) => c.isActive).length}{" "}
            <span className="type-meta font-normal text-muted">
              / {salesChannelRecords.length} aktif
            </span>
          </p>
        </div>
      </div>

      <Tabs
        label="Kategori master referensi"
        defaultTabId={defaultTabId}
        variant="underline"
        tabs={[
          {
            id: "produk",
            label: `Kategori Produk (${productCategories.length})`,
            content: (
              <div className="space-y-3">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingProdCat(null);
                      setProdCatName("");
                      setProdCatError(null);
                      setProdCatModalOpen(true);
                    }}
                    className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
                  >
                    <Plus aria-hidden="true" className="size-4" />
                    Tambah Kategori Produk
                  </button>
                </div>
                <SuperadminDataTable
                  rows={productCategories}
                  getRowId={(c) => c.id}
                  columns={productCatColumns}
                  caption="Daftar master kategori produk AK Bakery"
                  searchPlaceholder="Cari kategori produk…"
                  searchFilter={(c, q) => c.name.toLowerCase().includes(q)}
                  rowHighlight={(c) => (!c.isActive ? "muted" : "default")}
                  emptyTitle="Belum ada kategori produk"
                  emptyDescription="Tambahkan kategori produk agar katalog roti lebih terorganisir."
                />
              </div>
            ),
          },
          {
            id: "pengeluaran",
            label: `Kategori Pengeluaran (${expenseCategories.length})`,
            content: (
              <div className="space-y-3">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingExpCat(null);
                      setExpCatForm({
                        name: "",
                        reportTreatment: "OPERATING_EXPENSE",
                      });
                      setExpCatError(null);
                      setExpCatModalOpen(true);
                    }}
                    className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
                  >
                    <Plus aria-hidden="true" className="size-4" />
                    Tambah Kategori Pengeluaran
                  </button>
                </div>
                <SuperadminDataTable
                  rows={expenseCategories}
                  getRowId={(c) => c.id}
                  columns={expenseCatColumns}
                  caption="Daftar master kategori pengeluaran operasional"
                  searchPlaceholder="Cari kategori pengeluaran…"
                  searchFilter={(c, q) =>
                    c.name.toLowerCase().includes(q) ||
                    TREATMENT_LABELS[c.reportTreatment]
                      .toLowerCase()
                      .includes(q)
                  }
                  rowHighlight={(c) => (!c.isActive ? "muted" : "default")}
                  emptyTitle="Belum ada kategori pengeluaran"
                  emptyDescription="Tambahkan kategori pengeluaran beserta klasifikasinya untuk laporan keuangan."
                />
              </div>
            ),
          },
          {
            id: "pemasukan",
            label: `Kategori Pemasukan (${incomeCategories.length})`,
            content: (
              <div className="space-y-3">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingIncCat(null);
                      setIncCatForm({
                        name: "",
                        incomeClass: "OTHER_REVENUE",
                      });
                      setIncCatError(null);
                      setIncCatModalOpen(true);
                    }}
                    className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
                  >
                    <Plus aria-hidden="true" className="size-4" />
                    Tambah Kategori Pemasukan
                  </button>
                </div>
                <SuperadminDataTable
                  rows={incomeCategories}
                  getRowId={(c) => c.id}
                  columns={incomeCatColumns}
                  caption="Daftar master kategori pemasukan non-penjualan"
                  searchPlaceholder="Cari kategori pemasukan…"
                  searchFilter={(c, q) => c.name.toLowerCase().includes(q)}
                  rowHighlight={(c) => (!c.isActive ? "muted" : "default")}
                  emptyTitle="Belum ada kategori pemasukan"
                  emptyDescription="Tambahkan kategori pemasukan non-penjualan seperti DP Pesanan, Modal, atau Pendapatan Lain."
                />
              </div>
            ),
          },
          {
            id: "cabang",
            label: `Mitra & Cabang (${consignmentBranches.length})`,
            content: (
              <div className="space-y-4">
                {/* Daftar Mitra Konsinyasi */}
                <div className="rounded-panel border border-ink/15 bg-surface-card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="flex items-center gap-1.5 type-label text-ink">
                        <Building2
                          aria-hidden="true"
                          className="size-4 text-primary"
                        />
                        Mitra Konsinyasi ({consignmentPartners.length})
                      </h2>
                      <p className="type-meta text-muted">
                        Induk jaringan toko konsinyasi (contoh: Transmart).
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPartner(null);
                        setPartnerName("");
                        setPartnerError(null);
                        setPartnerModalOpen(true);
                      }}
                      className="hit-target inline-flex items-center gap-1.5 rounded-control border border-primary bg-surface-card px-3 type-meta font-bold text-primary hover:bg-primary hover:text-cream"
                    >
                      <Plus aria-hidden="true" className="size-3.5" />
                      Tambah Mitra
                    </button>
                  </div>

                  {consignmentPartners.length === 0 ? (
                    <p className="mt-3 type-meta text-muted">
                      Belum ada mitra konsinyasi terdaftar.
                    </p>
                  ) : (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {consignmentPartners.map((partner) => (
                        <div
                          key={partner.id}
                          className={cn(
                            "inline-flex items-center gap-2 rounded-control border px-3 py-1.5",
                            partner.isActive
                              ? "border-ink/20 bg-surface-subtle text-ink"
                              : "border-ink/15 bg-surface-card text-muted opacity-75",
                          )}
                        >
                          <span className="type-secondary font-bold">
                            {partner.name}
                          </span>
                          <span className="type-meta text-muted">
                            ({partner.isActive ? "Aktif" : "Nonaktif"})
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingPartner(partner);
                              setPartnerName(partner.name);
                              setPartnerError(null);
                              setPartnerModalOpen(true);
                            }}
                            aria-label={`Ubah mitra ${partner.name}`}
                            className="rounded p-1 text-ink/80 hover:bg-surface-card"
                          >
                            <Pencil aria-hidden="true" className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => requestTogglePartner(partner)}
                            aria-label={`${partner.isActive ? "Nonaktifkan" : "Aktifkan"} mitra ${partner.name}`}
                            className="rounded p-1 text-ink/80 hover:bg-surface-card"
                          >
                            <Power aria-hidden="true" className="size-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Daftar Cabang Konsinyasi */}
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={consignmentPartners.length === 0}
                    onClick={() => {
                      setEditingBranch(null);
                      setBranchForm({
                        partnerId:
                          activePartners[0]?.id ??
                          consignmentPartners[0]?.id ??
                          "",
                        name: "",
                        city: "",
                        branchCode: "",
                        address: "",
                      });
                      setBranchErrors({});
                      setBranchModalOpen(true);
                    }}
                    className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover disabled:opacity-50"
                  >
                    <Plus aria-hidden="true" className="size-4" />
                    Tambah Cabang Konsinyasi
                  </button>
                </div>

                <SuperadminDataTable
                  rows={consignmentBranches}
                  getRowId={(b) => b.id}
                  columns={branchColumns}
                  caption="Daftar cabang konsinyasi AK Bakery"
                  searchPlaceholder="Cari nama cabang, mitra, atau kota…"
                  searchFilter={(b, q) =>
                    b.name.toLowerCase().includes(q) ||
                    b.partnerName.toLowerCase().includes(q) ||
                    b.city.toLowerCase().includes(q)
                  }
                  rowHighlight={(b) => (!b.isActive ? "muted" : "default")}
                  emptyTitle="Belum ada cabang konsinyasi"
                  emptyDescription="Tambahkan cabang Transmart atau mitra lainnya agar dapat dipilih pada pencatatan keuangan."
                />
              </div>
            ),
          },
          {
            id: "kanal",
            label: `Kanal Penjualan (${salesChannelRecords.length})`,
            content: (
              <div className="space-y-3">
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setEditingChannel(null);
                      setChannelForm({ name: "", channelKind: "ONLINE" });
                      setChannelError(null);
                      setChannelModalOpen(true);
                    }}
                    className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
                  >
                    <Plus aria-hidden="true" className="size-4" />
                    Tambah Kanal Penjualan
                  </button>
                </div>
                <SuperadminDataTable
                  rows={salesChannelRecords}
                  getRowId={(c) => c.id}
                  columns={channelColumns}
                  caption="Daftar kanal penjualan AK Bakery"
                  searchPlaceholder="Cari nama atau jenis kanal…"
                  searchFilter={(c, q) =>
                    c.name.toLowerCase().includes(q) ||
                    CHANNEL_KIND_LABELS[c.channelKind].toLowerCase().includes(q)
                  }
                  rowHighlight={(c) => (!c.isActive ? "muted" : "default")}
                  emptyTitle="Belum ada kanal penjualan"
                  emptyDescription="Tambahkan kanal penjualan seperti Event, Transmart, WhatsApp, GoFood, GrabFood, atau ShopeeFood."
                />
              </div>
            ),
          },
        ]}
      />

      {/* Modal Tambah / Ubah Kategori Produk */}
      <FormModalDialog
        open={prodCatModalOpen}
        title={
          editingProdCat ? "Ubah Kategori Produk" : "Tambah Kategori Produk"
        }
        onClose={() => setProdCatModalOpen(false)}
      >
        <form onSubmit={handleProdCatSubmit} noValidate className="space-y-4">
          <div>
            <label className="block type-secondary font-bold text-ink">
              Nama kategori <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={prodCatName}
              onChange={(e) => {
                setProdCatName(e.target.value);
                setProdCatError(null);
              }}
              placeholder="Contoh: Salt Bread"
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                prodCatError ? "border-danger" : "border-ink/50",
              )}
            />
            {prodCatError && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {prodCatError}
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setProdCatModalOpen(false)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              {editingProdCat ? "Simpan Perubahan" : "Tambah Kategori"}
            </button>
          </div>
        </form>
      </FormModalDialog>

      {/* Modal Tambah / Ubah Kategori Pengeluaran */}
      <FormModalDialog
        open={expCatModalOpen}
        title={
          editingExpCat
            ? "Ubah Kategori Pengeluaran"
            : "Tambah Kategori Pengeluaran"
        }
        onClose={() => setExpCatModalOpen(false)}
      >
        <form onSubmit={handleExpCatSubmit} noValidate className="space-y-4">
          <div>
            <label className="block type-secondary font-bold text-ink">
              Nama kategori <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={expCatForm.name}
              onChange={(e) => {
                setExpCatForm((f) => ({ ...f, name: e.target.value }));
                setExpCatError(null);
              }}
              placeholder="Contoh: Bahan Baku / Sewa Booth Event"
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                expCatError ? "border-danger" : "border-ink/50",
              )}
            />
            {expCatError && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {expCatError}
              </p>
            )}
          </div>
          <div>
            <label className="block type-secondary font-bold text-ink">
              Klasifikasi laporan keuangan
            </label>
            <select
              value={expCatForm.reportTreatment}
              onChange={(e) =>
                setExpCatForm((f) => ({
                  ...f,
                  reportTreatment: e.target.value as ExpenseReportTreatment,
                }))
              }
              className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
            >
              <option value="OPERATING_EXPENSE">
                Biaya Operasional (sewa, gaji, transport, listrik)
              </option>
              <option value="COGS_PURCHASE">
                Pembelian Bahan / Kemasan (HPP)
              </option>
              <option value="OWNER_DRAW_OR_PETTY_CASH">
                Prive Owner / Kas Kecil (non-beban usaha)
              </option>
            </select>
            <p className="mt-1 type-meta text-muted">
              Menentukan posisi biaya ini pada Laporan Laba Rugi &amp; Arus Kas
              yang diekspor ke PDF/Excel.
            </p>
          </div>
          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setExpCatModalOpen(false)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              {editingExpCat ? "Simpan Perubahan" : "Tambah Kategori"}
            </button>
          </div>
        </form>
      </FormModalDialog>

      {/* Modal Tambah / Ubah Kategori Pemasukan */}
      <FormModalDialog
        open={incCatModalOpen}
        title={
          editingIncCat
            ? "Ubah Kategori Pemasukan"
            : "Tambah Kategori Pemasukan"
        }
        onClose={() => setIncCatModalOpen(false)}
      >
        <form onSubmit={handleIncCatSubmit} noValidate className="space-y-4">
          <div>
            <label className="block type-secondary font-bold text-ink">
              Nama kategori <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={incCatForm.name}
              onChange={(e) => {
                setIncCatForm((f) => ({ ...f, name: e.target.value }));
                setIncCatError(null);
              }}
              placeholder="Contoh: Uang Muka (DP) / Tambahan Modal"
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                incCatError ? "border-danger" : "border-ink/50",
              )}
            />
            {incCatError && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {incCatError}
              </p>
            )}
          </div>
          <div>
            <label className="block type-secondary font-bold text-ink">
              Klasifikasi pemasukan
            </label>
            <select
              value={incCatForm.incomeClass}
              onChange={(e) =>
                setIncCatForm((f) => ({
                  ...f,
                  incomeClass: e.target.value as IncomeClass,
                }))
              }
              className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
            >
              <option value="OTHER_REVENUE">
                Pendapatan Lain (DP, komisi, lain-lain)
              </option>
              <option value="CAPITAL">
                Modal / Investasi (suntikan modal usaha)
              </option>
            </select>
            <p className="mt-1 type-meta text-muted">
              Catatan: klasifikasi tidak dapat diubah setelah kategori dipakai
              pada transaksi.
            </p>
          </div>
          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setIncCatModalOpen(false)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              {editingIncCat ? "Simpan Perubahan" : "Tambah Kategori"}
            </button>
          </div>
        </form>
      </FormModalDialog>

      {/* Modal Tambah / Ubah Mitra Konsinyasi */}
      <FormModalDialog
        open={partnerModalOpen}
        title={editingPartner ? "Ubah Mitra Konsinyasi" : "Tambah Mitra Konsinyasi"}
        onClose={() => setPartnerModalOpen(false)}
      >
        <form onSubmit={handlePartnerSubmit} noValidate className="space-y-4">
          <div>
            <label className="block type-secondary font-bold text-ink">
              Nama mitra <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={partnerName}
              onChange={(e) => {
                setPartnerName(e.target.value);
                setPartnerError(null);
              }}
              placeholder="Contoh: Transmart"
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                partnerError ? "border-danger" : "border-ink/50",
              )}
            />
            {partnerError && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {partnerError}
              </p>
            )}
          </div>
          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setPartnerModalOpen(false)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              {editingPartner ? "Simpan Perubahan" : "Tambah Mitra"}
            </button>
          </div>
        </form>
      </FormModalDialog>

      {/* Modal Tambah / Ubah Cabang Konsinyasi */}
      <FormModalDialog
        open={branchModalOpen}
        title={
          editingBranch
            ? "Ubah Cabang Konsinyasi"
            : "Tambah Cabang Konsinyasi"
        }
        onClose={() => setBranchModalOpen(false)}
      >
        <form onSubmit={handleBranchSubmit} noValidate className="space-y-4">
          <div>
            <label className="block type-secondary font-bold text-ink">
              Mitra konsinyasi <span className="text-danger">*</span>
            </label>
            <select
              value={branchForm.partnerId}
              onChange={(e) => {
                setBranchForm((f) => ({ ...f, partnerId: e.target.value }));
                setBranchErrors((err) => ({ ...err, partnerId: "" }));
              }}
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                branchErrors.partnerId ? "border-danger" : "border-ink/50",
              )}
            >
              <option value="">Pilih mitra…</option>
              {consignmentPartners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {!p.isActive ? " (Nonaktif)" : ""}
                </option>
              ))}
            </select>
            {branchErrors.partnerId && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {branchErrors.partnerId}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Nama cabang <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                value={branchForm.name}
                onChange={(e) => {
                  setBranchForm((f) => ({ ...f, name: e.target.value }));
                  setBranchErrors((err) => ({ ...err, name: "" }));
                }}
                placeholder="Contoh: Transmart Cempaka Putih"
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                  branchErrors.name ? "border-danger" : "border-ink/50",
                )}
              />
              {branchErrors.name && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {branchErrors.name}
                </p>
              )}
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Kode cabang (opsional)
              </label>
              <input
                type="text"
                value={branchForm.branchCode}
                onChange={(e) =>
                  setBranchForm((f) => ({ ...f, branchCode: e.target.value }))
                }
                placeholder="Contoh: TM-CP01"
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Kota / Wilayah (opsional)
              </label>
              <input
                type="text"
                value={branchForm.city}
                onChange={(e) =>
                  setBranchForm((f) => ({ ...f, city: e.target.value }))
                }
                placeholder="Contoh: Jakarta Pusat"
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              />
            </div>
            <div>
              <label className="block type-secondary font-bold text-ink">
                Alamat singkat (opsional)
              </label>
              <input
                type="text"
                value={branchForm.address}
                onChange={(e) =>
                  setBranchForm((f) => ({ ...f, address: e.target.value }))
                }
                placeholder="Contoh: Jl. Ahmad Yani No. 83"
                className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setBranchModalOpen(false)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              {editingBranch ? "Simpan Perubahan" : "Tambah Cabang"}
            </button>
          </div>
        </form>
      </FormModalDialog>

      {/* Modal Tambah / Ubah Kanal Penjualan */}
      <FormModalDialog
        open={channelModalOpen}
        title={
          editingChannel ? "Ubah Kanal Penjualan" : "Tambah Kanal Penjualan"
        }
        onClose={() => setChannelModalOpen(false)}
      >
        <form onSubmit={handleChannelSubmit} noValidate className="space-y-4">
          <div>
            <label className="block type-secondary font-bold text-ink">
              Nama kanal <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={channelForm.name}
              onChange={(e) => {
                setChannelForm((f) => ({ ...f, name: e.target.value }));
                setChannelError(null);
              }}
              placeholder="Contoh: GoFood / ShopeeFood / Reseller"
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                channelError ? "border-danger" : "border-ink/50",
              )}
            />
            {channelError && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {channelError}
              </p>
            )}
          </div>

          <div>
            <label className="block type-secondary font-bold text-ink">
              Jenis kanal
            </label>
            <select
              value={channelForm.channelKind}
              onChange={(e) =>
                setChannelForm((f) => ({
                  ...f,
                  channelKind: e.target.value as SalesChannelKind,
                }))
              }
              className="hit-target mt-1 w-full rounded-control border border-ink/50 bg-surface-card px-3 type-body text-ink"
            >
              <option value="EVENT">Event / Bazar</option>
              <option value="CONSIGNMENT">Konsinyasi (Transmart)</option>
              <option value="ONLINE">Online / Delivery</option>
              <option value="DIRECT">Langsung / WhatsApp / B2B</option>
            </select>
          </div>

          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setChannelModalOpen(false)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              {editingChannel ? "Simpan Perubahan" : "Tambah Kanal"}
            </button>
          </div>
        </form>
      </FormModalDialog>

      <ConfirmActionDialog
        config={confirmConfig}
        onClose={() => setConfirmConfig(null)}
      />
    </div>
  );
}
