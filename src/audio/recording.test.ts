import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NodeRecorder } from "./recording";

let stopTrack: ReturnType<typeof vi.fn>;
let getUserMedia: ReturnType<typeof vi.fn>;
let instance: FakeRecorder;
class FakeRecorder {
  static isTypeSupported = () => true;
  state = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable?: (event: { data: Blob }) => void;
  onstop?: () => void;
  onerror?: () => void;
  constructor() {
    instance = this;
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    queueMicrotask(() => {
      this.ondataavailable?.({
        data: new Blob(["clip"], { type: this.mimeType }),
      });
      this.onstop?.();
    });
  }
}
beforeEach(() => {
  vi.useFakeTimers();
  stopTrack = vi.fn();
  getUserMedia = vi
    .fn()
    .mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] });
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia } });
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  vi.stubGlobal(
    "FileReader",
    class {
      result = "data:audio/webm;codecs=opus;base64,Y2xpcA==";
      onload?: () => void;
      readAsDataURL() {
        this.onload?.();
      }
    },
  );
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
function setup() {
  const status = vi.fn(),
    save = vi.fn(),
    error = vi.fn();
  return {
    recorder: new NodeRecorder(status, save, error),
    status,
    save,
    error,
  };
}
it("saves the final chunk to the original node and releases the microphone", async () => {
  const { recorder, save, status } = setup();
  await recorder.start("original");
  expect(status).toHaveBeenLastCalledWith("recording");
  recorder.stop();
  await Promise.resolve();
  expect(save).toHaveBeenCalledWith(
    "original",
    expect.objectContaining({ dataUrl: expect.stringContaining("base64") }),
  );
  expect(stopTrack).toHaveBeenCalledOnce();
  expect(status).toHaveBeenLastCalledWith("idle");
});
it("discards cancelled takes and stops after 30 seconds", async () => {
  const { recorder, save } = setup();
  await recorder.start("a");
  recorder.cancel();
  await Promise.resolve();
  expect(save).not.toHaveBeenCalled();
  await recorder.start("b");
  await vi.advanceTimersByTimeAsync(30000);
  expect(save).toHaveBeenCalledWith(
    "b",
    expect.objectContaining({ durationMs: 30000 }),
  );
});
it("releases a stream that arrives after cancelling a permission request", async () => {
  let resolve!: (value: unknown) => void;
  getUserMedia.mockReturnValue(
    new Promise((r) => {
      resolve = r;
    }),
  );
  const { recorder, save } = setup();
  const pending = recorder.start("a");
  recorder.cancel();
  resolve({ getTracks: () => [{ stop: stopTrack }] });
  await pending;
  expect(stopTrack).toHaveBeenCalledOnce();
  expect(save).not.toHaveBeenCalled();
});
it("recovers from denied permission and recorder errors", async () => {
  const { recorder, error, save, status } = setup();
  getUserMedia.mockRejectedValueOnce(
    new DOMException("denied", "NotAllowedError"),
  );
  await recorder.start("a");
  expect(error).toHaveBeenCalledWith(
    expect.stringContaining("permission was denied"),
  );
  await recorder.start("a");
  instance.onerror?.();
  await Promise.resolve();
  expect(stopTrack).toHaveBeenCalledOnce();
  expect(save).not.toHaveBeenCalled();
  expect(status).toHaveBeenLastCalledWith("idle");
});
