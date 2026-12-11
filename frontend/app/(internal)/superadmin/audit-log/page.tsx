import type { Metadata } from "next";
import { SuperadminAuditView } from "@/features/superadmin/components/superadmin-audit-view";

export const metadata: Metadata = {
  title: "Audit Log",
};

export default function SuperadminAuditPage() {
  return <SuperadminAuditView />;
}
