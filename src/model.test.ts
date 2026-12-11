import { describe, expect, it } from "vitest";
import {
  blankGraph,
  commit,
  connectionDegrees,
  decodeGraphParam,
  describeGridCell,
  editGraph,
  encodeGraphParam,
  exampleGraph,
  exportGraph,
  findNode,
  graphGrid,
  gridCellAt,
  gridCellNodes,
  gridStep,
  importGraph,
  incidentEdges,
  neighbors,
  redo,
  spatialNeighbor,
  treeChildren,
  treeParent,
  treeSiblings,
  undo,
  type EditorState,
} from "./model";

const node = (id: string, x = 0, y = 0) => ({ id, label: id, x, y, voice: 0 });
const edge = (id: string, source: string, target: string, directed = true) => ({
  id,
  source,
  target,
  label: "",
  directed,
});
function threeNodes(): EditorState {
  return {
    graph: {
      nodes: [node("a"), node("b", 280), node("c", 280, 160)],
      edges: [],
    },
    selectedId: "a",
  };
}

describe("arbitrary graph topology", () => {
  it("stores independent node and edge arrays with no root or nested children", () => {
    const state = exampleGraph();
    expect(state.graph.nodes.length).toBe(9);
    expect(state.graph.edges.length).toBe(11);
    expect(state).not.toHaveProperty("root");
    expect(
      state.graph.nodes.every((n) => !("children" in n) && !("parent" in n)),
    ).toBe(true);
  });
  it("permits a directed cycle and round-trips it", () => {
    let state = threeNodes();
    for (const e of [
      edge("ab", "a", "b"),
      edge("bc", "b", "c"),
      edge("ca", "c", "a"),
    ])
      state = editGraph(state, { type: "add-edge", edge: e });
    expect(state.graph.edges).toHaveLength(3);
    expect(importGraph(exportGraph(state))).toEqual(state);
  });
  it("permits shared destinations, reciprocal links, self-loops and parallel edges", () => {
    let state = threeNodes();
    for (const e of [
      edge("ab", "a", "b"),
      edge("cb", "c", "b"),
      edge("ba", "b", "a"),
      edge("aa", "a", "a"),
      edge("ab2", "a", "b", false),
    ])
      state = editGraph(state, { type: "add-edge", edge: e });
    expect(state.graph.edges).toHaveLength(5);
    expect(neighbors(state.graph, "a").map((n) => n.id)).toEqual(["a", "b"]);
  });
  it("includes each undirected edge once in both degrees, including loops and parallel edges", () => {
    const state = threeNodes();
    state.graph.edges = [
      edge("ab", "a", "b"),
      edge("ab2", "a", "b"),
      edge("ba", "b", "a"),
      edge("aa", "a", "a"),
      edge("ac", "a", "c", false),
      edge("aa2", "a", "a", false),
    ];
    expect(connectionDegrees(state.graph, "a")).toEqual({
      incoming: 4,
      outgoing: 5,
      undirected: 2,
    });
    expect(connectionDegrees(state.graph, "c")).toEqual({
      incoming: 1,
      outgoing: 1,
      undirected: 1,
    });
  });
  it("deletes only the node and its incident connections, preserving other nodes and edges", () => {
    const state = threeNodes();
    state.graph.edges = [
      edge("ab", "a", "b"),
      edge("bc", "b", "c"),
      edge("ca", "c", "a"),
    ];
    const next = editGraph(state, { type: "delete-node", id: "a" });
    expect(next.graph.nodes.map((n) => n.id)).toEqual(["b", "c"]);
    expect(next.graph.edges).toEqual([edge("bc", "b", "c")]);
    expect(next.selectedId).toBe("b");
    expect(state.graph.nodes).toHaveLength(3);
  });
  it("allows an empty graph and adding the first node", () => {
    const first = editGraph(blankGraph(), {
      type: "add-node",
      node: node("first"),
    });
    expect(first.selectedId).toBe("first");
    expect(editGraph(first, { type: "delete-node", id: "first" })).toEqual(
      blankGraph(),
    );
  });
  it("moving nodes does not alter their identity or any edges", () => {
    const state = exampleGraph();
    const next = editGraph(state, {
      type: "move-node",
      id: "gathering",
      x: -20,
      y: 500,
    });
    expect(next.graph.edges).toEqual(state.graph.edges);
    expect(findNode(next.graph, "gathering")).toMatchObject({
      x: -20,
      y: 500,
      voice: 0,
    });
  });
  it("edits and removes an edge without removing either endpoint", () => {
    const state = exampleGraph();
    const next = editGraph(state, {
      type: "edit-edge",
      id: "e1",
      label: "inspires",
      directed: true,
    });
    expect(next.graph.edges[0]).toMatchObject({
      label: "inspires",
      directed: true,
    });
    const removed = editGraph(next, { type: "delete-edge", id: "e1" });
    expect(removed.graph.nodes).toEqual(state.graph.nodes);
    expect(removed.graph.edges).toHaveLength(10);
  });
  it("undo and redo restore cyclic topology and focus", () => {
    const state = exampleGraph();
    const h = commit(
      { present: state, past: [], future: [] },
      editGraph(state, { type: "delete-node", id: "gathering" }),
    );
    expect(undo(h).present).toEqual(state);
    expect(redo(undo(h))).toEqual(h);
  });
  it("rejects dangling endpoints and duplicate edge IDs", () => {
    const state = exampleGraph();
    expect(() =>
      editGraph(state, {
        type: "add-edge",
        edge: edge("missing", "gathering", "missing"),
      }),
    ).toThrow();
    expect(() =>
      editGraph(state, {
        type: "add-edge",
        edge: edge("e1", "music", "stories"),
      }),
    ).toThrow();
  });
});

