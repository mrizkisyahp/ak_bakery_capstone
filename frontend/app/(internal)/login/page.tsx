import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { LoginView } from "@/features/auth/components/login-view";

export const metadata: Metadata = {
  title: "Masuk Portal Internal | AK Bakery",
  robots: { index: false, follow: false },
};

export default function LoginPage() {
  return (
    <AuthShell>
      <Suspense
        fallback={
          <div className="space-y-4" aria-busy="true">
            <div className="h-7 w-48 rounded-control bg-surface-subtle" />
            <div className="h-11 w-full rounded-control bg-surface-subtle" />
            <div className="h-11 w-full rounded-control bg-surface-subtle" />
            <div className="h-12 w-full rounded-control bg-surface-subtle" />
          </div>
        }
      >
        <LoginView />
      </Suspense>
    </AuthShell>
  );
}
