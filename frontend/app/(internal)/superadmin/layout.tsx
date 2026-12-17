import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import type { ReactNode } from "react";
import { InternalAuthGuard } from "@/features/auth/components/internal-auth-guard";
import { SuperadminShell } from "@/features/superadmin/components/superadmin-shell";
import { SuperadminStoreProvider } from "@/features/superadmin/context/superadmin-store";
import {
  buildSuperadminMockData,
  type SuperadminInitialMockData,
} from "@/features/superadmin/data/mock";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: {
    default: "Panel Owner (Superadmin)",
    template: "%s · Panel Owner · AK Bakery",
  },
  robots: { index: false, follow: false },
};

function getTodayWibKey(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

async function getCachedSuperadminSeed(): Promise<SuperadminInitialMockData> {
  "use cache";
  cacheLife("minutes");
  const now = new Date();
  if (env.dataSource === "api") {
    return {
      todayKey: getTodayWibKey(now),
      profile: {
        id: "",
        fullName: "",
        username: "",
        email: "",
        phoneNumber: "",
        address: "",
        role: "SUPERADMIN",
      },
      heroSlides: [],
      products: [],
      snackBoxes: [],
      snackItems: [],
      testimonials: [],
      feedbackLinks: [],
      faqs: [],
      incomes: [],
      expenses: [],
      events: [],
      consignmentBranches: [],
      stockDeliveries: [],
      users: [],
      auditLogs: [],
    };
  }
  return buildSuperadminMockData(now);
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
