import type { Metadata } from "next";
import { SpgPosView } from "@/features/spg/components/spg-pos-view";

export const metadata: Metadata = {
  title: "Catat Transaksi | AK Bakery SPG",
};

export default function SpgPosPage() {
  return <SpgPosView />;
}
