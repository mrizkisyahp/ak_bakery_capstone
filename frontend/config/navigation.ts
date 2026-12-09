import {
  CalendarDays,
  ClipboardCheck,
  FileClock,
  HelpCircle,
  History,
  LayoutDashboard,
  MessageSquareQuote,
  Package,
  PackageCheck,
  Receipt,
  Settings,
  ShoppingCart,
  Truck,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export type Role = "superadmin" | "admin" | "spg";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  group?: string;
}

/**
 * Matriks navigasi internal sesuai SOT §4.2 dan SRS Lampiran A.
 */
export const NAV_ROLE: Record<Role, NavItem[]> = {
  superadmin: [
    { label: "Dashboard", href: "/superadmin", icon: LayoutDashboard, group: "Utama" },
    { label: "Produk", href: "/superadmin/produk", icon: Package, group: "Landing Page" },
    { label: "Paket Snack Box", href: "/superadmin/snackbox", icon: PackageCheck, group: "Landing Page" },
    { label: "Event Publik", href: "/superadmin/event-publik", icon: CalendarDays, group: "Landing Page" },
    { label: "Testimoni", href: "/superadmin/testimoni", icon: MessageSquareQuote, group: "Landing Page" },
    { label: "FAQ Chatbot", href: "/superadmin/faq", icon: HelpCircle, group: "Landing Page" },
    { label: "Pemasukan", href: "/superadmin/keuangan/pemasukan", icon: Wallet, group: "Keuangan" },
    { label: "Pengeluaran", href: "/superadmin/keuangan/pengeluaran", icon: Receipt, group: "Keuangan" },
    { label: "Event & SPG", href: "/superadmin/event", icon: CalendarDays, group: "Event & Stok" },
    { label: "Pengiriman Stok", href: "/superadmin/stok/pengiriman", icon: Truck, group: "Event & Stok" },
    { label: "Konfirmasi Stok", href: "/superadmin/stok/konfirmasi", icon: ClipboardCheck, group: "Event & Stok" },
    { label: "Pengguna", href: "/superadmin/pengguna", icon: Users, group: "Sistem" },
    { label: "Audit Log", href: "/superadmin/audit-log", icon: FileClock, group: "Sistem" },
    { label: "Pengaturan Akun", href: "/superadmin/pengaturan", icon: Settings, group: "Sistem" },
  ],
  admin: [
    { label: "Produk", href: "/admin/produk", icon: Package, group: "Visibilitas Konten" },
    { label: "Paket Snack Box", href: "/admin/snackbox", icon: PackageCheck, group: "Visibilitas Konten" },
    { label: "Event", href: "/admin/event", icon: CalendarDays, group: "Visibilitas Konten" },
    { label: "Testimoni", href: "/admin/testimoni", icon: MessageSquareQuote, group: "Visibilitas Konten" },
    { label: "Pengaturan Akun", href: "/admin/pengaturan", icon: Settings, group: "Sistem" },
  ],
  spg: [
    { label: "Dashboard", href: "/spg", icon: LayoutDashboard, group: "Operasional" },
    { label: "Transaksi", href: "/spg/transaksi", icon: History, group: "Operasional" },
    { label: "Catat Transaksi", href: "/spg/penjualan", icon: ShoppingCart, group: "Operasional" },
    { label: "Stok", href: "/spg/stok", icon: Package, group: "Operasional" },
    { label: "Jadwal Event", href: "/spg/jadwal", icon: CalendarDays, group: "Operasional" },
    { label: "Notifikasi Stok", href: "/spg/notifikasi", icon: ClipboardCheck, group: "Operasional" },
  ],
};
