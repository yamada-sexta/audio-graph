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
  clusterExample,
  commit,
  decodeGraphParam,
  describeEdge,
  describeNode,
  editGraph,
  encodeGraphParam,
  exampleGraph,
  exportGraph,
  hierarchyExample,
  randomExample,
  findNode,
  graphGrid,
  gridCellAt,
  gridCellNodes,
  gridPoint,
  gridStep,
  describeGridCell,
  importGraph,
  incidentEdges,
  MAX_LABEL,
  MAX_GRAPH_FILE_SIZE,
  newNodePosition,
  redo,
  spatialNeighbor,
  treeChildren,
  treeParent,
  treeSiblings,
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
  ABSOLUTE_BOUNDS,
  cueFor,
  defaultSettings,
  designs,
  graphBounds,
  positionSteps,
  readSettings,
  sweepTones,
  type AudioSettings,
  type Bounds,
  type CueEvent,
  type VariantId,
} from "./audio/designs";
import { NodeRecorder, type RecordingStatus } from "./audio/recording";
import { AudioPlayer } from "./audio/player";
import {
  GraphCanvas,
  MIN_GRAPH_ZOOM,
  MAX_GRAPH_ZOOM,
  type GraphCanvasHandle,
} from "./components/GraphCanvas";
import "./App.css";

const STORAGE = "soundbranch.graph.v2";
const LEGACY_STORAGE = "soundbranch.workspace.v1";
/** Links longer than this risk rejection or truncation by some messaging
 * apps, proxies, and servers, well below what browsers themselves allow. */
