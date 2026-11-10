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