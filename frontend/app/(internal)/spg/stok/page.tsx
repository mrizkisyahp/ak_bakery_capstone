import type { Metadata } from "next";
import { SpgStockView } from "@/features/spg/components/spg-stock-view";

export const metadata: Metadata = {
  title: "Stok Booth | AK Bakery SPG",
};

export default function SpgStockPage() {
  return <SpgStockView />;
}
