import type { Metadata } from "next";
import { SpgTransactionsView } from "@/features/spg/components/spg-transactions-view";

export const metadata: Metadata = {
  title: "Riwayat Transaksi",
};

export default function SpgTransactionsPage() {
  return <SpgTransactionsView />;
}
