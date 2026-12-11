import { EmptyState } from "@/components/shared/empty-state";
import { Section } from "@/components/shared/section";
import { SectionError } from "@/components/shared/section-error";
import { SafeImage } from "@/components/ui/safe-image";
import { getBestSellers, safely } from "../api";

export async function BestSellers() {
  const items = await safely(() => getBestSellers(), "best-sellers");

  return (
    <Section id="terlaris" title="Terlaris">
      {!items ? (
        <SectionError message="Produk terlaris belum bisa dimuat. Coba muat ulang halaman ini." />
      ) : items.length === 0 ? (
        <EmptyState message="Daftar produk terlaris belum tersedia." />
      ) : (
        <ul className="grid gap-8 md:grid-cols-2">
          {items.map((item) => (
            <li
              key={item.id}
              className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-4"
            >
              <div className="relative">
                <span
                  aria-hidden="true"
                  className="absolute -left-2 top-0 size-3/4 rounded-full border-[1.5rem] border-primary"
                />
                <SafeImage
                  src={item.imageUrl}
                  alt={item.name}
                  width={400}
                  height={400}
                  sizes="(min-width: 48rem) 20vw, 40vw"
                  className="relative aspect-square w-full rounded-full object-contain"
                />
              </div>

              <div className="min-w-0">
                <h3 className="type-heading">{item.name}</h3>
                {item.description && (
                  <p className="mt-2 type-body">{item.description}</p>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
