import type { ReactNode } from "react";

const SAFE_URL_PROTOCOLS = new Set(["https:", "http:", "mailto:", "tel:"]);

function sanitizeSafeHref(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (SAFE_URL_PROTOCOLS.has(parsed.protocol)) {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Mengurai format inline Markdown dari output LLM/RAG (`**teks**`, `*teks*`,
 * `` `kode` ``, `[label](https://...)`, dan URL `https://...`) menjadi elemen React
 * tanpa `dangerouslySetInnerHTML` sehingga 100% aman dari XSS.
 */
function renderInlineMarkdown(text: string, keyPrefix: string): ReactNode[] {
  const tokenRegex =
    /(\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|__([^_]+)__|`([^`]+)`|(?<!\*)\*([^*\n]+)\*(?!\*)|(https?:\/\/[^\s<>()]+))/g;

  const nodes: ReactNode[] = [];
  let lastIndex = 0;
  let matchIndex = 0;

  for (const match of text.matchAll(tokenRegex)) {
    const start = match.index ?? 0;
    if (start > lastIndex) {
      nodes.push(text.slice(lastIndex, start));
    }

    const full = match[0];
    const linkLabel = match[2];
    const linkHref = match[3];
    const boldAsterisk = match[4];
    const boldUnderscore = match[5];
    const inlineCode = match[6];
    const italicAsterisk = match[7];
    const bareUrl = match[8];
    const nodeKey = `${keyPrefix}-${matchIndex++}`;

    if (linkLabel && linkHref) {
      const safeHref = sanitizeSafeHref(linkHref);
      if (safeHref) {
        nodes.push(
          <a
            key={nodeKey}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold text-secondary underline underline-offset-2 transition-colors duration-150 hover:text-primary"
          >
            {linkLabel}
            <span className="sr-only"> (buka di tab baru)</span>
          </a>,
        );
      } else {
        nodes.push(linkLabel);
      }
    } else if (boldAsterisk || boldUnderscore) {
      nodes.push(
        <strong key={nodeKey} className="font-bold text-ink">
          {boldAsterisk ?? boldUnderscore}
        </strong>,
      );
    } else if (inlineCode) {
      nodes.push(
        <code
          key={nodeKey}
          className="rounded bg-surface-subtle px-1 py-0.5 font-mono text-[0.85em] font-semibold text-ink"
        >
          {inlineCode}
        </code>,
      );
    } else if (italicAsterisk) {
      nodes.push(
        <em key={nodeKey} className="italic">
          {italicAsterisk}
        </em>,
      );
    } else if (bareUrl) {
      const cleaned = bareUrl.replace(/[.,!?;:]+$/, "");
      const trailingPunct = bareUrl.slice(cleaned.length);
      const safeHref = sanitizeSafeHref(cleaned);
      if (safeHref) {
        nodes.push(
          <a
            key={nodeKey}
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="break-all font-bold text-secondary underline underline-offset-2 transition-colors duration-150 hover:text-primary"
          >
            {cleaned}
            <span className="sr-only"> (buka di tab baru)</span>
          </a>,
        );
        if (trailingPunct) nodes.push(trailingPunct);
      } else {
        nodes.push(full);
      }
    } else {
      nodes.push(full);
    }

    lastIndex = start + full.length;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }

  return nodes.length > 0 ? nodes : [text];
}

interface ChatMessageContentProps {
  text: string;
  role: "user" | "bot";
}

/**
 * Merender isi pesan chatbot.
 * - Pesan pengguna ditampilkan apa adanya agar teks ketikan tidak berubah.
 * - Jawaban asisten AI (RAG/LLM/FAQ) diurai dari Markdown (heading, daftar bullet/angka,
 *   tebal, miring, tautan aman) agar tidak pernah menampilkan tanda `**teks**` mentah.
 */
export function ChatMessageContent({ text, role }: ChatMessageContentProps) {
  if (role === "user") {
    return (
      <p className="whitespace-pre-line type-secondary leading-relaxed">
        {text}
      </p>
    );
  }

  // Bersihkan fence code block ``` agar tidak tampil mentah
  const normalized = text
    .replace(/\r\n/g, "\n")
    .replace(/```[a-zA-Z0-9_-]*\n?/g, "")
    .trim();

  const lines = normalized.split("\n");
  const blocks: ReactNode[] = [];
  let idx = 0;

  while (idx < lines.length) {
    const rawLine = lines[idx] ?? "";
    const trimmed = rawLine.trim();

    if (!trimmed) {
      idx += 1;
      continue;
    }

    // Garis pemisah Markdown (--- atau ***)
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push(<hr key={`hr-${idx}`} className="border-ink/12" />);
      idx += 1;
      continue;
    }

    // Heading (#, ##, ###)
    const headingMatch = /^#{1,6}\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      blocks.push(
        <p
          key={`h-${idx}`}
          className="type-secondary font-bold leading-snug text-ink"
        >
          {renderInlineMarkdown(headingMatch[1] ?? "", `h-${idx}`)}
        </p>,
      );
      idx += 1;
      continue;
    }

    // Daftar tidak berurut (-, *, •)
    if (/^[-*•]\s+/.test(trimmed)) {
      const listStart = idx;
      const items: string[] = [];
      while (idx < lines.length) {
        const current = (lines[idx] ?? "").trim();
        const itemMatch = /^[-*•]\s+(.+)$/.exec(current);
        if (!itemMatch) break;
        items.push(itemMatch[1] ?? "");
        idx += 1;
      }
      blocks.push(
        <ul
          key={`ul-${listStart}`}
          className="list-disc space-y-1 pl-4 type-secondary leading-relaxed"
        >
          {items.map((item, itemIdx) => (
            <li key={`ul-${listStart}-${itemIdx}`}>
              {renderInlineMarkdown(item, `ul-${listStart}-${itemIdx}`)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    // Daftar berurut (1. , 2. , dst.)
    if (/^\d+[.)]\s+/.test(trimmed)) {
      const listStart = idx;
      const items: string[] = [];
      while (idx < lines.length) {
        const current = (lines[idx] ?? "").trim();
        const itemMatch = /^\d+[.)]\s+(.+)$/.exec(current);
        if (!itemMatch) break;
        items.push(itemMatch[1] ?? "");
        idx += 1;
      }
      blocks.push(
        <ol
          key={`ol-${listStart}`}
          className="list-decimal space-y-1 pl-4 type-secondary leading-relaxed"
        >
          {items.map((item, itemIdx) => (
            <li key={`ol-${listStart}-${itemIdx}`}>
              {renderInlineMarkdown(item, `ol-${listStart}-${itemIdx}`)}
            </li>
          ))}
        </ol>,
      );
      continue;
    }

    // Paragraf biasa (gabungkan baris berurutan hingga baris kosong/heading/list)
    const paraStart = idx;
    const paraLines: string[] = [];
    while (idx < lines.length) {
      const current = (lines[idx] ?? "").trim();
      if (
        !current ||
        /^#{1,6}\s+/.test(current) ||
        /^[-*•]\s+/.test(current) ||
        /^\d+[.)]\s+/.test(current) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(current)
      ) {
        break;
      }
      paraLines.push(current);
      idx += 1;
    }

    blocks.push(
      <p key={`p-${paraStart}`} className="type-secondary leading-relaxed">
        {paraLines.map((line, lineIdx) => (
          <span key={`p-${paraStart}-${lineIdx}`}>
            {lineIdx > 0 && <br />}
            {renderInlineMarkdown(line, `p-${paraStart}-${lineIdx}`)}
          </span>
        ))}
      </p>,
    );
  }

  return <div className="space-y-1.5">{blocks}</div>;
}
