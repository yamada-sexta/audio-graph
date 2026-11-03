import { describe, expect, it } from "vitest";
import { connectionDegrees, type Graph } from "../model";
import {
  cueFor,
  defaultSettings,
  designs,
  positionSteps,
  readSettings,
  sweepTones,
  type CueEvent,
} from "./designs";
const event: CueEvent = { kind: "navigate", incoming: 2, outgoing: 3 };
describe("incoming and outgoing sound designs", () => {
  it("offers pitch, counted sounds and separator designs", () => {
    expect(designs.map((d) => d.id)).toEqual(["pitch", "rhythm", "separator"]);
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
  it("plays the exact degree count, including zero and large counts", () => {
    expect(cueFor("rhythm", { ...event, incoming: 0, outgoing: 0 })).toEqual(
      [],
    );
    const outgoingOnly = cueFor("rhythm", {
      ...event,
      incoming: 0,
      outgoing: 5,
    });
    expect(outgoingOnly).toHaveLength(5);
    expect(outgoingOnly.every((t) => t.frequency === 660)).toBe(true);
    const many = cueFor("rhythm", { ...event, incoming: 8, outgoing: 11 });
    expect(many.filter((t) => t.frequency === 220)).toHaveLength(8);
    expect(many.filter((t) => t.frequency === 660)).toHaveLength(11);
  });
  it("plays exactly one unpitched separator between the count groups", () => {
    const tones = cueFor("separator", { ...event, incoming: 3, outgoing: 2 });
    expect(tones.map((t) => t.frequency)).toEqual([440, 440, 440, 0, 440, 440]);
    expect(tones.filter((tone) => tone.noise)).toHaveLength(1);
    expect(tones[3].noise).toBe(true);
    expect(
      tones
        .filter((tone) => !tone.noise)
        .every((tone) => tone.wave === "sine" && tone.frequency === 440),
    ).toBe(true);
    expect(tones[3].start).toBeGreaterThan(tones[2].start + tones[2].duration);
    expect(tones[4].start).toBeGreaterThan(tones[3].start + tones[3].duration);
    expect(
      cueFor("separator", { ...event, incoming: 0, outgoing: 0 }).map(
        (t) => t.frequency,
      ),
    ).toEqual([0]);
    expect(
      cueFor("separator", { ...event, incoming: 8, outgoing: 11 }),
    ).toHaveLength(20);
  });
  it("includes undirected edges in both sound counts", () => {
    const graph: Graph = {
      nodes: [],
      edges: [
        { id: "ab", source: "a", target: "b", directed: false, label: "" },
        { id: "ca", source: "c", target: "a", directed: true, label: "" },
      ],
    };
    const degrees = connectionDegrees(graph, "a");
    const sounds = cueFor("rhythm", { kind: "navigate", ...degrees });
    expect(sounds.map((tone) => tone.frequency)).toEqual([220, 220, 660]);
    const separated = cueFor("separator", { kind: "navigate", ...degrees });
    expect(separated.map((tone) => tone.frequency)).toEqual([440, 440, 0, 440]);
  });
  it("retains distinct confirmation and boundary cues", () => {
    for (const kind of [
      "edit",
      "boundary",
      "better",
      "worse",
      "overlap",
      "split",
    ] as const)
      expect(cueFor("pitch", { ...event, kind })).toEqual(
        cueFor("rhythm", { ...event, kind }),
      );
    expect(cueFor("pitch", { ...event, kind: "edit" })).not.toEqual(
      cueFor("pitch", { ...event, kind: "boundary" }),
    );
  });
  it("discards saved mute options and migrates retired designs without losing other settings", () => {
    expect(readSettings(null)).toEqual(defaultSettings);
    expect(
      readSettings({ variant: "timbre", volume: 40, delay: 200 }),
    ).toMatchObject({ variant: "pitch", volume: 40, delay: 200 });
    expect(readSettings({ voice: false, cues: false })).toEqual(
      defaultSettings,
    );
    expect(readSettings({ browserSpeech: true }).browserSpeech).toBe(true);
    expect(readSettings({ browserSpeech: "yes" }).browserSpeech).toBe(false);
    expect(readSettings({ volume: 0 }).volume).toBe(70);
    expect(readSettings({ volume: 500, delay: -1 })).toMatchObject({
      volume: 100,
      delay: 0,
    });
  });
});

describe("look-around sweep", () => {
  const here = { x: 380, y: 260 },
    there = { x: 660, y: 100 };
  const sweep = (relation: "out" | "in" | "both" | "none") =>
    sweepTones(here, [{ ...there, relation }]);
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
    expect(b.pan).toBeGreaterThan(0);
    expect(b.frequency).toBeGreaterThan(a.frequency);
    expect(positionSteps(here.x, here.y)).toEqual({ pitchStep: 7, panStep: 0 });
    expect(a.frequency).toBeCloseTo(659.26, 1);
  });
  it("pauses between connections", () => {
    const two = sweepTones(here, [
      { ...there, relation: "out" },
      { ...there, relation: "out" },
    ]);
    expect(two[2].start - two[1].start).toBeGreaterThan(
      2 * (two[1].start - two[0].start),
    );
  });
});
