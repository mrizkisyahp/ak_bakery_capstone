import { cacheLife } from "next/cache";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { InternalAuthGuard } from "@/features/auth/components/internal-auth-guard";
import { SpgShell } from "@/features/spg/components/spg-shell";
import { SpgStoreProvider } from "@/features/spg/context/spg-store";
import {
  buildSpgMockData,
  type SpgInitialMockData,
} from "@/features/spg/data/mock";

export const metadata: Metadata = {
  title: { default: "Panel SPG", template: "%s | AK Bakery SPG" },
  robots: { index: false, follow: false },
};

async function getCachedSpgSeed(): Promise<SpgInitialMockData> {
  "use cache";
  cacheLife("minutes");
  return buildSpgMockData(new Date());
}

export default async function SpgLayout({
  children,
}: {
  children: ReactNode;
}) {
  const initialData = await getCachedSpgSeed();

  return (
    <InternalAuthGuard allowedRole="SPG">
      <SpgStoreProvider initialData={initialData}>
        <SpgShell>{children}</SpgShell>
      </SpgStoreProvider>
    </InternalAuthGuard>
  );
}
