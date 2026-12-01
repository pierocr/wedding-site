"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, ChevronLeft, ChevronRight, LoaderCircle, Play, X } from "lucide-react";
import * as Dialog from "@radix-ui/react-dialog";
import { ShareMemory } from "./share-memory";

type Video = { id: string; created_at: string; posterUrl?: string | null; durationSeconds?: number | null };

function formatDuration(seconds: number) {
  const time = Math.round(seconds);
  return `${Math.floor(time / 60)}:${String(time % 60).padStart(2, "0")}`;
}

function VideoTile({ video, index, onOpen, previewEnabled }: { video: Video; index: number; onOpen: () => void; previewEnabled: boolean }) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  const [previewUrl, setPreviewUrl] = useState("");
  const [ready, setReady] = useState(false);
  const [posterFailed, setPosterFailed] = useState(false);

  useEffect(() => {
    const button = buttonRef.current;
    if (!button) return;
    if (!("IntersectionObserver" in window)) {
      const timer = setTimeout(() => setVisible(true), 0);
      return () => clearTimeout(timer);
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "200px" });
    observer.observe(button);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!visible || (video.posterUrl && !posterFailed)) return;
    const controller = new AbortController();
    fetch(`/api/fotos/videos?id=${encodeURIComponent(video.id)}`, { signal: controller.signal, cache: "no-store" })
      .then(response => { if (!response.ok) throw new Error(); return response.json() as Promise<{ url: string }>; })
      .then(data => setPreviewUrl(data.url))
      .catch(() => {});
    return () => controller.abort();
  }, [visible, video.id, video.posterUrl, posterFailed]);

  return <button ref={buttonRef} type="button" onClick={onOpen} className="group relative flex aspect-video items-center justify-center overflow-hidden rounded-xl bg-[#e8eee5] text-[#365741] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#365741]" aria-label={`Reproducir video ${index + 1}`}>
    {/* Signed poster URLs are short lived and cannot use the Next image cache. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {previewEnabled && video.posterUrl && !posterFailed && <img src={video.posterUrl} alt="" loading="lazy" onLoad={() => setReady(true)} onError={() => { setReady(false); setPosterFailed(true); }} className="pointer-events-none absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-105" />}
    {previewEnabled && (!video.posterUrl || posterFailed) && previewUrl && <video aria-hidden="true" muted playsInline preload="metadata" src={`${previewUrl}#t=0.1`} onLoadedData={() => setReady(true)} onError={() => setReady(false)} className={`pointer-events-none absolute inset-0 h-full w-full object-cover transition duration-300 ${ready ? "opacity-100 group-hover:scale-105" : "opacity-0"}`} />}
    {video.durationSeconds != null && video.durationSeconds > 0 && <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-white">{formatDuration(video.durationSeconds)}</span>}
    <span className={`relative flex flex-col items-center gap-2 ${ready ? "text-white drop-shadow-lg" : "text-[#365741]"}`}><span className={`rounded-full p-3 ${ready ? "bg-black/45" : ""}`}><Play size={28} fill={ready ? "currentColor" : "none"} /></span><span className={`text-xs font-semibold ${ready ? "rounded-full bg-black/45 px-3 py-1" : ""}`}>Ver video</span></span>
  </button>;
}

function VideoPlayer({ url, poster, onError }: { url: string; poster?: string | null | undefined; onError: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [needsPlayback, setNeedsPlayback] = useState(false);

  useEffect(() => {
    let active = true;
    const video = videoRef.current;
    if (video) {
      void video.play().catch(error => {
        if (active && error.name === "NotAllowedError") setNeedsPlayback(true);
      });
    }
    return () => { active = false; };
  }, []);

  return <div className="relative flex h-full min-h-0 w-full max-w-5xl items-center justify-center">
    <video ref={videoRef} src={url} poster={poster || undefined} controls playsInline preload="auto" onPlaying={() => setNeedsPlayback(false)} onError={onError} className="h-full min-h-0 w-full rounded-lg bg-black object-contain" />
    {needsPlayback && <button type="button" onClick={() => {
      const video = videoRef.current;
      if (video) void video.play().then(() => setNeedsPlayback(false)).catch(() => {});
    }} className="absolute flex items-center gap-2 rounded-full bg-black/80 px-5 py-3 text-sm font-semibold text-white shadow-lg hover:bg-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"><Play size={18} fill="currentColor" /> Reproducir con sonido</button>}
  </div>;
}

export function GuestVideos({ onBackToPhotos }: { onBackToPhotos: () => void }) {
  const [videos, setVideos] = useState<Video[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [more, setMore] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [media, setMedia] = useState<{ id: string; url: string } | null>(null);
  const [videoError, setVideoError] = useState("");
  const [pendingNext, setPendingNext] = useState<string | null>(null);
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      const fresh: Video[] = [];
      const seen = new Set<string>();
      try {
        let page = 0;
        let hasMore = true;
        while (hasMore && !controller.signal.aborted) {
          const response = await fetch(`/api/fotos/videos?pagina=${page}`, { cache: "no-store", signal: controller.signal });
          if (!response.ok) throw new Error();
          const result = await response.json() as { videos: Video[]; hasMore: boolean };
          for (const video of result.videos) {
            if (!seen.has(video.id)) { seen.add(video.id); fresh.push(video); }
          }
          hasMore = result.hasMore;
          if (hasMore && result.videos.length === 0) throw new Error();
          const batch = [...fresh];
          const batchIds = new Set(seen);
          setVideos(previous => result.hasMore ? [...batch, ...previous.filter(video => !batchIds.has(video.id))] : batch);
          setMore(hasMore);
          setError("");
          page++;
        }
      } catch {
        if (!controller.signal.aborted) { setError("No pudimos cargar todos los videos. Volveremos a intentarlo."); setMore(false); }
      } finally { if (!controller.signal.aborted) setInitialLoading(false); loading = false; }
    };
    void load();
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 120000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, []);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("video");
    if (!id) return;
    const timer = window.setTimeout(() => setSelected(id), 0);
    return () => window.clearTimeout(timer);
  }, []);
  const activeIndex = videos.findIndex(video => video.id === selected);
  const navigate = useCallback((direction: -1 | 1) => {
    if (activeIndex < 0 || pendingNext) return;
    const next = videos[activeIndex + direction];
    if (next) { setVideoError(""); setSelected(next.id); }
    else if (direction === 1 && more) {
      setPendingNext(selected);
    }
  }, [activeIndex, more, pendingNext, selected, videos]);

  useEffect(() => {
    if (!pendingNext) return;
    const index = videos.findIndex(video => video.id === pendingNext);
    if (index >= 0 && videos[index + 1]) {
      setVideoError("");
      setSelected(current => current === pendingNext ? videos[index + 1]!.id : current);
      setPendingNext(null);
    } else if (error || !more) setPendingNext(null);
  }, [videos, pendingNext, error, more]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    fetch(`/api/fotos/videos?id=${encodeURIComponent(selected)}`, { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (response.status === 404) {
          const data = await response.json() as { code?: string };
          throw new Error(data.code === "failed" ? "No pudimos preparar este video. Inténtalo más tarde." : "Este video aún se está preparando para la galería.");
        }
        if (!response.ok) throw new Error("No pudimos abrir este video. Inténtalo nuevamente.");
        return response.json() as Promise<{ url: string }>;
      })
      .then(data => { setMedia({ id: selected, url: data.url }); setVideoError(""); })
      .catch(error => { if (!controller.signal.aborted) setVideoError(error instanceof Error ? error.message : "No pudimos abrir este video. Inténtalo nuevamente."); });
    return () => controller.abort();
  }, [selected]);

  function open(id: string) {
    opener.current = document.activeElement as HTMLElement;
    setVideoError("");
    setSelected(id);
  }
  function close() {
    setSelected(null);
    setPendingNext(null);
    setMedia(null);
    setVideoError("");
    const url = new URL(window.location.href);
    if (url.searchParams.has("video")) { url.searchParams.delete("video"); window.history.replaceState(window.history.state, "", url); }
  }
  return <section className="mt-10" aria-label="Videos compartidos">
    <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="!font-serif text-2xl font-normal text-[#365741]">Videos compartidos</h2><button type="button" onClick={onBackToPhotos} className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-xs font-semibold text-[#365741] hover:bg-[#edf4ea] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#365741]"><ArrowUp size={14} aria-hidden="true" /> Volver a fotos</button></div>
    {error && <p role="alert" className="mt-3 text-sm text-[#a44e3f]">{error}</p>}
    {!videos.length && !error && <p className="mt-3 text-sm text-[#718072]">{initialLoading ? "Cargando videos..." : "Aún no hay videos compartidos."}</p>}
    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">{videos.map((video, index) => <VideoTile key={video.id} video={video} index={index} previewEnabled={!selected} onOpen={() => open(video.id)} />)}</div>
    {videos.length > 0 && <p className="mt-8 text-center text-xs text-[#718072]" aria-live="polite">{more ? "Cargando más videos..." : `${videos.length.toLocaleString("es-CL")} ${videos.length === 1 ? "video" : "videos"}`}</p>}
    <Dialog.Root open={!!selected} onOpenChange={isOpen => { if (!isOpen) close(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[60] bg-[#101a14]/95" />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={event => { event.preventDefault(); opener.current?.focus(); }}
          onKeyDown={event => {
            if (event.target instanceof HTMLVideoElement) return;
            if (event.key === "ArrowLeft") { event.preventDefault(); navigate(-1); }
            if (event.key === "ArrowRight") { event.preventDefault(); navigate(1); }
          }}
          onTouchStart={event => {
            if (event.touches.length !== 1) { touchStart.current = null; return; }
            const touch = event.touches[0]!;
            // Keep the native timeline and volume controls free of swipe navigation.
            if (event.target instanceof HTMLVideoElement && touch.clientY >= event.target.getBoundingClientRect().bottom - 72) { touchStart.current = null; return; }
            touchStart.current = { x: touch.clientX, y: touch.clientY };
          }}
          onTouchEnd={event => {
            const start = touchStart.current;
            touchStart.current = null;
            if (!start || event.changedTouches.length !== 1) return;
            const dx = event.changedTouches[0]!.clientX - start.x;
            const dy = event.changedTouches[0]!.clientY - start.y;
            if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.3) navigate(dx < 0 ? 1 : -1);
          }}
          className="fixed inset-0 z-[61] flex h-[100dvh] flex-col overflow-hidden bg-[#101a14] text-white outline-none"
        >
          <div className="flex shrink-0 items-center justify-between gap-4 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))] sm:px-8">
            <div><Dialog.Title className="font-serif text-xl sm:text-2xl">Videos compartidos</Dialog.Title><p className="mt-1 text-xs text-white/65" aria-live="polite">{activeIndex >= 0 ? `${activeIndex + 1} / ${videos.length}${more ? "+" : ""}` : "Video compartido"}</p></div>
            <div className="flex items-center gap-2">{selected && <ShareMemory key={selected} type="video" id={selected} />}<Dialog.Close aria-label="Cerrar video" className="rounded-full bg-white/10 p-3 transition hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"><X size={22} /></Dialog.Close></div>
          </div>
          <div className="relative flex min-h-0 flex-1 basis-0 items-center justify-center px-3 sm:px-20">
            {media?.id === selected ? <VideoPlayer key={selected} url={media.url} poster={videos.find(video => video.id === selected)?.posterUrl} onError={() => setVideoError("Este video no se puede reproducir aquí. Inténtalo nuevamente.")} /> : videoError ? <p role="alert" className="text-center text-sm text-white/80">{videoError}</p> : <p role="status" className="flex items-center gap-2 text-sm text-white/80"><LoaderCircle className="animate-spin" size={18} /> Cargando video...</p>}
            <button type="button" aria-label="Video anterior" onClick={() => navigate(-1)} disabled={activeIndex <= 0 || !!pendingNext} className="absolute left-2 rounded-full bg-black/60 p-2.5 text-white transition hover:bg-black/80 disabled:opacity-25 sm:left-6"><ChevronLeft size={24} /></button>
            <button type="button" aria-label="Video siguiente" onClick={() => navigate(1)} disabled={!!pendingNext || activeIndex < 0 || (activeIndex === videos.length - 1 && !more)} className="absolute right-2 rounded-full bg-black/60 p-2.5 text-white transition hover:bg-black/80 disabled:opacity-25 sm:right-6"><ChevronRight size={24} /></button>
          </div>
          <div className="shrink-0 px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-4 text-center">
            {pendingNext ? <p role="status" className="text-xs text-white/70">Cargando más videos...</p> : <p className="text-xs text-white/70">Usa las flechas para recorrer los videos</p>}
            {videoError && media?.id === selected && <p role="alert" className="mt-2 text-sm text-white/80">{videoError}</p>}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </section>;
}
