import { describe, expect, it } from "vitest";
import {
  cueFor,
  defaultSettings,
  designs,
  readSettings,
  type CueEvent,
} from "./designs";
const event: CueEvent = {
  kind: "navigate",
  pitchStep: 3,
  panStep: 0,
  connections: 3,
  voice: 2,
  direction: "up",
};
describe("graph audio designs", () => {
  it("has five different navigation cues", () => {
    expect(
      new Set(designs.map((d) => JSON.stringify(cueFor(d.id, event)))).size,
    ).toBe(5);
  });
  it("maps pitch to vertical position, capped at either end", () => {
    expect(
      cueFor("pitch", { ...event, pitchStep: 8 })[0].frequency,
    ).toBeGreaterThan(cueFor("pitch", event)[0].frequency);
    expect(cueFor("pitch", { ...event, pitchStep: 20 })).toEqual(
      cueFor("pitch", { ...event, pitchStep: 10 }),
    );
  });
  it("maps horizontal position to stereo pan, capped short of hard left/right", () => {
    expect(cueFor("pitch", { ...event, panStep: -2 })[0].pan).toBeLessThan(0);
    expect(cueFor("pitch", { ...event, panStep: 2 })[0].pan).toBeGreaterThan(0);
    expect(cueFor("pitch", { ...event, panStep: 0 })[0].pan).toBe(0);
    expect(cueFor("pitch", { ...event, panStep: 20 })).toEqual(
      cueFor("pitch", { ...event, panStep: 4 }),
    );
    expect(cueFor("pitch", { ...event, panStep: 4 })[0].pan).toBeLessThan(1);
    expect(cueFor("pitch", { ...event, panStep: 2 })[0].frequency).toBe(
      cueFor("pitch", event)[0].frequency,
    );
  });
  it("maps rhythm to connection count, including isolated nodes", () => {
    for (let count = 1; count <= 4; count++)
      expect(cueFor("rhythm", { ...event, connections: count })).toHaveLength(
        count,
      );
    expect(cueFor("rhythm", { ...event, connections: 0 })[0].frequency).toBe(
      220,
    );
    expect(
      cueFor("rhythm", { ...event, connections: 10 }).at(-1)!.duration,
    ).toBe(0.16);
  });
  it("keeps node voice independent of position and topology", () => {
    expect(cueFor("timbre", event)).toEqual(
      cueFor("timbre", { ...event, pitchStep: 9, connections: 0 }),
    );
    expect(
      new Set(
        [0, 1, 2, 3].map((voice) =>
          JSON.stringify(cueFor("timbre", { ...event, voice })),
        ),
      ).size,
    ).toBe(4);
  });
  it("distinguishes all four spatial directions", () => {
    expect(
      new Set(
        (["up", "down", "left", "right"] as const).map((direction) =>
          JSON.stringify(cueFor("movement", { ...event, direction })),
        ),
      ).size,
    ).toBe(4);
  });
  it("quiet mode skips intermediate nodes and retains on-demand orientation", () => {
    expect(cueFor("quiet", { ...event, connections: 2 })).toEqual([]);
    expect(
      cueFor("quiet", { ...event, connections: 2, kind: "orient" }),
    ).not.toEqual([]);
  });
  it("shares edit and boundary signals across designs", () => {
    for (const kind of ["edit", "boundary"] as const)
      expect(
        new Set(
          designs.map((d) => JSON.stringify(cueFor(d.id, { ...event, kind }))),
        ).size,
      ).toBe(1);
  });
  it("validates persisted preferences", () => {
    expect(readSettings(null)).toEqual(defaultSettings);
    expect(readSettings({ volume: 500, delay: -1 }).volume).toBe(100);
  });
});
