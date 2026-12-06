import { ImageOff } from "lucide-react";
import Image, { type ImageProps } from "next/image";
import { cn } from "@/lib/cn";

type SafeImageProps = Omit<ImageProps, "src"> & {
  src: string | null | undefined;
};

export function SafeImage({
  src,
  alt,
  className,
  ...imageProps
}: SafeImageProps) {
  if (!src) {
    const isDecorative = alt === "";
    return (
      <div
        role={isDecorative ? undefined : "img"}
        aria-label={isDecorative ? undefined : alt}
        aria-hidden={isDecorative ? true : undefined}
        className={cn(
          "grid place-items-center bg-surface-subtle text-muted",
          className,
        )}
      >
        <ImageOff aria-hidden="true" className="size-8 max-h-1/2 max-w-1/2" />
      </div>
    );
  }
  return <Image src={src} alt={alt} className={className} {...imageProps} />;
}
