import {
  cueFor,
  type AudioSettings,
  type CueEvent,
  type Tone,
} from "./designs";

export class AudioPlayer {
  private clip?: HTMLAudioElement;
  private context: AudioContext | undefined;
  private master: GainNode | undefined;
  private active = new Set<OscillatorNode>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private speechTimer: ReturnType<typeof setTimeout> | undefined;
  private generation = 0;
  private utterance: SpeechSynthesisUtterance | undefined;
  private voiceWait: (() => void) | undefined;
  private watchingVoices = false;
  private voiceChanged = () => {
    const voice = this.pickVoice();
    this.onVoiceStatus?.(
      voice ? `Voice: ${voice.name}.` : "Waiting for a browser voice.",
    );
  };

  constructor(
    private onError: (message: string) => void,
    private onVoiceStatus?: (message: string) => void,
  ) {}

  prepareSpeech() {
    if (typeof speechSynthesis === "undefined") {
      this.onVoiceStatus?.("Browser speech is unavailable.");
      return;
    }
    if (!this.watchingVoices) {
      speechSynthesis.addEventListener?.("voiceschanged", this.voiceChanged);
      this.watchingVoices = true;
    }
    this.voiceChanged();
  }

  private pickVoice(): SpeechSynthesisVoice | undefined {
    const voices = speechSynthesis.getVoices?.() ?? [];
    const language =
      typeof document === "undefined"
        ? "en"
        : document.documentElement.lang || "en";
    return (
      voices.find((voice) =>
        voice.lang.toLowerCase().startsWith(language.toLowerCase()),
      ) ??
      voices.find((voice) => voice.default) ??
      voices[0]
    );
  }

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
      throw new Error(
        "Audio could not start. Press a key or click the graph to retry.",
      );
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
    if (this.clip) {
      this.clip.onended = null;
      this.clip.onerror = null;
      this.clip.pause();
      this.clip.removeAttribute("src");
      this.clip.load();
      this.clip = undefined;
    }
    this.voiceWait?.();
    this.voiceWait = undefined;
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
    this.prepareSpeech();
    const voice = this.pickVoice();
    if (voice) {
      this.startSpeech(text, generation, voice);
      return;
    }
    const ready = () => {
      const voice = this.pickVoice();
      if (!voice || generation !== this.generation) return;
      cleanup();
      this.startSpeech(text, generation, voice);
    };
    const timeout = setTimeout(() => {
      cleanup();
      if (generation !== this.generation) return;
      this.onVoiceStatus?.("No browser speech voice is available.");
      this.onError(
        "Firefox has no speech voice ready. Restart Firefox after starting Speech Dispatcher, then use Test voice.",
      );
    }, 2500);
    const cleanup = () => {
      clearTimeout(timeout);
      speechSynthesis.removeEventListener?.("voiceschanged", ready);
      if (this.voiceWait === cleanup) this.voiceWait = undefined;
    };
    this.voiceWait = cleanup;
    speechSynthesis.addEventListener?.("voiceschanged", ready);
    ready();
  }

  private startSpeech(
    text: string,
    generation: number,
    voice: SpeechSynthesisVoice,
  ) {
    if (generation !== this.generation) return;
    this.utterance = new SpeechSynthesisUtterance(text);
    this.utterance.voice = voice;
    this.utterance.lang = voice.lang;
    this.utterance.rate = 1;
    this.utterance.volume = 1;
    this.utterance.onerror = (event) => {
      if (
        generation !== this.generation ||
        event.error === "interrupted" ||
        event.error === "canceled"
      )
        return;
      this.onError(
        event.error === "not-allowed"
          ? "Speech was blocked. Press Test voice to start it."
          : `Browser speech failed${event.error ? ` (${event.error})` : ""}. Use Test voice to try again.`,
      );
    };
    if (speechSynthesis.paused) speechSynthesis.resume();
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
    this.cueThen(cue, settings, preview, () => {
      if (speech && !preview) this.speakNow(speech, generation);
    });
  }

  // The node's cue plays first so its position is heard before the clip.
  playRecording(
    dataUrl: string,
    settings: AudioSettings,
    leading: Tone[] = [],
    speech = "",
  ) {
    this.stop();
    const generation = this.generation;
    this.cueThen(leading, settings, false, () => {
      const clip = new Audio(dataUrl);
      this.clip = clip;
      clip.volume = settings.volume / 100;
      const finish = () => {
        if (generation === this.generation && speech)
          this.speakNow(speech, generation);
      };
      const fail = () => {
        if (generation !== this.generation) return;
        this.onError("This recording could not play in your browser.");
        finish();
      };
      clip.onended = finish;
      clip.onerror = fail;
      void clip.play().catch(fail);
    });
  }

  // Plays tones after the cue delay, then runs `next` once they have ended.
  private cueThen(
    tones: Tone[],
    settings: AudioSettings,
    preview: boolean,
    next: () => void,
  ) {
    const generation = this.generation;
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
            "Sound could not play. Press a key or click the graph to retry.",
          );
        }
      }
      this.speechTimer = setTimeout(
        () => {
          if (generation === this.generation) next();
        },
        duration + (duration ? 50 : 0),
      );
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
    if (this.watchingVoices && typeof speechSynthesis !== "undefined")
      speechSynthesis.removeEventListener?.("voiceschanged", this.voiceChanged);
    void this.context?.close();
  }
}
