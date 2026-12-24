"use client";

import {
  Cookie,
  Eye,
  History,
  Images,
  PackageCheck,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { SafeImage } from "@/components/ui/safe-image";
import { Tabs } from "@/components/ui/tabs";
import { Tooltip } from "@/components/ui/tooltip";
import { VisibilitySwitch } from "@/components/ui/visibility-switch";
import { formatWibDateTimeShort } from "@/features/spg/lib/format-spg";
import { cn } from "@/lib/cn";
import { formatRupiah } from "@/lib/format";
import { useSuperadminStore } from "../context/superadmin-store";
import { formatThousandsId, stripNonDigits } from "../lib/input-formatters";
import {
  validateDuplicate,
  validateNonNegativeInt,
  validatePositiveInt,
  validateRequiredText,
} from "../lib/validators";
import type {
  ActionFeedback,
  SnackBoxVersionRecord,
  SuperadminSnackBox,
  SuperadminSnackItem,
} from "../types";
import {
  ConfirmActionDialog,
  FormModalDialog,
  SuperadminFeedbackBanner,
  type ConfirmActionConfig,
} from "./confirm-dialog";
import { SuperadminDataTable, type DataTableColumn } from "./data-table";
import { EntityGalleryModal } from "./entity-gallery-modal";
import { ImageUploadField } from "./image-upload-field";

export function SuperadminSnackboxView() {
  const {
    snackBoxes,
    snackItems,
    createSnackBox,
    updateSnackBox,
    toggleSnackBoxVisibility,
    deleteSnackBox,
    createSnackItem,
    updateSnackItem,
    toggleSnackItemVisibility,
    loadSnackBoxVersions,
  } = useSuperadminStore();

  const [galleryTarget, setGalleryTarget] =
    useState<SuperadminSnackBox | null>(null);
  const [versionTarget, setVersionTarget] =
    useState<SuperadminSnackBox | null>(null);
  const [versions, setVersions] = useState<SnackBoxVersionRecord[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);

  async function openVersionHistory(box: SuperadminSnackBox) {
    setVersionTarget(box);
    setVersions([]);
    setVersionsLoading(true);
    try {
      const list = await loadSnackBoxVersions(box.id);
      setVersions(list);
    } finally {
      setVersionsLoading(false);
    }
  }

  const [activeTab, setActiveTab] = useState("paket");
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<ActionFeedback | null>(null);
  const [confirmConfig, setConfirmConfig] =
    useState<ConfirmActionConfig | null>(null);

  // Modal Paket Snack Box
  const [boxModalOpen, setBoxModalOpen] = useState(false);
  const [editingBox, setEditingBox] = useState<SuperadminSnackBox | null>(null);
  const [boxForm, setBoxForm] = useState({
    name: "",
    pricePerPiece: "",
    packagingCost: "",
    contentsText: "",
    description: "",
    imageUrl: null as string | null,
    isPublished: true,
  });
  const [boxErrors, setBoxErrors] = useState<Record<string, string>>({});

  // Modal Isian Custom
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<SuperadminSnackItem | null>(
    null,
  );
  const [itemForm, setItemForm] = useState({
    name: "",
    unitCost: "",
    imageUrl: null as string | null,
    isPublished: true,
    canSellIndividually: false,
  });
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({});

  function openCreateBox() {
    setEditingBox(null);
    setBoxForm({
      name: "",
      pricePerPiece: "",
      packagingCost: formatThousandsId(2500),
      contentsText: "",
      description: "",
      imageUrl: null,
      isPublished: true,
    });
    setBoxErrors({});
    setBoxModalOpen(true);
  }

  function openEditBox(box: SuperadminSnackBox) {
    setEditingBox(box);
    setBoxForm({
      name: box.name,
      pricePerPiece: formatThousandsId(box.pricePerPiece),
      packagingCost: formatThousandsId(box.packagingCost),
      contentsText: box.contents.join(", "),
      description: box.description,
      imageUrl: box.imageUrl,
      isPublished: box.isPublished,
    });
    setBoxErrors({});
    setBoxModalOpen(true);
  }

  function handleBoxSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errs: Record<string, string> = {};

    const nameErr =
      validateRequiredText(boxForm.name, "Nama paket", 2, 100) ??
      validateDuplicate(
        boxForm.name,
        snackBoxes.filter((b) => b.id !== editingBox?.id).map((b) => b.name),
        "Nama paket",
      );
    if (nameErr) errs.name = nameErr;

    const priceRes = validatePositiveInt(
      stripNonDigits(boxForm.pricePerPiece),
      "Harga per box",
      5_000_000,
    );
    if (priceRes.error) errs.pricePerPiece = priceRes.error;

    const packRes = validateNonNegativeInt(
      stripNonDigits(boxForm.packagingCost),
      "Biaya kemasan",
    );
    if (packRes.error) errs.packagingCost = packRes.error;

    const contents = boxForm.contentsText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (contents.length === 0) {
      errs.contentsText = "Isi paket wajib diisi minimal 1 item (pisahkan dengan koma).";
    }

    const descErr = validateRequiredText(boxForm.description, "Deskripsi paket", 5, 280);
    if (descErr) errs.description = descErr;

    if (
      Object.keys(errs).length > 0 ||
      priceRes.value === null ||
      packRes.value === null
    ) {
      setBoxErrors(errs);
      return;
    }

    const payload = {
      name: boxForm.name.trim(),
      pricePerPiece: priceRes.value,
      packagingCost: packRes.value,
      contents,
      description: boxForm.description.trim(),
      imageUrl: boxForm.imageUrl,
      isPublished: boxForm.isPublished,
    };

    setBoxModalOpen(false);
    setConfirmConfig({
      title: editingBox
        ? `Simpan perubahan paket "${payload.name}"?`
        : `Tambahkan paket "${payload.name}"?`,
      description:
        "Perubahan paket snack box akan disinkronkan dengan pilihan pemesanan di Landing Page.",
      confirmLabel: editingBox ? "Simpan Perubahan" : "Tambah Paket",
      onBack: () => setBoxModalOpen(true),
      changes: [
        {
          field: "Nama paket",
          before: editingBox?.name ?? null,
          after: payload.name,
        },
        {
          field: "Harga/box",
          before: editingBox ? formatRupiah(editingBox.pricePerPiece) : null,
          after: formatRupiah(payload.pricePerPiece),
        },
        {
          field: "Isi paket",
          before: editingBox ? editingBox.contents.join(", ") : null,
          after: payload.contents.join(", "),
        },
      ],
      onConfirm: async () => {
        const res = editingBox
          ? await updateSnackBox(editingBox.id, payload)
          : await createSnackBox(payload);
        setFeedback(res);
      },
    });
  }

  function openCreateItem() {
    setEditingItem(null);
    setItemForm({
      name: "",
      unitCost: "",
      imageUrl: null,
      isPublished: true,
      canSellIndividually: false,
    });
    setItemErrors({});
    setItemModalOpen(true);
  }

  function openEditItem(item: SuperadminSnackItem) {
    setEditingItem(item);
    setItemForm({
      name: item.name,
      unitCost: formatThousandsId(item.unitCost),
      imageUrl: item.imageUrl,
      isPublished: item.isPublished,
      canSellIndividually: false,
    });
    setItemErrors({});
    setItemModalOpen(true);
  }

  function handleItemSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const errs: Record<string, string> = {};
    const nameErr =
      validateRequiredText(itemForm.name, "Nama isian", 2, 80) ??
      validateDuplicate(
        itemForm.name,
        snackItems.filter((i) => i.id !== editingItem?.id).map((i) => i.name),
        "Nama isian",
      );
    if (nameErr) errs.name = nameErr;

    const costRes = validateNonNegativeInt(
      stripNonDigits(itemForm.unitCost),
      "Estimasi biaya/pcs",
    );
    if (costRes.error) errs.unitCost = costRes.error;

    if (Object.keys(errs).length > 0 || costRes.value === null) {
      setItemErrors(errs);
      return;
    }

    const payload = {
      name: itemForm.name.trim(),
      unitCost: costRes.value,
      imageUrl: itemForm.imageUrl,
      isPublished: itemForm.isPublished,
      ...(editingItem
        ? { canSellIndividually: itemForm.canSellIndividually }
        : {}),
    };

    setItemModalOpen(false);
    setConfirmConfig({
      title: editingItem
        ? `Simpan perubahan isian "${payload.name}"?`
        : `Tambahkan isian custom "${payload.name}"?`,
      description:
        "Daftar isian custom digunakan pelanggan saat merakit Snack Box custom di Landing Page.",
      confirmLabel: editingItem ? "Simpan Perubahan" : "Tambah Isian",
      onBack: () => setItemModalOpen(true),
      changes: [
        { field: "Nama isian", before: editingItem?.name ?? null, after: payload.name },
        {
          field: "Estimasi biaya/pcs",
          before: editingItem ? formatRupiah(editingItem.unitCost) : null,
          after: formatRupiah(payload.unitCost),
        },
      ],
      onConfirm: async () => {
        const res = editingItem
          ? await updateSnackItem(editingItem.id, payload)
          : await createSnackItem(payload);
        setFeedback(res);
      },
    });
  }

  const boxColumns: DataTableColumn<SuperadminSnackBox>[] = [
    {
      id: "name",
      header: "Paket Snack Box",
      initialWidth: 240,
      sortValue: (b) => b.name,
      cell: (b) => (
        <div className="flex items-center gap-3">
          <div className="relative size-11 shrink-0 overflow-hidden rounded-control border border-ink/15 bg-surface-subtle">
            <SafeImage
              src={b.imageUrl}
              alt={b.name}
              fill
              sizes="44px"
              unoptimized={Boolean(b.imageUrl?.startsWith("data:"))}
              className="object-cover"
            />
          </div>
          <div className="min-w-0">
            <p className="font-bold text-ink">{b.name}</p>
            <p className="mt-0.5 type-meta text-muted">{b.contents.join(" · ")}</p>
          </div>
        </div>
      ),
    },
    {
      id: "price",
      header: "Harga / Box",
      align: "right",
      initialWidth: 130,
      sortValue: (b) => b.pricePerPiece,
      cell: (b) => <span className="font-bold">{formatRupiah(b.pricePerPiece)}</span>,
    },
    {
      id: "pack",
      header: "Biaya Kemasan",
      align: "right",
      initialWidth: 135,
      sortValue: (b) => b.packagingCost,
      cell: (b) => <span className="text-muted">{formatRupiah(b.packagingCost)}</span>,
    },
    {
      id: "status",
      header: "Visibilitas",
      initialWidth: 165,
      sortValue: (b) => (b.isPublished ? "1" : "0"),
      cell: (b) => (
        <VisibilitySwitch
          checked={b.isPublished}
          busy={busyToggleId === b.id}
          compact
          label={`${b.isPublished ? "Sembunyikan" : "Tampilkan"} ${b.name}`}
          onToggle={async () => {
            setBusyToggleId(b.id);
            try {
              setFeedback(await toggleSnackBoxVisibility(b.id));
            } finally {
              setBusyToggleId(null);
            }
          }}
        />
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 195,
      cell: (b) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <Tooltip label="Galeri multi-foto paket">
            <button
              type="button"
              onClick={() => setGalleryTarget(b)}
              aria-label={`Kelola galeri foto ${b.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <Images aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label="Riwayat versi resep & kemasan">
            <button
              type="button"
              onClick={() => void openVersionHistory(b)}
              aria-label={`Riwayat versi ${b.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <History aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label="Ubah paket">
            <button
              type="button"
              onClick={() => openEditBox(b)}
              aria-label={`Ubah ${b.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <Pencil aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
          <Tooltip label="Hapus paket">
            <button
              type="button"
              onClick={() =>
                setConfirmConfig({
                  title: `Hapus paket "${b.name}"?`,
                  description: "Paket akan dihapus dari daftar aktif.",
                  confirmLabel: "Hapus",
                  tone: "danger",
                  changes: [{ field: "Paket", before: b.name, after: "Dihapus" }],
                  onConfirm: async () => setFeedback(await deleteSnackBox(b.id)),
                })
              }
              aria-label={`Hapus ${b.name}`}
              className="hit-target grid place-items-center rounded-control border border-danger/40 bg-surface-card text-danger hover:bg-danger hover:text-cream"
            >
              <Trash2 aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
        </div>
      ),
    },
  ];

  const itemColumns: DataTableColumn<SuperadminSnackItem>[] = [
    {
      id: "name",
      header: "Nama Isian Custom",
      initialWidth: 240,
      sortValue: (i) => i.name,
      cell: (i) => (
        <div className="flex items-center gap-3">
          <div className="relative size-10 shrink-0 overflow-hidden rounded-control border border-ink/15 bg-surface-subtle">
            <SafeImage
              src={i.imageUrl}
              alt={i.name}
              fill
              sizes="40px"
              unoptimized={Boolean(i.imageUrl?.startsWith("data:"))}
              className="object-cover"
            />
          </div>
          <span className="font-bold text-ink">{i.name}</span>
        </div>
      ),
    },
    {
      id: "unitCost",
      header: "Est. Biaya / pcs",
      align: "right",
      initialWidth: 150,
      sortValue: (i) => i.unitCost,
      cell: (i) => <span className="font-bold">{formatRupiah(i.unitCost)}</span>,
    },
    {
      id: "status",
      header: "Visibilitas",
      initialWidth: 165,
      sortValue: (i) => (i.isPublished ? "1" : "0"),
      cell: (i) => (
        <VisibilitySwitch
          checked={i.isPublished}
          busy={busyToggleId === i.id}
          compact
          label={`${i.isPublished ? "Sembunyikan" : "Tampilkan"} ${i.name}`}
          onToggle={async () => {
            setBusyToggleId(i.id);
            try {
              setFeedback(await toggleSnackItemVisibility(i.id));
            } finally {
              setBusyToggleId(null);
            }
          }}
        />
      ),
    },
    {
      id: "actions",
      header: "Aksi",
      align: "right",
      initialWidth: 96,
      cell: (i) => (
        <div className="inline-flex items-center justify-end gap-1.5">
          <Tooltip label="Ubah isian">
            <button
              type="button"
              onClick={() => openEditItem(i)}
              aria-label={`Ubah ${i.name}`}
              className="hit-target grid place-items-center rounded-control border border-ink/25 bg-surface-card text-ink hover:bg-surface-subtle"
            >
              <Pencil aria-hidden="true" className="size-4" />
            </button>
          </Tooltip>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="type-heading text-ink">Kelola Snack Box</h1>
          <p className="mt-1 type-secondary text-muted">
            Kelola paket siap pesan dan daftar pilihan isian custom untuk
            pesanan instansi.
          </p>
        </div>
        <button
          type="button"
          onClick={activeTab === "paket" ? openCreateBox : openCreateItem}
          className="hit-target inline-flex items-center gap-1.5 rounded-control bg-primary px-4 type-secondary font-bold text-cream transition-colors duration-150 hover:bg-primary-hover"
        >
          <Plus aria-hidden="true" className="size-4" />
          {activeTab === "paket" ? "Tambah Paket" : "Tambah Isian"}
        </button>
      </div>

      <SuperadminFeedbackBanner
        feedback={feedback}
        onDismiss={() => setFeedback(null)}
      />

      <div className="grid grid-cols-3 gap-2 md:gap-4">
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <PackageCheck
              aria-hidden="true"
              className="size-4 shrink-0 text-primary"
            />
            <span>Total Paket</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-ink md:text-2xl">
            {snackBoxes.length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Paket
            </span>
          </p>
        </div>
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Eye aria-hidden="true" className="size-4 shrink-0 text-success" />
            <span>Paket Tampil</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-success md:text-2xl">
            {snackBoxes.filter((b) => b.isPublished).length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Paket
            </span>
          </p>
        </div>
        <div className="rounded-panel border border-ink/15 bg-surface-card p-3 md:p-4">
          <p className="flex flex-col items-start gap-1 type-meta font-bold text-muted md:flex-row md:items-center md:gap-1.5">
            <Cookie
              aria-hidden="true"
              className="size-4 shrink-0 text-secondary"
            />
            <span>Isian Custom</span>
          </p>
          <p className="mt-1.5 text-lg font-bold leading-tight tabular-nums text-primary md:text-2xl">
            {snackItems.length}{" "}
            <span className="type-meta font-normal text-muted md:type-secondary">
              Isian
            </span>
          </p>
        </div>
      </div>

      <Tabs
        label="Bagian manajemen Snack Box"
        defaultTabId="paket"
        variant="underline"
        onTabChange={setActiveTab}
        tabs={[
          {
            id: "paket",
            label: `Paket Snack Box (${snackBoxes.length})`,
            content: (
              <SuperadminDataTable
                rows={snackBoxes}
                getRowId={(b) => b.id}
                columns={boxColumns}
                caption="Daftar paket snack box AK Bakery"
                searchPlaceholder="Cari nama paket atau isi kue…"
                searchFilter={(b, q) =>
                  b.name.toLowerCase().includes(q) ||
                  b.contents.join(" ").toLowerCase().includes(q)
                }
                rowHighlight={(b) => (!b.isPublished ? "muted" : "default")}
              />
            ),
          },
          {
            id: "isian",
            label: `Isian Custom (${snackItems.length})`,
            content: (
              <SuperadminDataTable
                rows={snackItems}
                getRowId={(i) => i.id}
                columns={itemColumns}
                caption="Daftar isian custom snack box AK Bakery"
                searchPlaceholder="Cari nama isian custom…"
                searchFilter={(i, q) => i.name.toLowerCase().includes(q)}
                rowHighlight={(i) => (!i.isPublished ? "muted" : "default")}
              />
            ),
          },
        ]}
      />

      {/* Modal Paket */}
      <FormModalDialog
        open={boxModalOpen}
        title={editingBox ? "Ubah Paket Snack Box" : "Tambah Paket"}
        onClose={() => setBoxModalOpen(false)}
      >
        <form onSubmit={handleBoxSubmit} noValidate className="space-y-4">
          <ImageUploadField
            label="Foto paket snack box"
            value={boxForm.imageUrl}
            onChange={(url) => setBoxForm((f) => ({ ...f, imageUrl: url }))}
            helperText="Foto tampilan isi box untuk katalog Landing Page (maks. 5 MB, otomatis dikonversi ke WebP)."
          />

          <div>
            <label className="block type-secondary font-bold text-ink">
              Nama paket <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={boxForm.name}
              onChange={(e) => {
                setBoxForm((f) => ({ ...f, name: e.target.value }));
                setBoxErrors((err) => ({ ...err, name: "" }));
              }}
              placeholder="Contoh: Paket 5 — Syukuran Keluarga"
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                boxErrors.name ? "border-danger" : "border-ink/50",
              )}
            />
            {boxErrors.name && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {boxErrors.name}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className="block type-secondary font-bold text-ink">
                Harga per box (Rp) <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={boxForm.pricePerPiece}
                onChange={(e) => {
                  setBoxForm((f) => ({
                    ...f,
                    pricePerPiece: formatThousandsId(e.target.value),
                  }));
                  setBoxErrors((err) => ({ ...err, pricePerPiece: "" }));
                }}
                placeholder="22.000"
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                  boxErrors.pricePerPiece ? "border-danger" : "border-ink/50",
                )}
              />
              {boxErrors.pricePerPiece && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {boxErrors.pricePerPiece}
                </p>
              )}
            </div>

            <div>
              <label className="block type-secondary font-bold text-ink">
                Biaya kemasan (Rp) <span className="text-danger">*</span>
              </label>
              <input
                type="text"
                inputMode="numeric"
                value={boxForm.packagingCost}
                onChange={(e) => {
                  setBoxForm((f) => ({
                    ...f,
                    packagingCost: formatThousandsId(e.target.value),
                  }));
                  setBoxErrors((err) => ({ ...err, packagingCost: "" }));
                }}
                placeholder="2.500"
                className={cn(
                  "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                  boxErrors.packagingCost ? "border-danger" : "border-ink/50",
                )}
              />
              {boxErrors.packagingCost && (
                <p role="alert" className="mt-1 type-meta text-danger">
                  {boxErrors.packagingCost}
                </p>
              )}
            </div>
          </div>

          <div>
            <label className="block type-secondary font-bold text-ink">
              Daftar isi paket (pisahkan dengan koma){" "}
              <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={boxForm.contentsText}
              onChange={(e) => {
                setBoxForm((f) => ({ ...f, contentsText: e.target.value }));
                setBoxErrors((err) => ({ ...err, contentsText: "" }));
              }}
              placeholder="Bolu slice, Roti manis, Lemper, Risol"
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                boxErrors.contentsText ? "border-danger" : "border-ink/50",
              )}
            />
            {boxErrors.contentsText && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {boxErrors.contentsText}
              </p>
            )}
          </div>

          <div>
            <label className="block type-secondary font-bold text-ink">
              Deskripsi singkat <span className="text-danger">*</span>
            </label>
            <textarea
              rows={2}
              value={boxForm.description}
              onChange={(e) => {
                setBoxForm((f) => ({ ...f, description: e.target.value }));
                setBoxErrors((err) => ({ ...err, description: "" }));
              }}
              className={cn(
                "mt-1 w-full rounded-control border bg-surface-card p-3 type-body text-ink",
                boxErrors.description ? "border-danger" : "border-ink/50",
              )}
            />
            {boxErrors.description && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {boxErrors.description}
              </p>
            )}
          </div>

          <label className="inline-flex items-center gap-2 type-secondary text-ink">
            <input
              type="checkbox"
              checked={boxForm.isPublished}
              onChange={(e) =>
                setBoxForm((f) => ({ ...f, isPublished: e.target.checked }))
              }
              className="size-4 accent-primary"
            />
            Tampilkan paket ini di Landing Page
          </label>

          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setBoxModalOpen(false)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              {editingBox ? "Simpan Perubahan" : "Tambah Paket"}
            </button>
          </div>
        </form>
      </FormModalDialog>

      {/* Modal Isian Custom */}
      <FormModalDialog
        open={itemModalOpen}
        title={editingItem ? "Ubah Isian Custom" : "Tambah Isian"}
        onClose={() => setItemModalOpen(false)}
      >
        <form onSubmit={handleItemSubmit} noValidate className="space-y-4">
          <ImageUploadField
            label="Foto isian custom"
            value={itemForm.imageUrl}
            onChange={(url) => setItemForm((f) => ({ ...f, imageUrl: url }))}
            helperText="Ditampilkan pada pilihan isian custom di Landing Page (maks. 5 MB, otomatis dikonversi ke WebP)."
          />

          <div>
            <label className="block type-secondary font-bold text-ink">
              Nama isian <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              value={itemForm.name}
              onChange={(e) => {
                setItemForm((f) => ({ ...f, name: e.target.value }));
                setItemErrors((err) => ({ ...err, name: "" }));
              }}
              placeholder="Contoh: Pie buah mini"
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body text-ink",
                itemErrors.name ? "border-danger" : "border-ink/50",
              )}
            />
            {itemErrors.name && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {itemErrors.name}
              </p>
            )}
          </div>

          <div>
            <label className="block type-secondary font-bold text-ink">
              Estimasi biaya / pcs (Rp) <span className="text-danger">*</span>
            </label>
            <input
              type="text"
              inputMode="numeric"
              value={itemForm.unitCost}
              onChange={(e) => {
                setItemForm((f) => ({
                  ...f,
                  unitCost: formatThousandsId(e.target.value),
                }));
                setItemErrors((err) => ({ ...err, unitCost: "" }));
              }}
              placeholder="4.500"
              className={cn(
                "hit-target mt-1 w-full rounded-control border bg-surface-card px-3 type-body tabular-nums text-ink",
                itemErrors.unitCost ? "border-danger" : "border-ink/50",
              )}
            />
            {itemErrors.unitCost && (
              <p role="alert" className="mt-1 type-meta text-danger">
                {itemErrors.unitCost}
              </p>
            )}
          </div>

          <div className="space-y-2.5 rounded-control border border-ink/12 bg-surface-subtle p-3">
            <label className="inline-flex items-center gap-2 type-secondary text-ink">
              <input
                type="checkbox"
                checked={itemForm.isPublished}
                onChange={(e) =>
                  setItemForm((f) => ({ ...f, isPublished: e.target.checked }))
                }
                className="size-4 accent-primary"
              />
              Tampilkan pilihan ini di Landing Page
            </label>

            {editingItem && (
              <div className="border-t border-ink/10 pt-2.5">
                <label className="inline-flex items-start gap-2 type-secondary text-ink">
                  <input
                    type="checkbox"
                    checked={itemForm.canSellIndividually}
                    onChange={(e) =>
                      setItemForm((f) => ({
                        ...f,
                        canSellIndividually: e.target.checked,
                      }))
                    }
                    className="mt-1 size-4 accent-primary"
                  />
                  <span>
                    <span className="font-bold">
                      Pindahkan ke Produk Katalog Satuan
                    </span>
                    <span className="mt-0.5 block type-meta text-muted">
                      Item akan dijual satuan di Katalog &amp; POS SPG (hanya
                      tampil di Isian Snack Box bila terpasang pada paket aktif).
                    </span>
                  </span>
                </label>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2.5 border-t border-ink/12 pt-4">
            <button
              type="button"
              onClick={() => setItemModalOpen(false)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Batal
            </button>
            <button
              type="submit"
              className="hit-target rounded-control bg-primary px-4 type-secondary font-bold text-cream hover:bg-primary-hover"
            >
              {editingItem ? "Simpan Perubahan" : "Tambah Isian"}
            </button>
          </div>
        </form>
      </FormModalDialog>

      <EntityGalleryModal
        open={Boolean(galleryTarget)}
        entity="snackboxes"
        entityId={galleryTarget?.id ?? null}
        entityName={galleryTarget?.name ?? ""}
        onClose={() => setGalleryTarget(null)}
        onFeedback={setFeedback}
      />

      {/* Modal Riwayat Versi Resep & Kemasan Snack Box */}
      <FormModalDialog
        open={Boolean(versionTarget)}
        title="Riwayat Versi Paket Snack Box"
        subtitle={
          versionTarget
            ? `${versionTarget.name} · Biaya kemasan saat ini ${formatRupiah(versionTarget.packagingCost)}`
            : undefined
        }
        maxWidthClass="w-[min(42rem,calc(100vw-2rem))]"
        onClose={() => setVersionTarget(null)}
      >
        <div className="space-y-3">
          {versionsLoading ? (
            <div className="space-y-2">
              <div className="h-16 animate-pulse rounded-control bg-surface-subtle" />
              <div className="h-16 animate-pulse rounded-control bg-surface-subtle" />
            </div>
          ) : versions.length === 0 ? (
            <p className="rounded-control bg-surface-subtle p-4 text-center type-secondary text-muted">
              Belum ada catatan versi paket untuk Snack Box ini.
            </p>
          ) : (
            <div className="max-h-96 space-y-2.5 overflow-y-auto pr-1">
              {versions.map((v, idx) => (
                <div
                  key={v.id}
                  className={cn(
                    "rounded-control border p-3.5",
                    idx === 0
                      ? "border-primary/30 bg-surface-warm/60"
                      : "border-ink/12 bg-surface-subtle",
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="type-meta font-bold text-primary">
                      {idx === 0
                        ? "Versi Aktif Saat Ini"
                        : `Versi #${versions.length - idx}`}
                    </span>
                    <span className="type-meta tabular-nums text-muted">
                      Berlaku {formatWibDateTimeShort(v.effectiveAt)}
                      {v.changedByUsername ? ` · @${v.changedByUsername}` : ""}
                    </span>
                  </div>
                  <p className="mt-1.5 type-secondary tabular-nums text-ink">
                    Biaya kemasan:{" "}
                    <strong>{formatRupiah(v.packagingCost)}</strong> / box
                  </p>
                  {v.items.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {v.items.map((it, itemIdx) => (
                        <span
                          key={`${v.id}-${itemIdx}`}
                          className="rounded-full border border-ink/15 bg-surface-card px-2.5 py-0.5 type-meta text-ink"
                        >
                          {it.productName}
                          {it.quantity > 1 ? ` ×${it.quantity}` : ""}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="flex justify-end border-t border-ink/12 pt-3">
            <button
              type="button"
              onClick={() => setVersionTarget(null)}
              className="hit-target rounded-control border border-ink/50 bg-surface-card px-4 type-secondary font-bold text-ink hover:bg-surface-subtle"
            >
              Tutup
            </button>
          </div>
        </div>
      </FormModalDialog>

      <ConfirmActionDialog
        config={confirmConfig}
        onClose={() => setConfirmConfig(null)}
      />
    </div>
  );
}