describe("spatial keyboard navigation", () => {
  it("moves vertically across aligned nodes, regardless of connections", () => {
    const graph = exampleGraph().graph;
    expect(spatialNeighbor(graph, "stories", "down")?.id).toBe("table");
    expect(spatialNeighbor(graph, "table", "down")?.id).toBe("quiet");
    expect(spatialNeighbor(graph, "quiet", "up")?.id).toBe("table");
    expect(spatialNeighbor(graph, "music", "right")?.id).toBe("mural");
    expect(spatialNeighbor(graph, "music", "left")?.id).toBe("stories");
  });
  it("reports a boundary and does not require a parent", () => {
    const graph = exampleGraph().graph;
    expect(spatialNeighbor(graph, "stories", "up")).toBeUndefined();
    expect(spatialNeighbor(graph, "stories", "left")).toBeUndefined();
    expect(
      spatialNeighbor({ ...graph, edges: [] }, "stories", "down")?.id,
    ).toBe("table");
  });
  it("includes a self-loop once in incident connections", () => {
    const graph = { nodes: [node("a")], edges: [edge("aa", "a", "a")] };
    expect(incidentEdges(graph, "a")).toHaveLength(1);
  });
});

describe("tree keyboard navigation", () => {
  const graph = {
    nodes: [
      node("root", 100, 0),
      node("left", 0, 100),
      node("right", 200, 100),
      node("leaf1", -50, 200),
      node("leaf2", 50, 200),
    ],
    edges: [
      edge("e1", "root", "left"),
      edge("e2", "root", "right"),
      edge("e3", "left", "leaf1"),
      edge("e4", "left", "leaf2"),
    ],
  };
  it("finds the parent via the incoming directed edge", () => {
    expect(treeParent(graph, "left")?.id).toBe("root");
    expect(treeParent(graph, "right")?.id).toBe("root");
    expect(treeParent(graph, "leaf1")?.id).toBe("left");
    expect(treeParent(graph, "root")).toBeUndefined();
  });
  it("orders children left to right by position", () => {
    expect(treeChildren(graph, "root").map((n) => n.id)).toEqual([
      "left",
      "right",
    ]);
    expect(treeChildren(graph, "left").map((n) => n.id)).toEqual([
      "leaf1",
      "leaf2",
    ]);
    expect(treeChildren(graph, "leaf1")).toEqual([]);
  });
  it("lists siblings including the node itself, ordered by position", () => {
    expect(treeSiblings(graph, "leaf1").map((n) => n.id)).toEqual([
      "leaf1",
      "leaf2",
    ]);
    expect(treeSiblings(graph, "root")).toEqual([]);
  });
});

