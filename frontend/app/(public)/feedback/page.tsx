import type { Metadata } from "next";
import { PublicFeedbackForm } from "@/features/feedback/components/public-feedback-form";

export const metadata: Metadata = {
  title: "Beri Ulasan · AK Bakery",
  description:
    "Bagikan ulasan dan masukan Anda mengenai produk roti, kue, dan layanan snack box AK Bakery.",
  alternates: { canonical: "/feedback" },
};

export default function PublicFeedbackPage() {
  return <PublicFeedbackForm />;
}
