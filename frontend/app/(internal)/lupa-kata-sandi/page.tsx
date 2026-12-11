import type { Metadata } from "next";
import { AuthShell } from "@/features/auth/components/auth-shell";
import { ForgotPasswordView } from "@/features/auth/components/forgot-password-view";

export const metadata: Metadata = {
  title: "Lupa Kata Sandi | AK Bakery",
  robots: { index: false, follow: false },
};

export default function ForgotPasswordPage() {
  return (
    <AuthShell backHref="/login" backLabel="Kembali ke halaman masuk">
      <ForgotPasswordView />
    </AuthShell>
  );
}
