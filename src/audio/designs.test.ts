import { describe, expect, it } from "vitest";
import {
  cueFor,
  defaultSettings,
  designs,
  graphBounds,
  positionSteps,
  readSettings,
  sweepTones,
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
  it("maps horizontal position to stereo pan, out to hard left/right", () => {
    expect(cueFor("pitch", { ...event, panStep: -2 })[0].pan).toBeLessThan(0);
    expect(cueFor("pitch", { ...event, panStep: 2 })[0].pan).toBeGreaterThan(0);
    expect(cueFor("pitch", { ...event, panStep: 0 })[0].pan).toBe(0);
    expect(cueFor("pitch", { ...event, panStep: 20 })).toEqual(
      cueFor("pitch", { ...event, panStep: 4 }),
    );
    expect(cueFor("pitch", { ...event, panStep: 4 })[0].pan).toBe(1);
    expect(cueFor("pitch", { ...event, panStep: -4 })[0].pan).toBe(-1);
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
    expect(readSettings({ browserSpeech: true }).browserSpeech).toBe(true);
    expect(readSettings({ browserSpeech: "yes" }).browserSpeech).toBe(false);
  });
});

describe("position normalization", () => {
  const bounds = graphBounds([
    { x: 100, y: 50 },
    { x: 300, y: 450 },
    { x: 200, y: 250 },
  ]);
  it("spans the full pitch and pan range across the nodes", () => {
    expect(positionSteps(100, 50, bounds)).toEqual({
      pitchStep: 10,
      panStep: -4,
    });
    expect(positionSteps(300, 450, bounds)).toEqual({
      pitchStep: 0,
      panStep: 4,
    });
    expect(positionSteps(200, 250, bounds)).toEqual({
      pitchStep: 5,
      panStep: 0,
    });
  });
  it("centres an axis with no spread", () => {
    expect(positionSteps(40, 900, graphBounds([{ x: 40, y: 900 }]))).toEqual({
      pitchStep: 5,
      panStep: 0,
    });
  });
});

describe("look-around sweep", () => {
  const here = { x: 380, y: 260 },
    there = { x: 660, y: 100 },
    bounds = graphBounds([here, there, { x: 100, y: 420 }]);
  const sweep = (relation: "out" | "in" | "both" | "none") =>
    sweepTones(here, [{ ...there, relation }], bounds);
  // The selected node is the hollow triangle tone.
  const order = (relation: "out" | "in" | "both" | "none") =>
    sweep(relation).map((t) => (t.wave === "triangle" ? "here" : "there"));
  it("plays the source before the target", () => {
    expect(order("out")).toEqual(["here", "there"]);
    expect(order("in")).toEqual(["there", "here"]);
    expect(order("both")).toEqual(["here", "there", "here"]);
  });
  it("plays undirected connections as a fast four-note back-and-forth", () => {
    expect(order("none")).toEqual(["here", "there", "here", "there"]);
    const gap = (tones: ReturnType<typeof sweep>) =>
      tones[1].start - tones[0].start;
    expect(gap(sweep("none"))).toBeLessThan(gap(sweep("out")));
  });
  it("places each node where it is on the graph", () => {
    const [a, b] = sweep("out");
    expect(a.pan).toBe(0);
    expect(b.pan).toBe(1);
    expect(b.frequency).toBeGreaterThan(a.frequency);
    expect(a.frequency).toBe(
      cueFor("pitch", { ...event, ...positionSteps(here.x, here.y, bounds) })[0]
        .frequency,
    );
  });
  it("pauses between connections", () => {
    const two = sweepTones(
      here,
      [
        { ...there, relation: "out" },
        { ...there, relation: "out" },
      ],
      bounds,
    );
    expect(two[2].start - two[1].start).toBeGreaterThan(
      2 * (two[1].start - two[0].start),
    );
  });
});
