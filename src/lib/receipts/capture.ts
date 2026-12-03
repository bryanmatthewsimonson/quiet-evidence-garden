/** Browser capture only. Never request capture outside a direct user gesture. */
export async function requestScreen(audio: boolean): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getDisplayMedia) {
    throw new Error("Screen capture is unavailable here. Use a supported desktop browser, or upload a screenshot or recording from your device.");
  }
  return navigator.mediaDevices.getDisplayMedia({
    video: true,
    audio,
    ...(audio ? { systemAudio: "include" } : {}),
  } as DisplayMediaStreamOptions);
}

export function stopStream(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}

/** Camera and microphone access must follow an explicit recording action. */
export async function requestCamera(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Camera recording is unavailable here. Use a supported browser, or upload a video from your device.");
  }
  return navigator.mediaDevices.getUserMedia({ video: true, audio: true });
}

export function cameraError(error: unknown): string {
  if (error instanceof Error && error.name === "NotAllowedError") {
    return "Camera or microphone permission was denied. Nothing was recorded.";
  }
  if (error instanceof Error && error.name === "NotFoundError") {
    return "No camera or microphone was found. Connect both, or upload a video from your device.";
  }
  return error instanceof Error ? error.message : "Could not start camera recording.";
}

export function recordingMime(): string | undefined {
  return ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"]
    .find((mime) => MediaRecorder.isTypeSupported(mime));
}

/** A lossless PNG at the exact dimensions supplied by the screen stream. */
export async function screenshotPng(video: HTMLVideoElement): Promise<Blob> {
  if (!video.videoWidth || !video.videoHeight) throw new Error("The shared screen is not ready yet.");
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Screenshot capture is unavailable.");
  context.drawImage(video, 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob(
    (blob) => blob ? resolve(blob) : reject(new Error("Could not capture the screenshot.")),
    "image/png",
  ));
}

export function captureError(error: unknown): string {
  if (error instanceof Error && error.name === "NotAllowedError") {
    return "Capture was cancelled or permission was denied. Nothing was recorded.";
  }
  return error instanceof Error ? error.message : "Could not start capture.";
}
export interface Region { x: number; y: number; width: number; height: number }

/** Clamp a selection to the image and round to whole native pixels. */
export function clampRegion(r: Region, maxW: number, maxH: number): Region {
  const x = Math.max(0, Math.min(maxW, Math.round(r.x)));
  const y = Math.max(0, Math.min(maxH, Math.round(r.y)));
  return {
    x,
    y,
    width: Math.max(0, Math.min(maxW - x, Math.round(r.width))),
    height: Math.max(0, Math.min(maxH - y, Math.round(r.height))),
  };
}

/** Lossless PNG of one region, copied pixel-for-pixel at native resolution (no scaling). */
export async function cropPng(source: Blob, region: Region): Promise<Blob> {
  const bitmap = await createImageBitmap(source);
  const r = clampRegion(region, bitmap.width, bitmap.height);
  if (r.width < 1 || r.height < 1) throw new Error("Select an area to keep first.");
  const canvas = document.createElement("canvas");
  canvas.width = r.width;
  canvas.height = r.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Cropping is unavailable.");
  context.drawImage(bitmap, r.x, r.y, r.width, r.height, 0, 0, r.width, r.height);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob(
    (blob) => blob ? resolve(blob) : reject(new Error("Could not crop the screenshot.")),
    "image/png",
  ));
}
