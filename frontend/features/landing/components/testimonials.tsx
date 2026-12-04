import { Section } from "@/components/shared/section";
import { SectionError } from "@/components/shared/section-error";
import { cn } from "@/lib/cn";
import { getTestimonials, safely } from "../api";

export async function Testimonials() {
    const items = await safely(() => getTestimonials());

    return (
        <Section id="testimoni" title="Testimoni pelanggan">
            {!items ? (
                <SectionError message="Testimoni belum bisa dimuat." />
            ) : (
                <ul className="grid gap-6 md:grid-cols-2">
                    {items.map((item, index) => (
                        <li key={item.id}>
                            <figure className={cn("rounded-tr-3xl rounded-bl-3xl border-2 p-4", index % 2 === 0 ? "border-primary bg-mist" : "border-secondary bg-butter")}>
                                <figcaption className="text-sm">
                                    {item.author}
                                </figcaption>

                                <blockquote className="mt-2">
                                    {item.quote}
                                </blockquote>
                            </figure>
                        </li>
                    ))}
                </ul>

            )}
        </Section>
    );
}