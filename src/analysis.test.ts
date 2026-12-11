import { describe, expect, it } from "vitest";
import {
  bearings,
  crossings,
  describeBearings,
  describeLayout,
  describeSplit,
  moveFeedback,
  overlaps,
  splitBy,
} from "./analysis";
import { exampleGraph, type Graph } from "./model";

const node = (id: string, x = 0, y = 0) => ({ id, label: id, x, y, voice: 0 });
const edge = (id: string, source: string, target: string) => ({
  id,
  source,
  target,
  label: "",
  directed: false,
});
// a–c and b–d form an X; e sits apart.
const cross = (): Graph => ({
  nodes: [
    node("a", 0, 0),
    node("b", 600, 0),
    node("c", 600, 400),
    node("d", 0, 400),
    node("e", 1200, 0),
  ],
  edges: [edge("ac", "a", "c"), edge("bd", "b", "d")],
});

describe("layout checks", () => {
  it("counts crossing lines, ignoring shared endpoints and parallel edges", () => {
    const graph = cross();
    expect(crossings(graph)).toHaveLength(1);
    graph.edges.push(edge("ac2", "c", "a"), edge("ab", "a", "b"));
    expect(crossings(graph)).toHaveLength(1);
  });
  it("finds overlapping node boxes", () => {
    const graph = cross();
    expect(overlaps(graph)).toEqual([]);
    graph.nodes[4].x = 700;
    expect(overlaps(graph)).toEqual([["b", "e"]]);
  });
  it("summarises in one short line and names the worst node", () => {
    expect(describeLayout({ nodes: [node("a")], edges: [] })).toBe(
      "Layout clear.",
    );
    const graph = cross();
    graph.nodes[4].x = 700;
    expect(describeLayout(graph)).toBe("1 crossing, 1 overlap. Most at b.");
  });
  it("reports only what a move changed", () => {
    const before = cross();
    const after = structuredClone(before);
    after.nodes[1].x = 0; // b–d becomes vertical: no crossing
    expect(moveFeedback(before, after, "b")).toEqual({
      text: "Overlaps a. 1 fewer crossing.",
      trend: "overlap",
    });
    const away = structuredClone(after);
    away.nodes[1].x = -300;
    expect(moveFeedback(after, away, "b")).toEqual({
      text: "Clear of other nodes.",
      trend: "better",
    });
    const still = structuredClone(away);
    still.nodes[1].y = 20;
    expect(moveFeedback(away, still, "b")).toEqual({
      text: "",
      trend: "same",
    });
  });
});

describe("split warnings", () => {
  const chain = (): Graph => ({
    nodes: ["a", "b", "c", "d"].map((id) => node(id)),
    edges: [edge("ab", "a", "b"), edge("bc", "b", "c"), edge("cd", "c", "d")],
  });
  it("names what a node deletion would cut off", () => {
    const graph = chain();
    graph.edges.push(edge("ac", "a", "c"));
    const groups = splitBy(graph, { node: "c" });
    expect(groups).toEqual([["d"]]);
    expect(describeSplit(graph, groups, true)).toBe("d would be cut off.");
    expect(splitBy(graph, { node: "b" })).toEqual([]);
  });
  it("names groups cut off by removing an edge, and stays quiet for cycles", () => {
    const graph = chain();
    const groups = splitBy(graph, { edge: "bc" });
    expect(describeSplit(graph, groups, false)).toBe(
      "c and 1 other are cut off.",
    );
    expect(splitBy(exampleGraph().graph, { edge: "e1" })).toEqual([
      ["stories"],
    ]);
    expect(splitBy(exampleGraph().graph, { edge: "e6" })).toEqual([]);
  });
  it("counts parts when a hub splits into several", () => {
    const graph: Graph = {
      nodes: ["h", "a", "b", "c"].map((id) => node(id)),
      edges: [edge("1", "h", "a"), edge("2", "h", "b"), edge("3", "h", "c")],
    };
    expect(describeSplit(graph, splitBy(graph, { node: "h" }), true)).toBe(
      "This would split the group into 3 parts.",
    );
  });
});

describe("clock bearings", () => {
  it("lists connected nodes clockwise from 12", () => {
    const { graph } = exampleGraph();
    expect(describeBearings(bearings(graph, "gathering"))).toBe(
      "Music circle at 12, from Community mural at 2, Inspire, Welcome new neighbors at 6, Community table at 9, Share stories at 10.",
    );
    expect(describeBearings([])).toBe("No connected nodes.");
    expect(
      describeBearings(bearings(graph, "music")).startsWith(
        "to Community mural at 3, Collaborate",
      ),
    ).toBe(true);
  });
  it("marks connections in both directions", () => {
    const graph: Graph = {
      nodes: [node("a", 0, 0), node("b", 300, 0)],
      edges: [
        { ...edge("1", "a", "b"), directed: true },
        { ...edge("2", "b", "a"), directed: true },
      ],
    };
    expect(describeBearings(bearings(graph, "a"))).toBe("to and from b at 3.");
  });
  it("appends non-empty edge labels as the weight", () => {
    const graph: Graph = {
      nodes: [node("a", 0, 0), node("b", 300, 0)],
      edges: [{ ...edge("1", "a", "b"), label: "cost 2", directed: false }],
    };
    expect(describeBearings(bearings(graph, "a"))).toBe(
      "b at 3, cost 2.",
    );
  });
  it("joins multiple parallel edge labels between the same pair", () => {
    const graph: Graph = {
      nodes: [node("a", 0, 0), node("b", 300, 0)],
      edges: [
        { ...edge("1", "a", "b"), label: "cost 2", directed: false },
        { ...edge("2", "a", "b"), label: "backup", directed: false },
      ],
    };
    expect(describeBearings(bearings(graph, "a"))).toBe(
      "b at 3, cost 2, backup.",
    );
  });
});
