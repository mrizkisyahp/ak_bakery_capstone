import { CheckCircle2, Circle } from "lucide-react";
import { cn } from "@/lib/cn";

interface PasswordChecklistProps {
  password: string;
  confirmPassword: string;
}

/**
 * Umpan balik ringkas real-time untuk syarat kata sandi baru (minimal 8 karakter & konfirmasi cocok).
 * Membantu pengguna mencegah kesalahan ketik sebelum menekan tombol simpan (Nielsen #5: Error Prevention).
 */
export function PasswordChecklist({
  password,
  confirmPassword,
}: PasswordChecklistProps) {
  const hasMinLength = password.length >= 8;
  const isMatching = confirmPassword.length > 0 && password === confirmPassword;

  return (
    <ul
      aria-label="Ketentuan kata sandi baru"
      className="flex flex-wrap gap-x-4 gap-y-1.5 rounded-control border border-ink/12 bg-surface-subtle/75 px-3 py-2"
    >
      <li
        className={cn(
          "inline-flex items-center gap-1.5 type-meta font-bold transition-colors duration-150",
          hasMinLength ? "text-success" : "text-muted",
        )}
      >
        {hasMinLength ? (
          <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
        ) : (
          <Circle aria-hidden="true" className="size-3.5 shrink-0 opacity-60" />
        )}
        <span>Minimal 8 karakter</span>
      </li>
      <li
        className={cn(
          "inline-flex items-center gap-1.5 type-meta font-bold transition-colors duration-150",
          isMatching ? "text-success" : "text-muted",
        )}
      >
        {isMatching ? (
          <CheckCircle2 aria-hidden="true" className="size-3.5 shrink-0" />
        ) : (
          <Circle aria-hidden="true" className="size-3.5 shrink-0 opacity-60" />
        )}
        <span>Konfirmasi cocok</span>
      </li>
    </ul>
  );
}
