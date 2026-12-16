import type { Metadata } from "next";
import { Suspense } from "react";
import { SuperadminReferencesView } from "@/features/superadmin/components/superadmin-references-view";

export const metadata: Metadata = {
  title: "Master Referensi",
};

export default function SuperadminReferencesPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-8 w-56 animate-pulse rounded-control bg-surface-subtle" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="h-24 animate-pulse rounded-panel bg-surface-subtle" />
            <div className="h-24 animate-pulse rounded-panel bg-surface-subtle" />
            <div className="h-24 animate-pulse rounded-panel bg-surface-subtle" />
            <div className="h-24 animate-pulse rounded-panel bg-surface-subtle" />
          </div>
          <div className="h-72 animate-pulse rounded-panel bg-surface-subtle" />
        </div>
      }
    >
      <SuperadminReferencesView />
    </Suspense>
  );
}
