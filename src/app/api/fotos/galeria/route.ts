import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { PHOTO_PREVIEW_BUCKET } from "@/lib/guestPhotos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const PAGE_SIZE = 48;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const sharedId = params.get("id");
  if (sharedId) {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sharedId)) return Response.json({ error: "Solicitud inválida." }, { status: 400 });
    try {
      const admin = getSupabaseAdmin();
      const storage = admin.storage.from(PHOTO_PREVIEW_BUCKET);
      const filename = `${sharedId}.webp`;
      const [files, record] = await Promise.all([
        storage.list("", { search: filename, limit: 100 }),
        admin.from("wedding_guest_photos").select("guest_name").eq("id", sharedId).maybeSingle(),
      ]);
      if (files.error || record.error) throw files.error || record.error;
      const file = files.data.find(item => item.name === filename && item.id);
      if (!file) return Response.json({ error: "Foto no disponible." }, { status: 404 });
      const signed = await storage.createSignedUrl(filename, 600);
      if (signed.error || !signed.data) throw signed.error || new Error("No signed URL");
      return Response.json({ photo: { id: file.id, shareId: sharedId, url: signed.data.signedUrl, createdAt: file.created_at, guestName: record.data?.guest_name || null } }, { headers: { "Cache-Control": "no-store" } });
    } catch {
      return Response.json({ error: "No pudimos abrir esta foto." }, { status: 503, headers: { "Cache-Control": "no-store" } });
    }
  }
  const pageValue = params.get("pagina") ?? "0";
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
      return signedUrl ? [{ id: file.id, shareId: file.name.replace(/\.[^.]+$/, ""), url: signedUrl, createdAt: file.created_at, guestName: names.get(file.name.replace(/\.[^.]+$/, "")) || null }] : [];
    });
    return Response.json({ photos, hasMore: (files?.length ?? 0) === PAGE_SIZE }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not load guest photo gallery", error);
    return Response.json({ error: "No pudimos cargar las fotos. Inténtalo nuevamente." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
