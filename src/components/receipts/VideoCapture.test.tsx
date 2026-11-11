import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { VideoCapture } from "./VideoCapture";

const cameraTrack = { readyState: "live", stop: vi.fn(), addEventListener: vi.fn() };
const micTrack = { readyState: "live", stop: vi.fn(), addEventListener: vi.fn() };
const stream = { getTracks: () => [cameraTrack, micTrack], getVideoTracks: () => [cameraTrack] };
let getUserMedia = vi.fn();
class Recorder {
  static isTypeSupported = () => true;
  state = "inactive";
  mimeType = "video/webm";
  ondataavailable?: (event: { data: Blob }) => void;
  onstop?: () => void;
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["camera and audio"], { type: this.mimeType }) });
    this.onstop?.();
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  getUserMedia = vi.fn().mockResolvedValue(stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("MediaRecorder", Recorder);
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:video"), revokeObjectURL: vi.fn() });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function mount() {
  const onCapture = vi.fn();
  const onBusy = vi.fn();
  const onReset = vi.fn();
  const view = render(<VideoCapture onCapture={onCapture} onBusy={onBusy} onReset={onReset} />);
  return { ...view, onCapture, onBusy, onReset };
}
async function start() {
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Start video recording" }));
  await screen.findByRole("button", { name: "Stop recording" });
}

describe("private camera recording", () => {
  it("does not request camera access until consent and a recording action", async () => {
    mount();
    fireEvent.click(screen.getByRole("button", { name: "Start video recording" }));
    expect(getUserMedia).not.toHaveBeenCalled();
    await start();
    expect(getUserMedia).toHaveBeenCalledOnce();
  });

  it("hands the recorded video to the encrypted-saving pipeline and releases both tracks", async () => {
    const { onCapture, onBusy, onReset } = mount();
    await start();
    fireEvent.click(screen.getByRole("button", { name: "Stop recording" }));
    expect(onCapture).toHaveBeenCalledWith(expect.any(Blob), expect.stringMatching(/^video-recording-\d+\.webm$/));
    const blob = onCapture.mock.calls[0]?.[0];
    if (!(blob instanceof Blob)) throw new Error("Missing captured video");
    expect(blob.size).toBe(16);
    expect(cameraTrack.stop).toHaveBeenCalled();
    expect(micTrack.stop).toHaveBeenCalled();
    expect(onBusy).toHaveBeenLastCalledWith(false);
    expect(onReset).toHaveBeenCalledOnce();
  });

  it("releases camera and microphone without delivering plaintext when the vault unmounts", async () => {
    const { unmount, onCapture } = mount();
    await start();
    unmount();
    expect(cameraTrack.stop).toHaveBeenCalled();
    expect(micTrack.stop).toHaveBeenCalled();
    expect(onCapture).not.toHaveBeenCalled();
  });

  it("releases a late permission result after unmount", async () => {
    let resolve: (value: typeof stream) => void = () => {};
    getUserMedia.mockReturnValue(new Promise<typeof stream>((done) => { resolve = done; }));
    const { unmount, onCapture } = mount();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Start video recording" }));
    unmount();
    await act(async () => { resolve(stream); });
    expect(cameraTrack.stop).toHaveBeenCalled();
    expect(micTrack.stop).toHaveBeenCalled();
    expect(onCapture).not.toHaveBeenCalled();
  });

  it("does not deliver a recording when permission is denied and clears the busy state", async () => {
    getUserMedia.mockRejectedValue(new DOMException("Denied", "NotAllowedError"));
    const { onCapture, onBusy } = mount();
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Start video recording" }));
    await waitFor(() => expect(onBusy).toHaveBeenLastCalledWith(false));
    expect(onCapture).not.toHaveBeenCalled();
  });
});