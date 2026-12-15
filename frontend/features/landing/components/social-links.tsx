import {
  ArrowUpRight,
  Camera,
  Globe,
  MessageCircle,
  PlayCircle,
  ShoppingBag,
  Video,
} from "lucide-react";
import { Section } from "@/components/shared/section";
import { siteConfig } from "@/config/site";
import { cn } from "@/lib/cn";

const DIAGONAL_CORNER_VARIANTS = [
  "rounded-tl-lg rounded-tr-3xl rounded-bl-3xl rounded-br-none",
  "rounded-tl-3xl rounded-tr-lg rounded-bl-none rounded-br-3xl",
] as const;

function getSocialIcon(label: string) {
  const lower = label.toLowerCase();
  if (lower.includes("instagram")) return Camera;
  if (lower.includes("whatsapp")) return MessageCircle;
  if (lower.includes("tiktok")) return Video;
  if (lower.includes("youtube")) return PlayCircle;
  if (
    lower.includes("gofood") ||
    lower.includes("grab") ||
    lower.includes("shopee")
  ) {
    return ShoppingBag;
  }
  return Globe;
}

export function SocialLinks() {
  return (
    <Section
      id="media-sosial"
      title="Media sosial"
      subtitle="Ikuti informasi menu musiman, jadwal bazar, dan pemesanan online AK Bakery."
    >
      <ul className="grid grid-cols-2 gap-3.5 md:grid-cols-3 xl:grid-cols-6">
        {siteConfig.socialLinks.map((link, index) => {
          const Icon = getSocialIcon(link.label);
          return (
            <li key={link.label}>
              <a
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(
                  "hit-target group flex items-center justify-between gap-2 border border-ink/15 bg-surface-card px-4 py-3 type-secondary font-bold text-ink transition-colors duration-150 hover:border-primary/45 hover:bg-surface-warm/50 hover:text-primary",
                  DIAGONAL_CORNER_VARIANTS[index % 2],
                )}
              >
                <span className="inline-flex min-w-0 items-center gap-2">
                  <Icon
                    aria-hidden="true"
                    className="size-4 shrink-0 text-primary"
                  />
                  <span className="truncate">{link.label}</span>
                </span>
                <ArrowUpRight
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted transition-colors duration-150 group-hover:text-primary"
                />
                <span className="sr-only"> (buka di tab baru)</span>
              </a>
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
