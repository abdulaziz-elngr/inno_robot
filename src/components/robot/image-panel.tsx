"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/cn";
import type { ShownImage } from "./use-conversation";

/** Shows the picture(s) the robot is talking about, next to its face. Several pictures rotate on their own. */
export function ImagePanel({ images, onClose, className }: { images: ShownImage[]; onClose: () => void; className?: string }) {
  const [index, setIndex] = useState(0);
  const key = images.map((i) => i.id).join(",");

  useEffect(() => setIndex(0), [key]);
  useEffect(() => {
    if (images.length < 2) return;
    const t = setInterval(() => setIndex((i) => (i + 1) % images.length), 6_000);
    return () => clearInterval(t);
  }, [key, images.length]);

  const current = images[index] ?? images[0];
  if (!current) return null;
  const go = (d: number) => setIndex((i) => (i + d + images.length) % images.length);

  return (
    <figure className={cn("relative overflow-hidden rounded-2xl border border-border bg-card shadow-lg", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img key={current.id} src={current.url} alt={current.caption} className="max-h-[38dvh] w-full animate-[fadeIn_.4s_ease] object-contain md:max-h-[46dvh]" />
      <figcaption className="border-t border-border px-3 py-2 text-center text-xs text-muted">{current.caption}</figcaption>

      <button type="button" onClick={onClose} aria-label="إخفاء الصورة" title="إخفاء الصورة" className="absolute end-2 top-2 flex size-8 items-center justify-center rounded-lg bg-card/90 text-muted backdrop-blur hover:text-fg">
        <X className="size-4" aria-hidden />
      </button>

      {images.length > 1 && (
        <>
          <button type="button" onClick={() => go(1)} aria-label="الصورة اللي قبلها" className="absolute start-2 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg bg-card/90 text-muted backdrop-blur hover:text-fg">
            <ChevronRight className="size-4" aria-hidden />
          </button>
          <button type="button" onClick={() => go(-1)} aria-label="الصورة اللي بعدها" className="absolute end-2 top-1/2 flex size-8 -translate-y-1/2 items-center justify-center rounded-lg bg-card/90 text-muted backdrop-blur hover:text-fg">
            <ChevronLeft className="size-4" aria-hidden />
          </button>
          <div className="absolute inset-x-0 bottom-9 flex justify-center gap-1.5" aria-hidden>
            {images.map((im, i) => (
              <span key={im.id} className={cn("size-1.5 rounded-full", i === index ? "bg-primary" : "bg-border")} />
            ))}
          </div>
        </>
      )}
    </figure>
  );
}
