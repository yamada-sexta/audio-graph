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
  blankGraph,
  commit,
  describeEdge,
  describeNode,
  editGraph,
  exampleGraph,
  exportGraph,
  findNode,
  importGraph,
  incidentEdges,
  MAX_LABEL,
  newNodePosition,
  redo,
  spatialNeighbor,
  undo,
  type Direction,
  type Edit,
  type GraphNode,
  type HistoryState,
} from "./model";
import {
  bearings,
  describeBearings,
  describeLayout,
  describeSplit,
  moveFeedback,
  splitBy,
} from "./analysis";
import {
  defaultSettings,
  designs,
  positionSteps,
  readSettings,
  sweepTones,
  type AudioSettings,
  type CueEvent,
  type VariantId,
} from "./audio/designs";
import { AudioPlayer } from "./audio/player";
import { GraphCanvas, type GraphCanvasHandle } from "./components/GraphCanvas";
import "./App.css";

const STORAGE = "soundbranch.graph.v2";
const LEGACY_STORAGE = "soundbranch.workspace.v1";
type Modal = "add" | "rename" | "delete" | "connections" | "new" | "example";

export default function App() {
  let initial = exampleGraph(),
    initialSettings = defaultSettings,
    loadError = "";
  try {
    const raw =
      localStorage.getItem(STORAGE) ?? localStorage.getItem(LEGACY_STORAGE);
    if (raw) {
      const saved = JSON.parse(raw);
      initial = importGraph(JSON.stringify(saved.document ?? saved.map));
      initialSettings = readSettings(saved.settings);
    }
  } catch {
    loadError =
      "Saved data could not be loaded. The example is open; your previous stored data has not been removed.";
  }
  const [history, setHistory] = createSignal<HistoryState>({
    present: initial,
    past: [],
    future: [],
  });
  const [settings, setSettings] = createSignal<AudioSettings>(initialSettings);
  const [activated, setActivated] = createSignal(false);
  const [error, setError] = createSignal(loadError);
  const [message, setMessage] = createSignal(
    "Arrow keys move between nodes. N adds a node. C starts a connection.",
  );
  const [saved, setSaved] = createSignal(false);
  const [modal, setModal] = createSignal<Modal | null>(null);
  const [label, setLabel] = createSignal("");
  const [formError, setFormError] = createSignal("");
  const [sourceId, setSourceId] = createSignal<string | null>(null);
  const [edgeId, setEdgeId] = createSignal("");
  const [edgeLabel, setEdgeLabel] = createSignal("");
  const [edgeDirected, setEdgeDirected] = createSignal(false);
  const [zoom, setZoom] = createSignal(1);
  const [previewValue, setPreviewValue] = createSignal(2);
  let canvas: GraphCanvasHandle | undefined;
  let editDialog!: HTMLDialogElement, helpDialog!: HTMLDialogElement;
  let textInput!: HTMLInputElement, fileInput!: HTMLInputElement;
  let saveTimer: ReturnType<typeof setTimeout>,
    announceTimer: ReturnType<typeof setTimeout>;
  const player = new AudioPlayer(setError);
  const state = () => history().present;
  const graph = () => state().graph;
  const selected = createMemo(() =>
    graph().nodes.find((n) => n.id === state().selectedId),
  );
  const links = createMemo(() =>
    selected() ? incidentEdges(graph(), selected()!.id) : [],
  );
  const currentEdge = createMemo(() => links().find((e) => e.id === edgeId()));
  const deleteSplitGroups = createMemo(() =>
    modal() === "delete" && selected()
      ? splitBy(graph(), { node: selected()!.id })
      : [],
  );
  const deleteSplit = () => describeSplit(graph(), deleteSplitGroups(), true);
  const design = createMemo(() =>
    designs.find((d) => d.id === settings().variant)!,
  );
  const speechSupported = typeof window.speechSynthesis !== "undefined";
  function announce(text: string) {
    clearTimeout(announceTimer);
    setMessage("");
    announceTimer = setTimeout(() => setMessage(text), 20);
  }
  function focusGraph() {
    queueMicrotask(() => {
      if (!modal() && !helpDialog?.open) canvas?.focus();
    });
  }
  function sound(
    kind: CueEvent["kind"],
    speech?: string,
    direction?: Direction,
  ) {
    if (!activated()) return;
    const node = selected();
    player.play(
      {
        kind,
        ...(node
          ? positionSteps(node.x, node.y)
          : { pitchStep: 4, panStep: 0 }),
        connections: node ? incidentEdges(graph(), node.id).length : 0,
        voice: node?.voice ?? 0,
        direction,
      },
      settings(),
      speech ?? (node ? describeNode(graph(), node.id) : "Empty graph."),
    );
  }
  function selectNode(id: string, focus = true) {
    // Native dialog close restores its opener before we focus the edited node.
    // That intermediate focus must not overwrite the edit's selection.
    if (modal()) return;
    const previous = selected();
    if (id !== state().selectedId) {
      const next = findNode(graph(), id);
      setHistory((h) => ({ ...h, present: { ...h.present, selectedId: id } }));
      const dx = next.x - (previous?.x ?? next.x),
        dy = next.y - (previous?.y ?? next.y);
      sound(
        "navigate",
        undefined,
        Math.abs(dx) > Math.abs(dy)
          ? dx > 0
            ? "right"
            : "left"
          : dy > 0
            ? "down"
            : "up",
      );
    }
    if (focus) focusGraph();
  }
  function boundary(text: string) {
    announce(text);
    sound("boundary", text);
  }
  function navigate(direction: Direction) {
    if (!selected()) {
      boundary("Empty graph. Press N to add a node.");
      return;
    }
    const target = spatialNeighbor(graph(), selected()!.id, direction);
    if (target) selectNode(target.id);
    else
      boundary(
        `No node ${direction === "up" ? "above" : direction === "down" ? "below" : `to the ${direction}`} ${selected()!.label}.`,
      );
  }
  function cycleNode(delta: number) {
    if (!graph().nodes.length) return;
    const index = graph().nodes.findIndex((n) => n.id === state().selectedId);
    selectNode(
      graph().nodes[
        (index + delta + graph().nodes.length) % graph().nodes.length
      ].id,
    );
  }
  function apply(
    edit: Edit,
    text: string,
    keepDialog = false,
    cue: CueEvent["kind"] = "edit",
  ) {
    try {
      setHistory((h) => commit(h, editGraph(h.present, edit)));
      announce(text);
      sound(cue, text);
      setError("");
      setFormError("");
      if (!keepDialog) focusGraph();
      return true;
    } catch (e) {
      const text = (e as Error).message;
      setFormError(text);
      boundary(text);
      return false;
    }
  }
  function timeTravel(action: "undo" | "redo") {
    if (!(action === "undo" ? history().past : history().future).length)
      return boundary(`Nothing to ${action}.`);
    setSourceId(null);
    setHistory(action === "undo" ? undo(history()) : redo(history()));
    const text = `${action === "undo" ? "Undid" : "Redid"} the last change.`;
    announce(text);
    sound("edit", text);
    focusGraph();
  }
  function loadEdge(id: string) {
    const edge = links().find((e) => e.id === id);
    setEdgeId(id);
    setEdgeLabel(edge?.label ?? "");
    setEdgeDirected(edge?.directed ?? false);
  }
  function openModal(type: Modal) {
    if (["rename", "delete", "connections"].includes(type) && !selected())
      return boundary("Select or add a node first.");
    setSourceId(null);
    player.stop();
    setFormError("");
    setLabel(type === "rename" ? selected()!.label : "");
    if (type === "connections") loadEdge(links()[0]?.id ?? "");
    setModal(type);
  }
  function closeModal() {
    editDialog.close();
    setModal(null);
    focusGraph();
  }
  function openHelp() {
    player.stop();
    helpDialog.showModal();
  }
  function closeHelp() {
    helpDialog.close();
    focusGraph();
  }
  function startConnection() {
    if (!selected()) return boundary("Add a node first.");
    setSourceId(selected()!.id);
    announce(
      `Connecting from ${selected()!.label}. Arrow keys choose a target. Enter connects. Escape cancels.`,
    );
    focusGraph();
  }
  function finishConnection() {
    const source = sourceId(),
      target = selected();
    if (!source || !target) return;
    if (
      apply(
        {
          type: "add-edge",
          edge: {
            id: crypto.randomUUID(),
            source,
            target: target.id,
            label: "",
            directed: false,
          },
        },
        `Connected ${findNode(graph(), source).label} to ${target.label}.`,
      )
    )
      setSourceId(null);
  }
  function describeSelection() {
    if (!selected()) return boundary("Empty graph. Press N to add a node.");
    const names = links()
      .slice(0, 6)
      .map((e) => describeEdge(graph(), e, selected()!.id));
    const text = `${describeNode(graph(), selected()!.id)} ${names.join(". ")}${links().length > 6 ? ". Open connections for the full list." : ""}`;
    announce(text);
    sound("orient", text);
  }
  function lookAround() {
    if (!selected()) return boundary("Empty graph. Press N to add a node.");
    const list = bearings(graph(), selected()!.id);
    const text = describeBearings(list);
    announce(text);
    if (activated())
      player.playTones(sweepTones(selected()!, list), settings(), text);
  }
  function checkLayout() {
    const text = graph().nodes.length
      ? describeLayout(graph())
      : "Empty graph.";
    announce(text);
    sound(text === "Layout clear." ? "better" : "worse", text);
  }
  function moveSelected(direction: Direction, step: number) {
    const node = selected()!;
    const edit: Edit = {
      type: "move-node",
      id: node.id,
      x:
        node.x +
        (direction === "right" ? step : direction === "left" ? -step : 0),
      y:
        node.y + (direction === "down" ? step : direction === "up" ? -step : 0),
    };
    let feedback: ReturnType<typeof moveFeedback> = { text: "", trend: "same" };
    try {
      feedback = moveFeedback(graph(), editGraph(state(), edit).graph, node.id);
    } catch {
      /* apply() reports the invalid move. */
    }
    apply(
      edit,
      `Moved ${direction}.${feedback.text ? ` ${feedback.text}` : ""}`,
      false,
      feedback.trend === "same" ? "edit" : feedback.trend,
    );
  }
  function submit(event: SubmitEvent) {
    event.preventDefault();
    const type = modal();
    let success = false;
    if (type === "add") {
      const node: GraphNode = {
        id: crypto.randomUUID(),
        label: label(),
        ...newNodePosition(graph(), state().selectedId),
        voice: graph().nodes.length % 4,
      };
      success = apply(
        { type: "add-node", node },
        `Added ${label().trim()}. Press C to connect it.`,
      );
    } else if (type === "rename")
      success = apply(
        { type: "rename-node", id: state().selectedId, label: label() },
        `Renamed node to ${label().trim()}.`,
      );
    else if (type === "delete")
      success = apply(
        { type: "delete-node", id: state().selectedId },
        `Deleted ${selected()!.label}.${deleteSplit() ? ` ${describeSplit(graph(), deleteSplitGroups(), false)}` : ""}`,
        false,
        deleteSplit() ? "split" : "edit",
      );
    else if (type === "new" || type === "example") {
      setHistory((h) =>
        commit(h, type === "new" ? blankGraph() : exampleGraph()),
      );
      announce(
        type === "new"
          ? "Empty graph. Press N to add a node."
          : "Example graph loaded.",
      );
      success = true;
    } else if (type === "connections" && currentEdge()) {
      success = apply(
        {
          type: "edit-edge",
          id: currentEdge()!.id,
          label: edgeLabel(),
          directed: edgeDirected(),
        },
        "Connection updated.",
      );
    }
    if (success) closeModal();
  }
  function removeConnection() {
    if (!currentEdge()) return;
    const groups = splitBy(graph(), { edge: currentEdge()!.id });
    if (
      apply(
        { type: "delete-edge", id: currentEdge()!.id },
        `Connection removed.${groups.length ? ` ${describeSplit(graph(), groups, false)}` : ""}`,
        true,
        groups.length ? "split" : "edit",
      )
    )
      loadEdge(links()[0]?.id ?? "");
  }
  function followConnection() {
    const edge = currentEdge();
    if (!edge) return;
    const id = edge.source === state().selectedId ? edge.target : edge.source;
    closeModal();
    selectNode(id);
  }
  async function toggleAudio() {
    if (activated()) {
      player.stop();
      setActivated(false);
      announce("Audio disabled.");
      return;
    }
    try {
      await player.enable(settings().volume);
      setActivated(true);
      setError("");
      announce("Audio enabled.");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function updateSettings(patch: Partial<AudioSettings>) {
    player.stop();
    setSettings((s) => ({ ...s, ...patch }));
    if (patch.volume !== undefined) player.setVolume(patch.volume);
  }
  function chooseVariant(id: VariantId) {
    updateSettings({ variant: id });
    announce(`${design().name}.`);
  }
  function preview(kind: CueEvent["kind"]) {
    if (!activated() || !settings().cues) return;
    player.play(
      {
        kind,
        pitchStep: previewValue() + 3,
        panStep: previewValue() - 2,
        connections: previewValue(),
        voice: previewValue() % 4,
        direction: "up",
      },
      settings(),
      "",
      true,
    );
    announce(`Preview: ${kind}.`);
  }
  function onCanvasKey(event: KeyboardEvent) {
    if (event.isComposing) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && key === "z") {
      event.preventDefault();
      timeTravel(event.shiftKey ? "redo" : "undo");
      return;
    }
    if ((event.ctrlKey || event.metaKey) && key === "enter") {
      event.preventDefault();
      openModal("add");
      return;
    }
    if (event.ctrlKey || event.metaKey) return;
    const direction = (
      {
        ArrowUp: "up",
        ArrowDown: "down",
        ArrowLeft: "left",
        ArrowRight: "right",
      } as Record<string, Direction | undefined>
    )[event.key];
    if (direction) {
      event.preventDefault();
      if (event.altKey && selected())
        moveSelected(direction, event.shiftKey ? 80 : 20);
      else if (!event.altKey) navigate(direction);
      return;
    }
    if (event.altKey) return;
    if (/^[1-5]$/.test(event.key)) {
      event.preventDefault();
      chooseVariant(designs[+event.key - 1].id);
      return;
    }
    switch (key) {
      case "n":
      case "insert":
        event.preventDefault();
        openModal("add");
        break;
      case "c":
        event.preventDefault();
        startConnection();
        break;
      case "l":
        event.preventDefault();
        openModal("connections");
        break;
      case "enter":
        event.preventDefault();
        sourceId() ? finishConnection() : openModal("rename");
        break;
      case "f2":
        event.preventDefault();
        openModal("rename");
        break;
      case "delete":
      case "backspace":
        event.preventDefault();
        openModal("delete");
        break;
      case " ":
        event.preventDefault();
        describeSelection();
        break;
      case "o":
        event.preventDefault();
        lookAround();
        break;
      case "a":
        event.preventDefault();
        checkLayout();
        break;
      case "pagedown":
        event.preventDefault();
        cycleNode(1);
        break;
      case "pageup":
        event.preventDefault();
        cycleNode(-1);
        break;
      case "home":
        event.preventDefault();
        if (graph().nodes.length) selectNode(graph().nodes[0].id);
        break;
      case "end":
        event.preventDefault();
        if (graph().nodes.length) selectNode(graph().nodes.at(-1)!.id);
        break;
    }
  }
  function onAppKey(event: KeyboardEvent) {
    if (
      event.defaultPrevented ||
      event.isComposing ||
      modal() ||
      helpDialog?.open
    )
      return;
    if (event.key === "F6") {
      event.preventDefault();
      focusGraph();
    } else if (event.key === "F8") {
      event.preventDefault();
      void toggleAudio();
    } else if (event.key === "Escape") {
      event.preventDefault();
      player.stop();
      if (sourceId()) {
        setSourceId(null);
        announce("Connection cancelled.");
      }
      focusGraph();
    } else if (
      event.key === "?" &&
      !(event.target as HTMLElement).closest(
        "input,textarea,select,[contenteditable]",
      )
    ) {
      event.preventDefault();
      openHelp();
    }
  }
  function download() {
    const url = URL.createObjectURL(
      new Blob([exportGraph(state())], { type: "application/json" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = "soundbranch-graph.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    announce("Graph exported.");
  }
  async function upload(event: Event) {
    const input = event.target as HTMLInputElement,
      file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > 500_000)
        throw new Error("Choose a graph file smaller than 500 KB.");
      const imported = importGraph(await file.text());
      player.stop();
      setSourceId(null);
      setHistory((h) => commit(h, imported));
      setError("");
      announce("Graph imported. Undo is available.");
      focusGraph();
    } catch (e) {
      setError((e as Error).message);
    }
    input.value = "";
  }
  function persist() {
    clearTimeout(saveTimer);
    try {
      localStorage.setItem(
        STORAGE,
        JSON.stringify({
          document: JSON.parse(exportGraph(state())),
          settings: settings(),
        }),
      );
      setSaved(true);
    } catch {
      setSaved(false);
      setError(
        "Browser storage is unavailable or full. Export your graph to keep a copy.",
      );
    }
  }
  createEffect(() => {
    state();
    settings();
    setSaved(false);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 200);
  });
  createEffect(() => {
    if (modal()) {
      if (!editDialog.open) editDialog.showModal();
      if (["add", "rename"].includes(modal()!))
        queueMicrotask(() => {
          textInput?.focus();
          textInput?.select();
        });
    }
  });
  onMount(() => {
    focusGraph();
    const hide = () => {
      if (document.hidden) {
        player.stop();
        persist();
      }
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", persist);
    onCleanup(() => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", persist);
    });
  });
  onCleanup(() => {
    player.dispose();
    clearTimeout(saveTimer);
    clearTimeout(announceTimer);
  });
  const modalTitle = () =>
    ({
      add: "Add node",
      rename: "Rename node",
      delete: "Delete node?",
      connections: "Connections",
      new: "New graph?",
      example: "Load example graph?",
    })[modal() ?? "add"];

  return (
    <div class="app-shell" onKeyDown={onAppKey}>
      <a
        href="#graph"
        class="skip-link"
        onClick={(e) => {
          e.preventDefault();
          focusGraph();
        }}
      >
        Skip to graph
      </a>
      <header class="topbar">
        <h1>Soundbranch</h1>
        <div class="header-actions">
          <button onClick={focusGraph}>
            Graph <kbd>F6</kbd>
          </button>
          <button
            class="primary"
            onClick={() => void toggleAudio()}
            aria-label={activated() ? "Disable audio" : "Enable audio"}
            aria-keyshortcuts="F8"
          >
            {activated() ? "Disable audio" : "Enable audio"}{" "}
            <kbd aria-hidden="true">F8</kbd>
          </button>
          <button onClick={openHelp}>
            Keyboard help <kbd>?</kbd>
          </button>
        </div>
      </header>
      <main>
        <div class="audio-designs" role="radiogroup" aria-label="Audio design">
          <span class="control-label">Audio</span>
          <For each={designs}>
            {(d, i) => (
              <label
                class={`design-option ${settings().variant === d.id ? "active" : ""}`}
              >
                <input
                  type="radio"
                  name="design"
                  value={d.id}
                  checked={settings().variant === d.id}
                  onChange={() => chooseVariant(d.id)}
                />
                <span>
                  <kbd aria-hidden="true">{i() + 1}</kbd> {d.name}
                </span>
              </label>
            )}
          </For>
        </div>
        <div id="graph-keys" class="keyboard-strip">
          <span>
            <kbd>↑ ↓ ← →</kbd> move between nodes
          </span>
          <span>
            <kbd>N</kbd> add
          </span>
          <span>
            <kbd>Enter</kbd> rename
          </span>
          <span>
            <kbd>C</kbd> connect
          </span>
          <span>
            <kbd>L</kbd> connections
          </span>
          <span>
            <kbd>Space</kbd> describe
          </span>
          <span>
            <kbd>O</kbd> look around
          </span>
          <span>
            <kbd>A</kbd> check layout
          </span>
          <span>
            <kbd>1–5</kbd> audio design
          </span>
        </div>
        <Show when={error()}>
          <div class="error-banner" role="alert">
            <span>{error()}</span>
            <button onClick={() => setError("")} aria-label="Dismiss error">
              ×
            </button>
          </div>
        </Show>
        <div class="workspace-grid">
          <section class="workspace" id="graph" aria-label="Graph editor">
            <div class="workspace-toolbar">
              <div class="toolbar-group">
                <button
                  class="primary"
                  onClick={() => openModal("add")}
                  aria-keyshortcuts="n Control+Enter Meta+Enter"
                >
                  Add node <kbd aria-hidden="true">N</kbd>
                </button>
                <button
                  disabled={!selected()}
                  onClick={startConnection}
                  aria-keyshortcuts="c"
                >
                  Connect <kbd aria-hidden="true">C</kbd>
                </button>
                <button
                  disabled={!selected()}
                  onClick={() => openModal("connections")}
                  aria-keyshortcuts="l"
                >
                  Connections <kbd aria-hidden="true">L</kbd>
                </button>
                <button
                  disabled={!selected()}
                  onClick={() => openModal("rename")}
                >
                  Rename
                </button>
                <button
                  disabled={!selected()}
                  onClick={() => openModal("delete")}
                >
                  Delete
                </button>
              </div>
              <div class="toolbar-group">
                <button
                  disabled={!history().past.length}
                  onClick={() => timeTravel("undo")}
                  aria-label="Undo last edit"
                >
                  Undo
                </button>
                <button
                  disabled={!history().future.length}
                  onClick={() => timeTravel("redo")}
                  aria-label="Redo last edit"
                >
                  Redo
                </button>
              </div>
            </div>
            <Show when={sourceId()}>
              <div class="connection-mode" role="status">
                Connecting from{" "}
                <strong>{findNode(graph(), sourceId()!).label}</strong>. Choose
                a target with the arrow keys, then Enter. Escape cancels.
              </div>
            </Show>
            <GraphCanvas
              graph={graph()}
              selectedId={state().selectedId}
              connectingFrom={sourceId()}
              zoom={zoom()}
              onSelect={selectNode}
              onKeyDown={onCanvasKey}
              bind={(value) => (canvas = value)}
            />
            <div class="graph-footer">
              <span>
                {graph().nodes.length} nodes · {graph().edges.length}{" "}
                connections
              </span>
              <div class="zoom-controls">
                <button
                  aria-label="Zoom out graph"
                  disabled={zoom() <= 0.5}
                  onClick={() => setZoom((z) => Math.max(0.5, z - 0.1))}
                >
                  −
                </button>
                <output aria-live="off">{Math.round(zoom() * 100)}%</output>
                <button
                  aria-label="Zoom in graph"
                  disabled={zoom() >= 1.8}
                  onClick={() => setZoom((z) => Math.min(1.8, z + 0.1))}
                >
                  +
                </button>
              </div>
              <span class="save-label">
                {saved() ? "Saved locally" : "Unsaved"}
              </span>
            </div>
            <div class="selected-context">
              <span>
                {selected()
                  ? describeNode(graph(), selected()!.id)
                  : "No nodes. Press N to add one."}
              </span>
              <button disabled={!selected()} onClick={describeSelection}>
                Describe node <kbd>Space</kbd>
              </button>
            </div>
            <div class="file-actions">
              <button onClick={() => openModal("new")}>New graph</button>
              <button onClick={() => openModal("example")}>Example</button>
              <span />
              <button onClick={() => fileInput.click()}>Import JSON</button>
              <button onClick={download}>Export JSON</button>
              <input
                type="file"
                ref={fileInput}
                accept=".json,application/json"
                aria-label="Import graph JSON"
                hidden
                onChange={upload}
              />
            </div>
          </section>
          <aside class="audio-panel" aria-labelledby="audio-title">
            <h2 id="audio-title">Audio settings</h2>
            <div class="setting-row">
              <label for="cues">Non-speech cues</label>
              <input
                id="cues"
                type="checkbox"
                role="switch"
                checked={settings().cues}
                onChange={(e) =>
                  updateSettings({ cues: e.currentTarget.checked })
                }
              />
            </div>
            <label class="range-setting" for="volume">
              Volume <span aria-hidden="true">{settings().volume}%</span>
              <input
                id="volume"
                type="range"
                min="0"
                max="100"
                value={settings().volume}
                onInput={(e) =>
                  updateSettings({ volume: +e.currentTarget.value })
                }
              />
            </label>
            <label class="range-setting" for="delay">
              Cue delay <span aria-hidden="true">{settings().delay} ms</span>
              <input
                id="delay"
                type="range"
                min="0"
                max="1000"
                step="50"
                value={settings().delay}
                onInput={(e) =>
                  updateSettings({ delay: +e.currentTarget.value })
                }
              />
            </label>
            <div class="setting-row">
              <label for="voice">Browser voice</label>
              <input
                id="voice"
                type="checkbox"
                role="switch"
                disabled={!speechSupported}
                checked={settings().voice}
                onChange={(e) =>
                  updateSettings({ voice: e.currentTarget.checked })
                }
              />
            </div>
            <p class="control-note">
              {speechSupported
                ? "Keep browser voice off when using a screen reader."
                : "Browser speech is unavailable."}
            </p>
            <button
              class="stop-audio"
              onClick={() => {
                player.stop();
                announce("Audio stopped.");
              }}
            >
              Stop audio now <kbd>Esc</kbd>
            </button>
            <div class="cue-guide">
              <h3>{design().name}</h3>
              <p>{design().guide}</p>
              <label for="preview">
                Preview value{" "}
                <select
                  id="preview"
                  value={previewValue()}
                  onChange={(e) => setPreviewValue(+e.currentTarget.value)}
                >
                  <For each={[0, 1, 2, 3, 4, 5]}>
                    {(n) => <option value={n}>{n}</option>}
                  </For>
                </select>
              </label>
              <div class="cue-previews">
                <For each={["orient", "navigate", "boundary", "edit"] as const}>
                  {(kind) => (
                    <button
                      disabled={!activated() || !settings().cues}
                      onClick={() => preview(kind)}
                    >
                      {
                        {
                          orient: "Position",
                          navigate: "Movement",
                          boundary: "Boundary",
                          edit: "Edit",
                        }[kind]
                      }
                    </button>
                  )}
                </For>
              </div>
              <p class="control-note">
                {activated()
                  ? "Cue delay cannot detect external screen-reader speech."
                  : "F8 enables audio."}
              </p>
            </div>
          </aside>
        </div>
        <p
          class="status-bar"
          role="status"
          aria-label="Editor status"
          aria-live="polite"
          aria-atomic="true"
        >
          {message()}
        </p>
      </main>
      <dialog
        ref={helpDialog}
        aria-labelledby="help-title"
        onCancel={(e) => {
          e.preventDefault();
          closeHelp();
        }}
      >
        <h2 id="help-title">Keyboard commands</h2>
        <p>
          Commands below apply while a graph node is focused. Arrow keys use
          visual position, independently of connections. With a screen reader,
          use focus or interaction mode for these keys.
        </p>
        <dl class="shortcut-list">
          <dt>↑ / ↓ / ← / →</dt>
          <dd>
            Nearest node in that direction. Up/Down stays in the same column
            when possible.
          </dd>
          <dt>Page Up / Page Down</dt>
          <dd>
            Previous / next node in the complete node list, including
            disconnected nodes.
          </dd>
          <dt>Home / End</dt>
          <dd>First / last node.</dd>
          <dt>N or Ctrl/⌘ Enter</dt>
          <dd>Add an independent node.</dd>
          <dt>Enter / F2</dt>
          <dd>Rename; in connection mode, connect to the selected node.</dd>
          <dt>C</dt>
          <dd>
            Start a connection. Navigate to any target; Enter creates the edge.
            Cycles and self-connections are valid.
          </dd>
          <dt>L</dt>
          <dd>Review, follow, edit or remove incident connections.</dd>
          <dt>Alt + arrows</dt>
          <dd>
            Move the node on the canvas. Add Shift for a larger step. You hear
            when it starts overlapping a node or changes the number of line
            crossings.
          </dd>
          <dt>O</dt>
          <dd>
            Look around: connected nodes by clock direction, 12 is up. With
            audio, each connection plays this node and the other, each from its
            place on the graph: this node first for outgoing, last for incoming,
            a fast back-and-forth if undirected.
          </dd>
          <dt>A</dt>
          <dd>Check layout for overlapping nodes and crossing lines.</dd>
          <dt>Delete / Backspace</dt>
          <dd>
            Delete only this node and its incident edges, with confirmation.
          </dd>
          <dt>Ctrl/⌘ Z / Shift Z</dt>
          <dd>Undo / redo.</dd>
          <dt>Space</dt>
          <dd>Describe the selected node and its connections.</dd>
          <dt>1–5</dt>
          <dd>Switch audio design without leaving the graph.</dd>
          <dt>Tab / Shift Tab</dt>
          <dd>Move to controls and back. Text fields retain normal typing.</dd>
          <dt>F6 / F8</dt>
          <dd>Focus the graph / toggle audio.</dd>
          <dt>Escape / ?</dt>
          <dd>Cancel, stop audio and return to graph / open this help.</dd>
        </dl>
        <button class="primary" onClick={closeHelp}>
          Close help
        </button>
      </dialog>
      <dialog
        ref={editDialog}
        aria-labelledby="dialog-title"
        onCancel={(e) => {
          e.preventDefault();
          closeModal();
        }}
      >
        <form onSubmit={submit}>
          <h2 id="dialog-title">{modalTitle()}</h2>
          <Show when={modal() === "add" || modal() === "rename"}>
            <label for="node-label">Node label</label>
            <input
              ref={textInput}
              id="node-label"
              required
              maxlength={MAX_LABEL}
              value={label()}
              onInput={(e) => setLabel(e.currentTarget.value)}
              autocomplete="off"
            />
          </Show>
          <Show when={modal() === "delete"}>
            <p>
              Delete “{selected()?.label}” and its {links().length} incident
              connections? <Show when={deleteSplit()}>{deleteSplit()} </Show>
              All other nodes will remain. You can undo this.
            </p>
          </Show>
          <Show when={modal() === "new" || modal() === "example"}>
            <p>
              Replace the graph? Export it first to keep a separate copy. Undo
              is available.
            </p>
          </Show>
          <Show when={modal() === "connections"}>
            <Show
              when={links().length}
              fallback={
                <p>
                  No connections. Close this dialog and press C to create one.
                </p>
              }
            >
              <label for="edge-choice">Connection</label>
              <select
                id="edge-choice"
                value={edgeId()}
                onChange={(e) => loadEdge(e.currentTarget.value)}
              >
                <For each={links()}>
                  {(edge) => (
                    <option value={edge.id}>
                      {describeEdge(graph(), edge, state().selectedId)}
                    </option>
                  )}
                </For>
              </select>
              <label for="edge-label">Connection label (optional)</label>
              <input
                id="edge-label"
                maxlength={MAX_LABEL}
                value={edgeLabel()}
                onInput={(e) => setEdgeLabel(e.currentTarget.value)}
              />
              <label class="checkbox-label">
                <input
                  type="checkbox"
                  checked={edgeDirected()}
                  onChange={(e) => setEdgeDirected(e.currentTarget.checked)}
                />{" "}
                Directed connection (source → target)
              </label>
              <Show when={currentEdge()}>
                <p class="control-note">
                  Source: {findNode(graph(), currentEdge()!.source).label}.
                  Target: {findNode(graph(), currentEdge()!.target).label}.
                </p>
              </Show>
              <div class="connection-actions">
                <button type="button" onClick={followConnection}>
                  Go to connected node
                </button>
                <button type="button" onClick={removeConnection}>
                  Remove connection
                </button>
              </div>
            </Show>
          </Show>
          <Show when={formError()}>
            <p class="form-error" role="alert">
              {formError()}
            </p>
          </Show>
          <div class="dialog-actions">
            <button type="button" onClick={closeModal}>
              {modal() === "connections" ? "Close" : "Cancel"}
            </button>
            <Show when={modal() !== "connections" || links().length}>
              <button
                class={modal() === "delete" ? "danger" : "primary"}
                type="submit"
              >
                {modal() === "delete"
                  ? "Delete node"
                  : modal() === "new"
                    ? "Create empty graph"
                    : modal() === "example"
                      ? "Load example"
                      : modal() === "connections"
                        ? "Save connection"
                        : "Save node"}
              </button>
            </Show>
          </div>
        </form>
      </dialog>
    </div>
  );
}
