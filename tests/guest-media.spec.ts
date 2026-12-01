import { test, expect } from "@playwright/test";

test("loads more gallery photos as visitors scroll", async ({ page }) => {
  await page.route("**/api/fotos/galeria?*", route => {
    const index = Number(new URL(route.request().url()).searchParams.get("pagina"));
    const photos = Array.from({ length: index === 0 ? 48 : 3 }, (_, i) => ({
      id: `${index}-${i}`, url: "/gallery/CivilDP-327.webp", createdAt: "2026-01-01", guestName: null,
    }));
    return route.fulfill({ json: { photos, hasMore: index === 0 } });
  });
  await page.route("**/api/fotos/conteo", route => route.fulfill({ json: { photos: 51, videos: 0, galleryPhotos: 51 } }));
  await page.route("**/api/fotos/videos?*", route => route.fulfill({ json: { videos: [], hasMore: false } }));
  await page.goto("/fotos/galeria");
  await expect(page.getByRole("button", { name: "Ampliar foto" }).first()).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(page.getByRole("button", { name: "Ampliar foto" })).toHaveCount(51);
  await expect(page.getByText("51 fotos mostradas · 0 por mostrar")).toBeVisible();
  await page.getByRole("button", { name: "Ampliar foto" }).last().click();
  await expect(page.getByRole("dialog", { name: "Foto ampliada" })).toBeVisible();
});

test("limits concurrent uploads and allows failed files to be retried", async ({ page }) => {
  let requests = 0;
  let releaseFirstBatch!: () => void;
  const firstBatch = new Promise<void>(resolve => { releaseFirstBatch = resolve; });
  await page.route("**/api/fotos", async route => {
    requests++;
    if (requests <= 3) await firstBatch;
    await route.fulfill({ status: 503, json: { error: "Error de prueba" } });
  });
  await page.goto("/fotos");
  await page.getByLabel("Elegir fotos y videos").setInputFiles(
    Array.from({ length: 4 }, (_, index) => ({ name: `foto-${index}.jpg`, mimeType: "image/jpeg", buffer: Buffer.from("photo") })),
  );
  await page.getByRole("button", { name: "Compartir mis recuerdos" }).click();
  try {
    await expect.poll(() => requests).toBe(3);
  } finally {
    releaseFirstBatch();
  }
  await expect.poll(() => requests).toBe(4);
  await expect(page.getByText("Error de prueba")).toHaveCount(4);
  await page.getByRole("button", { name: "Reintentar archivos pendientes" }).click();
  await expect.poll(() => requests).toBe(8);
  await expect(page.getByRole("button", { name: "Reintentar archivos pendientes" })).toBeEnabled();
});

test("allows selecting a photo and a video together", async ({ page }) => {
  await page.goto("/fotos");
  await page.getByLabel("Elegir fotos y videos").setInputFiles([
    { name: "recuerdo.jpg", mimeType: "image/jpeg", buffer: Buffer.from("photo") },
    { name: "baile.mov", mimeType: "video/quicktime", buffer: Buffer.from("video") },
  ]);
  await expect(page.getByText("recuerdo.jpg")).toBeVisible();
  await expect(page.getByText("baile.mov")).toBeVisible();
  await expect(page.getByRole("button", { name: "Compartir mis recuerdos" })).toBeEnabled();
});

