import ffmpeg from "ffmpeg-static";
import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";

const MAX_OUTPUT_BYTES = 440 * 1024 * 1024;
const PROCESS_TIMEOUT_MS = 240_000;

// Never include stderr in logs: an input URL can contain a temporary signature.
function runFfmpeg(args: string[], acceptFailure = false): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!ffmpeg) { reject(new Error("Video processor is unavailable")); return; }
    const child = spawn(ffmpeg, ["-hide_banner", "-nostdin", ...args], { stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), PROCESS_TIMEOUT_MS);
    child.stderr.on("data", chunk => { stderr = (stderr + String(chunk)).slice(-100_000); });
    child.on("error", () => { clearTimeout(timer); reject(new Error("Could not start video processor")); });
    child.on("close", code => {
      clearTimeout(timer);
      if (code === 0 || (acceptFailure && code === 1)) resolve(stderr);
      else reject(new Error("Video processing did not complete"));
    });
  });
}

export async function probeVideo(input: string, format?: "mov" | "matroska") {
  const options = format ? ["-protocol_whitelist", "https,tls,tcp,http", "-f", format] : [];
  const output = await runFfmpeg([...options, "-i", input], true);
  const match = /Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(output);
  if (!match || !/Stream #\S+.*Video:/.test(output)) throw new Error("Unsupported video format");
  return { duration: Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]), audio: /Stream #\S+.*Audio:/.test(output) };
}

export async function transcodeVideo(source: string, contentType: string, output: string) {
  const format = contentType === "video/webm" ? "matroska" : "mov";
  const original = await probeVideo(source, format);
  await runFfmpeg([
    "-v", "error", "-protocol_whitelist", "https,tls,tcp,http", "-f", format, "-i", source,
    "-map", "0:v:0", "-map", "0:a:0?",
    "-vf", "scale=w='if(gte(iw,ih),min(1920,iw),min(1080,iw))':h='if(gte(iw,ih),min(1080,ih),min(1920,ih))':force_original_aspect_ratio=decrease:force_divisible_by=2",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "24", "-maxrate", "4M", "-bufsize", "8M",
    "-c:a", "aac", "-b:a", "128k", "-map_metadata", "-1", "-movflags", "+faststart", "-fs", String(MAX_OUTPUT_BYTES), "-y", output,
  ]);
  const file = await stat(output);
  const converted = await probeVideo(output);
  if (file.size <= 0 || file.size >= MAX_OUTPUT_BYTES || Math.abs(converted.duration - original.duration) > Math.max(0.5, original.duration * 0.01) || (original.audio && !converted.audio)) throw new Error("Optimized video failed validation");
  return { duration: converted.duration, size: file.size };
}

export async function createVideoPoster(video: string, duration: number, output: string) {
  await runFfmpeg(["-v", "error", "-ss", String(Math.min(0.5, duration / 4)), "-i", video, "-frames:v", "1", "-vf", "scale=640:640:force_original_aspect_ratio=decrease", "-y", output]);
}
