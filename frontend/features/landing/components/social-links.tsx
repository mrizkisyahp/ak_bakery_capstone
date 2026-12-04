import { Section } from "@/components/shared/section";
import { siteConfig } from "@/config/site";
import { cn } from "@/lib/cn";

const CARD_VARIANTS = [
    "border-primary bg-mist rounded-tl-lg rounded-tr-3xl rounded-bl-3xl",
    "border-secondary bg-butter rounded-tl-3xl rounded-tr-lg rounded-br-3xl",
];

export function SocialLinks() {
    return (
        <Section id="media-sosial" title="Media sosial">
            <ul className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
                {siteConfig.socialLinks.map((link, index) => (
                    <li key={link.label}>
                        <a
                            href={link.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={cn("hit-target flex items-center border-2 px-4 py-3 type-script", CARD_VARIANTS[index % 2])}
                        >
                            {link.label}
                            <span className="sr-only">
                                 (buka di tab baru)
                            </span>
                        </a>
                    </li>
                ))}
            </ul>
        </Section>  
    );
}