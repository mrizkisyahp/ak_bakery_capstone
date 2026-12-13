import type { Metadata } from "next";
import { Suspense } from "react";
import { FeedbackFormSkeleton } from "@/components/ui/skeleton";
import { PublicFeedbackForm } from "@/features/feedback/components/public-feedback-form";

export const metadata: Metadata = {
  title: "Ulasan Event · AK Bakery",
  description:
    "Bagikan pengalaman dan ulasan Anda setelah berkunjung ke booth event AK Bakery.",
  robots: { index: false, follow: false },
};

interface FeedbackPageProps {
  params: Promise<{ code: string }>;
}

async function FeedbackFormFromParams({ params }: FeedbackPageProps) {
  const { code } = await params;
  return <PublicFeedbackForm code={code} />;
}

export default function EventFeedbackPage({ params }: FeedbackPageProps) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-xl px-4 py-10 md:py-16">
          <FeedbackFormSkeleton />
        </div>
      }
    >
      <FeedbackFormFromParams params={params} />
    </Suspense>
  );
}
