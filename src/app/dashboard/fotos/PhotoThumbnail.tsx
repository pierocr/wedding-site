"use client";

import { FileQuestion, ImageOff, Play } from "lucide-react";
import { useState } from "react";
import { hasMedia, type MediaItem } from "./media";

export function PhotoThumbnail({ item }: { item: MediaItem }) {
  const [failed, setFailed] = useState(false);
  const seconds = item.seconds;
  return (
    <span className="relative flex h-full w-full items-center justify-center overflow-hidden bg-[#e7ede5] text-[#526b56]">
      {item.thumbnail && !failed ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.thumbnail}
          loading="lazy"
          alt={item.video ? "Portada del video" : "Vista previa de la foto"}
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      ) : item.playback ? (
        <video
          muted
          preload="metadata"
          playsInline
          aria-hidden="true"
          src={item.playback + "#t=0.1"}
          className="h-full w-full object-cover"
        />
      ) : hasMedia(item) ? (
        <ImageOff aria-label="Sin vista previa" size={22} />
      ) : (
        <FileQuestion aria-label="Sin archivo" size={24} />
      )}
      {item.video && item.playback && (
        <span className="absolute rounded-full bg-black/50 p-2 text-white">
          <Play size={18} fill="currentColor" />
        </span>
      )}
      {seconds != null && seconds > 0 && (
        <span className="absolute bottom-1.5 right-1.5 rounded-md bg-black/75 px-1.5 py-0.5 text-xs font-medium tabular-nums text-white">
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </span>
      )}
    </span>
  );
}
