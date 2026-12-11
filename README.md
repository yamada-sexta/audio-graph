# Soundbranch

A SolidJS graph editor for audio-supported brainstorming by blind and low-vision people. Keyboard navigation and editing work directly on graph nodes. Three degree-based sound designs and browser text-to-speech provide audio feedback. No LLM or backend is required.

## Run

Use Node.js 22.12+ (22.x), 24.x, or 26+ and pnpm 10.

```sh
pnpm install
pnpm dev
```

Open http://localhost:3000. Quick instructions receive focus first. Press **F6** or **Start editing** to focus the selected node, **N** to add a node, or **?** to return to the instructions. **New graph** starts empty; **Example** restores the sample. Both are undoable.

### Loading a graph file automatically

Visiting `http://localhost:3000/?graph=<filename>.json` loads that file from the `public/diagrams/` folder automatically on page load, instead of requiring a manual **Import JSON** click. The filename must match `[\w-]+\.json` (letters, digits, underscore, hyphen only; no slashes), so it can only reference a file already placed in `public/diagrams/`, not an arbitrary path. This is meant for sharing a direct link to a specific diagram, such as from a study guide or textbook.

## Keyboard controls

Editing commands apply while a node or the empty canvas is focused. Arrow keys also select nodes while other buttons or the instructions are focused. Native text fields retain normal typing and undo behavior. With a screen reader, use focus or interaction mode to send these keys to the editor.

| Key                                 | Action                                                                                                     |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| â†‘ / â†“ / â† / â†’                       | Select the nearest node in that direction. Up/Down favors the same column; Left/Right favors the same row. |
| Page Up / Page Down                 | Previous / next node in the complete node list, including disconnected nodes; wraps at either end.         |
| Home / End                          | First / last node in that list.                                                                            |
| N, Insert, Ctrl/âŒ˜ Enter             | Add an independent node.                                                                                   |
| Enter / F2                          | Rename the selected node.                                                                                  |
| C, then navigation keys, then Enter | Connect the starting node to the selected target. Escape cancels.                                          |
| L                                   | Open incident connections to review, follow, label, change directionality, or remove an edge.              |
| Ctrl/âŒ˜ + arrows (or Alt + arrows)    | Move the node 20 pixels without changing its edges. Add Shift for 80 pixels. Reports layout changes.       |
| R                                   | Hold to record a clip for the selected node; release to save.                                              |
| P                                   | Play the selected nodeâ€™s recording.                                                                        |
| D                                   | Remove the selected nodeâ€™s recording. Undo restores it.                                                    |
| O                                   | Look around: connected nodes by clock direction (12 is up), with a spatial sound sweep.                    |
| A                                   | Check layout: count overlapping nodes and crossing lines, and name the node with the most problems.        |
| Delete / Backspace                  | Confirm deletion of this node and its incident edges. Other nodes remain.                                  |
| Ctrl/âŒ˜ Z / Ctrl/âŒ˜ Shift Z           | Undo / redo.                                                                                               |
| Space                               | Describe the node and its connections; play its orientation cue if audio is enabled.                       |
| 1â€“5                                 | Change audio design while retaining graph focus.                                                           |
| Tab / Shift Tab                     | Move through editor controls. Only the selected graph node is in the Tab order.                            |
| F6                                  | Return focus to the selected graph node from other controls.                                               |
| Escape                              | Close dialogs or cancel connection mode; otherwise stop audio and return to the graph.                     |
| F8                                  | Enable / disable audio (sound cues and browser speech). Status messages continue while it is off.          |
| V                                   | Enable / disable browser voice outside inputs and dialogs. Audio must also be enabled with F8.            |
| ?                                   | Focus the opening instructions outside text fields.                                                        |

Clicking or tapping empty canvas space selects the nearest node, including after zooming or scrolling. Arrow navigation follows canvas position independently of connectivity. **L â†’ Go to connected node** follows a specific edge. The full node list remains reachable with Page Up/Down even when no node lies in an arrow direction. Native modal dialogs contain focus and return it to the selected node on closing. Labels, connection counts, directionality and operation results have text equivalents.

