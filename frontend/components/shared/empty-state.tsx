import type { ReactNode } from "react";

interface EmptyStateProps {
  message: string;
  action?: ReactNode;
}

export function EmptyState({ message, action }: EmptyStateProps) {
  return (
    <div className="rounded-panel border border-ink/12 bg-surface-subtle p-6 text-center">
      <p className="type-secondary text-muted">{message}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
