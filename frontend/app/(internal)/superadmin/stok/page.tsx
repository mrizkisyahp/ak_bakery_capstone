import type { Metadata } from "next";
import { SuperadminStockView } from "@/features/superadmin/components/superadmin-stock-view";

export const metadata: Metadata = {
  title: "Stok & Konfirmasi SPG",
};

export default function SuperadminStockPage() {
  return <SuperadminStockView />;
}