On the graph canvas, **drag one finger** to continuously select the nearest node, including through empty space. One node stays selected at a time, with navigation audio when enabled. **Pinch with two fingers** to zoom from 50â€“180%, or move both fingers to pan. Selection pauses during two-finger gestures; lift all fingers before starting another selection drag. Touch gestures outside the canvas retain normal page scrolling and browser zoom. Loading, importing or creating a graph, and entering or leaving full screen, zoom the graph to fill the area (never below 100%) and centre it; later edits leave it in place.

To reposition a node, focus it and press **Ctrl/âŒ˜ + arrows**, or hold **Ctrl/âŒ˜ while dragging the node** with a mouse, pen, or touch. A drag previews the node and its connected edges, then saves one undoable move on release. **Escape** or an interrupted gesture cancels the preview. Adding a second touch cancels the move and switches to pinch/pan. Moving nodes retains their connections and recordings, and saved positions are included in JSON exports.

## Graph data and editing

The model stores independent `nodes` and `edges` arrays. It supports cycles, multiple incoming connections, reciprocal edges, parallel edges, self-connections and disconnected nodes. There is no root, parent, subtree or acyclicity requirement. The canvas renders each edge, with arrowheads for directed edges.

**C** creates a directed edge from the starting node to the target, including the same node. In **L**, edit its label or turn off directionality for an undirected connection. To create a reverse edge, start another connection from the other node. Removing a connection preserves both endpoints. Deleting a node removes only that node and its incident edges.

## Node recordings

Select a node, then hold **Hold to record audio** or the **R** key to record. Release the button or key to save the clip; **Escape** discards the take. You can also focus the button and hold Space or Enter. Allow microphone access when prompted, then hold again if you released while permission was pending. Clips stop automatically after 30 seconds. Recording requires HTTPS or localhost and a browser with microphone recording support.

**Play recording** or **P** previews the selected nodeâ€™s clip. A clip also plays after its navigation cue when selecting or describing the node, so you hear the position first. **Hold to replace recording** replaces the clip after a successful take; **Remove recording** or **D** clears it. Both support undo. Clips are stored locally with the graph and included in JSON exports. Moving to another node while recording keeps the take attached to the starting node. Opening a dialog, undoing, importing, hiding the page, or leaving the window cancels an unfinished take and releases the microphone.

## Layout and connectivity feedback

Sighted readers notice overlaps, crossing lines and isolated groups at a glance. These features give the same information without sight, and say only what is needed.

- **Moving a node** (Ctrl/âŒ˜ + arrows, Alt + arrows, or Ctrl/âŒ˜ + drag) adds only what changed: `Moved up. Overlaps Music circle.`, `1 fewer crossing.`, `Clear of other nodes.` If nothing changed, a keyboard move says `Moved up.` A rising pair of notes means the layout improved, a falling pair means it got worse, and a buzz means overlap.
- **A** gives a one-line layout summary, such as `4 crossings. Most at Accessible spaces.` or `Layout clear.` Crossings are measured as straight lines between node centres, as drawn.
- **O** lists connected nodes clockwise from 12 o'clock, such as `Music circle at 12, from Community mural at 2.` Directed connections start with `to` or `from` (`to and from` for both ways). With audio on, each connection plays this node (hollow tone) and the connected node (plain tone), each with pitch and stereo pan mapped to its place on the graph, followed by a pause. The order shows direction: this node then the other for outgoing, the other then this node for incoming, thisâ€“otherâ€“this for both ways, and a fast thisâ€“otherâ€“thisâ€“other for undirected.
- **Split warnings.** If deleting a node would split a connected group, the delete dialog says so, for example `Share stories would be cut off.` Removing a connection that splits a group is announced afterwards with a falling three-note motif. Edits that do not split anything are reported as before.

## Audio designs

Press **F8** or **Enable audio** after each page load. Audio does not start automatically. Moving to a new node plays one cue. Choose a sound design in Audio settings or press **1â€“5** in the graph.

