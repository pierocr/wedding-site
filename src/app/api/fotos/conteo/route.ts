import { getSupabaseAdmin } from "@/lib/supabaseAdmin";
import { PHOTO_PREVIEW_BUCKET } from "@/lib/guestPhotos";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const admin = getSupabaseAdmin();
    const count = (type: string) => admin.from("wedding_guest_photos")
      .select("id", { count: "exact", head: true })
      .like("content_type", `${type}/%`)
      .not("completed_at", "is", null);
    const countGalleryPhotos = async () => {
      const storage = admin.storage.from(PHOTO_PREVIEW_BUCKET);
      let total = 0;
      let offset = 0;
      while (true) {
        const { data, error } = await storage.list("", { limit: 1000, offset, sortBy: { column: "created_at", order: "desc" } });
        if (error) throw error;
        const files = data ?? [];
        total += files.filter(file => file.id && /\.(jpe?g|png|heic|heif|webp)$/i.test(file.name)).length;
        if (files.length < 1000) return total;
        offset += files.length;
      }
    };
    const [photos, videos, galleryPhotos] = await Promise.all([count("image"), count("video"), countGalleryPhotos()]);
    if (photos.error || videos.error || photos.count === null || videos.count === null) throw photos.error || videos.error || new Error("Count unavailable");
    return Response.json({ photos: photos.count, videos: videos.count, galleryPhotos }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Could not count guest media", error);
    return Response.json({ error: "No pudimos obtener las cantidades." }, { status: 503, headers: { "Cache-Control": "no-store" } });
  }
}
