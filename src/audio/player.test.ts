import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AudioPlayer } from "./player";
import { defaultSettings, type CueEvent } from "./designs";
const event: CueEvent = {
  kind: "navigate",
  incoming: 1,
  outgoing: 2,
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
    player.play({ ...event, incoming: 2 }, defaultSettings);
    vi.runAllTimers();
    expect(started).toBe(2);
  });
  it("pans position cues and leaves centred cues unpanned", async () => {
    const player = new AudioPlayer(vi.fn());
    await player.enable(25);
    player.play({ ...event, panStep: -3 }, defaultSettings);
    vi.runAllTimers();
    expect(pans).toHaveLength(2);
    expect(pans[0]).toBeLessThan(0);
    player.play({ ...event, panStep: 0 }, defaultSettings);
    vi.runAllTimers();
    expect(pans).toHaveLength(2);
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
  it("keeps muted cues silent while allowing independent speech", async () => {
    const speak = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn() });
    vi.stubGlobal(
      "SpeechSynthesisUtterance",
      class {
        constructor(public text: string) {}
      },
    );
    const player = new AudioPlayer(vi.fn());
    await player.enable(25);
    player.play(
      event,
      { ...defaultSettings, cues: false, voice: true },
      "My idea",
    );
    vi.runAllTimers();
    expect(started).toBe(0);
    expect(speak).toHaveBeenCalledOnce();
  });
  it("cancels queued speech when switching designs", async () => {
    const speak = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel: vi.fn() });
    vi.stubGlobal("SpeechSynthesisUtterance", class {});
    const player = new AudioPlayer(vi.fn());
    await player.enable(25);
    player.play(event, { ...defaultSettings, voice: true }, "Old idea");
    vi.advanceTimersByTime(150);
    player.stop();
    vi.runAllTimers();
    expect(speak).not.toHaveBeenCalled();
  });
  it("speaks focused controls without requiring Web Audio", () => {
    const speak = vi.fn(),
      cancel = vi.fn();
    vi.stubGlobal("speechSynthesis", { speak, cancel });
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
  it("reports unsupported Web Audio without crashing the editor", async () => {
    vi.stubGlobal("AudioContext", undefined);
    await expect(new AudioPlayer(vi.fn()).enable(25)).rejects.toThrow(
      /unavailable/,
    );
  });
});
