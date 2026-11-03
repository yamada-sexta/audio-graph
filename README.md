# Soundbranch

A SolidJS graph editor for audio-supported brainstorming by blind and low-vision people. Keyboard navigation and editing work directly on graph nodes. Three degree-based sound designs and browser text-to-speech provide audio feedback. No LLM or backend is required.

## Run

Use Node.js 22.12+ (22.x), 24.x, or 26+ and pnpm 10.

```sh
pnpm install
pnpm dev
```

Open http://localhost:3000. Quick instructions receive focus first. Press **F6** or **Start editing** to focus the selected node, **N** to add a node, or **?** to return to the instructions. **New graph** starts empty; **Example** restores the sample. Both are undoable.

## Keyboard controls

Editing commands apply while a node or the empty canvas is focused. Arrow keys also select nodes while other buttons or the instructions are focused. Native text fields retain normal typing and undo behavior. With a screen reader, use focus or interaction mode to send these keys to the editor.

| Key                                 | Action                                                                                                     |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| ↑ / ↓ / ← / →                       | Select the nearest node in that direction. Up/Down favors the same column; Left/Right favors the same row. |
| Page Up / Page Down                 | Previous / next node in the complete node list, including disconnected nodes; wraps at either end.         |
| Home / End                          | First / last node in that list.                                                                            |
| N, Insert, Ctrl/⌘ Enter             | Add an independent node.                                                                                   |
| Enter / F2                          | Rename the selected node.                                                                                  |
| C, then navigation keys, then Enter | Connect the starting node to the selected target. Escape cancels.                                          |
| L                                   | Open incident connections to review, follow, label, change directionality, or remove an edge.              |
| Alt + arrows                        | Move the node 20 pixels without changing its edges. Add Shift for 80 pixels. Reports layout changes.       |
| I                                   | Preview the selected node’s audio icon.                                                                    |
| O                                   | Look around: connected nodes by clock direction (12 is up), with a spatial sound sweep.                    |
| A                                   | Check layout: count overlapping nodes and crossing lines, and name the node with the most problems.        |
| Delete / Backspace                  | Confirm deletion of this node and its incident edges. Other nodes remain.                                  |
| Ctrl/⌘ Z / Ctrl/⌘ Shift Z           | Undo / redo.                                                                                               |
| Space                               | Describe the node and its connections; play its orientation cue if audio is enabled.                       |
| 1–3                                 | Change audio design while retaining graph focus.                                                           |
| Tab / Shift Tab                     | Move through editor controls. Only the selected graph node is in the Tab order.                            |
| F6                                  | Return focus to the selected graph node from other controls.                                               |
| Escape                              | Close dialogs or cancel connection mode; otherwise stop audio and return to the graph.                     |
| ?                                   | Focus the opening instructions outside text fields.                                                        |

Clicking or tapping empty canvas space selects the nearest node, including after zooming or scrolling. Arrow navigation follows canvas position independently of connectivity. **L → Go to connected node** follows a specific edge. The full node list remains reachable with Page Up/Down even when no node lies in an arrow direction. Native modal dialogs contain focus and return it to the selected node on closing. Labels, connection counts, directionality and operation results have text equivalents.

## Graph data and editing

The model stores independent `nodes` and `edges` arrays. It supports cycles, multiple incoming connections, reciprocal edges, parallel edges, self-connections and disconnected nodes. There is no root, parent, subtree or acyclicity requirement. The canvas renders each edge, with arrowheads for directed edges.

**C** creates a directed edge from the starting node to the target, including the same node. In **L**, edit its label or turn off directionality for an undirected connection. To create a reverse edge, start another connection from the other node. Removing a connection preserves both endpoints. Deleting a node removes only that node and its incident edges.

## Node audio icons

Select a node and choose an **Audio icon** preset. Choosing a preset previews it; **Preview icon** or **I** repeats it. The icon plays before the selected node’s connection-count cue. Assignments support undo, autosave and JSON import/export. **No additional icon** clears the assignment.

