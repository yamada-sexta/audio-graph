import {
  cueFor,
  type AudioSettings,
  type CueEvent,
  type Tone,
} from "./designs";

export class AudioPlayer {
  private context: AudioContext | undefined;
  private master: GainNode | undefined;
  private active = new Set<OscillatorNode>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private speechTimer: ReturnType<typeof setTimeout> | undefined;
  private generation = 0;
  private utterance: SpeechSynthesisUtterance | undefined;

  constructor(private onError: (message: string) => void) {}

  async enable(volume: number) {
    if (typeof AudioContext === "undefined")
      throw new Error(
        "Web Audio is unavailable in this browser. Editing and screen-reader access still work.",
      );
    if (!this.context) {
      this.context = new AudioContext();
      this.master = this.context.createGain();
      this.master.connect(this.context.destination);
    }
    await this.context.resume();
    if (this.context.state !== "running")
      throw new Error("Audio could not start. Try Enable audio again.");
    this.setVolume(volume);
  }

  setVolume(volume: number) {
    if (this.context && this.master)
      this.master.gain.setTargetAtTime(
        // Full scale at 100%: the loudest cue sums to under 0.7, so no clipping.
        Math.max(0, Math.min(100, volume)) / 100,
        this.context.currentTime,
        0.015,
      );
  }

  stop() {
    this.generation++;
    clearTimeout(this.timer);
    clearTimeout(this.speechTimer);
    this.timer = undefined;
    this.speechTimer = undefined;
    for (const node of this.active) {
      try {
        node.stop();
      } catch {
        /* Already ended. */
      }
      node.disconnect();
    }
    this.active.clear();
    if (this.utterance && typeof speechSynthesis !== "undefined")
      speechSynthesis.cancel();
    this.utterance = undefined;
  }

  speak(text: string) {
    this.stop();
    this.speakNow(text, this.generation);
  }

  private speakNow(text: string, generation: number) {
    if (
      generation !== this.generation ||
      typeof speechSynthesis === "undefined" ||
      typeof SpeechSynthesisUtterance === "undefined"
    )
      return;
    this.utterance = new SpeechSynthesisUtterance(text);
    this.utterance.rate = 1;
    this.utterance.onerror = (event) => {
      if (
        generation === this.generation &&
        event.error !== "interrupted" &&
        event.error !== "canceled"
      )
        this.onError("Browser speech is unavailable.");
    };
    speechSynthesis.speak(this.utterance);
  }

  play(event: CueEvent, settings: AudioSettings, speech = "", preview = false) {
    this.playTones(cueFor(settings.variant, event), settings, speech, preview);
  }

  playTones(
    cue: Tone[],
    settings: AudioSettings,
    speech = "",
    preview = false,
  ) {
    this.stop();
    const generation = this.generation;
    const tones = settings.cues ? cue : [];
    const wait = tones.length && !preview ? settings.delay : 0;
    this.timer = setTimeout(() => {
      if (generation !== this.generation) return;
      let duration = 0;
      if (tones.length && this.context?.state === "running") {
        try {
          this.render(tones);
          duration = Math.max(...tones.map((t) => t.start + t.duration)) * 1000;
        } catch {
          this.onError(
            "Sound could not play. Try disabling and enabling audio.",
          );
        }
      }
      if (settings.voice && speech && !preview) {
        this.speechTimer = setTimeout(
          () => {
            this.speakNow(speech, generation);
          },
          duration + (duration ? 50 : 0),
        );
      }
    }, wait);
  }

  private render(tones: Tone[]) {
    const context = this.context!;
    for (const tone of tones) {
      const oscillator = context.createOscillator();
      const envelope = context.createGain();
      const start = context.currentTime + tone.start + 0.005;
      oscillator.type = tone.wave;
      oscillator.frequency.setValueAtTime(tone.frequency, start);
      if (tone.endFrequency)
        oscillator.frequency.exponentialRampToValueAtTime(
          tone.endFrequency,
          start + tone.duration,
        );
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(tone.gain, start + 0.008);
      envelope.gain.exponentialRampToValueAtTime(0.001, start + tone.duration);
      oscillator.connect(envelope);
      // StereoPannerNode is missing from some older browsers; play centred there.
      const panner =
        tone.pan && context.createStereoPanner
          ? context.createStereoPanner()
          : undefined;
      if (panner) {
        panner.pan.setValueAtTime(tone.pan!, start);
        envelope.connect(panner);
        panner.connect(this.master!);
      } else envelope.connect(this.master!);
      this.active.add(oscillator);
      oscillator.onended = () => {
        this.active.delete(oscillator);
        oscillator.disconnect();
        envelope.disconnect();
        panner?.disconnect();
      };
      oscillator.start(start);
      oscillator.stop(start + tone.duration + 0.01);
    }
  }

  dispose() {
    this.stop();
    void this.context?.close();
  }
}
