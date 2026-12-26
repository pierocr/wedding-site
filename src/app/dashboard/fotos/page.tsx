import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, ArrowUpRight, QrCode } from "lucide-react";
import { hasDashboardAccess } from "@/lib/dashboardAccess";
import { GUEST_PHOTOS_URL, guestPhotosQrDataUrl } from "@/lib/guestPhotosQr";
import { getMediaInventory } from "./inventory";
import { MediaLibrary } from "./MediaLibrary";
import { DownloadAll } from "./DownloadAll";

export const dynamic = "force-dynamic";
export const metadata = { title: "Fotos y videos de invitados", robots: { index: false, follow: false } };

export default async function GuestPhotosDashboard() {
  if (!(await hasDashboardAccess())) redirect("/dashboard");
  const [qr, items] = await Promise.all([guestPhotosQrDataUrl(), getMediaInventory().catch(() => null)]);
  return (
    <div className="min-h-screen bg-[#f8f6f0] px-4 py-6 text-[#26382c] sm:px-8 sm:py-9">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm font-medium text-[#365741]">
          <Link href="/dashboard" className="inline-flex min-h-10 items-center gap-2">
            <ArrowLeft size={16} /> Volver al dashboard
          </Link>
          <Link href="/fotos/galeria" className="inline-flex min-h-10 items-center gap-1.5">
            Ver galería <ArrowUpRight size={16} />
          </Link>
        </div>
        <header className="mb-4 mt-3 flex flex-wrap items-center justify-between gap-4 sm:mb-7 sm:mt-6">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[.2em] text-[#677b66]">Piero &amp; Debby</p>
            <h1 className="mt-2 !font-serif text-[1.6rem] font-normal sm:text-4xl">Fotos y videos de invitados</h1>
          </div>
          <div className="flex flex-wrap items-start gap-2">
            <details className="group relative">
              <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-lg border border-[#cbd7c9] bg-white px-3 text-sm font-semibold hover:bg-[#edf1e9] [&::-webkit-details-marker]:hidden">
                <QrCode size={17} /> Código QR
              </summary>
              <div className="absolute left-0 z-20 mt-2 w-72 max-w-[calc(100vw-2rem)] rounded-2xl border bg-white p-5 text-center shadow-xl lg:left-auto lg:right-0">
                <h2 className="!font-serif text-xl font-normal">El QR de sus recuerdos</h2>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={qr} alt="Código QR para subir fotos y videos" className="mx-auto my-3 w-44" />
                <Link className="break-all text-xs underline" href="/fotos">
                  {GUEST_PHOTOS_URL}
                </Link>
                <a
                  href={qr}
                  download="qr-fotos-piero-debby.png"
                  className="mt-4 block rounded-lg bg-[#365741] px-4 py-2 text-sm font-semibold text-white"
                >
                  Descargar QR
                </a>
              </div>
            </details>
            <DownloadAll disabled={!items?.length} />
          </div>
        </header>
        {items ? (
          <MediaLibrary items={items} />
        ) : (
          <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-800">
            No pudimos cargar los archivos. Actualiza la página para volver a intentarlo.
          </p>
        )}
      </div>
    </div>
  );
}
