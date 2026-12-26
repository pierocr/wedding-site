"use client";

import { Download, LayoutGrid, List, RefreshCw, Search, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DeleteDialog, MediaViewer } from "./MediaDialog";
import { PhotoThumbnail } from "./PhotoThumbnail";
import { PreviewRecovery } from "./PreviewRecovery";
import { hasMedia, mediaDate, mediaSize, needsPreview, type MediaItem } from "./media";

const PAGE_SIZE = 24;
const normalize = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
const tabs = ["Todos", "Fotos", "Videos", "Sin archivo"] as const;

export function MediaLibrary({ items }: { items: MediaItem[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [tab, setTab] = useState<(typeof tabs)[number]>("Todos");
  const [grid, setGrid] = useState(true);
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState("recent");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [view, setView] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<MediaItem | null>(null);
  const [deleted, setDeleted] = useState<string[]>([]);
  const [notice, setNotice] = useState("");

  const all = items.filter((item) => !deleted.includes(item.id));
  const files = all.filter(hasMedia);
  const groups = {
    Todos: files,
    Fotos: files.filter((item) => !item.video),
    Videos: files.filter((item) => item.video),
    "Sin archivo": all.filter((item) => !hasMedia(item)),
  };
  const query = normalize(search.trim());
  const results = groups[tab].filter((item) => normalize(item.guest + " " + item.name).includes(query));
  if (order === "old") results.reverse();
  if (order === "size") results.sort((a, b) => b.size - a.size);
  const index = results.findIndex((item) => item.id === view);
  const current = results[index];
  const recovery = files.filter((item) => needsPreview(item) && !item.processing);

  function refresh() {
    startTransition(() => router.refresh());
  }
  return (
    <section aria-label="Archivos de invitados">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#d9e0d4]">
        <div className="flex w-full justify-between sm:w-auto sm:gap-x-7">
          {tabs.map((label) => (
            <button
              key={label}
              type="button"
              aria-pressed={tab === label}
              onClick={() => {
                setTab(label);
                setLimit(PAGE_SIZE);
              }}
              className="flex min-h-12 flex-col items-center justify-center border-b-2 border-transparent text-sm font-medium text-[#596c5b] hover:text-[#26382c] aria-pressed:border-[#365741] aria-pressed:font-semibold aria-pressed:text-[#26382c] sm:flex-row sm:gap-1.5"
            >
              {label} <span className="text-xs tabular-nums">({groups[label].length})</span>
            </button>
          ))}
        </div>
        <span className="hidden text-xs text-[#596c5b] sm:inline">
          {mediaSize(files.reduce((total, item) => total + (item.hasOriginal ? item.size : 0), 0))} en originales
        </span>
      </div>
      <div className="my-4 flex flex-wrap items-center gap-2 sm:my-5 sm:gap-3">
        <label className="flex min-h-11 w-full items-center gap-2 rounded-lg border border-[#d6dfd2] bg-white px-3 text-[#627660] focus-within:ring-2 focus-within:ring-[#365741] sm:mr-auto sm:w-auto sm:min-w-56 sm:max-w-md sm:flex-1">
          <Search size={17} />
          <input
            type="search"
            aria-label="Buscar por archivo o invitado"
            placeholder="Buscar por archivo o invitado"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setLimit(PAGE_SIZE);
            }}
            className="min-w-0 flex-1 bg-transparent py-2 text-base text-[#26382c] outline-none placeholder:text-[#748174] sm:text-sm"
          />
        </label>
        <select
          aria-label="Ordenar archivos"
          className="min-h-11 min-w-0 flex-1 rounded-lg border border-[#d6dfd2] bg-white px-2 text-sm sm:flex-none"
          value={order}
          onChange={(e) => {
            setOrder(e.target.value);
            setLimit(PAGE_SIZE);
          }}
        >
          <option value="recent">Más recientes</option>
          <option value="old">Más antiguos</option>
          <option value="size">Mayor tamaño</option>
        </select>
        <div className="flex overflow-hidden rounded-lg border border-[#d6dfd2] bg-white">
          {[true, false].map((value) => (
            <button
              type="button"
              key={String(value)}
              className="flex h-[42px] w-11 items-center justify-center aria-pressed:bg-[#365741] aria-pressed:text-white"
              aria-label={value ? "Vista de cuadrícula" : "Vista de lista"}
              aria-pressed={value === grid}
              onClick={() => setGrid(value)}
            >
              {value ? <LayoutGrid size={18} /> : <List size={19} />}
            </button>
          ))}
        </div>
        <button
          type="button"
          aria-label="Actualizar archivos"
          title="Actualizar archivos"
          onClick={() => {
            setNotice("");
            refresh();
          }}
          disabled={pending}
          className="grid h-11 w-11 place-items-center rounded-lg border border-[#d6dfd2] bg-white hover:bg-[#edf1e9]"
        >
          <RefreshCw size={17} className={pending ? "animate-spin" : ""} />
        </button>
      </div>
      {tab === "Sin archivo" && (
        <p className="mb-4 text-sm text-[#596c5b]">
          Estas subidas no tienen un archivo guardado. Si una subida sigue en curso, actualiza la lista cuando
          termine.
        </p>
      )}
      {recovery.length > 0 && <PreviewRecovery count={recovery.length} onRefresh={refresh} />}
      {notice && (
        <p role="status" className="mb-4 break-words rounded-lg bg-[#e4eddf] px-4 py-3 text-sm">
          {notice}
        </p>
      )}
      {!results.length ? (
        <div className="rounded-xl border bg-white p-8 text-center text-sm">
          {query ? (
            <>
              No hay coincidencias.{" "}
              <button type="button" className="font-semibold underline" onClick={() => setSearch("")}>
                Limpiar búsqueda
              </button>
            </>
          ) : (
            "No hay registros en esta sección."
          )}
        </div>
      ) : (
        <ul className={grid ? "grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4" : "space-y-2"}>
          {results.slice(0, limit).map((item) => {
            const status = !hasMedia(item)
              ? "Sin archivo"
              : !item.hasOriginal
                ? "Sin original"
                : !item.confirmed
                  ? "Sin confirmar"
                  : item.processing
                    ? "Procesando"
                    : needsPreview(item)
                      ? "Vista previa pendiente"
                      : "";
            return (
              <li
                key={item.id}
                className={
                  grid
                    ? "flex min-w-0 flex-col overflow-hidden rounded-xl border border-[#dde4d8] bg-white"
                    : "flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-[#dde4d8] bg-white p-2 sm:gap-4 sm:p-3"
                }
              >
                <button
                  type="button"
                  className={
                    grid
                      ? "group flex min-w-0 flex-1 flex-col text-left"
                      : "group flex min-w-0 flex-1 items-center gap-3 text-left"
                  }
                  aria-label={"Ver " + item.name}
                  onClick={() => setView(item.id)}
                >
                  <span
                    className={
                      grid
                        ? "aspect-[4/3] w-full overflow-hidden"
                        : "h-16 w-16 shrink-0 overflow-hidden rounded-lg sm:h-20 sm:w-24"
                    }
                  >
                    <PhotoThumbnail key={item.thumbnail || item.playback || item.id} item={item} />
                  </span>
                  <span className={grid ? "block w-full min-w-0 px-3 pb-2 pt-3 sm:px-4" : "block min-w-0 flex-1"}>
                    <span title={item.name} className="block truncate text-sm font-semibold">
                      {item.name}
                    </span>
                    <span className="mt-1 block truncate text-xs text-[#576a58]">
                      {item.guest} · {mediaSize(item.size)}
                    </span>
                    <span className="mt-0.5 block text-xs text-[#576a58]">{mediaDate(item)}</span>
                    {status && <span className="mt-1 block text-xs font-medium text-[#92551a]">{status}</span>}
                  </span>
                </button>
                <div
                  className={
                    grid
                      ? "flex min-h-11 items-center justify-between border-t border-[#edf0ea] px-1 sm:px-2"
                      : "flex items-center gap-1"
                  }
                >
                  {item.hasOriginal && (
                    <a
                      href={"/dashboard/fotos/descargar?id=" + item.id}
                      title="Descargar original"
                      aria-label={"Descargar " + item.name}
                      className="inline-flex min-h-11 min-w-10 items-center justify-center gap-1.5 rounded-lg px-1.5 text-xs font-semibold text-[#365741] hover:bg-[#edf1e9] sm:px-2"
                    >
                      <Download size={16} />
                      <span className={grid ? "hidden min-[370px]:inline" : "hidden sm:inline"}>Descargar</span>
                    </a>
                  )}
                  <button
                    type="button"
                    aria-label={"Eliminar " + item.name}
                    title="Eliminar"
                    className="ml-auto inline-flex min-h-11 min-w-10 items-center justify-center gap-1.5 rounded-lg px-1.5 text-xs font-semibold text-[#9c3834] hover:bg-red-50 sm:px-2"
                    onClick={() => setDeleting(item)}
                  >
                    <Trash2 size={16} />
                    <span className="hidden sm:inline">Eliminar</span>
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-6 flex flex-col items-center gap-3 text-sm text-[#526b56]">
        <p aria-live="polite">
          {Math.min(limit, results.length)} de {results.length} registros
        </p>
        {limit < results.length && (
          <button
            type="button"
            onClick={() => setLimit(limit + PAGE_SIZE)}
            className="min-h-11 rounded-lg border border-[#cbd7c9] bg-white px-5 font-semibold"
          >
            Mostrar más
          </button>
        )}
      </div>
      {current && !deleting && (
        <MediaViewer
          item={current}
          index={index}
          total={results.length}
          onClose={() => setView(null)}
          onMove={(offset) => {
            const next = results[index + offset];
            if (next) {
              setView(next.id);
              if (index + offset >= limit) setLimit(limit + PAGE_SIZE);
            }
          }}
          onDelete={() => setDeleting(current)}
        />
      )}
      {deleting && (
        <DeleteDialog
          item={deleting}
          onCancel={() => setDeleting(null)}
          onDeleted={() => {
            setDeleted((prev) => [...prev, deleting.id]);
            setNotice("Se eliminó " + deleting.name + ".");
            setDeleting(null);
            setView(null);
            refresh();
          }}
        />
      )}
    </section>
  );
}