test("jumps straight to videos on desktop and mobile", async ({ page }) => {
  await page.route("**/api/fotos/galeria?*", route => {
    const index = Number(new URL(route.request().url()).searchParams.get("pagina"));
    const photos = Array.from({ length: 48 }, (_, i) => ({ id: `${index}-${i}`, url: "/gallery/CivilDP-327.webp", createdAt: "2026-01-01", guestName: null }));
    return route.fulfill({ json: { photos, hasMore: true } });
  });
  await page.route("**/api/fotos/conteo", route => route.fulfill({ json: { photos: 96, videos: 1, galleryPhotos: 96 } }));
  await page.route("**/api/fotos/videos?*", route => {
    const id = new URL(route.request().url()).searchParams.get("id");
    return route.fulfill({ json: id ? { url: "https://example.com/video.mp4" } : { videos: [{ id: "1", created_at: "2026-01-01" }], hasMore: false } });
  });
  for (const viewport of [{ width: 1440, height: 800 }, { width: 390, height: 700 }, { width: 320, height: 700 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/fotos/galeria");
    await expect(page.getByRole("button", { name: "Ampliar foto" }).first()).toBeVisible();
    const shortcut = page.getByRole("link", { name: "Ir a los videos" });
    await expect(shortcut).toBeInViewport();
    const shortcutBounds = await shortcut.boundingBox();
    const labelBounds = await page.getByText("Los recuerdos de todos").boundingBox();
    expect(shortcutBounds!.x).toBeGreaterThanOrEqual(labelBounds!.x + labelBounds!.width);
    expect(shortcutBounds!.y).toBeLessThan(labelBounds!.y + labelBounds!.height);
    expect(shortcutBounds!.height).toBeGreaterThanOrEqual(44);
    await shortcut.click();
    await expect(page.getByRole("heading", { name: "Videos compartidos" })).toBeInViewport();
    await expect(page.locator("#videos")).toBeFocused();
    await expect(page.getByRole("button", { name: "Reproducir video 1" })).toBeVisible();
    await page.waitForTimeout(500);
    await expect(page.getByRole("heading", { name: "Videos compartidos" })).toBeInViewport();
    await page.getByRole("button", { name: "Volver a fotos" }).click();
    await expect(page.locator("#fotos")).toBeFocused();
    await expect(page.getByRole("button", { name: "Ampliar foto" }).first()).toBeInViewport();
  }
});

test("loads all video pages automatically without a show more button", async ({ page }) => {
  await page.route("**/api/fotos/galeria?*", route => route.fulfill({ json: { photos: [], hasMore: false } }));
  await page.route("**/api/fotos/videos?*", async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.has("id")) return route.fulfill({ json: { url: "https://example.com/video.mp4" } });
    const index = Number(url.searchParams.get("pagina"));
    if (index > 0) await new Promise(resolve => setTimeout(resolve, 150));
    const videos = Array.from({ length: index < 2 ? 24 : 11 }, (_, i) => ({ id: `${index * 24 + i}`, created_at: "2026-01-01" }));
    return route.fulfill({ json: { videos, hasMore: index < 2 } });
  });
  await page.goto("/fotos/galeria");
  await expect(page.getByRole("button", { name: /^Reproducir video/ })).toHaveCount(59);
  await expect(page.getByRole("button", { name: "Ver más videos" })).toHaveCount(0);
  await expect(page.getByText("59 videos", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Reproducir video 59" }).click();
  await expect(page.getByRole("dialog", { name: "Videos compartidos" })).toBeVisible();
});

test("uses a lightweight poster and shows the video duration", async ({ page }) => {
  let mediaRequests = 0;
  await page.route("**/api/fotos/galeria?*", route => route.fulfill({ json: { photos: [], hasMore: false } }));
  await page.route("**/api/fotos/videos?*", route => {
    const id = new URL(route.request().url()).searchParams.get("id");
    if (id) { mediaRequests++; return route.fulfill({ json: { url: "https://example.com/video.mp4" } }); }
    return route.fulfill({ json: { videos: [{ id: "1", created_at: "2026-01-01", posterUrl: "/gallery/CivilDP-327.webp", durationSeconds: 125 }], hasMore: false } });
  });
  await page.goto("/fotos/galeria");
  const tile = page.getByRole("button", { name: "Reproducir video 1", exact: true });
  await tile.scrollIntoViewIfNeeded();
  await expect(tile.locator("img")).toBeVisible();
  await expect(tile.getByText("2:05")).toBeVisible();
  expect(mediaRequests).toBe(0);
});

test("swipes on the video to navigate without hijacking its controls", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.route("**/api/fotos/galeria?*", route => route.fulfill({ json: { photos: [], hasMore: false } }));
  await page.route("**/api/fotos/videos?*", route => {
    const id = new URL(route.request().url()).searchParams.get("id");
    return route.fulfill({ json: id ? { url: `https://example.com/${id}.mp4` } : { videos: [{ id: "1", created_at: "2026-01-01" }, { id: "2", created_at: "2026-01-01" }], hasMore: false } });
  });
  await page.goto("/fotos/galeria");
  await page.getByRole("button", { name: "Reproducir video 1", exact: true }).click();
  const video = page.getByRole("dialog", { name: "Videos compartidos" }).locator("video");
  await expect(video).toHaveAttribute("src", "https://example.com/1.mp4");
  async function swipe(yPosition: "controls" | "image") {
    await video.evaluate((element, position) => {
      const rect = element.getBoundingClientRect();
      const y = position === "controls" ? rect.bottom - 20 : rect.top + rect.height / 2;
      const start = new Touch({ identifier: 1, target: element, clientX: rect.right - 25, clientY: y });
      const end = new Touch({ identifier: 1, target: element, clientX: rect.left + 25, clientY: y });
      element.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [start], changedTouches: [start] }));
      element.dispatchEvent(new TouchEvent("touchend", { bubbles: true, touches: [], changedTouches: [end] }));
    }, yPosition);
  }
  await swipe("controls");
  await expect(video).toHaveAttribute("src", "https://example.com/1.mp4");
  await swipe("image");
  await expect(video).toHaveAttribute("src", "https://example.com/2.mp4");
});

