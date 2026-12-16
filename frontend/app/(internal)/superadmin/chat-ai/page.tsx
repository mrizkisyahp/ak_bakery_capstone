import type { Metadata } from "next";
import { SuperadminChatHistoryView } from "@/features/superadmin/components/superadmin-chat-history-view";

export const metadata: Metadata = {
  title: "Monitoring Riwayat Chat AI",
};

export default function SuperadminChatHistoryPage() {
  return <SuperadminChatHistoryView />;
}
