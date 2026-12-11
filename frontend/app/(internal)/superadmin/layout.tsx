import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import type { ReactNode } from "react";
import { InternalAuthGuard } from "@/features/auth/components/internal-auth-guard";
import { SuperadminShell } from "@/features/superadmin/components/superadmin-shell";
import { SuperadminStoreProvider } from "@/features/superadmin/context/superadmin-store";
import { buildSuperadminMockData } from "@/features/superadmin/data/mock";

export const metadata: Metadata = {
  title: {
    default: "Panel Owner (Superadmin)",
    template: "%s · Panel Owner · AK Bakery",
  },
  robots: { index: false, follow: false },
};

async function getCachedSuperadminSeed() {
  "use cache";
  cacheLife("minutes");
  return buildSuperadminMockData(new Date());
}

export default async function SuperadminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const initialData = await getCachedSuperadminSeed();

  return (
    <InternalAuthGuard allowedRole="SUPERADMIN">
      <SuperadminStoreProvider initialData={initialData}>
        <SuperadminShell>{children}</SuperadminShell>
      </SuperadminStoreProvider>
    </InternalAuthGuard>
  );
}
