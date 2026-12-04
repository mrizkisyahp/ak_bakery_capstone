import { SafeImage } from "@/components/ui/safe-image";
import { Section } from "@/components/shared/section";
import { SectionError } from "@/components/shared/section-error";
import { LabeledDivider } from "@/components/ui/labeled-divider";
import { PriceTag } from "@/components/ui/price-tag";
import { getSnackItems, getSnackPackages, safely } from "@/features/landing/api";
import { formatPriceShort } from "@/lib/format";
import { CustomBoxBuilder } from "./custom-box-builder";

export async function SnackBoxSection() {
    const [packages, items] = await Promise.all([safely(() => getSnackPackages()), safely(() => getSnackItems())]);

    return (
        <Section id="snackbox" title="Snack Box">
            <LabeledDivider>Paket</LabeledDivider>
            {!packages ? (
                <div className="mt-6">
                    <SectionError message="Daftar paket belum bisa dimuat." />
                </div>
            ) : (
                <ul className="mt-6 grid grid-cols-2 gap-6 md:grid-cols-4">
                    {packages.map((pkg) => (
                        <li key={pkg.id}>
                            <article>
                                <SafeImage src={pkg.imageUrl} alt={`${pkg.name}: ${pkg.contents.join(", ")}`} width={400} height={400} sizes="(min-width: 48rem) 22vw, 45vw" className="aspect-square w-full rounded-2xl object-cover" />
                                <div className="mt-2 flex items-center justify-between gap-2">
                                    <h4 className="type-heading">
                                        {pkg.name}
                                    </h4>

                                    <PriceTag label={`${formatPriceShort(pkg.pricePerPiece)}/pcs`} />
                                </div>
                                <p className="mt-2 text-sm">
                                    {pkg.contents.join(", ")}
                                </p>
                            </article>
                        </li>
                    ))}
                </ul>
            )}

            <div className="mt-12">
                <LabeledDivider>
                    Custom
                </LabeledDivider>

                <p className="mt-4">
                    Pilih item apa saja untuk snack box Anda sesuka hati.
                </p>

                <div className="mt-6">
                    {items ? <CustomBoxBuilder items={items} /> : <SectionError message="Pilihan item belum bisa dimuat." />}
                </div>
            </div>
        </Section>
    );
}