import type { Metadata } from "next";
import { AdminSnackBoxView } from "@/features/admin/components/admin-snackbox-view";

export const metadata: Metadata = {
  title: "Visibilitas Paket Snack Box",
};

export default function AdminSnackBoxPage() {
  return <AdminSnackBoxView />;
}
