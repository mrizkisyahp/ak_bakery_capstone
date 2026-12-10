import type { Metadata } from "next";
import { SuperadminProductsView } from "@/features/superadmin/components/superadmin-products-view";

export const metadata: Metadata = {
  title: "Kelola Produk",
};

export default function SuperadminProductsPage() {
  return <SuperadminProductsView />;
}
