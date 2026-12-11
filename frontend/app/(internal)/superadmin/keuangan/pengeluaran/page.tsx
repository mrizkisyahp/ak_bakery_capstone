import type { Metadata } from "next";
import { SuperadminExpenseView } from "@/features/superadmin/components/superadmin-expense-view";

export const metadata: Metadata = {
  title: "Pengeluaran Operasional",
};

export default function SuperadminExpensePage() {
  return <SuperadminExpenseView />;
}
