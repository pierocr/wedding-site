import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { deleteGuestMedia } from "../src/app/dashboard/fotos/eliminar/deleteGuestMedia";
import { isDashboardOrigin } from "../src/app/dashboard/fotos/sameOrigin";
import {
  PHOTO_BUCKET,
  PHOTO_PREVIEW_BUCKET,
  VIDEO_PLAYBACK_BUCKET,
  VIDEO_POSTER_BUCKET,
} from "../src/lib/guestPhotos";

const id = "00000000-0000-4000-8000-000000000001";
const confirmed = { id, name: "recuerdo.mov", deleteOriginal: true, confirmed: true };

// Only exercise the SDK against an in-memory transport. Never send a real DELETE.
function fixture({ video = true, fail = false, locked = false } = {}) {
  const removed: string[] = [];
  const row = {
    id,
    original_name: confirmed.name,
    content_type: video ? "video/quicktime" : "image/jpeg",
    object_path: id + (video ? ".mov" : ".jpg"),
    preview_status: "pending",
    preview_attempted_at: null,
  };
  const client = createClient("https://storage.invalid", "test", {
    auth: { persistSession: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input));
        const method = init?.method;
        if (url.pathname === "/rest/v1/wedding_guest_photos") {
          expect(url.searchParams.get("id")).toBe("eq." + id);
          if (method === "DELETE") {
            expect(url.searchParams.has("preview_attempted_at")).toBe(true);
            removed.push("row");
            return Response.json({ id });
          }
          if (method === "PATCH" && locked) return Response.json([]);
          return Response.json([row]);
        }
        const bucket = url.pathname.split("/").at(-1);
        if (method === "POST" && bucket === VIDEO_POSTER_BUCKET)
          return Response.json([id + ".jpg", id + "-123.jpg", id + "-other.jpg"].map((name) => ({ name })));
        if (method === "POST" && bucket === PHOTO_BUCKET) return Response.json([{ name: row.object_path }]);
        if (method === "DELETE") {
          if (fail) return Response.json({ message: "unavailable" }, { status: 400 });
          for (const path of JSON.parse(String(init?.body)).prefixes) removed.push(bucket + "/" + path);
          return Response.json([]);
        }
        throw new Error("Unexpected request");
      },
    },
  });
  return { client, removed };
}

test("requires explicit confirmation, a matching name and an idle upload", async () => {
  const { client, removed } = fixture({ locked: true });
  for (const body of [
    null,
    { ...confirmed, confirmed: undefined },
    { ...confirmed, confirmed: false },
    { ...confirmed, id: "../photo" },
  ])
    expect((await deleteGuestMedia(client, body)).status).toBe(400);
  for (const body of [{ ...confirmed, name: "another.mov" }, { ...confirmed, deleteOriginal: false }, confirmed])
    expect((await deleteGuestMedia(client, body)).status).toBe(409);
  expect(removed).toEqual([]);
});

test("deletes only the selected video, all its posters and its row", async () => {
  const { client, removed } = fixture();
  expect((await deleteGuestMedia(client, confirmed)).status).toBe(200);
  expect(removed).toEqual([
    VIDEO_POSTER_BUCKET + "/" + id + ".jpg",
    VIDEO_POSTER_BUCKET + "/" + id + "-123.jpg",
    VIDEO_PLAYBACK_BUCKET + "/" + id + ".mp4",
    PHOTO_BUCKET + "/" + id + ".mov",
    "row",
  ]);
});

test("deletes the gallery preview before a photo and keeps the original on preview failure", async () => {
  for (const fail of [true, false]) {
    const { client, removed } = fixture({ video: false, fail });
    expect((await deleteGuestMedia(client, confirmed)).status).toBe(fail ? 503 : 200);
    expect(removed).toEqual(
      fail ? [] : [PHOTO_PREVIEW_BUCKET + "/" + id + ".webp", PHOTO_BUCKET + "/" + id + ".jpg", "row"],
    );
  }
});

test("checks the dashboard host, port and browser origin", () => {
  const allowed = (origin: string, site = "same-origin") =>
    isDashboardOrigin(
      new Request("http://localhost:3000/dashboard/fotos/eliminar", {
        headers: { host: "127.0.0.1:3000", origin, "sec-fetch-site": site },
      }),
    );
  expect(allowed("http://127.0.0.1:3000")).toBe(true);
  expect(allowed("https://other.invalid")).toBe(false);
  expect(allowed("http://127.0.0.1:3001")).toBe(false);
  expect(allowed("http://127.0.0.1:3000", "cross-site")).toBe(false);
  expect(allowed("null")).toBe(false);
});
