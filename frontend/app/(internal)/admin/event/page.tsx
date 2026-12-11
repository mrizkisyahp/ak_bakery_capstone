import type { Metadata } from "next";
import { AdminEventsView } from "@/features/admin/components/admin-events-view";

export const metadata: Metadata = {
  title: "Visibilitas Event",
};

export default function AdminEventsPage() {
  return <AdminEventsView />;
}
