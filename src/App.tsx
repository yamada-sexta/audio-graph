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
  connectionDegrees,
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
  cueFor,
  defaultSettings,
  designs,
  positionSteps,
  readSettings,
  sweepTones,
  type AudioSettings,
  type CueEvent,
  type VariantId,
} from "./audio/designs";
import {
  audioIcon,
  audioIcons,
  prependAudioIcon,
  type AudioIconId,
} from "./audio/icons";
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
  let canvas: GraphCanvasHandle | undefined;
  const [zoom, setZoom] = createSignal(1);
  let editDialog!: HTMLDialogElement;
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
  const selectedIcon = createMemo(() => audioIcon(selected()?.audioIcon));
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
  function announce(text: string, spoken = true) {
    if (spoken) speakText(text);
    clearTimeout(announceTimer);
    setMessage("");
    announceTimer = setTimeout(() => setMessage(text), 20);
  }
  const browserSpeech = () => speechSupported && settings().browserSpeech;
  function speakText(text: string) {
    if (!browserSpeech()) return;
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
  function focusInstructions() {
    stopAudio();
    if (document.activeElement === instructions) readInstructions();
    else instructions.focus();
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
  async function sound(kind: CueEvent["kind"], speech?: string) {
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
    const tones = cueFor(settings().variant, {
      kind,
      incoming: node ? connectionDegrees(graph(), node.id).incoming : 0,
      outgoing: node ? connectionDegrees(graph(), node.id).outgoing : 0,
      panStep: node ? positionSteps(node.x, node.y).panStep : 0,
    });
    player.playTones(
      kind === "navigate" || kind === "orient"
        ? prependAudioIcon(node?.audioIcon, tones)
        : tones,
      settings(),
      browserSpeech()
        ? (speech ?? (node ? describeNode(graph(), node.id) : "Empty graph."))
        : "",
    );
  }
  async function previewAudioIcon(id = selected()?.audioIcon, speech?: string) {
    const icon = audioIcon(id);
    if (!icon)
      return announce(speech ?? "This node has no additional audio icon.");
    const request = ++soundRequest;
    const ready = await ensureAudio();
    if (request !== soundRequest) return;
    const text = speech ?? `${icon.name}. ${icon.description}`;
    if (ready)
      player.playTones(icon.tones, settings(), browserSpeech() ? text : "");
    else speakText(text);
  }
  function changeAudioIcon(id: AudioIconId | undefined) {
    if (!selected() || id === selected()!.audioIcon) return;
    try {
      const text = `${selected()!.label}: ${audioIcon(id)?.name ?? "no additional audio icon"}.`;
      setHistory((history) =>
        commit(
          history,
          editGraph(history.present, {
            type: "set-audio-icon",
            id: selected()!.id,
            audioIcon: id,
          }),
        ),
      );
      setError("");
      announce(text, false);
      void previewAudioIcon(id, text);
    } catch (error) {
      boundary((error as Error).message);
    }
  }

  function selectNode(id: string, focus = true) {
    // Native dialog close restores its opener before we focus the edited node.
    // That intermediate focus must not overwrite the edit's selection.
    if (modal()) return;
    if (id !== state().selectedId) {
      setHistory((h) => ({ ...h, present: { ...h.present, selectedId: id } }));
      void sound("navigate");
    } else if (focus) void sound("orient");
    if (focus) focusGraph();
  }
  function boundary(text: string) {
    announce(text, false);
    sound("boundary", text);
  }
  function navigate(direction: Direction) {
    if (!selected()) return boundary("The graph is empty.");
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
      announce(text, false);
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
    const names = links()
      .slice(0, 6)
      .map((e) => describeEdge(graph(), e, selected()!.id));
    const text = `${describeNode(graph(), selected()!.id)} ${names.join(". ")}${links().length > 6 ? ". Open connections for the full list." : ""}`;
    announce(text, false);
    sound("orient", text);
  }
  async function lookAround() {
    if (!selected()) return boundary("Empty graph. Press N to add a node.");
    const origin = selected()!;
    const list = bearings(graph(), origin.id);
    const text = describeBearings(list);
    announce(text, false);
    const request = ++soundRequest;
    const ready = await ensureAudio();
    if (request !== soundRequest) return;
    if (ready)
      player.playTones(
        sweepTones(origin, list),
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
  function updateSettings(patch: Partial<AudioSettings>) {
    stopAudio();
    setSettings((s) => ({ ...s, ...patch }));
    if (patch.volume !== undefined) player.setVolume(patch.volume);
  }
  function chooseVariant(id: VariantId) {
    updateSettings({ variant: id });
    announce(`${design().name}.`);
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
    if (/^[1-3]$/.test(event.key)) {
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
      case "i":
        event.preventDefault();
        void previewAudioIcon();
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
      focusGraph();
      void sound("orient");
    } else if (event.key === "Escape") {
      event.preventDefault();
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
      stopAudio();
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
    player.prepareSpeech();
    instructions.focus();
    const unlockAudio = () => {
      void ensureAudio();
    };
    window.addEventListener("keydown", unlockAudio, true);
    window.addEventListener("pointerdown", unlockAudio, true);
    const hide = () => {
      if (document.hidden) {
        stopAudio();
        persist();
      }
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", persist);
    onCleanup(() => {
      window.removeEventListener("keydown", unlockAudio, true);
      window.removeEventListener("pointerdown", unlockAudio, true);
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
          Speech and sound cues are always on. Press Enter to reread these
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
            <kbd>Click / tap canvas</kbd>: Select the closest node.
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
            <kbd>I</kbd>: Preview this node’s audio icon.
          </li>
          <li>
            <kbd>O</kbd>: Hear connected nodes in clock order.
          </li>
          <li>
            <kbd>A</kbd>: Check overlaps and crossing lines.
          </li>
          <li>
            <kbd>Alt+arrows</kbd>: Move the node; Shift moves farther. Hear
            layout changes.
          </li>
          <li>
            <kbd>Delete / Backspace</kbd>: Confirm node deletion.
          </li>
          <li>
            <kbd>Ctrl or Command+Z</kbd>: Undo; Shift to redo.
          </li>
          <li>
            <kbd>1–3</kbd>: Choose a sound design.
          </li>
          <li>
            <kbd>Escape</kbd>: Cancel or stop audio.
          </li>
          <li>
            <kbd>?</kbd>: Reread instructions.
          </li>
        </ul>
        <p class="instruction-note" id="instruction-scope">
          Editing keys work on graph nodes. Arrows also work outside the graph.
          Inputs and dialogs keep normal keys. Changes save automatically.
        </p>
        <button
          class="primary"
          onClick={() => {
            focusGraph();
            void sound("orient");
          }}
        >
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
          <div class="node-icon-controls">
            <label for="node-audio-icon">Audio icon</label>
            <select
              id="node-audio-icon"
              disabled={!selected()}
              value={selected()?.audioIcon ?? ""}
              aria-describedby="audio-icon-description"
              onChange={(event) =>
                changeAudioIcon(
                  (event.currentTarget.value || undefined) as
                    AudioIconId | undefined,
                )
              }
            >
              <option value="">No additional icon</option>
              <For each={audioIcons}>
                {(icon) => <option value={icon.id}>{icon.name}</option>}
              </For>
            </select>
            <button
              disabled={!selectedIcon()}
              onClick={() => void previewAudioIcon()}
              aria-keyshortcuts="i"
            >
              Preview icon
            </button>
            <p id="audio-icon-description" class="control-note">
              {selectedIcon()?.description ??
                "Choose an optional sound for this node. The example graph includes demo icons."}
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
          <GraphCanvas
            graph={graph()}
            selectedId={state().selectedId}
            connectingFrom={sourceId()}
            onSelect={selectNode}
            zoom={zoom()}
            onKeyDown={onCanvasKey}
            bind={(value) => (canvas = value)}
          />
          <div class="graph-footer">
            <span>
              {graph().nodes.length} nodes · {graph().edges.length} connections
            </span>
            <div class="zoom-controls">
              <button
                aria-label="Zoom out graph"
                disabled={zoom() <= 0.5}
                onClick={() => setZoom((z) => Math.max(0.5, z - 0.1))}
              >
                −
              </button>
              <output>{Math.round(zoom() * 100)}%</output>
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
        </section>
        <section class="file-actions" aria-label="Graph files">
          <button onClick={() => openModal("new")}>New graph</button>
          <button onClick={() => openModal("example")}>Example</button>
          <button onClick={() => fileInput.click()}>Import JSON</button>
          <button onClick={download}>Export JSON</button>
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
        <p class="control-note">
          {design().guide} Undirected edges count once in both incoming and
          outgoing.
        </p>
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