| Preset         | Sound                                                                   |
| -------------- | ----------------------------------------------------------------------- |
| Soft bell      | Quiet, high bell with a long, shimmering decay.                         |
| Wood block     | Low, short knock with a dry noise attack.                               |
| Plucked string | Medium-low triangle-wave pluck with a quick attack and stronger volume. |
| Warm reed      | Middle-pitched reed with a slower swell and longer duration.            |
| Rising chime   | Three bright notes rising in pitch.                                     |
| Soft drum      | Deep falling-pitch thump with a short noise layer.                      |

Load **Example** to try icons on Music circle (Plucked string), Community mural (Rising chime), Community table (Wood block) and Quiet corner (Soft bell). Other nodes have no additional icon. The presets use Web Audio synthesis, including harmonics, different waveforms, noise, envelopes, pitches, levels and timings; no sound files are downloaded.

## Layout and connectivity feedback

Sighted readers notice overlaps, crossing lines and isolated groups at a glance. These features give the same information without sight, and say only what is needed.

- **Moving a node** (Alt + arrows) adds only what changed: `Moved up. Overlaps Music circle.`, `1 fewer crossing.`, `Clear of other nodes.` If nothing changed, it says `Moved up.` A rising pair of notes means the layout improved, a falling pair means it got worse, and a buzz means overlap.
- **A** gives a one-line layout summary, such as `4 crossings. Most at Accessible spaces.` or `Layout clear.` Crossings are measured as straight lines between node centres, as drawn.
- **O** lists connected nodes clockwise from 12 o'clock, such as `Music circle at 12, from Community mural at 2.` Directed connections start with `to` or `from` (`to and from` for both ways). With audio on, each connection plays this node (hollow tone) and the connected node (plain tone), each with pitch and stereo pan mapped to its place on the graph, followed by a pause. The order shows direction: this node then the other for outgoing, the other then this node for incoming, this–other–this for both ways, and a fast this–other–this–other for undirected.
- **Split warnings.** If deleting a node would split a connected group, the delete dialog says so, for example `Share stories would be cut off.` Removing a connection that splits a group is announced afterwards with a falling three-note motif. Edits that do not split anything are reported as before.

## Audio designs

Sound cues are always enabled; the first keypress or pointer interaction starts Web Audio. Browser speech is off by default so it does not talk over a screen reader, which already reads focus and the status region. Turn on **Browser voice** in Audio settings when not using a screen reader. Old saved mute settings are ignored. Choose a sound design in Audio settings or press **1–3** in the graph.

| Design                     | Mapping                                                                                                                                                                                |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two tones                  | Low incoming tone, then high outgoing tone. Each edge in that direction raises its tone one semitone, capped at 12. Lowest pitch means zero. Horizontal node position sets stereo pan. |
| Counted sounds             | Exactly one low sound per incoming edge, a pause, then exactly one high sound per outgoing edge. Zero edges produces no count sounds.                                                  |
| Counted sounds + separator | Identical sounds for both counts: incoming sounds, one unpitched noise marker, then outgoing sounds. Zero edges produces no count sounds; the single noise marker remains.             |

Each undirected edge contributes once to both incoming and outgoing counts. Self-loops also contribute once to each count. The undirected edge total is additionally read aloud. Browser voice reads exact counts in all designs.
All designs share boundary and edit-confirmation sounds. Web Audio synthesizes the cues; there are no downloaded audio assets. These mappings are research candidates, not validated accessibility findings. See [docs/FEATURES.md](docs/FEATURES.md) for the feature inventory, missing features, and comparison with related work.

- **Volume** starts at 70%. **Cue delay** starts at 150 ms and ranges from 0–1,000 ms.
- **Browser speech**, when Browser voice is on, reads instructions, focused controls, node counts, dialogs and editing results. Press Enter on the opening instructions or ? to read them again. It uses browser/OS speech and separate system volume; some platform voices may use remote services.
- Rapid navigation replaces stale playback. Changing settings and hiding the page stop playback. External screen-reader speech cannot be detected or synchronized; adjust delay as needed.

