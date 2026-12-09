import type { Metadata } from "next";
import { AdminProductsView } from "@/features/admin/components/admin-products-view";

export const metadata: Metadata = {
  title: "Visibilitas Produk",
};

export default function AdminProductsPage() {
  return <AdminProductsView />;
}
