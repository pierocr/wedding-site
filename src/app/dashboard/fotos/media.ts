export type MediaItem = {
  id: string;
  name: string;
  guest: string;
  createdAt: string;
  size: number;
  video: boolean;
  confirmed: boolean;
  hasOriginal: boolean;
  thumbnail: string | null;
  playback: string | null;
  seconds: number | null;
  processing: boolean;
};

export function hasMedia(item: MediaItem) {
  return Boolean(item.hasOriginal || item.thumbnail || item.playback);
}

export function needsPreview(item: MediaItem) {
  return item.confirmed && item.hasOriginal && (!item.thumbnail || (item.video && !item.playback));
}

const date = new Intl.DateTimeFormat("es-CL", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Santiago",
});

export function mediaDate(item: MediaItem) {
  return date.format(new Date(item.createdAt));
}

export function mediaSize(bytes: number) {
  return bytes >= 1024 ** 3
    ? (bytes / 1024 ** 3).toFixed(1) + " GB"
    : bytes >= 1024 ** 2
      ? (bytes / 1024 ** 2).toFixed(1) + " MB"
      : Math.ceil(bytes / 1024) + " KB";
}
