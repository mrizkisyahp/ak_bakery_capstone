import type { Metadata } from "next";
import { SuperadminUsersView } from "@/features/superadmin/components/superadmin-users-view";

export const metadata: Metadata = {
  title: "Kelola Pengguna",
};

export default function SuperadminUsersPage() {
  return <SuperadminUsersView />;
}
