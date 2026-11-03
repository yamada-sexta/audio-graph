import { describe, expect, it } from "vitest";
import {
  cueFor,
  defaultSettings,
  designs,
  readSettings,
  type CueEvent,
} from "./designs";
const event: CueEvent = { kind: "navigate", incoming: 2, outgoing: 3 };
describe("incoming and outgoing sound designs", () => {
  it("offers the two degree encodings", () => {
    expect(designs.map((d) => d.id)).toEqual(["pitch", "rhythm"]);
  });
  it("plays exactly two sequential tones in separate registers", () => {
    const tones = cueFor("pitch", event);
    expect(tones).toHaveLength(2);
    expect(tones[0].start + tones[0].duration).toBeLessThan(tones[1].start);
    expect(
      cueFor("pitch", { ...event, incoming: 1000 })[0].frequency,
    ).toBeLessThan(cueFor("pitch", { ...event, outgoing: 0 })[1].frequency);
  });
  it("changes only the corresponding pitch when a degree changes", () => {
    const baseline = cueFor("pitch", event);
    const incoming = cueFor("pitch", { ...event, incoming: 3 });
    const outgoing = cueFor("pitch", { ...event, outgoing: 4 });
    expect(incoming[0].frequency).toBeGreaterThan(baseline[0].frequency);
    expect(incoming[1]).toEqual(baseline[1]);
    expect(outgoing[0]).toEqual(baseline[0]);
    expect(outgoing[1].frequency).toBeGreaterThan(baseline[1].frequency);
    expect(cueFor("pitch", { ...event, incoming: 1000 })[0]).toEqual(
      cueFor("pitch", { ...event, incoming: 12 })[0],
    );
  });
  it("separates incoming and outgoing pulse groups with a pause", () => {
    const tones = cueFor("rhythm", event);
    const low = tones.filter((t) => t.frequency === 220);
    const high = tones.filter((t) => t.frequency === 660);
    expect(low).toHaveLength(2);
    expect(high).toHaveLength(3);
    expect(high[0].start).toBeGreaterThan(
      low.at(-1)!.start + low.at(-1)!.duration,
    );
  });
  it("distinguishes zero from positive degrees and bounds long sequences", () => {
    const zero = cueFor("rhythm", { ...event, incoming: 0, outgoing: 0 });
    expect(zero).toHaveLength(2);
    expect(zero.every((t) => t.duration === 0.22 && t.gain < 0.65)).toBe(true);
    const many = cueFor("rhythm", { ...event, incoming: 1000, outgoing: 1000 });
    expect(many).toHaveLength(8);
    expect(many[3].duration).toBe(0.16);
    expect(many[7].duration).toBe(0.16);
  });
  it("retains distinct confirmation and boundary cues", () => {
    for (const kind of ["edit", "boundary"] as const)
      expect(cueFor("pitch", { ...event, kind })).toEqual(
        cueFor("rhythm", { ...event, kind }),
      );
    expect(cueFor("pitch", { ...event, kind: "edit" })).not.toEqual(
      cueFor("pitch", { ...event, kind: "boundary" }),
    );
  });
  it("defaults speech on and migrates retired designs without losing other settings", () => {
    expect(readSettings(null)).toEqual(defaultSettings);
    expect(defaultSettings.voice).toBe(true);
    expect(
      readSettings({ variant: "timbre", volume: 40, delay: 200 }),
    ).toMatchObject({ variant: "pitch", volume: 40, delay: 200 });
    expect(readSettings({ voice: false }).voice).toBe(false);
    expect(readSettings({ volume: 500, delay: -1 })).toMatchObject({
      volume: 100,
      delay: 0,
    });
  });
});
