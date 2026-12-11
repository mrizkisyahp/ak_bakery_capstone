import type { Metadata } from "next";
import { SuperadminSnackboxView } from "@/features/superadmin/components/superadmin-snackbox-view";

export const metadata: Metadata = {
  title: "Kelola Snack Box",
};

export default function SuperadminSnackboxPage() {
  return <SuperadminSnackboxView />;
}
