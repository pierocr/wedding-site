import { test, expect } from "@playwright/test";
import ffmpeg from "ffmpeg-static";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createVideoPoster, transcodeVideo } from "../src/lib/videoTranscode";

test("converts a video with audio to a streamable MP4 and poster", async () => {
  expect(ffmpeg).toBeTruthy();
  const dir = await mkdtemp(join(tmpdir(), "video-transcode-test-"));
  const input = join(dir, "source.mp4");
  const output = join(dir, "playback.mp4");
  const poster = join(dir, "poster.jpg");
  const generate = spawnSync(ffmpeg!, ["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=360x640:rate=10", "-f", "lavfi", "-i", "sine=frequency=440", "-t", "2", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-movflags", "+faststart", "-y", input], { encoding: "utf8" });
  expect(generate.status, generate.stderr).toBe(0);
  const source = await readFile(input);
  const server = createServer((request, response) => {
    const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range || "");
    if (range) {
      const start = Number(range[1]);
      const end = range[2] ? Number(range[2]) : source.length - 1;
      response.writeHead(206, { "Content-Range": `bytes ${start}-${end}/${source.length}`, "Accept-Ranges": "bytes", "Content-Length": end - start + 1, "Content-Type": "video/mp4" });
      response.end(source.subarray(start, end + 1));
    } else {
      response.writeHead(200, { "Content-Length": source.length, "Accept-Ranges": "bytes", "Content-Type": "video/mp4" });
      response.end(source);
    }
  });
  try {
    await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server unavailable");
    const result = await transcodeVideo(`http://127.0.0.1:${address.port}/source.mp4`, "video/mp4", output);
    await createVideoPoster(output, result.duration, poster);
    const bytes = await readFile(output);
    const image = await readFile(poster);
    expect(result.duration).toBeCloseTo(2, 0);
    expect(bytes.indexOf("moov")).toBeGreaterThan(0);
    expect(bytes.indexOf("moov")).toBeLessThan(bytes.indexOf("mdat"));
    expect(image.length).toBeGreaterThan(1000);
    const details = spawnSync(ffmpeg!, ["-hide_banner", "-i", output], { encoding: "utf8" }).stderr;
    expect(details).toMatch(/Video: h264/);
    expect(details).toMatch(/Audio: aac/);
    expect(details).toContain("360x640");
  } finally {
    server.close();
    await rm(dir, { recursive: true, force: true });
  }
});
