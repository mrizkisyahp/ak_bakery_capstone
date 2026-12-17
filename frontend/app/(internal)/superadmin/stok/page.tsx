import type { Metadata } from "next";
import { Suspense } from "react";
import { SuperadminStockView } from "@/features/superadmin/components/superadmin-stock-view";

export const metadata: Metadata = {
  title: "Stok Harian & Konfirmasi SPG",
};

export default function SuperadminStockPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-8 w-64 animate-pulse rounded-control bg-surface-subtle" />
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
      <SuperadminStockView />
    </Suspense>
  );
}
