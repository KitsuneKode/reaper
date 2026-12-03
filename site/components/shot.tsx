import { cn } from "@/lib/utils";

interface ShotProps {
  name: string;
  widths: readonly number[];
  width: number;
  height: number;
  alt: string;
  sizes: string;
  priority?: boolean;
  className?: string;
  imgClassName?: string;
}

const srcset = (
  name: string,
  theme: "dark" | "light",
  ext: "avif" | "webp",
  widths: readonly number[],
) => widths.map((w) => `/shots/${name}-${theme}-${w}.${ext} ${w}w`).join(", ");

/**
 * A real studio capture, in the theme the visitor's system uses. The files are
 * produced by scripts/process-shots.sh; width and height are the crop's own
 * pixel size, so the box is reserved before the image arrives.
 */
export function Shot({
  name,
  widths,
  width,
  height,
  alt,
  sizes,
  priority = false,
  className,
  imgClassName,
}: ShotProps) {
  const largest = widths.at(-1);
  return (
    <picture className={cn("block", className)}>
      <source
        media="(prefers-color-scheme: light)"
        type="image/avif"
        srcSet={srcset(name, "light", "avif", widths)}
        sizes={sizes}
      />
      <source
        media="(prefers-color-scheme: light)"
        type="image/webp"
        srcSet={srcset(name, "light", "webp", widths)}
        sizes={sizes}
      />
      <source type="image/avif" srcSet={srcset(name, "dark", "avif", widths)} sizes={sizes} />
      <img
        src={`/shots/${name}-dark-${largest}.webp`}
        srcSet={srcset(name, "dark", "webp", widths)}
        sizes={sizes}
        width={width}
        height={height}
        alt={alt}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding={priority ? "sync" : "async"}
        className={cn("block h-auto w-full", imgClassName)}
      />
    </picture>
  );
}
