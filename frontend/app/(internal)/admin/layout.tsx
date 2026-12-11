import type { Metadata } from "next";
import { cacheLife } from "next/cache";
import type { ReactNode } from "react";
import { InternalAuthGuard } from "@/features/auth/components/internal-auth-guard";
import { AdminShell } from "@/features/admin/components/admin-shell";
import { AdminStoreProvider } from "@/features/admin/context/admin-store";
import {
  buildAdminMockData,
  type AdminInitialMockData,
} from "@/features/admin/data/mock";

export const metadata: Metadata = {
  title: {
    default: "Panel Admin",
    template: "%s | AK Bakery Admin",
  },
  robots: { index: false, follow: false },
};

async function getCachedAdminSeed(): Promise<AdminInitialMockData> {
  "use cache";
  cacheLife("minutes");
  return buildAdminMockData(new Date());
}

export default async function AdminLayout({
  children,
}: {
  children: ReactNode;
}) {
  const initialData = await getCachedAdminSeed();

  return (
    <InternalAuthGuard allowedRole="ADMIN">
      <AdminStoreProvider initialData={initialData}>
        <AdminShell>{children}</AdminShell>
      </AdminStoreProvider>
    </InternalAuthGuard>
  );
}
