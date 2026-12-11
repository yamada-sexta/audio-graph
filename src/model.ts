import { validateRecording, type NodeRecording } from "./audio/recording";

export const MAX_GRAPH_FILE_SIZE = 2_000_000;

/** Graph topology is independent of layout, navigation, and audio settings. */
export interface GraphNode {
  id: string;
  label: string;
  x: number;
  y: number;
  voice: number;
  recording?: NodeRecording;
}
export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  label: string;
  directed: boolean;
}
export interface Graph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}
export interface EditorState {
  graph: Graph;
  selectedId: string;
}
export type Direction = "up" | "down" | "left" | "right";
export const MAX_NODES = 200;
export const MAX_EDGES = 1000;
export const MAX_LABEL = 160;
export const MAX_COORDINATE = 20000;

export function findNode(graph: Graph, id: string): GraphNode {
  const node = graph.nodes.find((node) => node.id === id);
  if (!node) throw new Error("That node is no longer in the graph.");
  return node;
}
export function incidentEdges(graph: Graph, id: string): GraphEdge[] {
  return graph.edges.filter((edge) => edge.source === id || edge.target === id);
}
export function connectionDegrees(graph: Graph, id: string) {
  let incoming = 0,
    outgoing = 0,
    undirected = 0;
  for (const edge of incidentEdges(graph, id)) {
    if (!edge.directed) {
      incoming++;
      outgoing++;
      undirected++;
    } else {
      if (edge.target === id) incoming++;
      if (edge.source === id) outgoing++;
    }
  }
  return { incoming, outgoing, undirected };
}
export function neighbors(graph: Graph, id: string): GraphNode[] {
  const ids = new Set(
    incidentEdges(graph, id).map((edge) =>
      edge.source === id ? edge.target : edge.source,
    ),
  );
  return graph.nodes.filter((node) => ids.has(node.id));
}
export function describeNode(graph: Graph, id: string): string {
  const node = findNode(graph, id);
  const connections = incidentEdges(graph, id);
  const degrees = connectionDegrees(graph, id);
  return `${node.label}. Node ${graph.nodes.findIndex((n) => n.id === id) + 1} of ${graph.nodes.length}. ${connections.length} ${connections.length === 1 ? "connection" : "connections"}. ${degrees.incoming} incoming, ${degrees.outgoing} outgoing, ${degrees.undirected} undirected.${node.recording ? " Audio recording attached." : ""}`;
}
export function describeEdge(
  graph: Graph,
  edge: GraphEdge,
  fromId: string,
): string {
  const other = findNode(
    graph,
    edge.source === fromId ? edge.target : edge.source,
  );
  const direction =
    edge.source === edge.target
      ? "Self connection"
      : edge.directed
        ? edge.source === fromId
          ? "Outgoing to"
          : "Incoming from"
        : "Connected to";
  return `${direction} ${other.label}${edge.label ? `: ${edge.label}` : ""}`;
}

/** Spatial navigation is independent of edges. This permits moving between
 * visually adjacent nodes even when they are not directly connected. */
export function spatialNeighbor(
  graph: Graph,
  id: string,
  direction: Direction,
): GraphNode | undefined {
  const origin = findNode(graph, id);
  return graph.nodes
    .filter((node) => node.id !== id)
    .map((node) => {
      const dx = node.x - origin.x,
        dy = node.y - origin.y;
      const forward =
        direction === "right"
          ? dx
          : direction === "left"
            ? -dx
            : direction === "down"
              ? dy
              : -dy;
      const cross =
        direction === "up" || direction === "down"
          ? Math.abs(dx)
          : Math.abs(dy);
      return { node, forward, cross, score: forward + cross * 4 };
    })
    .filter(
      (candidate) =>
        candidate.forward > 1 && candidate.cross <= candidate.forward * 2,
    )
    .sort((a, b) => a.score - b.score || a.node.id.localeCompare(b.node.id))[0]
    ?.node;
}

/** Tree navigation reads parent/child from directed edges, independent of
 * node position. A node's parent is the source of its first incoming directed
 * edge; children are its outgoing directed edges' targets, ordered left to
 * right by position so sibling order matches what is on screen. Graphs with
 * cycles or multiple parents still yield a usable, if partial, tree view. */
