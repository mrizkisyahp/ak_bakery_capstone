import type { Metadata } from "next";
import { AdminTestimonialsView } from "@/features/admin/components/admin-testimonials-view";

export const metadata: Metadata = {
  title: "Visibilitas Testimoni",
};

export default function AdminTestimonialsPage() {
  return <AdminTestimonialsView />;
}
