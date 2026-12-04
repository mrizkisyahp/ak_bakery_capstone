export function SectionError({ message }: { message: string }) {
    return (
        <p role="status" className="rounded-panel border border-ink/10 bg-mist p-4">
            {message}
        </p>
    );
}