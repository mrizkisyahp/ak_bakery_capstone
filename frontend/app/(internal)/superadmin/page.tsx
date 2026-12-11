import type { Metadata } from "next";
import { SuperadminDashboardView } from "@/features/superadmin/components/superadmin-dashboard-view";

export const metadata: Metadata = {
  title: "Dashboard",
};

export default function SuperadminDashboardPage() {
  return <SuperadminDashboardView />;
}
