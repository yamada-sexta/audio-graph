import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioPlayer } from "./player";
import { defaultSettings, type CueEvent } from "./designs";
const event: CueEvent = {
  kind: "navigate",
  pitchStep: 3,
  panStep: 0,
  connections: 2,
  voice: 0,
};
let started: number;
let stopped: number;
let pans: number[];
const parameter = () => ({
  setTargetAtTime: vi.fn(),
  setValueAtTime: vi.fn(),
  exponentialRampToValueAtTime: vi.fn(),
  linearRampToValueAtTime: vi.fn(),
});
class FakeContext {
  state = "running";
  currentTime = 0;
  destination = {};
  resume = vi.fn(async () => {});
  close = vi.fn(async () => {});
  createGain() {
    return { gain: parameter(), connect() {}, disconnect() {} };
  }
  createStereoPanner() {
    return {
      pan: { ...parameter(), setValueAtTime: (v: number) => pans.push(v) },
      connect() {},
      disconnect() {},
    };
  }
  createOscillator() {
    return {
      type: "sine",
      frequency: parameter(),
      connect() {},
      disconnect() {},
      start() {
        started++;
      },
      stop() {
        stopped++;
      },
      onended: null,
    };
  }
}
beforeEach(() => {
  started = 0;
  stopped = 0;
  pans = [];
  vi.useFakeTimers();
  vi.stubGlobal("AudioContext", FakeContext);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
describe("playback scheduling", () => {
  it("plays the position cue before a node recording", async () => {
    const order: string[] = [];
    class FakeAudio {
      volume = 1;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      play() {
        order.push(`clip after ${started} tones`);
        return Promise.resolve();
      }
      pause() {}
      removeAttribute() {}
      load() {}
    }
    vi.stubGlobal("Audio", FakeAudio);
    const player = new AudioPlayer(vi.fn());
    await player.enable(25);
    player.playRecording("data:audio/webm;base64,", defaultSettings, [
      { frequency: 440, start: 0, duration: 0.1, gain: 0.2, wave: "sine" },
    ]);
    expect(order).toEqual([]);
    vi.runAllTimers();
    expect(order).toEqual(["clip after 1 tones"]);
  });
  it("does not play before activation", () => {
    const player = new AudioPlayer(vi.fn());
    player.play(event, defaultSettings);
    vi.runAllTimers();
    expect(started).toBe(0);
  });
  it("drops stale navigation during rapid input", async () => {
    const player = new AudioPlayer(vi.fn());
    await player.enable(25);
    player.play(event, defaultSettings);
    player.play({ ...event, pitchStep: 5 }, defaultSettings);
    vi.runAllTimers();
    expect(started).toBe(1);
  });
  it("pans position cues and leaves centred cues unpanned", async () => {
    const player = new AudioPlayer(vi.fn());
    await player.enable(25);
    player.play({ ...event, panStep: -3 }, defaultSettings);
    vi.runAllTimers();
    expect(pans).toHaveLength(1);
    expect(pans[0]).toBeLessThan(0);
    player.play({ ...event, panStep: 0 }, defaultSettings);
    vi.runAllTimers();
    expect(pans).toHaveLength(1);
  });
  it("cancels pending cues and running oscillators", async () => {
    const player = new AudioPlayer(vi.fn());
    await player.enable(25);
    player.play(event, defaultSettings);
    player.stop();
    vi.runAllTimers();
    expect(started).toBe(0);
    player.play(event, defaultSettings);
    vi.runAllTimers();
    const priorStops = stopped;
    player.stop();
    expect(stopped).toBeGreaterThan(priorStops);
  });
  it("speaks graph descriptions after the sound cues", async () => {
    const speak = vi.fn();
    vi.stubGlobal("speechSynthesis", {
      speak,
      cancel: vi.fn(),
      getVoices: () => [{ name: "Test", lang: "en-US", default: true }],
    });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        constructor(public text: string) {}
      },
    );
    const player = new AudioPlayer(vi.fn());
    await player.enable(25);
    player.play(event, defaultSettings, "My idea");
    vi.runAllTimers();
    expect(started).toBe(1);
    expect(speak).toHaveBeenCalledOnce();
  });
  it("cancels queued speech when switching designs", async () => {
    const speak = vi.fn();
    vi.stubGlobal("speechSynthesis", {
      speak,
      cancel: vi.fn(),
      getVoices: () => [{ name: "Test", lang: "en-US", default: true }],
    });
    vi.stubGlobal("SpeechSynthesisUtterance", class {});
    const player = new AudioPlayer(vi.fn());
    await player.enable(25);
    player.play(event, defaultSettings, "Old idea");
    vi.advanceTimersByTime(150);
    player.stop();
    vi.runAllTimers();
    expect(speak).not.toHaveBeenCalled();
  });
  it("speaks focused controls without requiring Web Audio", () => {
    const speak = vi.fn(),
      cancel = vi.fn();
    vi.stubGlobal("speechSynthesis", {
      speak,
      cancel,
      getVoices: () => [{ name: "Test", lang: "en-US", default: true }],
    });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        constructor(public text: string) {}
      },
    );
    const player = new AudioPlayer(vi.fn());
    player.speak("Add node. Button.");
    player.speak("Rename. Button.");
    expect(speak.mock.calls.map(([utterance]) => utterance.text)).toEqual([
      "Add node. Button.",
      "Rename. Button.",
    ]);
    expect(cancel).toHaveBeenCalledOnce();
    expect(started).toBe(0);
    player.stop();
    expect(cancel).toHaveBeenCalledTimes(2);
  });
  it("waits for Firefox voices to arrive and cancels stale speech while waiting", () => {
    const speak = vi.fn(),
      cancel = vi.fn(),
      onError = vi.fn();
    let voices: object[] = [];
    const events = new EventTarget();
    vi.stubGlobal("speechSynthesis", {
      speak,
      cancel,
      getVoices: () => voices,
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
    });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        constructor(public text: string) {}
      },
    );
    const player = new AudioPlayer(onError);
    player.speak("Old node");
    player.speak("New node");
    expect(speak).not.toHaveBeenCalled();
    voices = [{ name: "Piper", lang: "en-us", default: true }];
    events.dispatchEvent(new Event("voiceschanged"));
    expect(speak.mock.calls.map(([utterance]) => utterance.text)).toEqual([
      "New node",
    ]);
    expect(speak.mock.calls[0][0].voice).toBe(voices[0]);
    vi.runAllTimers();
    expect(onError).not.toHaveBeenCalled();
  });
  it("reports missing voices instead of silently calling an unavailable synthesizer", () => {
    const speak = vi.fn(),
      onError = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, getVoices: () => [] });
    vi.stubGlobal("SpeechSynthesisUtterance", class {});
    new AudioPlayer(onError).speak("Test");
    vi.runAllTimers();
    expect(speak).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(
      expect.stringContaining("no speech voice ready"),
    );
  });
  it("reports unsupported Web Audio without crashing the editor", async () => {
    vi.stubGlobal("AudioContext", undefined);
    await expect(new AudioPlayer(vi.fn()).enable(25)).rejects.toThrow(
      /unavailable/,
    );
  });
});
