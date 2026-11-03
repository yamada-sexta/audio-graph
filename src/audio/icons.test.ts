import { describe, expect, it } from "vitest";
import {
  audioIcon,
  audioIcons,
  isAudioIconId,
  prependAudioIcon,
} from "./icons";
import { cueFor } from "./designs";

describe("node audio icons", () => {
  it("varies timbre, loudness, duration and rhythm as well as pitch", () => {
    expect(audioIcons).toHaveLength(6);
    const textures = audioIcons.map((icon) =>
      icon.tones.map((tone) => ({
        wave: tone.wave,
        noise: !!tone.noise,
        duration: tone.duration,
        gain: tone.gain,
        start: tone.start,
        attack: tone.attack,
      })),
    );
    expect(
      new Set(textures.map((texture) => JSON.stringify(texture))).size,
    ).toBe(6);
    expect(audioIcon("wood")!.tones.some((tone) => tone.noise)).toBe(true);
    expect(audioIcon("reed")!.tones[0].attack).toBeGreaterThan(
      audioIcon("pluck")!.tones[0].attack!,
    );
    expect(audioIcon("bell")!.tones[0].duration).toBeGreaterThan(
      audioIcon("wood")!.tones[0].duration,
    );
  });
  it("keeps demos short and mixed tones within audio headroom", () => {
    for (const icon of audioIcons) {
      expect(
        Math.max(...icon.tones.map((tone) => tone.start + tone.duration)),
      ).toBeLessThanOrEqual(0.7);
      for (const tone of icon.tones) {
        expect(tone.attack).toBeGreaterThan(0);
        expect(tone.attack).toBeLessThan(tone.duration);
        const peakBound = icon.tones
          .filter(
            (other) =>
              other.start <= tone.start &&
              other.start + other.duration > tone.start,
          )
          .reduce((sum, other) => sum + other.gain, 0);
        expect(peakBound).toBeLessThan(0.7);
      }
    }
  });
  it("plays the optional icon before intact connection-count cues", () => {
    const counts = cueFor("rhythm", {
      kind: "orient",
      incoming: 3,
      outgoing: 2,
    });
    const original = structuredClone(counts);
    const icon = audioIcon("bell")!;
    const sequence = prependAudioIcon("bell", counts);
    const following = sequence.slice(icon.tones.length);
    const iconEnd = Math.max(
      ...icon.tones.map((tone) => tone.start + tone.duration),
    );
    expect(following[0].start).toBeGreaterThan(iconEnd);
    expect(following.map((tone) => tone.frequency)).toEqual(
      counts.map((tone) => tone.frequency),
    );
    expect(following[1].start - following[0].start).toBeCloseTo(
      counts[1].start - counts[0].start,
    );
    expect(counts).toEqual(original);
    expect(prependAudioIcon(undefined, counts)).toEqual(counts);
  });
  it("recognizes only known presets", () => {
    expect(isAudioIconId("drum")).toBe(true);
    expect(isAudioIconId("unknown")).toBe(false);
    expect(audioIcon(undefined)).toBeUndefined();
  });
});
