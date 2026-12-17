import { cacheLife } from "next/cache";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { InternalAuthGuard } from "@/features/auth/components/internal-auth-guard";
import { SpgShell } from "@/features/spg/components/spg-shell";
import { SpgStoreProvider } from "@/features/spg/context/spg-store";
import {
  buildSpgMockData,
  getJakartaDateKey,
  type SpgInitialMockData,
} from "@/features/spg/data/mock";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: { default: "Panel SPG", template: "%s | AK Bakery SPG" },
  robots: { index: false, follow: false },
};

async function getCachedSpgSeed(): Promise<SpgInitialMockData> {
  "use cache";
  cacheLife("minutes");
  const now = new Date();
  if (env.dataSource === "api") {
    return {
      todayKey: getJakartaDateKey(now),
      profile: {
        id: "",
        fullName: "",
        username: "",
        email: "",
        phoneNumber: "",
        address: "",
        role: "SPG",
      },
      assignments: [],
      dailyStocks: [],
      stockHistory: [],
      deliveries: [],
      sales: [],
    };
  }
  return buildSpgMockData(now);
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
