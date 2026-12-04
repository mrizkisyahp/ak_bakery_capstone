import { ImageOff } from "lucide-react";
import Image, { type ImageProps } from "next/image";
import { cn } from "@/lib/cn";

type SafeImageProps = Omit<ImageProps, "src"> & { src: string | null | undefined };

// placeholder
export function SafeImage({ src, alt, className, ...imageProps }: SafeImageProps) {
    if (!src) {
        const isDecorative = alt === "";
        return (
            <div
                role = { isDecorative ? undefined : "img" }
                aria-label = { isDecorative ? undefined : alt }
                aria-hidden = { isDecorative ? true : undefined }
                className={cn("grid place-items-center bg-mist text-ink/60")}
            >
                <ImageOff aria-hidden="true" className="size-1/4" />
            </div>
        );
    }
    return <Image src={src} alt={alt} className={className} {...imageProps} />
}