const SHARE_LINK_WARNING_LENGTH = 2000;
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
  const [error, setError] = createSignal(loadError);
  const [message, setMessage] = createSignal("");
  const [saved, setSaved] = createSignal(false);
  const [modal, setModal] = createSignal<Modal | null>(null);
  const [label, setLabel] = createSignal("");
  const [formError, setFormError] = createSignal("");
  const [sourceId, setSourceId] = createSignal<string | null>(null);
  const [edgeId, setEdgeId] = createSignal("");
  const [edgeLabel, setEdgeLabel] = createSignal("");
  const [edgeDirected, setEdgeDirected] = createSignal(false);
  const [pendingExample, setPendingExample] =
    createSignal<keyof typeof exampleBuilders>("curated");
  let canvas: GraphCanvasHandle | undefined;
  const [recordingStatus, setRecordingStatus] =
    createSignal<RecordingStatus>("idle");
  const [recordingNode, setRecordingNode] = createSignal("");
  let recordingGesture: "r" | "button" | "pointer" | null = null;
  const recorder = new NodeRecorder(
    setRecordingStatus,
    (id, recording) => {
      setHistory((h) =>
        commit(
          h,
          editGraph(h.present, { type: "set-recording", id, recording }),
        ),
      );
      announce(
        `Recording saved to ${findNode(graph(), id).label}. Press P to play it.`,
      );
    },
    setError,
  );
  const recordingBusy = () => recordingStatus() !== "idle";
  const [zoom, setZoom] = createSignal(1);
  // Bumped when a graph loads or the graph area changes size class.
  const [fitKey, setFitKey] = createSignal(0);
  // Grid mode: arrows move by column and row. An empty cell under the cursor
  // is a spot; null means the cursor is on the selected node.
  const [gridMode, setGridMode] = createSignal(false);
  const [gridSpot, setGridSpot] = createSignal<{ x: number; y: number } | null>(
    null,
  );
  // Tree mode: arrows move by parent/child/sibling, read from directed edges
  // instead of position. Left/Right stop at the first/last sibling.
  const [treeMode, setTreeMode] = createSignal(false);
  // Normalized move cues scale pitch/pan to the other nodes' extent, which
  // can shift as the graph changes. Z turns that off, so a moved node's
  // cue instead sits on a fixed scale and sounds the same place every time.
  const [normalizeAxes, setNormalizeAxes] = createSignal(true);
  let editDialog!: HTMLDialogElement;
  let stage!: HTMLDivElement;
  const [fullscreen, setFullscreen] = createSignal(false);
  let instructions!: HTMLElement;
  let textInput!: HTMLInputElement, fileInput!: HTMLInputElement;
  let saveTimer: ReturnType<typeof setTimeout>,
    announceTimer: ReturnType<typeof setTimeout>;
  const [voiceStatus, setVoiceStatus] = createSignal("Loading browser voice…");
  const player = new AudioPlayer(setError, setVoiceStatus);
  let audioReady = false;
  let audioStarting: Promise<boolean> | undefined;
  let soundRequest = 0;
  let narratedDialog: HTMLDialogElement | null = null;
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
  const grid = createMemo(() => graphGrid(graph()));
  const gridCursor = () => gridCellAt(grid(), gridSpot() ?? selected()!);
  const design = createMemo(() =>
    designs.find((d) => d.id === settings().variant)!,
  );
  const speechSupported = typeof window.speechSynthesis !== "undefined";
  function announce(text: string, spoken = true) {
    if (spoken) speakText(text);
    clearTimeout(announceTimer);
    setMessage("");
    announceTimer = setTimeout(() => setMessage(text), 20);
  }
  // As in PR #8, audio starts off on each page load and F8 turns it on. While
  // it is off, cues and browser speech are silent; the status region
  // keeps updating so screen readers still hear results.
  const [audioOn, setAudioOn] = createSignal(false);
  const browserSpeech = () => speechSupported && settings().browserSpeech;
  function speakText(text: string) {
    if (!audioOn() || !browserSpeech() || recordingBusy()) return;
    soundRequest++;
    player.speak(text);
  }
  function readInstructions() {
    speakText(instructions.innerText.replace(/\s+/g, " ").trim());
  }
  function describeControl(element: HTMLElement) {
    const input = element as HTMLInputElement;
    const labels =
      "labels" in element
        ? Array.from(input.labels ?? [])
            .map((label) => label.textContent)
            .join(" ")
        : "";
    const name =
      element.getAttribute("aria-label") ||
      labels ||
      element.textContent ||
      "Control";
    if (element instanceof HTMLSelectElement)
      return `${name}. ${element.selectedOptions[0]?.textContent ?? ""}. Selection.`;
    if (element instanceof HTMLInputElement) {
      if (input.type === "checkbox")
        return `${name}. ${input.checked ? "On" : "Off"}.`;
      if (input.type === "range")
        return `${name.split(/\s+\d/)[0]}. ${input.value}${input.id === "volume" ? " percent" : " milliseconds"}.`;
      return `${name}. ${input.value || "Empty"}. Text field.`;
    }
    return `${name}. Button.`;
  }
  function onAppFocus(event: FocusEvent) {
    const element = event.target as HTMLElement;
    const dialog = element.closest("dialog");
    if (modal() && !dialog) return;
    const prefix =
      dialog && dialog !== narratedDialog
        ? `${dialog.querySelector("h2")?.textContent}. ${Array.from(
            dialog.querySelectorAll("p"),
          )
            .map((p) => p.textContent)
            .join(" ")} `
        : "";
    narratedDialog = dialog;
    if (element === instructions) return readInstructions();
    if (element.matches(".graph-node")) return;
    if (element.matches(".graph-viewport"))
      return speakText("Empty graph. Add a node.");
    if (element.matches("button,input,select"))
      speakText(prefix + describeControl(element));
  }
  function onAppChange(event: Event) {
    const element = event.target as HTMLElement;
    if (element.id === "node-audio-icon") return;
    if (element.matches("select,input[type=checkbox],input[type=range]"))
      speakText(describeControl(element));
  }
  function focusGraph() {
    queueMicrotask(() => {
      if (!modal()) canvas?.focus();
    });
  }
  // Returning to the graph speaks the node without a tone; only moving to a
  // new node plays a cue.
  function returnToGraph() {
    focusGraph();
    if (selected()) speakText(describeNode(graph(), selected()!.id));
  }
  function focusInstructions() {
    stopAudio();
    if (document.activeElement === instructions) readInstructions();
    else instructions.focus();
  }
  async function toggleAudio() {
    if (audioOn()) {
      stopAudio();
      setAudioOn(false);
      announce("Audio disabled. Press F8 to enable it.", false);
      return;
    }
    if (!(await ensureAudio())) return;
    setError("");
    setAudioOn(true);
    announce("Audio enabled.");
  }
  function stopAudio() {
    soundRequest++;
    player.stop();
  }
  function ensureAudio(): Promise<boolean> {
    if (audioReady) return Promise.resolve(true);
    if (audioStarting) return audioStarting;
    audioStarting = player
      .enable(settings().volume)
      .then(() => {
        audioReady = true;
        player.setVolume(settings().volume);
        return true;
      })
      .catch((error: Error) => {
        setError(error.message);
        return false;
      })
      .finally(() => {
        audioStarting = undefined;
      });
    return audioStarting;
  }
  // Bounds for a node's own position: the other nodes' extent when
  // normalized, so moving a node to a new extreme can't rescale the axis
  // it's being judged against; a fixed scale otherwise. Navigate, move, and
  // orient all read the same node's position through this, so the same node
  // sounds the same place whichever one triggered the cue.
  function positionBounds(excludeId?: string): Bounds {
    if (!normalizeAxes()) return ABSOLUTE_BOUNDS;
    const others = excludeId
      ? graph().nodes.filter((n) => n.id !== excludeId)
      : graph().nodes;
    return others.length ? graphBounds(others) : ABSOLUTE_BOUNDS;
  }
  async function sound(
    kind: CueEvent["kind"],
    speech?: string,
    direction?: Direction,
    at?: { x: number; y: number },
  ) {
    if (!audioOn() || recordingBusy()) return;
    const request = ++soundRequest;
    const ready = await ensureAudio();
    if (request !== soundRequest) return;
    if (!ready) {
      speakText(
        speech ??
          (selected() ? describeNode(graph(), selected()!.id) : "Empty graph."),
      );
      return;
    }
    const node = selected();
    const point = at ?? node;
    const bounds = at
      ? graphBounds(graph().nodes)
      : positionBounds(node?.id);
    const tones = cueFor(settings().variant, {
      kind,
      ...(point
        ? positionSteps(point.x, point.y, bounds)
        : { pitchStep: 4, panStep: 0 }),
      connections: node ? incidentEdges(graph(), node.id).length : 0,
      voice: node?.voice ?? 0,
      direction,
    });
    const narration = browserSpeech()
      ? (speech ?? (node ? describeNode(graph(), node.id) : "Empty graph."))
      : "";
    if (node?.recording && (kind === "navigate" || kind === "orient"))
      player.playRecording(
        node.recording.dataUrl,
        settings(),
        tones,
        narration,
      );
    else player.playTones(tones, settings(), narration);
  }

  function beginRecording(gesture: "r" | "button" | "pointer") {
    if (recordingBusy()) return;
    const node = selected();
    if (!node) return boundary("Select or add a node first.");
    stopAudio();
    setError("");
    setRecordingNode(node.label);
    void recorder.start(node.id);
    recordingGesture = gesture;
  }
  function releaseRecording() {
    recordingGesture = null;
    if (recordingStatus() === "requesting") {
      recorder.cancel();
      announce("Hold again after allowing microphone access to record.");
    } else recorder.stop();
  }
  function previewRecording() {
    if (!audioOn() || recordingBusy()) return;
    const clip = selected()?.recording;
    if (!clip) return announce("This node has no audio recording.");
    stopAudio();
    player.playRecording(clip.dataUrl, settings());
  }
  function removeRecording() {
    if (!selected() || recordingBusy()) return;
    if (!selected()!.recording)
      return announce("This node has no audio recording.");
    apply(
      { type: "set-recording", id: selected()!.id },
      "Recording removed. Undo is available.",
    );
  }

  function selectNode(id: string, focus = true, speech?: string) {
    // Native dialog close restores its opener before we focus the edited node.
    // That intermediate focus must not overwrite the edit's selection.
    if (modal()) return;
    const spot = gridSpot();
    const previous = spot ?? selected();
    setGridSpot(null);
    // Leaving an empty grid cell for the node that stayed selected: focus never
    // moved, so the screen reader needs the node named in the status region.
    if (spot && id === state().selectedId)
      announce(speech ?? describeNode(graph(), id), false);
    if (id !== state().selectedId || spot) {
      const next = findNode(graph(), id);
      setHistory((h) => ({ ...h, present: { ...h.present, selectedId: id } }));
      const dx = next.x - (previous?.x ?? next.x),
        dy = next.y - (previous?.y ?? next.y);
      void sound(
        "navigate",
        speech,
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
    announce(text, false);
    sound("boundary", text);
  }
  function navigate(direction: Direction) {
    if (!selected()) return boundary("The graph is empty.");
    if (gridMode()) return navigateGrid(direction);
    if (treeMode()) return navigateTree(direction);
    const target = spatialNeighbor(graph(), selected()!.id, direction);
    if (target) selectNode(target.id);
    else
      boundary(
        `No node ${direction === "up" ? "above" : direction === "down" ? "below" : `to the ${direction}`} ${selected()!.label}.`,
      );
  }
  function navigateTree(direction: Direction) {
    const id = selected()!.id;
    if (direction === "up") {
      const parent = treeParent(graph(), id);
      return parent
        ? selectNode(parent.id)
        : boundary(`${selected()!.label} has no parent.`);
    }
    if (direction === "down") {
      const [first] = treeChildren(graph(), id);
      return first
        ? selectNode(first.id)
        : boundary(`${selected()!.label} has no children.`);
    }
    const siblings = treeSiblings(graph(), id);
    const index = siblings.findIndex((n) => n.id === id);
    if (index < 0) return boundary(`${selected()!.label} has no siblings.`);
    const target = siblings[index + (direction === "right" ? 1 : -1)];
    if (target) selectNode(target.id);
    else
      boundary(
        `${selected()!.label} is the ${direction === "right" ? "last" : "first"} of its siblings.`,
      );
  }
  function navigateGrid(direction: Direction) {
    const next = gridStep(grid(), gridCursor(), direction);
    if (!next)
      return boundary(
        `No ${direction === "up" || direction === "down" ? "row" : "column"} ${direction === "up" ? "above" : direction === "down" ? "below" : `to the ${direction}`}.`,
      );
    const nodes = gridCellNodes(graph(), grid(), next);
    if (nodes.length > 1) {
      const note = `${nodes.length} nodes in this cell. Page Down for the next.`;
      selectNode(
        nodes[0].id,
        true,
        `${describeNode(graph(), nodes[0].id)} ${note}`,
      );
      announce(note, false);
    } else if (nodes.length) selectNode(nodes[0].id);
    else {
      const spot = gridPoint(grid(), next);
      setGridSpot(spot);
      describeSpot(direction);
    }
  }
  function describeSpot(direction?: Direction) {
    const text = describeGridCell(graph(), grid(), gridCursor());
    announce(text, false);
    void sound("empty", text, direction, gridSpot()!);
  }
  function toggleGrid() {
    setGridMode(!gridMode());
    setGridSpot(null);
    if (gridMode()) setTreeMode(false);
    announce(
      gridMode()
        ? "Grid mode on. Arrows move by column and row, including empty cells."
        : "Grid mode off.",
      false,
    );
    sound("edit", gridMode() ? "Grid mode on." : "Grid mode off.");
  }
  function toggleTree() {
    setTreeMode(!treeMode());
    if (treeMode()) {
      setGridMode(false);
      setGridSpot(null);
    }
    announce(
      treeMode()
        ? "Tree mode on. Up goes to the parent, down to the first child, left and right move between siblings."
        : "Tree mode off.",
      false,
    );
    sound("edit", treeMode() ? "Tree mode on." : "Tree mode off.");
  }
  function toggleNormalize() {
    setNormalizeAxes(!normalizeAxes());
    announce(
      normalizeAxes()
        ? "Move cues normalized to the graph's layout."
        : "Move cues on a fixed scale, not normalized to the graph's layout.",
      false,
    );
    sound("edit", normalizeAxes() ? "Normalized." : "Not normalized.");
  }
  function cycleNode(delta: number) {
    if (!graph().nodes.length) return;
    if (gridMode() && selected() && !gridSpot()) {
      const here = gridCellNodes(graph(), grid(), gridCursor());
      if (here.length > 1) {
        const index = here.findIndex((n) => n.id === state().selectedId);
        return selectNode(here[(index + delta + here.length) % here.length].id);
      }
    }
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
    direction?: Direction,
  ) {
    try {
      setHistory((h) => commit(h, editGraph(h.present, edit)));
      setGridSpot(null);
      announce(text, false);
      sound(cue, text, direction);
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
    recorder.cancel();
    if (!(action === "undo" ? history().past : history().future).length)
      return boundary(`Nothing to ${action}.`);
    setSourceId(null);
    setGridSpot(null);
    setHistory(action === "undo" ? undo(history()) : redo(history()));
    const text = `${action === "undo" ? "Undid" : "Redid"} the last change.`;
    announce(text, false);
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
    recorder.cancel();
    if (["rename", "delete", "connections"].includes(type) && !selected())
      return boundary("Select or add a node first.");
    setSourceId(null);
    stopAudio();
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
  function startConnection() {
    if (!selected()) return boundary("Add a node first.");
    setSourceId(selected()!.id);
    announce(
      `Connecting from ${selected()!.label}. Arrow keys select a target node. Enter connects. Escape cancels.`,
    );
    focusGraph();
  }
  function finishConnection() {
    const source = sourceId(),
      target = selected();
    if (!source || !target) return;
    if (gridSpot()) return boundary("No node here. Move to a node to connect.");
    if (
      apply(
        {
          type: "add-edge",
          edge: {
            id: crypto.randomUUID(),
            source,
            target: target.id,
            label: "",
            directed: true,
          },
        },
        `Connected ${findNode(graph(), source).label} to ${target.label}.`,
      )
    )
      setSourceId(null);
  }
  function describeSelection() {
    if (!selected()) return boundary("Empty graph. Press N to add a node.");
    if (gridSpot()) return describeSpot();
    const names = links()
      .slice(0, 6)
      .map((e) => describeEdge(graph(), e, selected()!.id));
    const text = `${describeNode(graph(), selected()!.id)} ${names.join(". ")}${links().length > 6 ? ". Open connections for the full list." : ""}`;
    announce(text, false);
    sound("orient", text);
  }
  async function lookAround() {
    if (recordingBusy()) return;
    if (!selected()) return boundary("Empty graph. Press N to add a node.");
    const origin = selected()!;
    const list = bearings(graph(), origin.id);
    const text = describeBearings(list);
    announce(text, false);
    if (!audioOn()) return;
    const request = ++soundRequest;
    const ready = await ensureAudio();
    if (request !== soundRequest) return;
    if (ready)
      player.playTones(
        sweepTones(origin, list, graphBounds(graph().nodes)),
        settings(),
        browserSpeech() ? text : "",
      );
    else speakText(text);
  }
  function checkLayout() {
    const text = graph().nodes.length
      ? describeLayout(graph())
      : "Empty graph.";
    announce(text, false);
    sound(text === "Layout clear." ? "better" : "worse", text);
  }
  function moveSelected(direction: Direction, step: number) {
    const node = selected()!;
    moveNode(
      node.id,
      node.x +
        (direction === "right" ? step : direction === "left" ? -step : 0),
      node.y + (direction === "down" ? step : direction === "up" ? -step : 0),
      `Moved ${direction}.`,
      direction,
    );
  }
  function moveNode(
    id: string,
    x: number,
    y: number,
    text?: string,
    direction?: Direction,
  ) {
    const node = findNode(graph(), id);
    const edit: Edit = {
      type: "move-node",
      id,
      x,
      y,
    };
    let feedback: ReturnType<typeof moveFeedback> = { text: "", trend: "same" };
    try {
      feedback = moveFeedback(graph(), editGraph(state(), edit).graph, node.id);
    } catch {
      /* apply() reports the invalid move. */
    }
    apply(
      edit,
      `${text ?? `Moved ${node.label}.`}${feedback.text ? ` ${feedback.text}` : ""}`,
      false,
      feedback.trend === "same"
        ? direction
          ? "navigate"
          : "edit"
        : feedback.trend,
      direction,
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
        ...(gridSpot() ?? newNodePosition(graph(), state().selectedId)),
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
    else if (type === "new") {
      setHistory((h) => commit(h, blankGraph()));
      setFitKey((k) => k + 1);
      announce("Empty graph. Press N to add a node.");
      success = true;
    } else if (type === "example") {
      loadExample(pendingExample());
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
  function updateSettings(patch: Partial<AudioSettings>) {
    stopAudio();
    setSettings((s) => ({ ...s, ...patch }));
    if (patch.volume !== undefined) player.setVolume(patch.volume);
  }
  function chooseVariant(id: VariantId) {
    updateSettings({ variant: id });
    announce(`${design().name}.`);
  }
  const exampleBuilders = {
    curated: exampleGraph,
    random: randomExample,
    clusters: clusterExample,
    hierarchy: hierarchyExample,
  };
  const exampleDescriptions: Record<keyof typeof exampleBuilders, string> = {
    curated: "Example graph",
    random: "Random example",
    clusters: "Clustered example",
    hierarchy: "Stages hierarchy example",
  };
  function requestExample(kind: keyof typeof exampleBuilders) {
    setPendingExample(kind);
    openModal("example");
  }
  function loadExample(kind: keyof typeof exampleBuilders) {
    setHistory((h) => commit(h, exampleBuilders[kind]()));
    setFitKey((k) => k + 1);
    announce(`${exampleDescriptions[kind]} loaded.`);
    focusGraph();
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
    if ((event.ctrlKey || event.metaKey) && /^[123]$/.test(event.key)) {
      event.preventDefault();
      if (event.key === "1") requestExample("random");
      else if (event.key === "2") requestExample("clusters");
      else requestExample("hierarchy");
      return;
    }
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
      if ((event.ctrlKey || event.metaKey || event.altKey) && selected())
        moveSelected(direction, event.shiftKey ? 80 : 20);
      else if (!event.ctrlKey && !event.metaKey && !event.altKey)
        navigate(direction);
      return;
    }
    if (event.ctrlKey || event.metaKey) return;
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
      case "r":
        event.preventDefault();
        if (!event.repeat) beginRecording("r");
        break;
      case "p":
        event.preventDefault();
        if (!event.repeat) previewRecording();
        break;
      case "d":
        event.preventDefault();
        if (!event.repeat) removeRecording();
        break;
      case "g":
        event.preventDefault();
        toggleGrid();
        break;
      case "t":
        event.preventDefault();
        toggleTree();
        break;
      case "z":
        event.preventDefault();
        toggleNormalize();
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
    if (event.defaultPrevented || event.isComposing || modal()) return;
    if (
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !(event.target as HTMLElement).closest(
        "input,textarea,select,[contenteditable]",
      ) &&
      ["r", "p", "d", "v", "f"].includes(event.key.toLowerCase())
    ) {
      event.preventDefault();
      if (!event.repeat) {
        const key = event.key.toLowerCase();
        if (key === "v") {
          if (speechSupported) {
            updateSettings({ browserSpeech: !settings().browserSpeech });
            announce(
              `Browser voice ${settings().browserSpeech ? "enabled" : "disabled"}.`,
            );
          }
        } else if (key === "f") void toggleFullscreen();
        else if (key === "r") beginRecording("r");
        else if (key === "p") previewRecording();
        else removeRecording();
      }
      return;
    }
    if (
      event.target === instructions &&
      (event.key === "Enter" || event.key === " ")
    ) {
      event.preventDefault();
      readInstructions();
    } else if (
      ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.key) &&
      !event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !(event.target as HTMLElement).closest(
        "input,textarea,select,[contenteditable]",
      )
    ) {
      event.preventDefault();
      navigate(
        (
          {
            ArrowUp: "up",
            ArrowDown: "down",
            ArrowLeft: "left",
            ArrowRight: "right",
          } as Record<string, Direction>
        )[event.key],
      );
    } else if (event.key === "F6") {
      event.preventDefault();
      returnToGraph();
    } else if (event.key === "F8") {
      event.preventDefault();
      void toggleAudio();
    } else if (event.key === "Escape") {
      event.preventDefault();
      const wasRecording = recordingBusy();
      recorder.cancel();
      if (wasRecording) announce("Recording cancelled.", false);
      stopAudio();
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
      focusInstructions();
    }
  }
  // Only the graph area goes full screen. The status region stays in the
  // document for announcements, and edit dialogs open in the top layer.
  async function toggleFullscreen() {
    if (!document.fullscreenEnabled)
      return boundary("Full screen is not available in this browser.");
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else {
        await stage.requestFullscreen();
        focusGraph();
      }
    } catch {
      boundary("Full screen is not available in this browser.");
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
  async function copyShareLink() {
    const url = new URL(window.location.href);
    url.search = "";
    url.searchParams.set("graph", encodeGraphParam(exportGraph(state())));
    const link = url.toString();
    try {
      await navigator.clipboard.writeText(link);
      announce(
        link.length > SHARE_LINK_WARNING_LENGTH
          ? "Shareable link copied to the clipboard. It's long enough that some messaging apps or servers may reject or truncate it."
          : "Shareable link copied to the clipboard.",
      );
    } catch {
      setError(
        "Couldn't copy the link. Your browser may be blocking clipboard access.",
      );
    }
  }
  async function upload(event: Event) {
    const input = event.target as HTMLInputElement,
      file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > MAX_GRAPH_FILE_SIZE)
        throw new Error("Choose a graph file smaller than 2 MB.");
      const imported = importGraph(await file.text());
      recorder.cancel();
      stopAudio();
      setSourceId(null);
      setHistory((h) => commit(h, imported));
      setFitKey((k) => k + 1);
      setError("");
      announce("Graph imported. Undo is available.");
      focusGraph();
    } catch (e) {
      setError((e as Error).message);
    }
    input.value = "";
  }
  function loadGraphFromUrl() {
    const encoded = new URLSearchParams(window.location.search).get("graph");
    if (!encoded) return;
    try {
      const imported = importGraph(decodeGraphParam(encoded));
      recorder.cancel();
      stopAudio();
      setSourceId(null);
      setHistory((h) => commit(h, imported));
      setFitKey((k) => k + 1);
      setError("");
      announce("Diagram loaded. Undo is available.");
      focusGraph();
    } catch (e) {
      setError((e as Error).message);
    }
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
    loadGraphFromUrl();
    player.prepareSpeech();
    instructions.focus();
    const unlockAudio = () => {
      void ensureAudio();
    };
    window.addEventListener("keydown", unlockAudio, true);
    window.addEventListener("pointerdown", unlockAudio, true);
    const releaseKey = (event: KeyboardEvent) => {
      if (
        (recordingGesture === "r" && event.key.toLowerCase() === "r") ||
        (recordingGesture === "button" && ["Enter", " "].includes(event.key))
      ) {
        event.preventDefault();
        releaseRecording();
      }
    };
    const blur = () => {
      recordingGesture = null;
      recorder.cancel();
    };
    window.addEventListener("keyup", releaseKey);
    window.addEventListener("blur", blur);
    const hide = () => {
      if (document.hidden) {
        recorder.cancel();
        stopAudio();
        persist();
      }
    };
    document.addEventListener("visibilitychange", hide);
    const pageHide = () => {
      recorder.cancel();
      persist();
    };
    window.addEventListener("pagehide", pageHide);
    const fullscreenChange = () => {
      setFullscreen(document.fullscreenElement === stage);
      setFitKey((k) => k + 1);
      announce(
        fullscreen()
          ? "Full screen on. Press F or Escape to exit."
          : "Full screen off.",
      );
    };
    document.addEventListener("fullscreenchange", fullscreenChange);
    onCleanup(() => {
      document.removeEventListener("fullscreenchange", fullscreenChange);
      window.removeEventListener("keyup", releaseKey);
      window.removeEventListener("blur", blur);
      window.removeEventListener("keydown", unlockAudio, true);
      window.removeEventListener("pointerdown", unlockAudio, true);
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", pageHide);
    });
  });
  onCleanup(() => {
    recorder.cancel();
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
    <div
      class="app-shell"
      onKeyDown={onAppKey}
      onFocusIn={onAppFocus}
      onChange={onAppChange}
    >
      <section
        class="quick-instructions"
        ref={instructions}
        tabindex="0"
        aria-labelledby="instructions-title"
        aria-describedby="instruction-access instruction-list instruction-scope"
      >
        <h1 id="instructions-title">Quick instructions</h1>
        <p class="instruction-intro" id="instruction-access">
          Audio is off; press F8 to enable it. Press Enter to reread these
          instructions.
        </p>
        <ul id="instruction-list" class="instruction-list">
          <li>
            <kbd>Tab / Shift+Tab</kbd>: Next / previous control.
          </li>
          <li>
            <kbd>Enter / Space</kbd>: Press a focused button.
          </li>
          <li>
            <kbd>Arrow keys</kbd>: Select the nearest node in that direction.
          </li>
          <li>
            <kbd>G</kbd>: Grid mode. Arrows move by column and row and can stop
            on empty cells; N adds a node there. Page Up / Page Down switch
            between nodes sharing a cell.
          </li>
          <li>
            <kbd>T</kbd>: Tree mode. Up goes to the parent, Down to the first
            child, and Left / Right move between siblings without wrapping, read
            from directed connections.
          </li>
          <li>
            <kbd>Click / tap canvas</kbd>: Select the closest node.
          </li>
          <li>
            <kbd>Touch canvas</kbd>: Drag one finger to select nodes
            continuously. Use two fingers to pinch to zoom or pan. Hold Ctrl or
            Command while dragging a node to move it.
          </li>
          <li>
            <kbd>F</kbd>: Enter or leave full screen.
          </li>
          <li>
            <kbd>F6</kbd>: Focus the selected node.
          </li>
          <li>
            <kbd>N / Insert / Ctrl or Command+Enter</kbd>: Add a node.
          </li>
          <li>
            <kbd>Enter / F2</kbd>: Rename.
          </li>
          <li>
            <kbd>C → arrows → Enter</kbd>: Start a connection → choose target →
            connect.
          </li>
          <li>
            <kbd>L</kbd>: Connections: follow, label, change direction or
            remove.
          </li>
          <li>
            <kbd>Page Up / Page Down</kbd>: Previous / next node, including
            disconnected nodes.
          </li>
          <li>
            <kbd>Home / End</kbd>: First / last node.
          </li>
          <li>
            <kbd>Space</kbd>: Describe the node and connections.
          </li>
          <li>
            <kbd>Hold R</kbd>: Record for the selected node; release to save (30
            seconds maximum).
          </li>
          <li>
            <kbd>P</kbd>: Play this node’s recording.
          </li>
          <li>
            <kbd>D</kbd>: Remove this node’s recording.
          </li>
          <li>
            <kbd>O</kbd>: Hear connected nodes in clock order.
          </li>
          <li>
            <kbd>A</kbd>: Check overlaps and crossing lines.
          </li>
          <li>
            <kbd>Ctrl or Command+arrows</kbd> (or Alt+arrows): Move the node;
            Shift moves farther. Hear layout changes.
          </li>
          <li>
            <kbd>Z</kbd>: Toggle whether move cues are normalized to the
            graph's layout or sit on a fixed scale.
          </li>
          <li>
            <kbd>Delete / Backspace</kbd>: Confirm node deletion.
          </li>
          <li>
            <kbd>Ctrl or Command+Z</kbd>: Undo; Shift to redo.
          </li>
          <li>
            <kbd>1–5</kbd>: Choose a sound design.
          </li>
          <li>
            <kbd>Escape</kbd>: Cancel recording or stop audio.
          </li>
          <li>
            <kbd>F8</kbd>: Enable or disable audio.
          </li>
          <li>
            <kbd>V</kbd>: Enable or disable browser voice.
          </li>
          <li>
            <kbd>?</kbd>: Reread instructions.
          </li>
        </ul>
        <p class="instruction-note" id="instruction-scope">
          Editing keys work on graph nodes. Arrows also work outside the graph.
          Inputs and dialogs keep normal keys. Changes save automatically.
        </p>
        <button class="primary" onClick={returnToGraph}>
          Start editing
        </button>
      </section>
      <main aria-label="Graph editor">
        <input
          type="file"
          ref={fileInput}
          accept=".json,application/json"
          aria-label="Import graph JSON"
          hidden
          onChange={upload}
        />
        <Show when={error()}>
          <div class="error-banner" role="alert">
            <span>{error()}</span>
            <button onClick={() => setError("")} aria-label="Dismiss error">
              ×
            </button>
          </div>
        </Show>
        <section class="workspace" id="graph" aria-label="Graph workspace">
          <div class="workspace-toolbar">
            <button
              class="primary"
              onClick={() => openModal("add")}
              aria-keyshortcuts="n Control+Enter Meta+Enter"
            >
              Add node
            </button>
            <div class="toolbar-group">
              <button disabled={!selected()} onClick={() => void lookAround()}>
                Look around
              </button>
              <button onClick={checkLayout}>Check layout</button>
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
          <div
            class="selected-context"
            role="region"
            aria-label="Selected node"
          >
            <div>
              <span class="selection-label">Selected node</span>
              <strong>{selected()?.label ?? "None"}</strong>
            </div>
            <div class="toolbar-group">
              <button
                disabled={!selected()}
                onClick={() => openModal("rename")}
              >
                Rename
              </button>
              <button
                disabled={!selected()}
                onClick={startConnection}
                aria-keyshortcuts="c"
              >
                Connect
              </button>
              <button
                disabled={!selected()}
                onClick={() => openModal("connections")}
              >
                Connections
              </button>
              <button disabled={!selected()} onClick={describeSelection}>
                Describe node
              </button>
              <button
                disabled={!selected()}
                onClick={() => openModal("delete")}
              >
                Delete node
              </button>
            </div>
          </div>
          <div
            class="node-recording-controls"
            role="group"
            aria-label="Node audio recording"
          >
            <button
              disabled={
                (!selected() && !recordingBusy()) ||
                recordingStatus() === "saving"
              }
              class="record-button"
              onPointerDown={(event) => {
                if (event.button !== 0 || recordingBusy()) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                beginRecording("pointer");
              }}
              onPointerUp={() => {
                if (recordingGesture === "pointer") releaseRecording();
              }}
              onLostPointerCapture={() => {
                if (recordingGesture === "pointer") releaseRecording();
              }}
              onPointerCancel={() => {
                recordingGesture = null;
                recorder.cancel();
              }}
              onKeyDown={(event) => {
                if (![" ", "Enter"].includes(event.key)) return;
                event.preventDefault();
                if (!event.repeat) beginRecording("button");
              }}
              aria-keyshortcuts="r"
              aria-describedby="recording-description"
            >
              {recordingStatus() === "recording"
                ? "Release to save recording"
                : recordingStatus() === "requesting"
                  ? "Waiting for microphone…"
                  : recordingStatus() === "saving"
                    ? "Saving recording…"
                    : selected()?.recording
                      ? "Hold to replace recording"
                      : "Hold to record audio"}
            </button>
            <button
              disabled={!selected()?.recording || recordingBusy()}
              onClick={previewRecording}
              aria-keyshortcuts="p"
            >
              Play recording
            </button>
            <button
              disabled={!selected()?.recording || recordingBusy()}
              onClick={removeRecording}
              aria-keyshortcuts="d"
            >
              Remove recording
            </button>
            <p
              id="recording-description"
              class="control-note"
              role="status"
              aria-live="polite"
            >
              {recordingStatus() === "recording"
                ? `Recording for ${recordingNode()}. Release to save, or press Escape to cancel.`
                : recordingStatus() === "requesting"
                  ? "Waiting for microphone permission…"
                  : recordingStatus() === "saving"
                    ? "Saving your audio clip…"
                    : selected()?.recording
                      ? `Audio clip attached (${(selected()!.recording!.durationMs / 1000).toFixed(1)} seconds). Plays when selecting this node.`
                      : "Record a clip up to 30 seconds for the selected node. Hold the button or R to record; release to save. P plays the clip; D removes it."}
            </p>
          </div>
          <Show when={sourceId()}>
            <div class="connection-mode">
              <p role="status">
                Connecting from{" "}
                <strong>{findNode(graph(), sourceId()!).label}</strong>. Target:{" "}
                <strong>{selected()?.label}</strong>. Select a target node, then
                confirm.
              </p>
              <div class="toolbar-group">
                <button onClick={finishConnection}>Connect nodes</button>
                <button
                  onClick={() => {
                    setSourceId(null);
                    announce("Connection cancelled.");
                    focusGraph();
                  }}
                >
                  Cancel connection
                </button>
              </div>
            </div>
          </Show>
          <div class="graph-stage" ref={stage}>
            <GraphCanvas
              graph={graph()}
              selectedId={state().selectedId}
              connectingFrom={sourceId()}
              gridMode={gridMode()}
              gridSpot={gridSpot()}
              onSelect={selectNode}
              onMove={moveNode}
              zoom={zoom()}
              onZoomChange={setZoom}
              fitKey={fitKey()}
              onKeyDown={onCanvasKey}
              bind={(value) => (canvas = value)}
            />
            <Show when={fullscreen()}>
              <button
                class="exit-fullscreen"
                aria-keyshortcuts="f"
                onClick={() => void toggleFullscreen()}
              >
                Exit full screen
              </button>
            </Show>
          </div>
          <div class="graph-footer">
            <span>
              {graph().nodes.length} nodes · {graph().edges.length} connections
            </span>
            <div class="zoom-controls">
              <button
                aria-label="Zoom out graph"
                disabled={zoom() <= MIN_GRAPH_ZOOM}
                onClick={() =>
                  setZoom((z) => Math.max(MIN_GRAPH_ZOOM, z - 0.1))
                }
              >
                −
              </button>
              <output>{Math.round(zoom() * 100)}%</output>
              <button
                aria-label="Zoom in graph"
                disabled={zoom() >= MAX_GRAPH_ZOOM}
                onClick={() =>
                  setZoom((z) => Math.min(MAX_GRAPH_ZOOM, z + 0.1))
                }
              >
                +
              </button>
            </div>
            <button
              aria-pressed={fullscreen()}
              aria-keyshortcuts="f"
              onClick={() => void toggleFullscreen()}
            >
              Full screen
            </button>
            <span class="save-label">
              {saved() ? "Saved locally" : "Unsaved"}
            </span>
          </div>
        </section>
        <section class="file-actions" aria-label="Graph files">
          <button onClick={() => openModal("new")}>New graph</button>
          <button onClick={() => requestExample("curated")}>Example</button>
          <button onClick={() => fileInput.click()}>Import JSON</button>
          <button onClick={download}>Export JSON</button>
          <button onClick={() => void copyShareLink()}>Copy link</button>
        </section>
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
      <section class="audio-settings" aria-labelledby="audio-title">
        <h2 id="audio-title">Audio settings</h2>
        <label class="select-setting" for="audio-design">
          Sound design
          <select
            id="audio-design"
            value={settings().variant}
            onChange={(e) => chooseVariant(e.currentTarget.value as VariantId)}
          >
            <For each={designs}>
              {(d) => <option value={d.id}>{d.name}</option>}
            </For>
          </select>
        </label>
        <p class="control-note">{design().guide}</p>
        <label class="range-setting" for="volume">
          Volume <span aria-hidden="true">{settings().volume}%</span>
          <input
            id="volume"
            type="range"
            min="1"
            max="100"
            value={settings().volume}
            onInput={(e) => updateSettings({ volume: +e.currentTarget.value })}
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
            onInput={(e) => updateSettings({ delay: +e.currentTarget.value })}
          />
        </label>
        <div class="setting-row">
          <label for="browser-speech">Browser voice</label>
          <input
            id="browser-speech"
            type="checkbox"
            role="switch"
            aria-keyshortcuts="v"
            disabled={!speechSupported}
            checked={settings().browserSpeech}
            onChange={(e) =>
              updateSettings({ browserSpeech: e.currentTarget.checked })
            }
          />
        </div>
        <p class="control-note">
          {speechSupported
            ? `Keep browser voice off when using a screen reader. ${voiceStatus()}`
            : "Browser speech is unavailable."}
        </p>
        <div class="audio-actions">
          <button
            class="primary"
            aria-keyshortcuts="F8"
            onClick={() => void toggleAudio()}
          >
            {audioOn() ? "Disable audio" : "Enable audio"}{" "}
            <kbd aria-hidden="true">F8</kbd>
          </button>
          <button
            disabled={!browserSpeech()}
            onClick={() => {
              setError("");
              speakText(
                "Speech is working. I will read controls and graph nodes aloud.",
              );
            }}
          >
            Test voice
          </button>
        </div>
      </section>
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
