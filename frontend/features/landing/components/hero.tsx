import Image from "next/image";
import { SnapCarousel } from "@/components/shared/snap-carousel";
import { ButtonLink } from "@/components/ui/button-link";
import { getHeroSlides, safely } from "../api";

export async function Hero() {
    const slides = await safely(() => getHeroSlides());

    return (
        <section aria-labelledby="hero-title" className="px-4 pt-6 md:grid md:grid-cols-2 md:items-center md:gap-8 md:px-8 md:pt-12">
            <div className="max-w-prose">
                <h1 id="hero-title" className="font-display text-3xl md:text-4xl">
                    Roti dan snack box untuk acara, kantor, dan keluarga
                </h1>

                <p className="mt-4">
                    AK Bakery membuat roti, kue, dan snack box di central kitchen kami di Depok. Kami melayani pesanan
                    instansi dan perusahaan, dan produk kami tersedia di beberapa gerai Transmart.
                </p>

                <div className="mt-6 flex flex-wrap gap-4">
                    <ButtonLink href="#snackbox">Pesan snack box</ButtonLink>
                    <ButtonLink href="#katalog" variant="outline">Lihat katalog roti</ButtonLink>
                </div>
            </div>

            {slides && (
                <div className="mt-8 md:mt-0">
                    <SnapCarousel label="Poster dan promo AK Bakery" slideClassName="w-[88%] md:w-full">
                        {slides.map((slide, index) => (
                            <Image
                                key={slide.id}
                                src={slide.imageUrl}
                                alt={slide.alt}
                                width={1200}
                                height={800}
                                sizes="(min-width: 48rem) 40vw, 88vw"
                                loading={index === 0 ? "eager" : "lazy"}
                                fetchPriority={index === 0 ? "high" : "auto"}
                                className="aspect-3/2 w-full rounded-2xl object-cover"
                            />
                        ))}
                    </SnapCarousel>
                </div>
            )}
        </section>
    );
}