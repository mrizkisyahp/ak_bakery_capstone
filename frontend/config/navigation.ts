import {
  CalendarDays,
  ClipboardCheck,
  FileClock,
  HelpCircle,
  History,
  Images,
  LayoutDashboard,
  MessageSquareQuote,
  MessageSquareText,
  Package,
  PackageCheck,
  Receipt,
  Settings,
  ShoppingCart,
  SlidersHorizontal,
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
    { label: "Pemasukan", href: "/superadmin/keuangan/pemasukan", icon: Wallet, group: "Keuangan" },
    { label: "Pengeluaran", href: "/superadmin/keuangan/pengeluaran", icon: Receipt, group: "Keuangan" },
    { label: "Event & SPG", href: "/superadmin/event", icon: CalendarDays, group: "Event & SPG" },
    { label: "Stok & Konfirmasi", href: "/superadmin/stok", icon: Truck, group: "Event & SPG" },
    { label: "Poster Hero", href: "/superadmin/hero", icon: Images, group: "CMS Landing Page" },
    { label: "Produk", href: "/superadmin/produk", icon: Package, group: "CMS Landing Page" },
    { label: "Snack Box", href: "/superadmin/snackbox", icon: PackageCheck, group: "CMS Landing Page" },
    { label: "Testimoni & QR", href: "/superadmin/testimoni", icon: MessageSquareQuote, group: "CMS Landing Page" },
    { label: "FAQ Chatbot", href: "/superadmin/faq", icon: HelpCircle, group: "CMS Landing Page" },
    { label: "Riwayat Chat AI", href: "/superadmin/chat-ai", icon: MessageSquareText, group: "CMS Landing Page" },
    { label: "Master Referensi", href: "/superadmin/referensi", icon: SlidersHorizontal, group: "Sistem" },
    { label: "Pengguna", href: "/superadmin/pengguna", icon: Users, group: "Sistem" },
    { label: "Audit Log", href: "/superadmin/audit-log", icon: FileClock, group: "Sistem" },
    { label: "Pengaturan Sistem", href: "/superadmin/pengaturan", icon: Settings, group: "Sistem" },
  ],
  admin: [
    { label: "Poster Hero", href: "/admin/hero", icon: Images, group: "Visibilitas Konten" },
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
