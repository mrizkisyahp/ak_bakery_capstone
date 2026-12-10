import type { Metadata } from "next";
import { SuperadminFaqView } from "@/features/superadmin/components/superadmin-faq-view";

export const metadata: Metadata = {
  title: "Kelola FAQ Chatbot",
};

export default function SuperadminFaqPage() {
  return <SuperadminFaqView />;
}