export function treeParent(graph: Graph, id: string): GraphNode | undefined {
  const edge = graph.edges.find((e) => e.directed && e.target === id);
  return edge ? graph.nodes.find((n) => n.id === edge.source) : undefined;
}
export function treeChildren(graph: Graph, id: string): GraphNode[] {
  return graph.edges
    .filter((e) => e.directed && e.source === id)
    .map((e) => graph.nodes.find((n) => n.id === e.target))
    .filter((n): n is GraphNode => !!n)
    .sort((a, b) => a.x - b.x || a.id.localeCompare(b.id));
}
export function treeSiblings(graph: Graph, id: string): GraphNode[] {
  const parent = treeParent(graph, id);
  return parent ? treeChildren(graph, parent.id) : [];
}

/** Grid mode turns node coordinates into columns and rows. Coordinates within
 * GRID_TOLERANCE of a line's first coordinate share that line, so nearly
 * aligned nodes form one column or row. Only lines holding a node exist, so
 * arrows skip empty space but can stop on empty cells where lines cross. */
export const GRID_TOLERANCE = 40;
export interface GridLine {
  min: number;
  max: number;
  center: number;
}
export interface GridCell {
  column: number;
  row: number;
}
export interface Grid {
  columns: GridLine[];
  rows: GridLine[];
}
function gridLines(values: number[]): GridLine[] {
  const lines: GridLine[] = [];
  let members: number[] = [];
  const close = () =>
    lines.push({
      min: members[0],
      max: members.at(-1)!,
      center: Math.round(members.reduce((a, b) => a + b, 0) / members.length),
    });
  for (const value of [...values].sort((a, b) => a - b)) {
    if (members.length && value - members[0] > GRID_TOLERANCE) {
      close();
      members = [];
    }
    members.push(value);
  }
  if (members.length) close();
  return lines;
}
export function graphGrid(graph: Graph): Grid {
  return {
    columns: gridLines(graph.nodes.map((n) => n.x)),
    rows: gridLines(graph.nodes.map((n) => n.y)),
  };
}
function lineIndex(lines: GridLine[], value: number) {
  const index = lines.findIndex((l) => value >= l.min && value <= l.max);
  if (index >= 0) return index;
  let best = 0;
  lines.forEach((l, i) => {
    if (Math.abs(l.center - value) < Math.abs(lines[best].center - value))
      best = i;
  });
  return best;
}
export function gridCellAt(
  grid: Grid,
  point: { x: number; y: number },
): GridCell {
  return {
    column: lineIndex(grid.columns, point.x),
    row: lineIndex(grid.rows, point.y),
  };
}
export function gridPoint(grid: Grid, cell: GridCell) {
  return { x: grid.columns[cell.column].center, y: grid.rows[cell.row].center };
}
/** Nodes in a cell, closest to the cell's center first. */
export function gridCellNodes(
  graph: Graph,
  grid: Grid,
  cell: GridCell,
): GraphNode[] {
  const center = gridPoint(grid, cell);
  return graph.nodes
    .filter((node) => {
      const at = gridCellAt(grid, node);
      return at.column === cell.column && at.row === cell.row;
    })
    .sort(
      (a, b) =>
        Math.hypot(a.x - center.x, a.y - center.y) -
        Math.hypot(b.x - center.x, b.y - center.y),
    );
}
export function gridStep(
  grid: Grid,
  cell: GridCell,
  direction: Direction,
): GridCell | undefined {
  const next = {
    column:
      cell.column + (direction === "right" ? 1 : direction === "left" ? -1 : 0),
    row: cell.row + (direction === "down" ? 1 : direction === "up" ? -1 : 0),
  };
  return next.column >= 0 &&
    next.column < grid.columns.length &&
    next.row >= 0 &&
    next.row < grid.rows.length
    ? next
    : undefined;
}
/** Names an empty cell's position and the nearest node along its column and
 * row, so the way back to a node is always spoken. */
