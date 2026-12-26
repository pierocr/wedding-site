import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { PHOTO_BUCKET, PHOTO_PREVIEW_BUCKET, VIDEO_PLAYBACK_BUCKET, VIDEO_POSTER_BUCKET } from "@/lib/guestPhotos";

const confirmation = z
  .object({
    id: z.uuid(),
    name: z.string().min(1),
    deleteOriginal: z.boolean(),
    confirmed: z.literal(true),
  })
  .strict();

function failure(error: string, status: number) {
  return Response.json({ error }, { status });
}

export async function deleteGuestMedia(admin: SupabaseClient, body: unknown) {
  const input = confirmation.safeParse(body);
  if (!input.success) return failure("Confirma qué archivo quieres eliminar.", 400);

  const { id, name, deleteOriginal } = input.data;
  const table = () => admin.from("wedding_guest_photos");
  const { data: row, error } = await table()
    .select("original_name,object_path,content_type,preview_status,preview_attempted_at")
    .eq("id", id)
    .maybeSingle();
  if (error) return failure("No pudimos consultar el archivo.", 503);
  if (!row) return failure("El registro ya no existe. Actualiza la lista.", 404);
  if (
    row.original_name !== name ||
    !row.object_path.startsWith(id + ".") ||
    !/^[a-f0-9-]{36}\.[a-z0-9]+$/i.test(row.object_path)
  ) {
    return failure("El archivo no coincide con la confirmación. Actualiza la lista.", 409);
  }

  // A previously empty reservation might have received its upload while the dialog was open.
  if (!deleteOriginal) {
    const originals = await admin.storage.from(PHOTO_BUCKET).list("", { search: row.object_path });
    if (originals.error) return failure("No pudimos comprobar el estado de la subida.", 503);
    if (originals.data.some((file) => file.name === row.object_path))
      return failure("La subida ya tiene un archivo. Actualiza la lista antes de eliminarlo.", 409);
  }

  // Use the same processing lease as the preview workers to avoid recreating a file mid-delete.
  const now = new Date();
  const stale = new Date(now.getTime() - 10 * 60_000).toISOString();
  const { data: claim, error: claimError } = await table()
    .update({ preview_status: "processing", preview_attempted_at: now.toISOString() })
    .eq("id", id)
    .eq("preview_status", row.preview_status)
    .eq("object_path", row.object_path)
    .or(`preview_status.neq.processing,preview_attempted_at.is.null,preview_attempted_at.lt.${stale}`)
    .select("id")
    .maybeSingle();
  if (claimError) return failure("No pudimos iniciar la eliminación.", 503);
  if (!claim)
    return failure("El archivo está cambiando o en proceso. Actualiza la lista y vuelve a intentarlo.", 409);

  async function remove(bucket: string, paths: string[]) {
    if (!paths.length) return;
    const result = await admin.storage.from(bucket).remove(paths);
    if (result.error) throw result.error;
  }

  try {
    // Remove gallery copies first. Keep the record until Storage succeeds so a partial delete is retryable.
    if (row.content_type.startsWith("video/")) {
      const posters = await admin.storage.from(VIDEO_POSTER_BUCKET).list("", { search: id, limit: 1000 });
      if (posters.error) throw posters.error;
      const pattern = new RegExp("^" + id + "(-[0-9]+)?\\.jpg$");
      await remove(
        VIDEO_POSTER_BUCKET,
        posters.data.map((file) => file.name).filter((path) => pattern.test(path)),
      );
      await remove(VIDEO_PLAYBACK_BUCKET, [id + ".mp4"]);
    } else {
      await remove(PHOTO_PREVIEW_BUCKET, [id + ".webp"]);
    }
    if (deleteOriginal) await remove(PHOTO_BUCKET, [row.object_path]);
    const result = await table()
      .delete()
      .eq("id", id)
      .eq("preview_attempted_at", now.toISOString())
      .select("id")
      .single();
    if (result.error || !result.data) throw new Error("Registry cleanup failed");
    return Response.json({ deleted: id });
  } catch {
    await table()
      .update({ preview_status: row.preview_status, preview_attempted_at: row.preview_attempted_at })
      .eq("id", id)
      .eq("preview_attempted_at", now.toISOString());
    return failure(
      "No se completó la eliminación. Algunas copias podrían haberse eliminado. Actualiza la lista y vuelve a intentarlo.",
      503,
    );
  }
}