| Design            | Mapping                                                                                                                                                                       |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pitch position    | Vertical position sets a pentatonic pitch and horizontal position sets stereo pan, both scaled to the graph's extent: the highest node plays the top of the eleven-note range and the lowest the bottom; the leftmost and rightmost nodes pan fully left and right. |
| Connection rhythm | One pulse per incident edge up to four; five or more uses three short pulses and one long pulse. An isolated node has one long low tone. A self-connection counts once.       |
| Node voices       | Each node retains one of four textures: round, hollow, bell or soft reed. Textures repeat across nodes and do not change when a node moves.                                   |
| Movement motifs   | Up rises, Down falls, Left uses two low notes, Right uses two high notes. Space provides position on demand.                                                                  |
| Quiet landmarks   | Navigation sounds only for isolated nodes and junctions with three or more incident edges. Space provides position on demand.                                                 |

All designs share boundary and edit-confirmation sounds. Web Audio synthesizes the cues; there are no downloaded audio assets. These mappings are research candidates, not validated accessibility findings. See [docs/FEATURES.md](docs/FEATURES.md) for the feature inventory, missing features, and comparison with related work.

- **Volume** starts at 70%. **Cue delay** starts at 150 ms and ranges from 0â€“1,000 ms.
- **Browser voice** is off by default. Leave it off with a screen reader to avoid duplicate speech. When on, it reads instructions, focused controls, nodes, dialogs and editing results. It uses browser/OS speech and separate system volume; some platform voices may use remote services.
- Rapid navigation replaces stale playback. Changing settings and hiding the page stop playback. External screen-reader speech cannot be detected or synchronized; adjust delay as needed.

### Firefox speech on Linux

Firefox uses the system's Speech Dispatcher service. The app loads voices before speaking and shows the selected voice in Audio settings. With Browser voice on, **Test voice** reads a short sentence directly from the button action. If no voice appears, run `spd-say -l en-us hi` to check the system voice. Start the user service with `systemctl --user start speech-dispatcher.socket speech-dispatcher.service`; restart Firefox if it cached an empty voice list. See [Mozilla's Speech Dispatcher setup](https://support.mozilla.org/en-US/kb/speechd-setup).

## Saving and files

The graph, selection and audio preferences autosave to local storage under `soundbranch.graph.v2`. Speech and sound cues remain enabled. Undo/redo retains 50 edits in memory and does not survive reloads.

**Export JSON** downloads a portable version 2 graph. **Import JSON** validates the file before replacing the graph; import is undoable and keeps audio preferences. Invalid files leave the graph unchanged. Limits are 200 nodes, 1,000 edges, 160 characters per label, coordinates between âˆ’20,000 and 20,000, and 2 MB per imported file.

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

Playwright builds and serves the production bundle on port 4173. Unit tests cover arbitrary graph topology, spatial navigation, editing, history, validation, migration, audio mappings, layout analysis, directional sweeps, speech and cancellation. `tests/keyboard.spec.ts` performs its interactions exclusively through keyboard events, with no clicks, scripted focus or field filling. Browser coverage also checks file round trips, legacy saves, audio on the first keypress, nearest-node clicks and taps after zoom and scroll, desktop/mobile layouts, arrow navigation outside the canvas, first-focus instructions, native input keys, browser speech API calls and axe accessibility checks. Speech is mocked in browser tests; actual voice quality requires listening on the target browser.

Automated checks do not establish screen-reader compatibility or audio intelligibility. Manual NVDA/Chrome and VoiceOver/Safari testing remains necessary and has not been performed in this environment.

`tests/touch.spec.ts` sends Chromium touch input to check continuous selection, navigation cue counts, selection after zoom and scroll, pinch anchoring and limits, two-finger panning, extra fingers, cancellation, lost capture, window blur, and empty graphs. It also checks modifier dragging with mouse and touch, live edge updates, persistence, single-step undo/redo, negative positions, and canceled moves. Physical touch-device and mobile screen-reader testing has not been performed in this environment.

## Code

- `src/model.ts`: graph state, mutations, spatial navigation, history and file validation/migration.
- `src/components/GraphCanvas.tsx`: native node buttons, SVG edges, nearest-node pointer selection, focus and scrolling.
- `src/audio/designs.ts`: five navigation mappings, directional sweeps, shared cues and settings.
- `src/audio/player.ts`: synthesis, activation, cancellation and optional speech.
- `src/App.tsx`: keyboard commands, dialogs, controls and local persistence.

SolidJS is the only runtime dependency. Vite, TypeScript, Vitest, Playwright, axe and Prettier are development tools.
