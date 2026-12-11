import { findNode, neighbors, type Graph, type GraphEdge } from "./model";

/** Layout and connectivity facts that sighted readers get at a glance.
 * Wording stays short: report only what changed or what needs attention. */
export const NODE_WIDTH = 200;
export const NODE_HEIGHT = 62;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const centre = (graph: Graph, id: string) => {
  const node = findNode(graph, id);
  return { x: node.x + NODE_WIDTH / 2, y: node.y + NODE_HEIGHT / 2 };
};

/** Node pairs whose boxes intersect on the canvas. */
export function overlaps(graph: Graph): [string, string][] {
  const pairs: [string, string][] = [];
  graph.nodes.forEach((a, i) =>
    graph.nodes.slice(i + 1).forEach((b) => {
      if (Math.abs(a.x - b.x) < NODE_WIDTH && Math.abs(a.y - b.y) < NODE_HEIGHT)
        pairs.push([a.id, b.id]);
    }),
  );
  return pairs;
}

/** Edges drawn as straight lines between node centres that cross each other.
 * Edges sharing an endpoint, self-connections and parallel duplicates are
 * not counted, because the drawing never shows them as a crossing. */
export function crossings(graph: Graph): [GraphEdge, GraphEdge][] {
  const seen = new Set<string>();
  const edges = graph.edges.filter((e) => {
    const key = [e.source, e.target].sort().join("\n");
    if (e.source === e.target || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const side = (
    a: { x: number; y: number },
    b: { x: number; y: number },
    c: { x: number; y: number },
  ) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
  const result: [GraphEdge, GraphEdge][] = [];
  edges.forEach((e, i) =>
    edges.slice(i + 1).forEach((f) => {
      if ([e.source, e.target].some((id) => id === f.source || id === f.target))
        return;
      const [p1, p2, q1, q2] = [e.source, e.target, f.source, f.target].map(
        (id) => centre(graph, id),
      );
      if (
        side(p1, p2, q1) * side(p1, p2, q2) < 0 &&
        side(q1, q2, p1) * side(q1, q2, p2) < 0
      )
        result.push([e, f]);
    }),
  );
  return result;
}

export function describeLayout(graph: Graph): string {
  const cross = crossings(graph),
    over = overlaps(graph);
  if (!cross.length && !over.length) return "Layout clear.";
  const score = new Map<string, number>();
  const bump = (id: string, by: number) =>
    score.set(id, (score.get(id) ?? 0) + by);
  // Overlaps hide labels, so they outrank crossings when choosing a node.
  over.flat().forEach((id) => bump(id, 3));
  cross.forEach((pair) =>
    pair.forEach((e) => [e.source, e.target].forEach((id) => bump(id, 1))),
  );
  const worst = [...score].sort((a, b) => b[1] - a[1])[0][0];
  const parts = [
    cross.length && plural(cross.length, "crossing"),
    over.length && plural(over.length, "overlap"),
  ].filter(Boolean);
  return `${parts.join(", ")}. Most at ${findNode(graph, worst).label}.`;
}

export type LayoutTrend = "better" | "worse" | "overlap" | "same";
/** Compare a node's layout before and after it moves. Silent when nothing changed. */
export function moveFeedback(
  before: Graph,
  after: Graph,
  id: string,
): { text: string; trend: LayoutTrend } {
  const touching = (graph: Graph) =>
    overlaps(graph)
      .filter((pair) => pair.includes(id))
      .map((pair) => (pair[0] === id ? pair[1] : pair[0]));
  const was = touching(before),
    now = touching(after);
  const gained = now.filter((n) => !was.includes(n)),
    lost = was.filter((n) => !now.includes(n));
  const delta = crossings(after).length - crossings(before).length;
  const label = (ids: string[]) =>
    ids.map((n) => findNode(after, n).label).join(" and ");
  const text = [
    gained.length && `Overlaps ${label(gained)}.`,
    lost.length && !now.length && "Clear of other nodes.",
    delta &&
      `${Math.abs(delta)} ${delta > 0 ? "more" : "fewer"} ${Math.abs(delta) === 1 ? "crossing" : "crossings"}.`,
  ]
    .filter(Boolean)
    .join(" ");
  const trend: LayoutTrend = now.length
    ? "overlap"
    : delta > 0
      ? "worse"
      : delta < 0 || lost.length
        ? "better"
        : "same";
  return { text, trend };
}

function components(graph: Graph): string[][] {
  const adjacent = new Map(graph.nodes.map((n) => [n.id, [] as string[]]));
  for (const e of graph.edges) {
    adjacent.get(e.source)!.push(e.target);
    adjacent.get(e.target)!.push(e.source);
  }
  const seen = new Set<string>(),
    groups: string[][] = [];
  for (const start of graph.nodes) {
    if (seen.has(start.id)) continue;
    const group = [start.id];
    seen.add(start.id);
    for (let i = 0; i < group.length; i++)
      for (const next of adjacent.get(group[i])!)
        if (!seen.has(next)) {
          seen.add(next);
          group.push(next);
        }
    groups.push(group);
  }
  return groups;
}

/** Groups that a removal would cut off from the largest remaining part of
 * the removed item's group. Empty when connectivity is unaffected. */
export function splitBy(
  graph: Graph,
  removal: { node: string } | { edge: string },
): string[][] {
  const edge =
    "edge" in removal
      ? graph.edges.find((e) => e.id === removal.edge)
      : undefined;
  const anchor = "node" in removal ? removal.node : edge?.source;
  if (!anchor) return [];
  const group = new Set(components(graph).find((g) => g.includes(anchor)));
  const after: Graph =
    "node" in removal
      ? {
          nodes: graph.nodes.filter((n) => n.id !== removal.node),
          edges: graph.edges.filter(
            (e) => e.source !== removal.node && e.target !== removal.node,
          ),
        }
      : { nodes: graph.nodes, edges: graph.edges.filter((e) => e !== edge) };
  const parts = components(after)
    .filter((g) => group.has(g[0]))
    .sort((a, b) => b.length - a.length);
  return parts.slice(1);
}

export function describeSplit(
  graph: Graph,
  groups: string[][],
  future: boolean,
): string {
  if (!groups.length) return "";
  if (groups.length > 1)
    return `${future ? "This would split" : "Split"} the group into ${groups.length + 1} parts.`;
  const [first, ...rest] = groups[0];
  const who = `${findNode(graph, first).label}${rest.length ? ` and ${plural(rest.length, "other")}` : ""}`;
  return `${who} ${future ? "would be" : rest.length ? "are" : "is"} cut off.`;
}

/** How a connected node relates to the origin. "none" means undirected. */
export type Relation = "out" | "in" | "both" | "none";
export interface Bearing {
  id: string;
  relation: Relation;
  label: string;
  x: number;
  y: number;
  /** Clockwise from straight up, in radians. */
  angle: number;
  hour: number;
  distance: number;
  /** Non-empty labels of every edge directly between the origin and this node. */
  edgeLabels: string[];
}
/** Connected nodes by clock direction from the given node, clockwise from 12. */
export function bearings(graph: Graph, id: string): Bearing[] {
  const origin = findNode(graph, id);
  return neighbors(graph, id)
    .filter((n) => n.id !== id)
    .map((n) => {
      const dx = n.x - origin.x,
        dy = n.y - origin.y;
      const angle = (Math.atan2(dx, -dy) + 2 * Math.PI) % (2 * Math.PI);
      const hour = Math.round(angle / (Math.PI / 6)) % 12 || 12;
      const connecting = graph.edges.filter(
        (e) =>
          (e.source === id && e.target === n.id) ||
          (e.source === n.id && e.target === id),
      );
      const between = connecting.filter((e) => e.directed);
      const out = between.some((e) => e.source === id),
        incoming = between.some((e) => e.target === id);
      return {
        id: n.id,
        x: n.x,
        y: n.y,
        relation: (out && incoming
          ? "both"
          : out
            ? "out"
            : incoming
              ? "in"
              : "none") as Relation,
        label: n.label,
        angle,
        hour,
        distance: Math.hypot(dx, dy),
        edgeLabels: connecting.map((e) => e.label.trim()).filter(Boolean),
      };
    })
    .sort((a, b) => (a.hour % 12) - (b.hour % 12) || a.angle - b.angle);
}

export function describeBearings(list: Bearing[]): string {
  if (!list.length) return "No connected nodes.";
  const prefix = { out: "to ", in: "from ", both: "to and from ", none: "" };
  const shown = list.slice(0, 8).map((b) => {
    const weight = b.edgeLabels.length
      ? `, ${b.edgeLabels.join(", ")}`
      : "";
    return `${prefix[b.relation]}${b.label} at ${b.hour}${weight}`;
  });
  return `${shown.join(", ")}${list.length > 8 ? `, and ${list.length - 8} more` : ""}.`;
}
