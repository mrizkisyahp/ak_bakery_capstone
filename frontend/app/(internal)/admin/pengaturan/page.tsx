import type { Metadata } from "next";
import { AdminSettingsView } from "@/features/admin/components/admin-settings-view";

export const metadata: Metadata = {
  title: "Pengaturan Akun",
};

export default function AdminSettingsPage() {
  return <AdminSettingsView />;
}
