import { afterEach, describe, expect, it, vi } from "vitest";
import { requestCamera, requestScreen, screenshotPng, stopStream } from "./capture";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("private screen capture", () => {
  it("requests camera and microphone for video recording", async () => {
    const getUserMedia = vi.fn().mockResolvedValue({});
    vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
    await requestCamera();
    expect(getUserMedia).toHaveBeenCalledWith({ video: true, audio: true });
  });
  it("requests shared system/tab audio for meeting recordings", async () => {
    const getDisplayMedia = vi.fn().mockResolvedValue({});
    vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia } });
    await requestScreen(true);
    expect(getDisplayMedia).toHaveBeenCalledWith({ video: true, audio: true, systemAudio: "include" });
  });

  it("does not request audio for screenshots", async () => {
    const getDisplayMedia = vi.fn().mockResolvedValue({});
    vi.stubGlobal("navigator", { mediaDevices: { getDisplayMedia } });
    await requestScreen(false);
    expect(getDisplayMedia).toHaveBeenCalledWith({ video: true, audio: false });
  });

  it("captures screenshots as lossless PNG without resizing", async () => {
    const drawImage = vi.fn();
    const blob = new Blob(["png"], { type: "image/png" });
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D);
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (callback) { callback(blob); });
    const video = document.createElement("video");
    Object.defineProperties(video, { videoWidth: { value: 1920 }, videoHeight: { value: 1080 } });
    expect(await screenshotPng(video)).toBe(blob);
    const canvas = toBlob.mock.instances[0];
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Missing screenshot canvas");
    expect(canvas.width).toBe(1920);
    expect(canvas.height).toBe(1080);
    expect(drawImage).toHaveBeenCalledWith(video, 0, 0);
    expect(toBlob).toHaveBeenCalledWith(expect.any(Function), "image/png");
  });

  it("releases every captured video and audio track", () => {
    const video = { stop: vi.fn() };
    const audio = { stop: vi.fn() };
    stopStream({ getTracks: () => [video, audio] } as unknown as MediaStream);
    expect(video.stop).toHaveBeenCalledOnce();
    expect(audio.stop).toHaveBeenCalledOnce();
  });
});