test("keeps keyboard focus in the photo viewer and restores it on close", async ({ page }) => {
  await page.route("**/api/fotos/galeria?*", route => route.fulfill({ json: { photos: [{ id: "1", url: "/gallery/CivilDP-327.webp", createdAt: "2026-01-01", guestName: null }], hasMore: false } }));
  await page.route("**/api/fotos/videos?*", route => route.fulfill({ json: { videos: [], hasMore: false } }));
  await page.goto("/fotos/galeria");
  const tile = page.getByRole("button", { name: "Ampliar foto" });
  await tile.click();
  const dialog = page.getByRole("dialog", { name: "Foto ampliada" });
  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate(element => element.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(tile).toBeFocused();
});

test("opens videos with autoplay and navigates between pages", async ({ page }) => {
  await page.route("**/api/fotos/galeria?*", route => route.fulfill({ json: { photos: [], hasMore: false } }));
  await page.route("**/api/fotos/videos?*", route => {
    const url = new URL(route.request().url());
    const id = url.searchParams.get("id");
    const index = Number(url.searchParams.get("pagina"));
    return route.fulfill({ json: id ? { url: `https://example.com/${id}.mp4` } : { videos: [{ id: String(index + 1), created_at: "2026-01-01" }], hasMore: index === 0 } });
  });
  await page.goto("/fotos/galeria");
  const tile = page.getByRole("button", { name: "Reproducir video 1" });
  await expect(tile.locator("video")).toHaveCount(1);
  await tile.click();
  await expect(tile.locator("video")).toHaveCount(0);
  const dialog = page.getByRole("dialog", { name: "Videos compartidos" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveCSS("background-color", "rgb(16, 26, 20)");
  const video = dialog.locator("video");
  await expect(video).toHaveJSProperty("muted", false);
  await expect(video).toHaveAttribute("src", "https://example.com/1.mp4");
  await expect(dialog.getByRole("link", { name: "Abrir video original" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Video siguiente" }).click();
  await expect(video).toHaveAttribute("src", "https://example.com/2.mp4");
  await expect(video).toHaveJSProperty("muted", false);
  await page.keyboard.press("ArrowLeft");
  await expect(video).toHaveAttribute("src", "https://example.com/1.mp4");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(tile).toBeFocused();
  await expect(tile.locator("video")).toHaveCount(1);
});

test("does not expose the original when a playback copy is unavailable", async ({ page }) => {
  await page.route("**/api/fotos/galeria?*", route => route.fulfill({ json: { photos: [], hasMore: false } }));
  await page.route("**/api/fotos/videos?*", route => {
    const id = new URL(route.request().url()).searchParams.get("id");
    return id ? route.fulfill({ status: 404, json: { error: "Este video aún se está preparando para la galería." } }) : route.fulfill({ json: { videos: [{ id: "1", created_at: "2026-01-01" }], hasMore: false } });
  });
  await page.goto("/fotos/galeria");
  await page.getByRole("button", { name: "Reproducir video 1" }).click();
  const dialog = page.getByRole("dialog", { name: "Videos compartidos" });
  await expect(dialog.getByRole("alert")).toContainText("Este video aún se está preparando para la galería.");
  await expect(dialog.locator("video")).toHaveCount(0);
  await expect(dialog.getByRole("link")).toHaveCount(0);
});

test("shares a photo link that opens the selected photo directly", async ({ page }) => {
  const shareId = "e34c5b27-f663-4a45-882e-9c0577b6e962";
  await page.addInitScript(() => { Object.defineProperty(navigator, "share", { value: undefined }); });
  await page.route("**/api/fotos/galeria?*", route => {
    const id = new URL(route.request().url()).searchParams.get("id");
    const photo = { id: "preview-id", shareId, url: "/gallery/CivilDP-327.webp", createdAt: "2026-01-01", guestName: null };
    return route.fulfill({ json: id ? { photo } : { photos: [photo], hasMore: false } });
  });
  await page.route("**/api/fotos/videos?*", route => route.fulfill({ json: { videos: [], hasMore: false } }));
  await page.goto("/fotos/galeria");
  await page.getByRole("button", { name: "Ampliar foto" }).click();
  await page.getByRole("button", { name: "Compartir foto" }).click();
  const whatsapp = page.getByRole("link", { name: "Compartir por WhatsApp" });
  const href = await whatsapp.getAttribute("href");
  const text = new URL(href!).searchParams.get("text")!;
  expect(text).toContain(`?foto=${shareId}`);
  await page.goto(`/fotos/galeria?foto=${shareId}`);
  await expect(page.getByRole("dialog", { name: "Foto ampliada" })).toBeVisible();
  await expect(page.getByRole("img", { name: /Foto .* de la galería|Foto compartida/ })).toBeVisible();
});

test("continues browsing from a shared photo on a later page", async ({ page }) => {
  const shareId = "e34c5b27-f663-4a45-882e-9c0577b6e962";
  const photo = (id: string) => ({ id, shareId, url: "/gallery/CivilDP-327.webp", createdAt: "2026-01-01", guestName: null });
  await page.route("**/api/fotos/galeria?*", route => {
    const query = new URL(route.request().url()).searchParams;
    if (query.has("id")) return route.fulfill({ json: { photo: photo("shared") } });
    const index = Number(query.get("pagina"));
    return route.fulfill({ json: index === 0 ? { photos: [photo("first")], hasMore: true } : { photos: [photo("shared"), photo("next")], hasMore: false } });
  });
  await page.route("**/api/fotos/videos?*", route => route.fulfill({ json: { videos: [], hasMore: false } }));
  await page.goto(`/fotos/galeria?foto=${shareId}`);
  const dialog = page.getByRole("dialog", { name: "Foto ampliada" });
  await expect(dialog).toBeVisible();
  const next = dialog.getByRole("button", { name: "Foto siguiente" });
  await expect(next).toBeEnabled();
  await next.click();
  await expect(dialog.getByRole("img", { name: "Foto 3 de la galería" })).toBeVisible();
});

test("shares a video link that opens the selected video directly", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const id = "e34c5b27-f663-4a45-882e-9c0577b6e962";
  await page.addInitScript(() => { Object.defineProperty(navigator, "share", { value: undefined }); });
  await page.route("**/api/fotos/galeria?*", route => route.fulfill({ json: { photos: [], hasMore: false } }));
  await page.route("**/api/fotos/videos?*", route => {
    const videoId = new URL(route.request().url()).searchParams.get("id");
    return route.fulfill({ json: videoId ? { url: "https://example.com/video.mp4" } : { videos: [{ id, created_at: "2026-01-01" }], hasMore: false } });
  });
  await page.goto("/fotos/galeria");
  await page.getByRole("button", { name: "Reproducir video 1" }).click();
  await page.getByRole("button", { name: "Compartir video" }).click();
  const whatsapp = page.getByRole("link", { name: "Compartir por WhatsApp" });
  const bounds = await whatsapp.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(320);
  const href = await whatsapp.getAttribute("href");
  expect(new URL(href!).searchParams.get("text")).toContain(`?video=${id}`);
  await page.goto(`/fotos/galeria?video=${id}`);
  const dialog = page.getByRole("dialog", { name: "Videos compartidos" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("video")).toHaveAttribute("src", "https://example.com/video.mp4");
});

test("uses the device share menu for a video", async ({ page }) => {
  const id = "e34c5b27-f663-4a45-882e-9c0577b6e962";
  await page.setViewportSize({ width: 320, height: 700 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: async (data: ShareData) => { (window as unknown as { sharedUrl: string }).sharedUrl = data.url || ""; } });
  });
  await page.route("**/api/fotos/galeria?*", route => route.fulfill({ json: { photos: [], hasMore: false } }));
  await page.route("**/api/fotos/videos?*", route => {
    const videoId = new URL(route.request().url()).searchParams.get("id");
    return route.fulfill({ json: videoId ? { url: "https://example.com/video.mp4" } : { videos: [{ id, created_at: "2026-01-01" }], hasMore: false } });
  });
  await page.goto("/fotos/galeria");
  await page.getByRole("button", { name: "Reproducir video 1" }).click();
  await page.getByRole("button", { name: "Compartir video" }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { sharedUrl: string }).sharedUrl)).toContain(`?video=${id}`);
});

test("offers playback with sound when autoplay is blocked", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = function () {
      return Promise.reject(new DOMException("Autoplay blocked", "NotAllowedError"));
    };
  });
  await page.route("**/api/fotos/galeria?*", route => route.fulfill({ json: { photos: [], hasMore: false } }));
  await page.route("**/api/fotos/videos?*", route => {
    const url = new URL(route.request().url());
    return route.fulfill({ json: url.searchParams.has("id") ? { url: "https://example.com/1.mp4" } : { videos: [{ id: "1", created_at: "2026-01-01" }], hasMore: false } });
  });
  await page.goto("/fotos/galeria");
  await page.getByRole("button", { name: "Reproducir video 1" }).click();
  const dialog = page.getByRole("dialog", { name: "Videos compartidos" });
  const retry = dialog.getByRole("button", { name: "Reproducir con sonido" });
  await expect(retry).toBeVisible();
  await expect(dialog.locator("video")).toHaveJSProperty("muted", false);
  await page.evaluate(() => { HTMLMediaElement.prototype.play = () => Promise.resolve(); });
  await retry.click();
  await expect(retry).toBeHidden();
});

