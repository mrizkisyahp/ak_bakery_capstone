import type { Metadata } from "next";
import { SuperadminEventsView } from "@/features/superadmin/components/superadmin-events-view";

export const metadata: Metadata = {
  title: "Kelola Event & SPG",
};

export default function SuperadminEventsPage() {
  return <SuperadminEventsView />;
}
