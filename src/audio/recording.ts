export interface NodeRecording {
  dataUrl: string;
  durationMs: number;
}
export const MAX_RECORDING_MS = 30_000;
export const MAX_RECORDING_DATA = 700_000;
export type RecordingStatus = "idle" | "requesting" | "recording" | "saving";

export function validateRecording(
  value: unknown,
): asserts value is NodeRecording | undefined {
  if (value === undefined) return;
  const clip = value as NodeRecording;
  if (
    !clip ||
    typeof clip.dataUrl !== "string" ||
    clip.dataUrl.length > MAX_RECORDING_DATA ||
    !/^data:audio\/(webm|ogg|mp4|wav|mpeg)(;codecs=[a-zA-Z0-9., -]+)?;base64,[A-Za-z0-9+/]+={0,2}$/.test(
      clip.dataUrl,
    ) ||
    !Number.isFinite(clip.durationMs) ||
    clip.durationMs < 0 ||
    clip.durationMs > MAX_RECORDING_MS
  )
    throw new Error(
      "Invalid audio recording. Use an audio clip up to 30 seconds.",
    );
}

/** One microphone session; cancellation also covers a pending permission prompt. */
export class NodeRecorder {
  private generation = 0;
  private recorder?: MediaRecorder;
  private stream?: MediaStream;
  private timer?: ReturnType<typeof setTimeout>;
  constructor(
    private status: (status: RecordingStatus) => void,
    private save: (id: string, clip: NodeRecording) => void,
    private error: (message: string) => void,
  ) {}
  async start(id: string) {
    this.cancel();
    const generation = this.generation;
    const current = () => generation === this.generation;
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      this.error(
        "Recording is unavailable. Use a browser with microphone support on HTTPS or localhost.",
      );
      return;
    }
    this.status("requesting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!current()) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      this.stream = stream;
      const mimeType = [
        "audio/webm;codecs=opus",
        "audio/ogg;codecs=opus",
        "audio/mp4",
      ].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 64_000,
      });
      this.recorder = recorder;
      const chunks: Blob[] = [];
      let bytes = 0;
      const started = Date.now();
      recorder.ondataavailable = (event) => {
        if (!current() || !event.data.size) return;
        chunks.push(event.data);
        bytes += event.data.size;
        if (bytes > 500_000) this.stop();
      };
      recorder.onerror = () => {
        if (!current()) return;
        this.cancel();
        this.error(
          "Microphone recording failed. Your previous clip is unchanged. Try again.",
        );
      };
      recorder.onstop = () => {
        if (!current()) return;
        this.release();
        this.status("saving");
        const blob = new Blob(chunks, {
          type: recorder.mimeType || chunks[0]?.type,
        });
        if (!blob.size || blob.size > 500_000) {
          this.cancel();
          this.error("Recording was empty or too large. Try a shorter clip.");
          return;
        }
        const reader = new FileReader();
        reader.onerror = () => {
          if (!current()) return;
          this.cancel();
          this.error("The recording could not be saved. Try again.");
        };
        reader.onload = () => {
          if (!current()) return;
          const clip = {
            dataUrl: reader.result as string,
            durationMs: Math.min(MAX_RECORDING_MS, Date.now() - started),
          };
          this.status("idle");
          try {
            validateRecording(clip);
            this.save(id, clip);
          } catch (error) {
            this.error((error as Error).message);
          }
        };
        reader.readAsDataURL(blob);
      };
      recorder.start(250);
      this.status("recording");
      this.timer = setTimeout(() => this.stop(), MAX_RECORDING_MS);
    } catch (error) {
      if (!current()) return;
      this.cancel();
      const name = (error as Error).name;
      this.error(
        name === "NotAllowedError"
          ? "Microphone permission was denied. Allow microphone access in your browser and try again."
          : name === "NotFoundError"
            ? "No microphone was found. Connect a microphone and try again."
            : "The microphone could not start. Check that it is connected and available, then try again.",
      );
    }
  }
  stop() {
    if (this.recorder?.state === "recording") {
      this.status("saving");
      this.recorder.stop();
      this.release();
    }
  }
  private release() {
    clearTimeout(this.timer);
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = undefined;
  }
  cancel() {
    this.generation++;
    if (this.recorder && this.recorder.state !== "inactive")
      this.recorder.stop();
    this.recorder = undefined;
    this.release();
    this.status("idle");
  }
}