### Firefox speech on Linux

Firefox uses the system's Speech Dispatcher service. The app loads voices before speaking and shows the selected voice in Audio settings. With Browser voice on, **Test voice** reads a short sentence directly from the button action. If no voice appears, run `spd-say -l en-us hi` to check the system voice. Start the user service with `systemctl --user start speech-dispatcher.socket speech-dispatcher.service`; restart Firefox if it cached an empty voice list. See [Mozilla's Speech Dispatcher setup](https://support.mozilla.org/en-US/kb/speechd-setup).

## Saving and files

The graph, selection and audio preferences autosave to local storage under `soundbranch.graph.v2`. Speech and sound cues remain enabled. Undo/redo retains 50 edits in memory and does not survive reloads.

**Export JSON** downloads a portable version 2 graph. **Import JSON** validates the file before replacing the graph; import is undoable and keeps audio preferences. Invalid files leave the graph unchanged. Limits are 200 nodes, 1,000 edges, 160 characters per label, coordinates between −20,000 and 20,000, and 500 KB per imported file.

```json
{
  "version": 2,
  "graph": {
    "nodes": [
      {
        "id": "a",
        "label": "First idea",
        "x": 100,
        "y": 100,
        "voice": 0,
        "audioIcon": "bell"
      },
      { "id": "b", "label": "Second idea", "x": 380, "y": 100, "voice": 1 }
    ],
    "edges": [
      {
        "id": "ab",
        "source": "a",
        "target": "b",
        "label": "Supports",
        "directed": true
      }
    ]
  },
  "selectedId": "a"
}
```

Version 1 files and previous browser saves are migrated into independent nodes and undirected edges. Their hierarchy is discarded after migration; all graph operations are available. The previous `soundbranch.workspace.v1` storage entry is retained as a backup.

Graph content is not sent to an application server. Storage failures show an error while editing and export remain available. Export important graphs before clearing site storage.

## Static deployment

```sh
pnpm build
pnpm serve
```

Upload the contents of `dist/` to a static host. No runtime server, API key, environment variable or serverless function is needed. Relative asset paths support subdirectory hosting without routing rewrites. Use HTTPS in production; localhost works for development. Direct `file://` loading is unsupported.

## Verification

```sh
pnpm typecheck
pnpm test
pnpm exec playwright install chromium
pnpm test:e2e
pnpm exec prettier --check .
```

Playwright builds and serves the production bundle on port 4173. Unit tests cover arbitrary graph topology, spatial navigation, editing, history, validation, migration, degree mappings, layout analysis, directional sweeps, speech and cancellation. `tests/keyboard.spec.ts` performs its interactions exclusively through keyboard events, with no clicks, scripted focus or field filling. Browser coverage also checks file round trips, legacy saves, audio on the first keypress, nearest-node clicks and taps after zoom and scroll, desktop/mobile layouts, arrow navigation outside the canvas, first-focus instructions, native input keys, browser speech API calls and axe accessibility checks. Speech is mocked in browser tests; actual voice quality requires listening on the target browser.

Automated checks do not establish screen-reader compatibility or audio intelligibility. Manual NVDA/Chrome and VoiceOver/Safari testing remains necessary and has not been performed in this environment.

## Code

- `src/model.ts`: graph state, mutations, spatial navigation, history and file validation/migration.
- `src/components/GraphCanvas.tsx`: native node buttons, SVG edges, nearest-node pointer selection, focus and scrolling.
- `src/audio/designs.ts`: three degree mappings, directional sweeps, shared cues and settings.
- `src/audio/icons.ts`: optional per-node sound presets and sequencing.
- `src/audio/player.ts`: synthesis, activation, cancellation and optional speech.
- `src/App.tsx`: keyboard commands, dialogs, controls and local persistence.

SolidJS is the only runtime dependency. Vite, TypeScript, Vitest, Playwright, axe and Prettier are development tools.
