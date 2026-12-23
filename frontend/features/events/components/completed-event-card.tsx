import { SafeImage } from "@/components/ui/safe-image";
import { Tooltip } from "@/components/ui/tooltip";
import type { LandingEvent } from "@/features/landing/api";
import { formatDateLong } from "@/lib/format";

const MAX_OVERLAY_PRODUCTS = 2;

export function CompletedEventCard({ event }: { event: LandingEvent }) {
  const topProducts = (event.topProducts ?? []).slice(0, MAX_OVERLAY_PRODUCTS);

  return (
    <article>
      <div className="relative aspect-4/3 w-full overflow-hidden rounded-2xl bg-surface-subtle">
        <SafeImage
          src={event.imageUrl}
          alt={event.imageAlt}
          width={800}
          height={600}
          sizes="(min-width: 80rem) 30vw, (min-width: 48rem) 45vw, 100vw"
          className="size-full object-cover"
        />

        {topProducts.length > 0 && (
          <aside
            aria-label={`Produk terlaris pada ${event.title}`}
            className="absolute inset-y-0 right-0 flex w-[34%] max-w-36 flex-col items-center justify-center gap-2.5 bg-primary/95 px-2.5 py-3 text-center text-cream"
          >
            <p className="font-display text-xs font-semibold text-cream">
              Terlaris
            </p>
            <ul className="flex flex-col items-center gap-2.5">
              {topProducts.map((product) => (
                <li
                  key={product.id}
                  className="flex flex-col items-center gap-1"
                >
                  <SafeImage
                    src={product.imageUrl}
                    alt=""
                    width={96}
                    height={96}
                    sizes="48px"
                    className="size-12 rounded-full border-2 border-cream/30 object-cover"
                  />
                  <Tooltip label={product.name} align="right">
                    <span
                      tabIndex={0}
                      title={product.name}
                      className="line-clamp-1 max-w-24 type-meta font-bold text-cream"
                    >
                      {product.name}
                    </span>
                  </Tooltip>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <time dateTime={event.startDate} className="type-secondary text-muted">
          {formatDateLong(event.startDate)}
        </time>

        <span className="rounded-full bg-primary px-3 py-1 type-meta font-bold text-cream">
          Selesai
        </span>
      </div>

      <h3 className="mt-2 type-heading">{event.title}</h3>

      <p className="mt-1 type-secondary text-muted">{event.location}</p>
    </article>
  );
}
