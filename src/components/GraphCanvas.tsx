import {
  createEffect,
  createMemo,
  createSignal,
  For,
  onCleanup,
  onMount,
  Show,
} from "solid-js";
import {
  connectionDegrees,
  graphGrid,
  incidentEdges,
  MAX_COORDINATE,
  type Graph,
  type GraphEdge,
} from "../model";

export interface GraphCanvasHandle {
  focus: () => void;
}
export const MIN_GRAPH_ZOOM = 0.5;
export const MAX_GRAPH_ZOOM = 1.8;

type TouchPoint = { x: number; y: number };
type Size = { width: number; height: number };
// Screen pixels kept clear around a graph that is fitted or centred.
const FIT_MARGIN = 40;

/**
 * World size and placement. Along an axis where the nodes fit the viewport,
 * the world shifts by `wanted` (set when the graph was last fitted), clamped
 * so every node stays on screen. Edits therefore leave the graph in place.
 */
function layout(
  nodes: Graph["nodes"],
  zoom: number,
  view: Size,
  wanted: TouchPoint,
) {
  const minX = Math.min(0, ...nodes.map((n) => n.x));
  const minY = Math.min(0, ...nodes.map((n) => n.y));
  const xs = nodes.map((n) => n.x - minX + 40);
  const ys = nodes.map((n) => n.y - minY + 40);
  // Nodes are 200 by 62.
  const content = nodes.length
    ? {
        left: Math.min(...xs),
        top: Math.min(...ys),
        right: Math.max(...xs) + 200,
        bottom: Math.max(...ys) + 62,
      }
    : { left: 0, top: 0, right: 0, bottom: 0 };
  const shift = (size: number, start: number, end: number, want: number) => {
    const low = FIT_MARGIN - start * zoom,
      high = size - FIT_MARGIN - end * zoom;
    return nodes.length && low <= high
      ? Math.max(low, Math.min(high, want))
      : undefined;
  };
  const x = shift(view.width, content.left, content.right, wanted.x);
  const y = shift(view.height, content.top, content.bottom, wanted.y);
  const width = Math.max(860, ...nodes.map((n) => n.x - minX + 360));
  const height = Math.max(530, ...nodes.map((n) => n.y - minY + 210));
  return {
    minX,
    minY,
    width,
    height,
    content,
    offset: { x: x ?? 0, y: y ?? 0 },
    // A centred axis needs no scrolling, so the surface matches the viewport.
    surface: {
      width: x === undefined ? width * zoom : view.width,
      height: y === undefined ? height * zoom : view.height,
    },
  };
}

