"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { ChevronLeft, ChevronRight, Download, Trash2, X } from "lucide-react";
import { useState } from "react";
import { PhotoThumbnail } from "./PhotoThumbnail";
import { hasMedia, mediaDate, mediaSize, type MediaItem } from "./media";

type Props = {
  item: MediaItem;
  index: number;
  total: number;
  onClose: () => void;
  onMove: (offset: number) => void;
  onDelete: () => void;
};

function MediaPreview({ item }: { item: MediaItem }) {
  const [failed, setFailed] = useState(false);
  if (failed || (!item.playback && !item.thumbnail))
    return (
      <p role="status" className="max-w-sm p-6 text-center text-sm">
        {item.hasOriginal
          ? "Vista previa no disponible. Puedes descargar el archivo original."
          : "No se recibió el archivo de esta subida."}
      </p>
    );
  if (item.playback)
    return (
      <video
        controls
        playsInline
        autoPlay
        src={item.playback}
        poster={item.thumbnail ?? undefined}
        onError={() => setFailed(true)}
        className="h-full w-full object-contain"
      />
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={item.thumbnail!}
      alt={item.name}
      onError={() => setFailed(true)}
      className="h-full w-full object-contain"
    />
  );
}

export function MediaViewer({ item, index, total, onClose, onMove, onDelete }: Props) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[70] bg-[#101a14]/95" />
        <Dialog.Content
          className="fixed inset-0 z-[71] flex h-[100dvh] flex-col text-white outline-none"
          onKeyDown={(event) => {
            if (event.target instanceof HTMLVideoElement) return;
            if (event.key === "ArrowLeft" && index > 0) onMove(-1);
            if (event.key === "ArrowRight" && index < total - 1) onMove(1);
          }}
        >
          <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-8">
            <div className="min-w-0">
              <Dialog.Title className="truncate text-base font-semibold">{item.name}</Dialog.Title>
              <Dialog.Description className="mt-1 break-words text-xs text-white/80">
                {item.guest} · {mediaDate(item)} · {mediaSize(item.size)}
              </Dialog.Description>
            </div>
            <Dialog.Close className="shrink-0 rounded-full bg-white/10 p-3" aria-label="Cerrar visor">
              <X size={21} />
            </Dialog.Close>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center sm:px-16">
            <MediaPreview key={item.id} item={item} />
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-2 px-3 py-4">
            <div className="flex items-center gap-4">
              <button
                type="button"
                disabled={index === 0}
                aria-label="Anterior"
                className="rounded-full bg-white/10 p-3 disabled:opacity-30"
                onClick={() => onMove(-1)}
              >
                <ChevronLeft size={20} />
              </button>
              <span className="text-sm tabular-nums" aria-live="polite">
                {index + 1} de {total}
              </span>
              <button
                type="button"
                disabled={index === total - 1}
                aria-label="Siguiente"
                className="rounded-full bg-white/10 p-3 disabled:opacity-30"
                onClick={() => onMove(1)}
              >
                <ChevronRight size={20} />
              </button>
            </div>
            <div className="flex items-center gap-3 text-sm font-semibold">
              {item.hasOriginal && (
                <a
                  className="inline-flex items-center gap-2 rounded-lg bg-white/10 px-3 py-3"
                  href={"/dashboard/fotos/descargar?id=" + item.id}
                >
                  <Download size={17} />
                  Descargar
                </a>
              )}
              <button
                type="button"
                onClick={onDelete}
                className="inline-flex items-center gap-2 rounded-lg px-3 py-3 text-red-200 hover:bg-red-950"
              >
                <Trash2 size={17} />
                Eliminar
              </button>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function DeleteDialog({
  item,
  onCancel,
  onDeleted,
}: {
  item: MediaItem;
  onCancel: () => void;
  onDeleted: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/dashboard/fotos/eliminar", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: item.id, name: item.name, confirmed: true, deleteOriginal: item.hasOriginal }),
      });
      const result = await response.json();
      if (!response.ok || result.deleted !== item.id) {
        setError(result.error || "No se pudo eliminar. Actualiza la lista y vuelve a intentarlo.");
        setBusy(false);
        return;
      }
      onDeleted();
    } catch {
      setError("No pudimos comprobar la eliminación. Actualiza la lista antes de intentarlo de nuevo.");
      setBusy(false);
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onCancel();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[80] bg-[#101a14]/65" />
        <Dialog.Content
          role="alertdialog"
          className="fixed left-1/2 top-1/2 z-[81] max-h-[90dvh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 overflow-auto rounded-2xl bg-white p-5 text-[#26382c] shadow-xl sm:p-6"
          onPointerDownOutside={(event) => event.preventDefault()}
        >
          <Dialog.Title className="!font-serif text-2xl font-normal">
            {!hasMedia(item)
              ? "¿Eliminar este registro?"
              : item.video
                ? "¿Eliminar este video?"
                : "¿Eliminar esta foto?"}
          </Dialog.Title>
          <div className="my-4 flex items-center gap-3 rounded-xl bg-[#f8f6f0] p-3">
            <div className="h-20 w-20 shrink-0 overflow-hidden rounded-lg">
              <PhotoThumbnail item={item} />
            </div>
            <div className="min-w-0">
              <p className="break-all text-sm font-semibold">{item.name}</p>
              <p className="mt-1 break-words text-xs text-[#526b56]">
                {item.guest} · {mediaDate(item)} · {mediaSize(item.size)}
              </p>
            </div>
          </div>
          <Dialog.Description className="text-sm leading-6">
            {hasMedia(item)
              ? "Se eliminarán el original y sus vistas previas del panel y de la galería de invitados."
              : "No se encontró un archivo para esta subida. Se eliminará el registro del panel."}{" "}
            Esta acción no se puede deshacer.
          </Dialog.Description>
          {error && (
            <p role="alert" className="mt-3 text-sm text-red-800">
              {error}
            </p>
          )}
          <div className="mt-6 flex flex-col gap-2 sm:flex-row sm:justify-end">
            <Dialog.Close
              disabled={busy}
              className="min-h-11 rounded-lg border border-[#cbd7c9] px-4 text-sm font-semibold"
            >
              Cancelar
            </Dialog.Close>
            <button
              type="button"
              disabled={busy}
              onClick={confirm}
              className="min-h-11 rounded-lg bg-[#a33332] px-4 text-sm font-semibold text-white hover:bg-red-900 disabled:opacity-50"
            >
              {busy ? "Eliminando…" : "Eliminar definitivamente"}
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