test("keeps portrait and landscape videos inside the viewer on desktop and mobile", async ({ page }) => {
  await page.goto("/fotos/galeria");
  const clips = await page.evaluate(async () => {
    async function makeClip(width: number, height: number) {
      const canvas = document.createElement("canvas");
      canvas.width = width; canvas.height = height;
      const context = canvas.getContext("2d")!;
      context.fillStyle = "#385b45"; context.fillRect(0, 0, width, height);
      const stream = canvas.captureStream(10);
      const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
      const chunks: Blob[] = [];
      recorder.ondataavailable = event => chunks.push(event.data);
      const stopped = new Promise<void>(resolve => { recorder.onstop = () => resolve(); });
      recorder.start();
      await new Promise(resolve => setTimeout(resolve, 250));
      recorder.stop();
      await stopped;
      stream.getTracks().forEach(track => track.stop());
      return Array.from(new Uint8Array(await new Blob(chunks, { type: "video/webm" }).arrayBuffer()));
    }
    return [await makeClip(640, 360), await makeClip(360, 640)];
  });
  await page.route("**/api/fotos/galeria?*", route => route.fulfill({ json: { photos: [], hasMore: false } }));
  await page.route("**/api/fotos/videos?*", route => {
    const id = new URL(route.request().url()).searchParams.get("id");
    return route.fulfill({ json: id ? { url: `/test-video-${id}.webm` } : { videos: [{ id: "1", created_at: "2026-01-01" }, { id: "2", created_at: "2026-01-01" }], hasMore: false } });
  });
  await page.route("**/test-video-*.webm", route => {
    const index = route.request().url().includes("-1.webm") ? 0 : 1;
    return route.fulfill({ contentType: "video/webm", body: Buffer.from(clips[index]!) });
  });
  for (const viewport of [{ width: 1440, height: 800 }, { width: 390, height: 700 }, { width: 700, height: 390 }]) {
    await page.setViewportSize(viewport);
    await page.goto("/fotos/galeria");
    await page.getByRole("button", { name: "Reproducir video 1" }).click();
    const dialog = page.getByRole("dialog", { name: "Videos compartidos" });
    for (let index = 0; index < 2; index++) {
      const video = dialog.locator("video");
      await expect.poll(() => video.evaluate(element => (element as HTMLVideoElement).videoWidth)).toBe(index === 0 ? 640 : 360);
      const bounds = await video.boundingBox();
      const heading = await dialog.getByText("Videos compartidos").boundingBox();
      const footer = await dialog.getByText("Usa las flechas para recorrer los videos").boundingBox();
      expect(bounds!.y).toBeGreaterThanOrEqual(heading!.y + heading!.height);
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(footer!.y);
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width);
      if (index === 0) await dialog.getByRole("button", { name: "Video siguiente" }).click();
    }
    await dialog.getByRole("button", { name: "Cerrar video" }).click();
  }
});

