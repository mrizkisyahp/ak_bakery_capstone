import type { Metadata } from "next";
import { SpgNotificationsView } from "@/features/spg/components/spg-notifications-view";

export const metadata: Metadata = {
  title: "Konfirmasi Stok | AK Bakery SPG",
};

export default function SpgNotificationsPage() {
  return <SpgNotificationsView />;
}
