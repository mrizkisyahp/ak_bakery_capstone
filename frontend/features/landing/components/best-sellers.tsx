import { SafeImage } from "@/components/ui/safe-image";
import { Section } from "@/components/shared/section";
import { SectionError } from "@/components/shared/section-error";
import { getBestSellers, safely } from "../api";

export async function BestSellers() {
    const items = await safely(() => getBestSellers());

    return (
        <Section id="terlaris" title="Terlaris">
            {!items ? (
                <SectionError message="Produk terlaris belum bisa dimuat." />
            ): (
                <ul className="grid gap-8 md:grid-cols-2">
                    {items.map((item) => (
                        <li key={item.id} className="grid grid-cols-2 items-center gap-4">
                            <div className="relative">
                                <span aria-hidden="true" className="absolute -left-2 top-0 size-3/4 rounded-full border-[1.5rem] border-primary" />
                                <SafeImage src={item.imageUrl} alt={item.name} width={400} height={400} sizes="(min-width: 48rem) 20vw, 40vw" className="relative w-full object-contain" />
                            </div>

                            <div>
                                <h3 className="type-heading">{item.name}</h3>
                                {item.description && <p className="mt-2">{item.description}</p>}
                            </div>
                        </li>
                    ))}
                </ul>
            )}
        </Section>
    );
}