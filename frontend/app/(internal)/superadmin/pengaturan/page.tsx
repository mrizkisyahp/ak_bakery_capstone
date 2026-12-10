import type { Metadata } from "next";
import { SuperadminSettingsView } from "@/features/superadmin/components/superadmin-settings-view";

export const metadata: Metadata = {
  title: "Pengaturan Akun",
};

export default function SuperadminSettingsPage() {
  return <SuperadminSettingsView />;
}
