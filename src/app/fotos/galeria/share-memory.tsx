"use client";

import { useState } from "react";
import { Share2 } from "lucide-react";

export function ShareMemory({ type, id }: { type: "foto" | "video"; id: string }) {
  const [showOptions, setShowOptions] = useState(false);
  const [status, setStatus] = useState("");
  const [manualUrl, setManualUrl] = useState("");

  function getUrl() {
    const url = new URL("/fotos/galeria", window.location.origin);
    url.searchParams.set(type, id);
    return url.toString();
  }
  async function share() {
    const url = getUrl();
    setStatus("");
    if (navigator.share) {
      try {
        await navigator.share({ title: "Un recuerdo de Piero y Debby", text: "Mira este recuerdo de nuestro matrimonio", url });
        return;
      } catch (error) {
        if (error instanceof Error && error.name === "AbortError") return;
      }
    }
    setShowOptions(value => !value);
  }
  async function copy() {
    const url = getUrl();
    try {
      await navigator.clipboard.writeText(url);
      setStatus("Enlace copiado");
    } catch {
      setManualUrl(url);
      setStatus("Selecciona y copia el enlace");
    }
  }

  return <div className="relative">
    <button type="button" aria-label={`Compartir ${type}`} onClick={() => void share()} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white/15 px-3 text-sm font-semibold text-white transition hover:bg-white/25 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white"><Share2 size={18} aria-hidden="true" /><span className="hidden sm:inline">Compartir</span></button>
    {showOptions && <div className="absolute right-0 top-full z-20 mt-2 w-56 rounded-2xl bg-white p-3 text-left text-[#27382d] shadow-xl">
      <a href={`https://wa.me/?text=${encodeURIComponent(`Mira este recuerdo de Piero y Debby: ${getUrl()}`)}`} target="_blank" rel="noreferrer" className="block rounded-lg px-3 py-2 text-sm font-semibold no-underline hover:bg-[#edf4ea] hover:no-underline">Compartir por WhatsApp</a>
      <button type="button" onClick={() => void copy()} className="block w-full rounded-lg px-3 py-2 text-left text-sm font-semibold hover:bg-[#edf4ea]">Copiar enlace</button>
      {status && <p role="status" className="px-3 py-1 text-xs text-[#52655a]">{status}</p>}
      {manualUrl && <input aria-label="Enlace para compartir" readOnly value={manualUrl} onFocus={event => event.currentTarget.select()} className="mt-1 w-full rounded border border-[#bdd0ba] p-2 text-xs" />}
    </div>}
  </div>;
}
