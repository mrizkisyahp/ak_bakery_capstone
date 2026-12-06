import { EmptyState } from "@/components/shared/empty-state";
import { Section } from "@/components/shared/section";
import { SectionError } from "@/components/shared/section-error";
import { LabeledDivider } from "@/components/ui/labeled-divider";
import { PriceTag } from "@/components/ui/price-tag";
import { SafeImage } from "@/components/ui/safe-image";
import {
  getSnackItems,
  getSnackPackages,
  safely,
} from "@/features/landing/api";
import { formatPriceShort } from "@/lib/format";
import { CustomBoxBuilder } from "./custom-box-builder";

export async function SnackBoxSection() {
  const [packages, items] = await Promise.all([
    safely(() => getSnackPackages()),
    safely(() => getSnackItems()),
  ]);

  return (
    <Section id="snackbox" title="Snack Box">
      <LabeledDivider>Paket</LabeledDivider>
      {!packages ? (
        <div className="mt-6">
          <SectionError message="Daftar paket belum bisa dimuat. Coba muat ulang halaman ini." />
        </div>
      ) : packages.length === 0 ? (
        <div className="mt-6">
          <EmptyState message="Belum ada paket snack box yang tersedia." />
        </div>
      ) : (
        <ul className="mt-6 grid grid-cols-2 gap-6 md:grid-cols-4">
          {packages.map((pkg) => (
            <li key={pkg.id}>
              <article>
                <SafeImage
                  src={pkg.imageUrl}
                  alt={`${pkg.name}: ${pkg.contents.join(", ")}`}
                  width={400}
                  height={400}
                  sizes="(min-width: 48rem) 22vw, 45vw"
                  className="aspect-square w-full rounded-2xl object-cover"
                />
                <div className="mt-2 flex items-center justify-between gap-2">
                  <h4 className="type-heading">{pkg.name}</h4>

                  <PriceTag
                    label={`${formatPriceShort(pkg.pricePerPiece)}/pcs`}
                  />
                </div>
                <p className="mt-2 type-secondary text-muted">
                  {pkg.contents.join(", ")}
                </p>
              </article>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-12">
        <LabeledDivider>Custom</LabeledDivider>

        <p className="mt-4">
          Pilih item sesuai kebutuhan acara untuk snack box Anda.
        </p>

        <div className="mt-6">
          {!items ? (
            <SectionError message="Pilihan item belum bisa dimuat. Coba muat ulang halaman ini." />
          ) : items.length === 0 ? (
            <EmptyState message="Pilihan item custom belum tersedia saat ini." />
          ) : (
            <CustomBoxBuilder items={items} />
          )}
        </div>
      </div>
    </Section>
  );
}