export function describeGridCell(
  graph: Graph,
  grid: Grid,
  cell: GridCell,
): string {
  const hints: string[] = [];
  for (const [direction, words] of [
    ["up", "above"],
    ["down", "below"],
    ["left", "to the left"],
    ["right", "to the right"],
  ] as [Direction, string][]) {
    for (
      let next = gridStep(grid, cell, direction);
      next;
      next = gridStep(grid, next, direction)
    ) {
      const found = gridCellNodes(graph, grid, next)[0];
      if (found) {
        hints.push(`${found.label} ${words}.`);
        break;
      }
    }
  }
  return `Empty. Column ${cell.column + 1} of ${grid.columns.length}, row ${cell.row + 1} of ${grid.rows.length}. ${hints.join(" ")}`.trim();
}

const TOOL_NAMES = [
  "Blender",
  "Google Docs",
  "Consensus",
  "Claude Code",
  "Mind maps",
  "Zotero",
  "TypeScript",
  "Instagram",
  "Figma",
  "Work Buddy",
  "Python",
  "Google Slides",
  "ChatGPT/Claude",
  "Unity",
  "Research papers",
  "Discord",
  "GitHub",
  "Adobe Illustrator",
  "Gemini",
  "Microsoft Word",
  "Rhino",
  "Lucidchart",
  "Zoom",
  "Codex",
  "Wiki",
  "Adobe Photoshop",
  "ChatGPT",
  "C++",
  "Notion",
  "Google Docs/Overleaf",
  "AI agents",
  "YouTube",
  "Git",
  "draw.io",
  "Claude",
  "Other programming languages",
  "VS Code",
];

