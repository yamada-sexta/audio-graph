import {
  createEffect,
  createMemo,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import {
  connectionDegrees,
  incidentEdges,
  type Graph,
  type GraphEdge,
} from "../model";

import { audioIcon } from "../audio/icons";

export interface GraphCanvasHandle {
  focus: () => void;
}
export function GraphCanvas(props: {
  graph: Graph;
  selectedId: string;
  connectingFrom: string | null;
  zoom: number;
  onSelect: (id: string, focus?: boolean) => void;
  onKeyDown: (event: KeyboardEvent) => void;
  bind: (handle: GraphCanvasHandle) => void;
}) {
  let viewport!: HTMLDivElement;
  const refs = new Map<string, HTMLButtonElement>();
  const bounds = createMemo(() => {
    const minX = Math.min(0, ...props.graph.nodes.map((n) => n.x));
    const minY = Math.min(0, ...props.graph.nodes.map((n) => n.y));
    return {
      minX,
      minY,
      width: Math.max(860, ...props.graph.nodes.map((n) => n.x - minX + 360)),
      height: Math.max(530, ...props.graph.nodes.map((n) => n.y - minY + 210)),
    };
  });
  const location = (id: string) => {
    const node = props.graph.nodes.find((n) => n.id === id)!;
    return { x: node.x - bounds().minX + 40, y: node.y - bounds().minY + 40 };
  };
  function edgePath(edge: GraphEdge) {
    const a = location(edge.source),
      b = location(edge.target);
    const source = { x: a.x + 100, y: a.y + 31 },
      target = { x: b.x + 100, y: b.y + 31 };
    const peers = props.graph.edges.filter(
      (e) =>
        (e.source === edge.source && e.target === edge.target) ||
        (e.source === edge.target && e.target === edge.source),
    );
    const index = peers.findIndex((e) => e.id === edge.id);
    if (edge.source === edge.target) {
      const extra = index * 18;
      return {
        d: `M ${a.x + 200} ${a.y + 32} C ${a.x + 290 + extra} ${a.y + 32}, ${a.x + 170} ${a.y - 62 - extra}, ${a.x + 155} ${a.y}`,
        x: a.x + 225 + extra,
        y: a.y - 16 - extra,
      };
    }
    const dx = target.x - source.x,
      dy = target.y - source.y,
      distance = Math.hypot(dx, dy) || 1;
    const cut = Math.min(
      0.46,
      1 / Math.max(Math.abs(dx) / 106, Math.abs(dy) / 37),
    );
    const sx = source.x + dx * cut,
      sy = source.y + dy * cut;
    const tx = target.x - dx * cut,
      ty = target.y - dy * cut;
    const offset = (index - (peers.length - 1) / 2) * 50;
    // Stable perpendicular orientation keeps reciprocal edges from overlapping.
    const sign = edge.source < edge.target ? 1 : -1;
    const cx = (sx + tx) / 2 - (dy / distance) * offset * sign,
      cy = (sy + ty) / 2 + (dx / distance) * offset * sign;
    return {
      d: `M ${sx} ${sy} Q ${cx} ${cy} ${tx} ${ty}`,
      x: (sx + 2 * cx + tx) / 4,
      y: (sy + 2 * cy + ty) / 4 - 7,
    };
  }
  function reveal() {
    const element = refs.get(props.selectedId);
    if (!element || !viewport) return;
    const box = viewport.getBoundingClientRect(),
      target = element.getBoundingClientRect();
    const left =
      target.left < box.left + 16
        ? target.left - box.left - 16
        : target.right > box.right - 16
          ? target.right - box.right + 16
          : 0;
    const top =
      target.top < box.top + 16
        ? target.top - box.top - 16
        : target.bottom > box.bottom - 16
          ? target.bottom - box.bottom + 16
          : 0;
    viewport.scrollBy({ left, top, behavior: "instant" });
  }
  function selectNearest(event: MouseEvent) {
    if ((event.target as Element).closest("button")) return;
    let nearestId: string | undefined;
    let nearestDistance = Infinity;
    for (const [id, element] of refs) {
      const box = element.getBoundingClientRect();
      const distance = Math.hypot(
        event.clientX - (box.left + box.width / 2),
        event.clientY - (box.top + box.height / 2),
      );
      if (distance < nearestDistance) {
        nearestId = id;
        nearestDistance = distance;
      }
    }
    if (nearestId) props.onSelect(nearestId);
    else focus();
  }
  function focus() {
    (refs.get(props.selectedId) ?? viewport).focus({ preventScroll: true });
    reveal();
  }
  onMount(() => {
    props.bind({ focus });
    const observer = new ResizeObserver(reveal);
    observer.observe(viewport);
    onCleanup(() => observer.disconnect());
  });
  createEffect(() => {
    void props.selectedId;
    void props.zoom;
    bounds();
    const frame = requestAnimationFrame(reveal);
    onCleanup(() => cancelAnimationFrame(frame));
  });
  function Node(propsNode: { id: string }) {
    let element!: HTMLButtonElement;
    const node = () => props.graph.nodes.find((n) => n.id === propsNode.id)!;
    const count = () => incidentEdges(props.graph, propsNode.id).length;
    const degrees = () => connectionDegrees(props.graph, propsNode.id);
    onMount(() => {
      refs.set(propsNode.id, element);
    });
    onCleanup(() => {
      if (refs.get(propsNode.id) === element) refs.delete(propsNode.id);
    });
    return (
      <button
        ref={element}
        type="button"
        class={`graph-node ${props.selectedId === node().id ? "selected" : ""} ${props.connectingFrom === node().id ? "link-source" : ""}`}
        style={{
          left: `${location(node().id).x}px`,
          top: `${location(node().id).y}px`,
        }}
        tabindex={props.selectedId === node().id ? 0 : -1}
        aria-label={node().label}
        aria-pressed={props.selectedId === node().id}
        aria-description={`${count()} connections. ${degrees().incoming} incoming, ${degrees().outgoing} outgoing, ${degrees().undirected} undirected.${node().audioIcon ? ` Audio icon: ${audioIcon(node().audioIcon)?.name}.` : ""}`}
        onClick={() => props.onSelect(node().id)}
        onFocus={() => {
          if (props.selectedId !== node().id) props.onSelect(node().id, false);
        }}
      >
        <Show when={node().audioIcon}>
          <span
            class="node-icon-marker"
            aria-hidden="true"
            title={audioIcon(node().audioIcon)?.name}
          >
            ♪
          </span>
        </Show>
        <span class="node-label">{node().label}</span>
        <span class="node-count" aria-hidden="true">
          {degrees().incoming} in · {degrees().outgoing} out ·{" "}
          {degrees().undirected} undirected
        </span>
      </button>
    );
  }
  return (
    <div
      ref={viewport}
      class="graph-viewport"
      role="group"
      aria-label="Graph canvas"
      tabindex={props.graph.nodes.length ? -1 : 0}
      onKeyDown={props.onKeyDown}
      onClick={selectNearest}
    >
      <Show
        when={props.graph.nodes.length}
        fallback={<div class="empty-graph">No nodes yet.</div>}
      >
        <div
          class="graph-surface"
          style={{
            width: `${bounds().width * props.zoom}px`,
            height: `${bounds().height * props.zoom}px`,
          }}
        >
          <div
            class="graph-world"
            style={{
              width: `${bounds().width}px`,
              height: `${bounds().height}px`,
              transform: `scale(${props.zoom})`,
            }}
          >
            <svg
              class="graph-edges"
              width={bounds().width}
              height={bounds().height}
              aria-hidden="true"
            >
              <defs>
                <marker
                  id="edge-arrow"
                  viewBox="0 0 10 10"
                  refX="9"
                  refY="5"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto-start-reverse"
                >
                  <path d="M 0 0 L 10 5 L 0 10 z" fill="context-stroke" />
                </marker>
              </defs>
              <For each={props.graph.edges}>
                {(edge) => (
                  <g
                    class={
                      edge.source === props.selectedId ||
                      edge.target === props.selectedId
                        ? "incident-edge"
                        : ""
                    }
                  >
                    <path
                      d={edgePath(edge).d}
                      marker-end={
                        edge.directed ? "url(#edge-arrow)" : undefined
                      }
                    />
                    <Show when={edge.label}>
                      <text
                        x={edgePath(edge).x}
                        y={edgePath(edge).y}
                        text-anchor="middle"
                      >
                        {edge.label.length > 28
                          ? edge.label.slice(0, 27) + "…"
                          : edge.label}
                      </text>
                    </Show>
                  </g>
                )}
              </For>
            </svg>
            <For each={props.graph.nodes.map((n) => n.id)}>
              {(id) => <Node id={id} />}
            </For>
          </div>
        </div>
      </Show>
    </div>
  );
}