test("keeps the upload page within a narrow phone viewport after choosing files", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/fotos");
  const picker = page.getByLabel("Elegir fotos y videos");
  await picker.setInputFiles([
    { name: `${"recuerdo".repeat(25)}.jpg`, mimeType: "image/jpeg", buffer: Buffer.from("photo") },
    { name: `${"matrimonio".repeat(20)}.mov`, mimeType: "video/quicktime", buffer: Buffer.from("video") },
  ]);
  await expect(page.getByText("Archivos seleccionados")).toBeVisible();
  const share = page.getByRole("button", { name: "Compartir mis recuerdos" });
  await share.scrollIntoViewIfNeeded();
  await expect(share).toBeInViewport();
  const dimensions = await page.evaluate(() => {
    const section = document.querySelector('[aria-labelledby="upload-title"]')!;
    const textInput = document.querySelector('#guest-name')!;
    const fileInput = document.querySelector('#photo-files')!;
    const rect = section.getBoundingClientRect();
    return { viewport: document.documentElement.clientWidth, documentWidth: document.documentElement.scrollWidth, left: rect.left, right: rect.right, textFont: parseFloat(getComputedStyle(textInput).fontSize), fileFont: parseFloat(getComputedStyle(fileInput).fontSize) };
  });
  expect(dimensions.documentWidth).toBeLessThanOrEqual(dimensions.viewport);
  expect(dimensions.left).toBeGreaterThanOrEqual(0);
  expect(dimensions.right).toBeLessThanOrEqual(dimensions.viewport);
  expect(dimensions.textFont).toBeGreaterThanOrEqual(16);
  expect(dimensions.fileFont).toBeGreaterThanOrEqual(16);
});
