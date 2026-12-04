import { LayoutDashboard, Package, Wallet, ShoppingCart, type LucideIcon } from "lucide-react";

export type Role = "superadmin" | "admin" | "spg";

interface NavItem {
    label: string;
    href: string;
    icon: LucideIcon;
}

export const NAV_ROLE: Record<Role, NavItem[]> = {
    superadmin: [
        { label: "Dashboard", href:"/superadmin", icon: LayoutDashboard },
        { label: "Produk", href:"/superadmin/produk", icon: Package },
        { label: "Keuangan", href:"/superadmin/keuangan", icon: Wallet },
    ],
    admin: [{ label: "Visibilitas konten", href: "/admin", icon: Package }],
    spg: [{ label: "Input Penjualan", href:"/spg/penjualan", icon: ShoppingCart }],
};

