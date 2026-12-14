import Image from "next/image";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

interface EmptyStateProps {
  title?: string;
  message: string;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function EmptyState({
  title,
  message,
  icon,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center rounded-panel border border-ink/12 bg-surface-subtle px-6 py-8 text-center",
        className,
      )}
    >
      {icon ? (
        <div className="mb-2.5 text-muted">{icon}</div>
      ) : (
        <Image
          src="/images/mascots/toast.webp"
          alt=""
          aria-hidden="true"
          width={64}
          height={64}
          className="mb-2 size-14 object-contain opacity-90"
        />
      )}
      {title && <p className="type-label text-ink">{title}</p>}
      <p className={cn("type-secondary text-muted", title && "mt-1")}>
        {message}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