/** Mulberry32: tiny seeded PRNG so the random example is reproducible. */
function seededRandom(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function slug(label: string, i: number) {
  return `${label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")}-${i}`;
}

/** Ctrl+1: the same tool names scattered with scattered, arbitrary links and
 * no spatial grouping, the "before" state for the clustering examples. */
export function randomExample(): EditorState {
  const rand = seededRandom(7);
  const nodes: GraphNode[] = TOOL_NAMES.map((label, i) => ({
    id: slug(label, i),
    label,
    x: Math.round(80 + rand() * 1400),
    y: Math.round(80 + rand() * 900),
    voice: i % 4,
  }));
  const edges: GraphEdge[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const linkCount = 1 + Math.floor(rand() * 2);
    for (let k = 0; k < linkCount; k++) {
      const j = Math.floor(rand() * nodes.length);
      if (j === i) continue;
      edges.push({
        id: `e${edges.length}`,
        source: nodes[i].id,
        target: nodes[j].id,
        label: "",
        directed: false,
      });
    }
  }
  return { graph: { nodes, edges }, selectedId: nodes[0].id };
}

interface ToolCluster {
  label: string;
  tools: string[];
}
const TOOL_CLUSTERS: ToolCluster[] = [
  {
    label: "AI assistants",
    tools: [
      "Claude Code",
      "Claude",
      "ChatGPT",
      "ChatGPT/Claude",
      "Gemini",
      "Codex",
      "AI agents",
      "Work Buddy",
    ],
  },
  {
    label: "Design and 3D",
    tools: [
      "Figma",
      "Blender",
      "Rhino",
      "Unity",
      "Adobe Illustrator",
      "Adobe Photoshop",
      "draw.io",
      "Lucidchart",
    ],
  },
  {
    label: "Docs and writing",
    tools: [
      "Google Docs",
      "Microsoft Word",
      "Google Docs/Overleaf",
      "Notion",
      "Wiki",
      "Google Slides",
    ],
  },
  {
    label: "Research",
    tools: ["Research papers", "Zotero", "Consensus", "Mind maps"],
  },
  {
    label: "Dev tools",
    tools: [
      "TypeScript",
      "Python",
      "C++",
      "Other programming languages",
      "Git",
      "GitHub",
      "VS Code",
    ],
  },
  {
    label: "Comms and sharing",
    tools: ["Discord", "Zoom", "Instagram", "YouTube"],
  },
];

/** Ctrl+2: the same tools grouped into tight spatial clusters by affinity, with
 * connections only within each cluster, so position and pulse count both carry
 * the grouping without any extra parent nodes. */
export function clusterExample(): EditorState {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const clusterOrigins = [
    { x: 160, y: 140 },
    { x: 760, y: 140 },
    { x: 1360, y: 140 },
    { x: 160, y: 620 },
    { x: 760, y: 620 },
    { x: 1360, y: 620 },
  ];
  TOOL_CLUSTERS.forEach((cluster, ci) => {
    const origin = clusterOrigins[ci];
    const ids = cluster.tools.map((label, i) => {
      const id = slug(label, nodes.length);
      const column = i % 2,
        row = Math.floor(i / 2);
      nodes.push({
        id,
        label,
        x: origin.x + column * 220,
        y: origin.y + row * 110,
        voice: ci % 4,
      });
      return id;
    });
    // A light chain within the cluster: enough links to pulse, no cross-cluster noise.
    for (let i = 1; i < ids.length; i++)
      edges.push({
        id: `e${edges.length}`,
        source: ids[i - 1],
        target: ids[i],
        label: "",
        directed: false,
      });
  });
  return { graph: { nodes, edges }, selectedId: nodes[0].id };
}

interface StageGroup {
  label: string;
  tools: string[];
}
const STAGE_GROUPS: StageGroup[] = [
  {
    label: "Pre-ideation",
    tools: [
      "Research papers",
      "Zotero",
      "Consensus",
      "Wiki",
      "YouTube",
      "Instagram",
    ],
  },
  {
    label: "Ideation",
    tools: [
      "Mind maps",
      "Notion",
      "ChatGPT",
      "Claude",
      "Gemini",
      "AI agents",
      "Google Docs",
    ],
  },
  {
    label: "Prototyping",
    tools: [
      "Figma",
      "Blender",
      "Rhino",
      "Unity",
      "Adobe Illustrator",
      "Adobe Photoshop",
      "draw.io",
      "Lucidchart",
      "VS Code",
      "TypeScript",
      "Python",
      "C++",
      "Other programming languages",
      "Claude Code",
      "Codex",
      "Git",
      "GitHub",
      "Work Buddy",
    ],
  },
  {
    label: "Critique",
    tools: [
      "Zoom",
      "Discord",
      "Google Slides",
      "Google Docs/Overleaf",
      "Microsoft Word",
      "ChatGPT/Claude",
    ],
  },
];

/** Ctrl+3: a root "Stages" node with one child per project stage, and each
 * tool as a leaf under the stage where it is typically used, forming a shallow
 * tree rather than a flat affinity cluster. */
export function hierarchyExample(): EditorState {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const rootId = "stages-root";
  nodes.push({ id: rootId, label: "Stages", x: 900, y: 40, voice: 0 });
  const stageOrigins = [
    { x: 80, y: 220 },
    { x: 560, y: 220 },
    { x: 1040, y: 220 },
    { x: 1620, y: 220 },
  ];
  STAGE_GROUPS.forEach((stage, si) => {
    const origin = stageOrigins[si];
    const stageId = slug(stage.label, nodes.length);
    nodes.push({
      id: stageId,
      label: stage.label,
      x: origin.x + 80,
      y: origin.y,
      voice: 1,
    });
    edges.push({
      id: `e${edges.length}`,
      source: rootId,
      target: stageId,
      label: "",
      directed: true,
    });
    stage.tools.forEach((label, i) => {
      const column = i % 2,
        row = Math.floor(i / 2);
      const id = slug(label, nodes.length);
      nodes.push({
        id,
        label,
        x: origin.x + column * 180,
        y: origin.y + 140 + row * 100,
        voice: (si + 2) % 4,
      });
      edges.push({
        id: `e${edges.length}`,
        source: stageId,
        target: id,
        label: "",
        directed: true,
      });
    });
  });
  return { graph: { nodes, edges }, selectedId: rootId };
}

export function exampleGraph(): EditorState {
  const graph: Graph = {
    nodes: [
      {
        id: "gathering",
        label: "Neighborhood gathering",
        x: 380,
        y: 260,
        voice: 0,
      },
      { id: "stories", label: "Share stories", x: 100, y: 100, voice: 1 },
      { id: "music", label: "Music circle", x: 380, y: 100, voice: 2 },
      { id: "mural", label: "Community mural", x: 660, y: 100, voice: 3 },
      { id: "table", label: "Community table", x: 100, y: 260, voice: 0 },
      { id: "access", label: "Accessible spaces", x: 660, y: 260, voice: 1 },
      { id: "quiet", label: "Quiet corner", x: 100, y: 420, voice: 2 },
      {
        id: "welcome",
        label: "Welcome new neighbors",
        x: 380,
        y: 420,
        voice: 3,
      },
      { id: "seeds", label: "Seed exchange", x: 660, y: 420, voice: 0 },
    ],
    edges: [
      {
        id: "e1",
        source: "gathering",
        target: "stories",
        label: "",
        directed: false,
      },
      {
        id: "e2",
        source: "gathering",
        target: "music",
        label: "",
        directed: false,
      },
      {
        id: "e3",
        source: "music",
        target: "mural",
        label: "Collaborate",
        directed: true,
      },
      {
        id: "e4",
        source: "mural",
        target: "gathering",
        label: "Inspire",
        directed: true,
      },
      {
        id: "e5",
        source: "gathering",
        target: "table",
        label: "",
        directed: false,
      },
      {
        id: "e6",
        source: "table",
        target: "quiet",
        label: "",
        directed: false,
      },
      {
        id: "e7",
        source: "quiet",
        target: "access",
        label: "",
        directed: false,
      },
      {
        id: "e8",
        source: "access",
        target: "welcome",
        label: "",
        directed: false,
      },
      {
        id: "e9",
        source: "welcome",
        target: "gathering",
        label: "",
        directed: false,
      },
      {
        id: "e10",
        source: "seeds",
        target: "welcome",
        label: "",
        directed: false,
      },
      {
        id: "e11",
        source: "table",
        target: "seeds",
        label: "Share",
        directed: true,
      },
    ],
  };
  return { graph, selectedId: "gathering" };
}
export function blankGraph(): EditorState {
  return { graph: { nodes: [], edges: [] }, selectedId: "" };
}

export type Edit =
  | { type: "add-node"; node: GraphNode }
  | { type: "rename-node"; id: string; label: string }
  | { type: "set-recording"; id: string; recording?: NodeRecording }
  | { type: "delete-node"; id: string }
  | { type: "move-node"; id: string; x: number; y: number }
  | { type: "add-edge"; edge: GraphEdge }
  | { type: "edit-edge"; id: string; label: string; directed: boolean }
  | { type: "delete-edge"; id: string };

function validLabel(label: string, optional = false) {
  const value = label.trim();
  if ((!optional && !value) || value.length > MAX_LABEL)
    throw new Error(`Use ${optional ? "up to" : "1–"}${MAX_LABEL} characters.`);
  return value;
}
function validCoordinates(x: number, y: number) {
  if (![x, y].every((n) => Number.isFinite(n) && Math.abs(n) <= MAX_COORDINATE))
    throw new Error(
      `Positions must be between -${MAX_COORDINATE} and ${MAX_COORDINATE}.`,
    );
}
export function editGraph(current: EditorState, edit: Edit): EditorState {
  const state = structuredClone(current);
  const graph = state.graph;
  switch (edit.type) {
    case "add-node": {
      if (graph.nodes.length >= MAX_NODES)
        throw new Error(`This prototype supports ${MAX_NODES} nodes.`);
      if (graph.nodes.some((n) => n.id === edit.node.id))
        throw new Error("Node IDs must be unique.");
      validCoordinates(edit.node.x, edit.node.y);
      validateRecording(edit.node.recording);
      graph.nodes.push({ ...edit.node, label: validLabel(edit.node.label) });
      state.selectedId = edit.node.id;
      break;
    }
    case "rename-node":
      findNode(graph, edit.id).label = validLabel(edit.label);
      break;
    case "set-recording": {
      validateRecording(edit.recording);
      const node = findNode(graph, edit.id);
      if (edit.recording === undefined) delete node.recording;
      else node.recording = { ...edit.recording };
      break;
    }
    case "delete-node": {
      const index = graph.nodes.findIndex((n) => n.id === edit.id);
      if (index < 0) throw new Error("That node is no longer in the graph.");
      graph.nodes.splice(index, 1);
      graph.edges = graph.edges.filter(
        (e) => e.source !== edit.id && e.target !== edit.id,
      );
      if (state.selectedId === edit.id)
        state.selectedId =
          graph.nodes[Math.min(index, graph.nodes.length - 1)]?.id ?? "";
      break;
    }
    case "move-node": {
      validCoordinates(edit.x, edit.y);
      Object.assign(findNode(graph, edit.id), { x: edit.x, y: edit.y });
      break;
    }
    case "add-edge": {
      if (graph.edges.length >= MAX_EDGES)
        throw new Error(`This prototype supports ${MAX_EDGES} connections.`);
      findNode(graph, edit.edge.source);
      findNode(graph, edit.edge.target);
      if (graph.edges.some((e) => e.id === edit.edge.id))
        throw new Error("Connection IDs must be unique.");
      // Cycles, self-loops, parallel edges and shared destinations are all valid.
      graph.edges.push({
        ...edit.edge,
        label: validLabel(edit.edge.label, true),
      });
      break;
    }
    case "edit-edge": {
      const edge = graph.edges.find((e) => e.id === edit.id);
      if (!edge) throw new Error("That connection no longer exists.");
      edge.label = validLabel(edit.label, true);
      edge.directed = edit.directed;
      break;
    }
    case "delete-edge": {
      if (!graph.edges.some((e) => e.id === edit.id))
        throw new Error("That connection no longer exists.");
      graph.edges = graph.edges.filter((e) => e.id !== edit.id);
      break;
    }
  }
  if (exportGraph(state).length > MAX_GRAPH_FILE_SIZE)
    throw new Error(
      "This graph is full. Remove a recording before adding another.",
    );
  return state;
}

/** Find free space without changing graph topology. */
export function newNodePosition(
  graph: Graph,
  selectedId: string,
): { x: number; y: number } {
  const origin = graph.nodes.find((n) => n.id === selectedId) ?? {
    x: 100,
    y: 100,
  };
  for (let ring = 0; ring < 30; ring++) {
    for (const [dx, dy] of [
      [280, 0],
      [0, 160],
      [-280, 0],
      [0, -160],
    ]) {
      const x = origin.x + dx * (ring + 1),
        y = origin.y + dy * (ring + 1);
      if (
        Math.abs(x) <= MAX_COORDINATE &&
        Math.abs(y) <= MAX_COORDINATE &&
        !graph.nodes.some(
          (n) => Math.abs(n.x - x) < 230 && Math.abs(n.y - y) < 90,
        )
      )
        return { x, y };
    }
  }
  return { x: 100, y: 100 };
}

export interface HistoryState {
  past: EditorState[];
  present: EditorState;
  future: EditorState[];
}
export function commit(
  history: HistoryState,
  present: EditorState,
): HistoryState {
  return {
    past: [...history.past.slice(-49), structuredClone(history.present)],
    present,
    future: [],
  };
}
export function undo(history: HistoryState): HistoryState {
  return !history.past.length
    ? history
    : {
        past: history.past.slice(0, -1),
        present: structuredClone(history.past.at(-1)!),
        future: [structuredClone(history.present), ...history.future],
      };
}
export function redo(history: HistoryState): HistoryState {
  return !history.future.length
    ? history
    : {
        past: [...history.past, structuredClone(history.present)],
        present: structuredClone(history.future[0]),
        future: history.future.slice(1),
      };
}
export function exportGraph(state: EditorState): string {
  return JSON.stringify({ version: 2, ...state }, null, 2);
}

/** Packs graph JSON into a URL-safe string for the `graph` query param,
 * so a diagram can be shared as a single link with no server-side storage. */
export function encodeGraphParam(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

/** Reverses encodeGraphParam(). Throws if the param isn't valid base64url. */
export function decodeGraphParam(encoded: string): string {
  const padded = encoded.replace(/-/g, "+").replace(/_/g, "/");
  const padding = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  let binary: string;
  try {
    binary = atob(padded + padding);
  } catch {
    throw new Error("That diagram link is corrupted.");
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

export function importGraph(text: string): EditorState {
  if (text.length > MAX_GRAPH_FILE_SIZE)
    throw new Error("Choose a graph file smaller than 2 MB.");
  let data: any;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file is not valid JSON.");
  }
  if (data?.version === 1) return migrateTree(data);
  if (
    !data ||
    data.version !== 2 ||
    !Array.isArray(data.graph?.nodes) ||
    !Array.isArray(data.graph?.edges)
  )
    throw new Error(
      "Choose a version 2 Soundbranch graph or a legacy version 1 map.",
    );
  if (
    data.graph.nodes.length > MAX_NODES ||
    data.graph.edges.length > MAX_EDGES
  )
    throw new Error(
      `Graphs support up to ${MAX_NODES} nodes and ${MAX_EDGES} connections.`,
    );
  const ids = new Set<string>();
  const edgeIds = new Set<string>();
  function id(value: unknown, seen: Set<string>) {
    if (
      typeof value !== "string" ||
      !value ||
      value.length > 100 ||
      seen.has(value)
    )
      throw new Error("Every node and connection needs a unique valid ID.");
    seen.add(value);
    return value;
  }
  const graph: Graph = {
    nodes: data.graph.nodes.map((n: any, i: number): GraphNode => {
      if (!n || typeof n.label !== "string")
        throw new Error("Every node needs a label.");
      validCoordinates(n.x, n.y);
      validateRecording(n.recording);
      if (
        n.voice !== undefined &&
        (!Number.isInteger(n.voice) || n.voice < 0 || n.voice > 3)
      )
        throw new Error("Voices must be numbered 0–3.");
      return {
        id: id(n.id, ids),
        label: validLabel(n.label),
        x: n.x,
        y: n.y,
        voice: n.voice ?? i % 4,
        ...(n.recording === undefined ? {} : { recording: { ...n.recording } }),
      };
    }),
    edges: [],
  };
  graph.edges = data.graph.edges.map((e: any): GraphEdge => {
    if (!e || !ids.has(e.source) || !ids.has(e.target))
      throw new Error("Every connection must reference existing nodes.");
    if (typeof e.directed !== "boolean" || typeof e.label !== "string")
      throw new Error("Connections need a label and a directed flag.");
    return {
      id: id(e.id, edgeIds),
      source: e.source,
      target: e.target,
      label: validLabel(e.label, true),
      directed: e.directed,
    };
  });
  return {
    graph,
    selectedId: ids.has(data.selectedId)
      ? data.selectedId
      : (graph.nodes[0]?.id ?? ""),
  };
}

/** Read-only compatibility adapter. Version 1 hierarchy is discarded after import. */
function migrateTree(data: any): EditorState {
  const graph: Graph = { nodes: [], edges: [] };
  const seen = new Set<string>();
  function visit(node: any, parentId: string | undefined, depth: number) {
    if (depth > 20 || graph.nodes.length >= MAX_NODES)
      throw new Error("The legacy map exceeds the prototype limits.");
    if (
      !node ||
      typeof node.id !== "string" ||
      !node.id ||
      node.id.length > 100 ||
      seen.has(node.id) ||
      typeof node.label !== "string" ||
      !Array.isArray(node.children)
    )
      throw new Error("The legacy map contains an invalid node.");
    seen.add(node.id);
    graph.nodes.push({
      id: node.id,
      label: validLabel(node.label),
      x: 100 + depth * 280,
      y: 100 + graph.nodes.length * 100,
      voice: graph.nodes.length % 4,
    });
    if (parentId)
      graph.edges.push({
        id: `legacy-${graph.edges.length}`,
        source: parentId,
        target: node.id,
        label: "",
        directed: false,
      });
    node.children.forEach((child: unknown) => visit(child, node.id, depth + 1));
  }
  visit(data.root, undefined, 0);
  return {
    graph,
    selectedId: seen.has(data.selectedId) ? data.selectedId : graph.nodes[0].id,
  };
}
