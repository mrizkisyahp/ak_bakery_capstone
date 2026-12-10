import type { Metadata } from "next";
import { SuperadminTestimonialsView } from "@/features/superadmin/components/superadmin-testimonials-view";

export const metadata: Metadata = {
  title: "Kelola Testimoni",
};

export default function SuperadminTestimonialsPage() {
  return <SuperadminTestimonialsView />;
}
