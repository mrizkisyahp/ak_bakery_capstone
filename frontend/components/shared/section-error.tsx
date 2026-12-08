export function SectionError({ message }: { message: string }) {
  return (
    <p
      role="status"
      className="rounded-panel border border-danger/30 bg-surface-subtle p-4 text-ink"
    >
      {message}
    </p>
  );
}
