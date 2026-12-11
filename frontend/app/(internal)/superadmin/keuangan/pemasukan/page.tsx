import type { Metadata } from "next";
import { SuperadminIncomeView } from "@/features/superadmin/components/superadmin-income-view";

export const metadata: Metadata = {
  title: "Pemasukan & Penjualan",
};

export default function SuperadminIncomePage() {
  return <SuperadminIncomeView />;
}
