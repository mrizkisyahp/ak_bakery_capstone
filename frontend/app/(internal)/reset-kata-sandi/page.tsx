import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { ResetPasswordView } from "@/features/auth/components/reset-password-view";

export const metadata: Metadata = {
  title: "Atur Ulang Kata Sandi | AK Bakery",
  robots: { index: false, follow: false },
};

export default function ResetPasswordPage() {
  return (
    <AuthShell backHref="/login" backLabel="Kembali ke halaman masuk">
      <Suspense
        fallback={
          <div className="space-y-4" aria-busy="true">
            <div className="h-7 w-56 rounded-control bg-surface-subtle" />
            <div className="h-11 w-full rounded-control bg-surface-subtle" />
            <div className="h-11 w-full rounded-control bg-surface-subtle" />
            <div className="h-12 w-full rounded-control bg-surface-subtle" />
          </div>
        }
      >
        <ResetPasswordView />
      </Suspense>
    </AuthShell>
  );
}