describe("persistence and migration", () => {
  it("imports files saved with audio icons and drops the retired field", () => {
    const file = JSON.parse(exportGraph(threeNodes()));
    file.graph.nodes[0].audioIcon = "reed";
    const state = importGraph(JSON.stringify(file));
    expect(findNode(state.graph, "a")).not.toHaveProperty("audioIcon");
    expect(state).toEqual(threeNodes());
  });

  it("migrates legacy maps to independent nodes and edges while preserving IDs", () => {
    const state = importGraph(
      JSON.stringify({
        version: 1,
        selectedId: "b",
        root: {
          id: "a",
          label: "Original",
          children: [{ id: "b", label: "Child", children: [] }],
        },
      }),
    );
    expect(state.selectedId).toBe("b");
    expect(state.graph.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(state.graph.edges[0]).toMatchObject({ source: "a", target: "b" });
    const cycle = editGraph(state, {
      type: "add-edge",
      edge: edge("back", "b", "a"),
    });
    expect(cycle.graph.edges).toHaveLength(2);
  });
  it("validates files before replacing a graph", () => {
    expect(() => importGraph("bad")).toThrow(/JSON/);
    const bad = JSON.parse(exportGraph(exampleGraph()));
    bad.graph.edges[0].target = "missing";
    expect(() => importGraph(JSON.stringify(bad))).toThrow(/existing nodes/);
    bad.graph.edges = [];
    bad.graph.nodes[0].x = null;
    expect(() => importGraph(JSON.stringify(bad))).toThrow(/Positions/);
  });
  it("normalizes stale selection and round-trips an empty graph", () => {
    expect(importGraph(exportGraph(blankGraph()))).toEqual(blankGraph());
    const file = JSON.parse(exportGraph(exampleGraph()));
    file.selectedId = "missing";
    expect(importGraph(JSON.stringify(file)).selectedId).toBe("gathering");
  });
});

describe("node recordings", () => {
  const recording = {
    dataUrl: "data:audio/webm;codecs=opus;base64,YWJj",
    durationMs: 1200,
  };
  it("round-trips clips and supports undo, redo and removal", () => {
    const initial = threeNodes();
    const recorded = editGraph(initial, {
      type: "set-recording",
      id: "b",
      recording,
    });
    expect(initial.graph.nodes[1].recording).toBeUndefined();
    expect(importGraph(exportGraph(recorded))).toEqual(recorded);
    const history = commit(
      { past: [], present: initial, future: [] },
      recorded,
    );
    expect(undo(history).present).toEqual(initial);
    expect(redo(undo(history)).present).toEqual(recorded);
    expect(
      editGraph(recorded, { type: "set-recording", id: "b" }).graph.nodes[1]
        .recording,
    ).toBeUndefined();
  });
  it("rejects unsafe or oversized imported clips", () => {
    for (const invalid of [
      null,
      { ...recording, dataUrl: "https://example.com/audio" },
      { ...recording, dataUrl: "data:text/html;base64,YWJj" },
      { ...recording, durationMs: 30001 },
      { ...recording, dataUrl: "data:audio/webm;base64," + "a".repeat(700001) },
    ]) {
      const state = threeNodes();
      Object.assign(state.graph.nodes[0], { recording: invalid });
      expect(() => importGraph(exportGraph(state))).toThrow(/recording/);
    }
  });
});

describe("grid navigation", () => {
  // Four corners and a center: no shared rows or columns with the center.
  const corners = {
    nodes: [
      node("tl", 0, 0),
      node("tr", 600, 0),
      node("c", 300, 200),
      node("bl", 0, 400),
      node("br", 600, 400),
    ],
    edges: [],
  };
  it("makes one column and row per distinct coordinate", () => {
    const grid = graphGrid(corners);
    expect(grid.columns.map((l) => l.center)).toEqual([0, 300, 600]);
    expect(grid.rows.map((l) => l.center)).toEqual([0, 200, 400]);
  });
  it("merges nearly aligned coordinates into one line", () => {
    const grid = graphGrid({
      nodes: [node("a", 0), node("b", 30), node("c", 41), node("d", 300)],
      edges: [],
    });
    expect(grid.columns.map((l) => [l.min, l.max])).toEqual([
      [0, 30],
      [41, 41],
      [300, 300],
    ]);
  });
  it("steps to the next column that holds a node, landing on empty cells", () => {
    const grid = graphGrid(corners);
    const start = gridCellAt(grid, corners.nodes[0]);
    const right = gridStep(grid, start, "right")!;
    expect(right).toEqual({ column: 1, row: 0 });
    expect(gridCellNodes(corners, grid, right)).toEqual([]);
    expect(
      gridCellNodes(corners, grid, gridStep(grid, right, "down")!)[0].id,
    ).toBe("c");
    expect(gridStep(grid, start, "left")).toBeUndefined();
    expect(gridStep(grid, start, "up")).toBeUndefined();
  });
  it("orders nodes sharing a cell by distance from its center", () => {
    const graph = {
      // Center x is 13, the mean of 0, 10 and 30.
      nodes: [node("mid", 0, 0), node("near", 10, 0), node("far", 30, 0)],
      edges: [],
    };
    const grid = graphGrid(graph);
    expect(
      gridCellNodes(graph, grid, { column: 0, row: 0 }).map((n) => n.id),
    ).toEqual(["near", "mid", "far"]);
  });
  it("describes an empty cell with the nearest node along each line", () => {
    const grid = graphGrid(corners);
    expect(describeGridCell(corners, grid, { column: 1, row: 0 })).toBe(
      "Empty. Column 2 of 3, row 1 of 3. c below. tl to the left. tr to the right.",
    );
  });
});

describe("sharing a graph as a link", () => {
  it("round-trips a graph through encode and decode", () => {
    const text = exportGraph(threeNodes());
    expect(decodeGraphParam(encodeGraphParam(text))).toBe(text);
  });
  it("round-trips non-ASCII labels", () => {
    const text = exportGraph(
      editGraph(threeNodes(), {
        type: "rename-node",
        id: "a",
        label: "café 日本語",
      }),
    );
    expect(decodeGraphParam(encodeGraphParam(text))).toBe(text);
  });
  it("produces a URL-safe string with no padding", () => {
    const encoded = encodeGraphParam(exportGraph(threeNodes()));
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
  });
  it("rejects a corrupted link", () => {
    expect(() => decodeGraphParam("not@valid!base64")).toThrow(/corrupted/);
  });
  it("loads through importGraph after a round trip", () => {
    const state = threeNodes();
    const decoded = decodeGraphParam(
      encodeGraphParam(exportGraph(state)),
    );
    expect(importGraph(decoded)).toEqual(state);
  });
});
