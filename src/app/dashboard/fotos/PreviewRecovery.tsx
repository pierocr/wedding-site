"use client";

import { useState } from "react";

export function PreviewRecovery({ count, onRefresh }: { count: number; onRefresh: () => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function process() {
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/dashboard/fotos/procesar", { method: "POST" });
      if (!response.ok) throw new Error();
      const data = (await response.json()) as { processed: number; completed: number };
      setMessage(
        data.processed
          ? `Se prepararon ${data.completed} de ${data.processed} vistas previas. Puedes volver a intentarlo en unos minutos.`
          : "No hay vistas previas pendientes.",
      );
      onRefresh();
    } catch {
      setMessage("No pudimos procesar los archivos. Vuelve a intentarlo.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mb-5">
      <button
        type="button"
        onClick={process}
        disabled={busy}
        className="rounded-lg border border-[#cbd7c9] px-4 py-2 text-sm font-semibold disabled:opacity-50"
      >
        {busy ? "Preparando archivos…" : "Preparar vistas previas pendientes (" + count + ")"}
      </button>
      {message && (
        <p role="status" className="mt-2 text-xs text-[#526b56]">
          {message}
        </p>
      )}
    </div>
  );
}
