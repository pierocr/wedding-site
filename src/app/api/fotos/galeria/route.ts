import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { PHOTO_PREVIEW_BUCKET } from "@/lib/guestPhotos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const PAGE_SIZE = 48;

export async function GET(request: Request) {
  const pageValue = new URL(request.url).searchParams.get("pagina") ?? "0";
  if (!/^\d{1,4}$/.test(pageValue)) return Response.json({ error: "Página inválida." }, { status: 400 });
  const page = Number(pageValue);
  try {
    const admin = getSupabaseAdmin();
    const storage = admin.storage.from(PHOTO_PREVIEW_BUCKET);
    const { data: files, error } = await storage.list("", {
      limit: PAGE_SIZE,
      offset: page * PAGE_SIZE,
      sortBy: { column: "created_at", order: "desc" },
    });
    if (error) throw error;
    const images = (files ?? []).filter(file => file.id && /\.(jpe?g|png|heic|heif|webp)$/i.test(file.name));
    if (!images.length) return Response.json({ photos: [], hasMore: (files?.length ?? 0) === PAGE_SIZE }, { headers: { "Cache-Control": "no-store" } });
    // Preview filenames contain the upload's database ID; the storage object ID is different.
    const uploadIds = images.map(file => file.name.replace(/\.[^.]+$/, "")).filter(id => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id));
    const [{ data: urls, error: signedError }, namesResult] = await Promise.all([
      storage.createSignedUrls(images.map(file => file.name), 600),
      uploadIds.length ? admin.from("wedding_guest_photos").select("id,guest_name").in("id", uploadIds) : Promise.resolve({ data: [], error: null }),
    ]);
    if (signedError || !urls) throw signedError || new Error("No signed URLs");
    if (namesResult.error) console.error("Could not load guest photo names", namesResult.error);
    const names = new Map((namesResult.data ?? []).map(item => [item.id, item.guest_name]));
    const photos = images.flatMap((file, index) => {
      const signedUrl = urls[index]?.signedUrl;
      return signedUrl ? [{ id: file.id, url: signedUrl, createdAt: file.created_at, guestName: names.get(file.name.replace(/\.[^.]+$/, "")) || null }] : [];
    });
    return Response.json({ photos, hasMore: (files?.length ?? 0) === PAGE_SIZE }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load guest photo gallery", error);
    return Response.json({ error: "No pudimos cargar las fotos. Inténtalo nuevamente." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