export function GraphCanvas(props: {
  graph: Graph;
  selectedId: string;
  connectingFrom: string | null;
  gridMode: boolean;
  /** Empty grid cell under the cursor, in graph coordinates. */
  gridSpot: { x: number; y: number } | null;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  /** Changing this zooms and centres the graph to fill the viewport. */
  fitKey: number;
  onSelect: (id: string, focus?: boolean) => void;
  onMove: (id: string, x: number, y: number) => void;
  onKeyDown: (event: KeyboardEvent) => void;
  bind: (handle: GraphCanvasHandle) => void;
}) {
  let viewport!: HTMLDivElement;
  let gridCursor: HTMLDivElement | undefined;
  const refs = new Map<string, HTMLButtonElement>();
  const touches = new Map<number, TouchPoint>();
  // Once a pinch starts, the remaining finger must not become a selection drag.
  let multiTouch = false;
  let suppressPointerClick = false;
  let revealFrame: number | undefined;
  let gestureVersion = 0;
  const [view, setView] = createSignal<Size>({ width: 0, height: 0 });
  const [wanted, setWanted] = createSignal<TouchPoint>({ x: 0, y: 0 });
  const [drag, setDrag] = createSignal<{
    pointerId: number;
    id: string;
    graph: Graph;
    start: TouchPoint;
    point: TouchPoint;
    origin: TouchPoint;
    scroll: TouchPoint;
    zoom: number;
    bounds: ReturnType<typeof layout>;
    x: number;
    y: number;
    moved: boolean;
  }>();
  let pinch:
    | {
        ids: number[];
        distance: number;
        zoom: number;
        anchor: TouchPoint;
      }
    | undefined;
  const bounds = createMemo(() => {
    const moving = drag();
    if (moving) return moving.bounds;
    return layout(props.graph.nodes, props.zoom, view(), wanted());
  });
  const place = (point: { x: number; y: number }) => ({
    x: point.x - bounds().minX + 40,
    y: point.y - bounds().minY + 40,
  });
  // Lines run through node centers; nodes are 200 by 62.
  const gridLines = createMemo(() => {
    if (!props.gridMode) return { columns: [], rows: [] };
    const grid = graphGrid(props.graph);
    return {
      columns: grid.columns.map((l) => place({ x: l.center, y: 0 }).x + 100),
      rows: grid.rows.map((l) => place({ x: 0, y: l.center }).y + 31),
    };
  });
  const location = (id: string) => {
    const node = props.graph.nodes.find((n) => n.id === id)!;
    return place(drag()?.id === id ? drag()! : node);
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
    if (touches.size || drag()) return;
    const element =
      (props.gridSpot && gridCursor) || refs.get(props.selectedId);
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
    const id = nearestNode(event.clientX, event.clientY);
    if (id) props.onSelect(id);
    else focus();
  }
  function nearestNode(x: number, y: number) {
    let nearestId: string | undefined;
    let nearestDistance = Infinity;
    for (const [id, element] of refs) {
      const box = element.getBoundingClientRect();
      const distance = Math.hypot(
        x - (box.left + box.width / 2),
        y - (box.top + box.height / 2),
      );
      if (distance < nearestDistance) {
        nearestId = id;
        nearestDistance = distance;
      }
    }
    return nearestId;
  }
  function selectTouch(point: TouchPoint) {
    const box = viewport.getBoundingClientRect();
    if (
      point.x < box.left ||
      point.x >= box.left + viewport.clientWidth ||
      point.y < box.top ||
      point.y >= box.top + viewport.clientHeight
    )
      return;
    const id = nearestNode(point.x, point.y);
    if (id && id !== props.selectedId) props.onSelect(id, false);
    (id ? refs.get(id) : viewport)?.focus({ preventScroll: true });
  }
  function pair() {
    const [a, b] = [...touches.values()];
    const box = viewport.getBoundingClientRect();
    return {
      distance: Math.hypot(b.x - a.x, b.y - a.y),
      midpoint: {
        x: (a.x + b.x) / 2 - box.left - viewport.clientLeft,
        y: (a.y + b.y) / 2 - box.top - viewport.clientTop,
      },
    };
  }
  function beginPinch() {
    pinch = undefined;
    if (touches.size < 2) return;
    const { distance, midpoint } = pair();
    if (!distance) return;
    pinch = {
      ids: [...touches.keys()].slice(0, 2),
      distance,
      zoom: props.zoom,
      anchor: {
        x: (viewport.scrollLeft + midpoint.x - bounds().offset.x) / props.zoom,
        y: (viewport.scrollTop + midpoint.y - bounds().offset.y) / props.zoom,
      },
    };
  }
  function onPointerDown(event: PointerEvent) {
    if (drag() && event.pointerType === "touch") {
      // A second finger cancels the move preview and starts a normal pinch.
      const moving = drag()!;
      touches.set(moving.pointerId, moving.point);
      setDrag(undefined);
      multiTouch = true;
    }
    if (event.pointerType !== "touch") {
      suppressPointerClick = false;
    }
    const nodeId = (event.target as Element).closest<HTMLElement>(".graph-node")
      ?.dataset.nodeId;
    const node = props.graph.nodes.find((node) => node.id === nodeId);
    if (
      (event.ctrlKey || event.metaKey) &&
      event.button === 0 &&
      !touches.size &&
      !drag() &&
      node
    ) {
      event.preventDefault();
      suppressPointerClick = true;
      if (revealFrame !== undefined) cancelAnimationFrame(revealFrame);
      const point = { x: event.clientX, y: event.clientY };
      setDrag({
        pointerId: event.pointerId,
        id: node.id,
        graph: props.graph,
        start: point,
        point,
        origin: { x: node.x, y: node.y },
        scroll: { x: viewport.scrollLeft, y: viewport.scrollTop },
        zoom: props.zoom,
        bounds: bounds(),
        x: node.x,
        y: node.y,
        moved: false,
      });
      props.onSelect(node.id, false);
      refs.get(node.id)?.focus({ preventScroll: true });
      viewport.setPointerCapture(event.pointerId);
      return;
    }
    if (event.pointerType !== "touch") {
      return;
    }
    event.preventDefault();
    suppressPointerClick = true;
    if (revealFrame !== undefined) cancelAnimationFrame(revealFrame);
    touches.set(event.pointerId, { x: event.clientX, y: event.clientY });
    viewport.setPointerCapture(event.pointerId);
    if (touches.size === 1) selectTouch(touches.get(event.pointerId)!);
    else if (touches.size === 2) {
      multiTouch = true;
      beginPinch();
    }
  }
  function onPointerMove(event: PointerEvent) {
    if (drag()?.pointerId === event.pointerId) {
      event.preventDefault();
      updateDrag(event);
      return;
    }
    if (!touches.has(event.pointerId)) return;
    event.preventDefault();
    const point = { x: event.clientX, y: event.clientY };
    touches.set(event.pointerId, point);
    if (!multiTouch) return selectTouch(point);
    if (touches.size < 2) return;
    if (!pinch) return beginPinch();
    if (!pinch.ids.includes(event.pointerId)) return;
    const { distance, midpoint } = pair();
    const zoom = Math.min(
      MAX_GRAPH_ZOOM,
      Math.max(MIN_GRAPH_ZOOM, (pinch.zoom * distance) / pinch.distance),
    );
    const { offset } = layout(props.graph.nodes, zoom, view(), wanted());
    const left = pinch.anchor.x * zoom + offset.x - midpoint.x;
    const top = pinch.anchor.y * zoom + offset.y - midpoint.y;
    const version = gestureVersion;
    props.onZoomChange(zoom);
    // Solid applies the scaled surface dimensions at the end of this event.
    queueMicrotask(() => {
      if (version === gestureVersion)
        viewport.scrollTo({ left, top, behavior: "instant" });
    });
  }
  function endPointer(event: PointerEvent) {
    if (drag()?.pointerId === event.pointerId) {
      if (event.type === "pointerup") updateDrag(event);
      finishDrag(event.type === "pointerup");
      return;
    }
    if (!touches.delete(event.pointerId)) return;
    if (viewport.hasPointerCapture(event.pointerId))
      viewport.releasePointerCapture(event.pointerId);
    if (pinch?.ids.includes(event.pointerId)) beginPinch();
    if (!touches.size) multiTouch = false;
  }
  function resetTouches() {
    finishDrag(false);
    gestureVersion++;
    const ids = [...touches.keys()];
    touches.clear();
    pinch = undefined;
    multiTouch = false;
    for (const id of ids) {
      if (viewport.hasPointerCapture(id)) viewport.releasePointerCapture(id);
    }
  }
  function updateDrag(event: PointerEvent) {
    const moving = drag()!;
    const point = { x: event.clientX, y: event.clientY };
    const moved =
      moving.moved ||
      Math.hypot(point.x - moving.start.x, point.y - moving.start.y) >= 5;
    const coordinate = (value: number) =>
      Math.max(-MAX_COORDINATE, Math.min(MAX_COORDINATE, Math.round(value)));
    setDrag({
      ...moving,
      point,
      moved,
      x: moved
        ? coordinate(
            moving.origin.x +
              (point.x -
                moving.start.x +
                viewport.scrollLeft -
                moving.scroll.x) /
                moving.zoom,
          )
        : moving.x,
      y: moved
        ? coordinate(
            moving.origin.y +
              (point.y -
                moving.start.y +
                viewport.scrollTop -
                moving.scroll.y) /
                moving.zoom,
          )
        : moving.y,
    });
  }
  function finishDrag(commit: boolean) {
    const moving = drag();
    if (!moving) return;
    setDrag(undefined);
    if (viewport.hasPointerCapture(moving.pointerId))
      viewport.releasePointerCapture(moving.pointerId);
    if (
      commit &&
      moving.moved &&
      (moving.x !== moving.origin.x || moving.y !== moving.origin.y)
    ) {
      props.onMove(moving.id, moving.x, moving.y);
    }
  }
  function onKeyDown(event: KeyboardEvent) {
    if (drag()) {
      finishDrag(false);
      if (event.key === "Escape") {
        event.preventDefault();
        return;
      }
    }
    props.onKeyDown(event);
  }
  function focus() {
    (refs.get(props.selectedId) ?? viewport).focus({ preventScroll: true });
    reveal();
  }
  function measure() {
    setView({ width: viewport.clientWidth, height: viewport.clientHeight });
  }
  // Zooms in until the nodes fill the viewport (never below 100%) and centres
  // them.
  function fit() {
    if (!props.graph.nodes.length || drag() || touches.size) return;
    measure();
    const { content } = layout(props.graph.nodes, 1, view(), wanted());
    const room = (size: number, length: number) =>
      (size - 2 * FIT_MARGIN) / length;
    const zoom = Math.min(
      MAX_GRAPH_ZOOM,
      Math.max(
        1,
        Math.min(
          room(view().width, content.right - content.left),
          room(view().height, content.bottom - content.top),
        ),
      ),
    );
    setWanted({
      x: (view().width - (content.left + content.right) * zoom) / 2,
      y: (view().height - (content.top + content.bottom) * zoom) / 2,
    });
    props.onZoomChange(zoom);
  }
  // Zooms out, below 100% if needed, so every node stays in view. Used when
  // a node is added: rather than scrolling to reveal it (which moves every
  // other node out from under the reader), the whole graph shrinks to fit.
  // A no-op when everything already fits at the current zoom and offset, so
  // adding a node that lands in view never nudges the rest of the graph.
  function fitAll() {
    if (!props.graph.nodes.length || drag() || touches.size) return;
    measure();
    const current = layout(props.graph.nodes, props.zoom, view(), wanted());
    const inView = (size: number, start: number, end: number, offset: number) =>
      offset + start * props.zoom >= 0 && offset + end * props.zoom <= size;
    if (
      inView(
        view().width,
        current.content.left,
        current.content.right,
        current.offset.x,
      ) &&
      inView(
        view().height,
        current.content.top,
        current.content.bottom,
        current.offset.y,
      )
    )
      return;
    const { content } = layout(props.graph.nodes, 1, view(), wanted());
    const room = (size: number, length: number) =>
      (size - 2 * FIT_MARGIN) / length;
    const zoom = Math.max(
      MIN_GRAPH_ZOOM,
      Math.min(
        MAX_GRAPH_ZOOM,
        Math.min(
          room(view().width, content.right - content.left),
          room(view().height, content.bottom - content.top),
        ),
      ),
    );
    setWanted({
      x: (view().width - (content.left + content.right) * zoom) / 2,
      y: (view().height - (content.top + content.bottom) * zoom) / 2,
    });
    props.onZoomChange(zoom);
  }
  createEffect(() => {
    void props.fitKey;
    // Wait a frame so a full-screen change has resized the viewport.
    const frame = requestAnimationFrame(fit);
    onCleanup(() => cancelAnimationFrame(frame));
  });
  // When a node is added, prefer shrinking the view over scrolling to it -
  // scrolling would drag every other node out from under the reader even
  // though none of them moved.
  let lastNodeCount = props.graph.nodes.length;
  createEffect(() => {
    const count = props.graph.nodes.length;
    if (count > lastNodeCount) {
      lastNodeCount = count;
      const frame = requestAnimationFrame(fitAll);
      onCleanup(() => cancelAnimationFrame(frame));
    } else lastNodeCount = count;
  });
  onMount(() => {
    props.bind({ focus });
    const observer = new ResizeObserver(() => {
      measure();
      reveal();
    });
    observer.observe(viewport);
    const suppressClick = (event: MouseEvent) => {
      // Touch and modifier drags are handled on pointer-down/move. Keyboard
      // clicks have detail 0; the next mouse/pen pointer-down resets this flag.
      if (suppressPointerClick && event.detail > 0) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    const hide = () => {
      if (document.hidden) resetTouches();
    };
    viewport.addEventListener("click", suppressClick, true);
    window.addEventListener("blur", resetTouches);
    document.addEventListener("visibilitychange", hide);
    onCleanup(() => {
      resetTouches();
      observer.disconnect();
      viewport.removeEventListener("click", suppressClick, true);
      window.removeEventListener("blur", resetTouches);
      document.removeEventListener("visibilitychange", hide);
    });
  });
  createEffect(() => {
    const moving = drag();
    if (moving && (moving.graph !== props.graph || moving.zoom !== props.zoom))
      finishDrag(false);
  });
  createEffect(() => {
    void props.selectedId;
    void props.gridSpot;
    void props.zoom;
    bounds();
    if (touches.size || drag()) return;
    revealFrame = requestAnimationFrame(reveal);
    onCleanup(() => {
      if (revealFrame !== undefined) cancelAnimationFrame(revealFrame);
    });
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
        data-node-id={node().id}
        type="button"
        class={`graph-node ${props.selectedId === node().id ? "selected" : ""} ${props.connectingFrom === node().id ? "link-source" : ""}`}
        style={{
          left: `${location(node().id).x}px`,
          top: `${location(node().id).y}px`,
        }}
        tabindex={props.selectedId === node().id ? 0 : -1}
        aria-label={node().label}
        aria-pressed={props.selectedId === node().id}
        aria-description={`${count()} connections. ${degrees().incoming} incoming, ${degrees().outgoing} outgoing, ${degrees().undirected} undirected.${node().recording ? " Audio recording attached." : ""}`}
        onClick={() => props.onSelect(node().id)}
        onFocus={() => {
          if (props.selectedId !== node().id) props.onSelect(node().id, false);
        }}
      >
        <Show when={node().recording}>
          <span
            class="node-recording-marker"
            aria-hidden="true"
            title="Audio recording attached"
          >
            ●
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
      class={`graph-viewport${drag()?.moved ? " dragging-node" : ""}`}
      role="group"
      aria-label="Graph canvas"
      tabindex={props.graph.nodes.length ? -1 : 0}
      onKeyDown={onKeyDown}
      onClick={selectNearest}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointer}
      onPointerCancel={endPointer}
      onLostPointerCapture={endPointer}
      onContextMenu={(event) => {
        if (
          drag() ||
          (event.ctrlKey && (event.target as Element).closest(".graph-node"))
        )
          event.preventDefault();
      }}
    >
      <Show
        when={props.graph.nodes.length}
        fallback={<div class="empty-graph">No nodes yet.</div>}
      >
        <div
          class="graph-surface"
          style={{
            width: `${bounds().surface.width}px`,
            height: `${bounds().surface.height}px`,
          }}
        >
          <div
            class="graph-world"
            style={{
              width: `${bounds().width}px`,
              height: `${bounds().height}px`,
              transform: `translate(${bounds().offset.x}px, ${bounds().offset.y}px) scale(${props.zoom})`,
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
              <g class="grid-lines">
                <For each={gridLines().columns}>
                  {(x) => <line x1={x} x2={x} y1={0} y2={bounds().height} />}
                </For>
                <For each={gridLines().rows}>
                  {(y) => <line x1={0} x2={bounds().width} y1={y} y2={y} />}
                </For>
              </g>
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
            <Show when={props.gridSpot}>
              {(spot) => (
                <div
                  ref={gridCursor}
                  class="grid-cursor"
                  aria-hidden="true"
                  style={{
                    left: `${place(spot()).x}px`,
                    top: `${place(spot()).y}px`,
                  }}
                />
              )}
            </Show>
          </div>
        </div>
      </Show>
    </div>
  );
}
