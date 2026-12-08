import type { Metadata } from "next";
import { SpgDashboardView } from "@/features/spg/components/spg-dashboard-view";

export const metadata: Metadata = {
  title: "Dashboard",
};

export default function SpgDashboardPage() {
  return <SpgDashboardView />;
}
