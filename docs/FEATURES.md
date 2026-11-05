# Feature tracker

This file records what Soundbranch does, which relevant features are missing, and which features we have not found in other accessible-graph tools, with the reasoning behind each conclusion. Update it whenever a feature is added or removed, or when a new related system is reviewed.

_Feature inventory updated: 2026-11-03. Literature comparison last reviewed: 2026-11-02._

## How to read the "unique" and "missing" claims

The comparison set is:

- **Read in full:** QUARTZ (Khan & Seo, [arXiv 2608.11364](https://arxiv.org/abs/2608.11364)). It is the closest prior work: accessible network graphs and concept maps for blind and low-vision (BLV) researchers, with topology-aware navigation and sonification.
- **Known from the literature, not re-read for this review:** the systems QUARTZ cites and other well-known accessible-visualization tools:
  - MAIDR: multimodal charts with sonification and braille.
  - Olli and Chart Reader: hierarchical, tree-based screen-reader navigation.
  - Data Navigator: navigation structures for arbitrary node-edge data.
  - Umwelt: authoring multimodal charts without sight.
  - VoxLens: conversational questions about charts.
  - Zhao et al. 2024: touch and speech exploration of node-link diagrams.
  - Chen et al. 2025: braille output for visualizations.

**"Unique"** means we did not find the feature in this set. It is not the result of a systematic literature search. Before claiming novelty in a paper, search the literature for each item, especially those marked _check precedent_.

**"Missing"** means a comparable system has the feature, or the QUARTZ study shows BLV users need it, and Soundbranch does not have it.

## 1. Current features

### Graph model and editing

| Feature                        | Notes                                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Arbitrary graphs               | Cycles, self-connections, parallel and reciprocal edges, and disconnected nodes. No root or hierarchy is required. |
| Add, rename, delete nodes      | N / Insert / Ctrl+Enter, Enter / F2, Delete with confirmation.                                                     |
| Create connections by keyboard | C, then navigate to the target, then Enter. Self-connections are allowed.                                          |
| Edit connections               | L opens incident connections: label, directed toggle, follow, remove.                                              |
| Move nodes by keyboard         | Ctrl/Command + arrows (or Alt + arrows) moves 20 px; add Shift for 80 px.                                           |
| Move nodes by dragging         | Ctrl/Command + mouse, pen, or touch drag previews the move and connected edges, then commits one undoable edit on release. Escape cancels. |
| Undo / redo                    | 50 steps, in memory only.                                                                                          |
| Save and files                 | Autosaves to local storage. JSON export, and validated JSON import (version 2 and legacy version 1).               |
| Limits                         | 200 nodes, 1,000 edges, 160-character labels.                                                                      |

### Navigation and description

| Feature                  | Notes                                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Spatial arrow navigation | Moves to the nearest node in that direction by canvas position, whether or not it is connected.                                      |
| Pointer and touch exploration | Click/tap or one-finger drag selects the nearest node, including empty space, after zoom and scroll. Two fingers pinch to zoom (50–180%) and pan. |
| Linear order             | Page Up / Page Down / Home / End reach every node, including disconnected ones.                                                      |
| Edge traversal           | L → Go to connected node.                                                                                                            |
| Describe node            | Space: label, position in the node list, connection count, and up to 6 connections.                                                  |
| Look around (O)          | Connected nodes clockwise from 12 o'clock, with `to` / `from` / `to and from` for directed connections. The list is capped at 8.     |
| Screen-reader support    | One roving tab stop, a polite live region, native modal dialogs, F6 to return to the graph. Axe checks pass in the end-to-end tests. |

### Layout and connectivity feedback

| Feature          | Notes                                                                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Move feedback    | Keyboard moves and completed modifier drags report only changes: a new overlap, `Clear of other nodes.`, or a change in the number of crossings. A rising pair of notes means better, a falling pair means worse, and a buzz means overlap. |
| Layout check (A) | One line, such as `4 crossings. Most at Accessible spaces.` or `Layout clear.`                                                                                                                                |
| Split warnings   | The delete dialog names what would be cut off. Removing a connection that splits a group is announced and plays a falling three-note motif.                                                                   |

### Audio

| Feature                            | Notes                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Five navigation designs (keys 1–5) | Pitch position (vertical position → pentatonic pitch, horizontal → stereo pan, both scaled to the graph's extent), Connection rhythm, Node voices, Movement motifs, Quiet landmarks. Moving to a new node plays one cue.                                                                                                                                                                                                              |
| Directional sweep (O)              | For each connection, the selected node (hollow tone) and the connected node (plain tone) play from their own canvas positions. Outgoing is this → other, incoming is other → this, both ways is this → other → this, and undirected is a fast four-note back-and-forth. Connections are separated by a 0.4 s pause.                                                                                |
| Shared cues                        | Boundary, edit confirmation, layout better / worse / overlap, and split.                                                                                                                                                                                                                                                                                                                           |
| Controls                           | Volume, cue delay (0–1,000 ms), audio off at each page load until F8 or Enable audio turns it on, and an optional Browser voice switch or V shortcut outside inputs and dialogs (off by default, to avoid doubling screen readers) for spoken instructions, controls, nodes and results. Escape cancels current playback without disabling future audio. Rapid navigation replaces stale playback. All audio is synthesized with Web Audio. |

## 2. Unique features (not found in the comparison set)

| Feature                                         | Why we think it is unique                                                                                                                                                                                                                                             | Confidence                                                                                                                                         |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Layout feedback while moving a node**         | QUARTZ lists BLV users' inability to judge visual layout (colour, label placement, overall look) as an unsolved epistemic verification barrier; its quality score covers structural completeness only. The other systems are for reading charts, not laying them out. | Medium. Diagram-authoring research may have related work; _check precedent_.                                                                       |
| **One-line layout check naming the worst node** | Same gap as above. It reports a count plus one place to start, not a full list, to keep speech short.                                                                                                                                                                 | Medium.                                                                                                                                            |
| **Warning before an edit splits the graph**     | No reviewed system warns about connectivity changes, since most are read-only. QUARTZ notes its authoring features were partly untested.                                                                                                                              | Medium–high.                                                                                                                                       |
| **Clock-face directions for connected nodes**   | Clock directions are standard in blind orientation and mobility training. The reviewed graph tools describe connections as lists without direction.                                                                                                                   | Low–medium. Tactile-map and wayfinding research likely uses clock directions; it may not have been applied to node-link graphs. _Check precedent_. |
| **Edge direction encoded by note order**        | QUARTZ sonifies node properties (degree → pitch, betweenness → volume, community → pan), not each edge's direction. Playing source then target makes a directed edge a short melodic movement between the two nodes' real positions.                                  | Medium. Sonification research on directed graphs may exist; _check precedent_.                                                                     |
| **Five swappable navigation sound designs**     | Lets users and researchers compare mappings inside one tool. Comparable systems use a single fixed mapping.                                                                                                                                                           | Medium. It is a research setup, not a validated finding.                                                                                           |

Not unique, though less common:

- **Spatial arrow navigation by canvas position.** Data Navigator supports custom spatial structures.
- **Blind-led authoring.** Umwelt does this for charts. For node-link graphs it is still rare.

## 3. Missing relevant features

Ordered by expected value to users. "Source" says why each is listed.

| Missing feature                         | Source                                                                       | Notes                                                                                                                                                                          |
| --------------------------------------- | ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Find / jump to node by name**         | Standard in screen-reader-friendly lists; essential above about 20 nodes.    | Today the only routes are arrows, Page Up/Down and edge traversal.                                                                                                             |
| **Back to previous node**               | QUARTZ (Backspace returns to the previous node).                             | Following an edge loses your place; a history stack would fix this.                                                                                                            |
| **Whole-graph overview**                | QUARTZ's structural description key and cluster chord; Olli's summaries.     | No spoken summary such as node and connection counts, number of separate groups, or hubs. The idea: describe the graph's shape, e.g. "mostly a chain, two groups joined at X". |
| **Changes since last visit**            | Our own brainstorm; needed for collaboration and for recovering after undo.  | For example: "3 nodes added, Budget gained 2 connections".                                                                                                                     |
| **Path between two nodes**              | Common graph task; QUARTZ tasks include tracing relationships.               | Shortest route spoken, plus a warmer/colder cue while navigating.                                                                                                              |
| **Topology sonification**               | QUARTZ (centrality → pitch and volume, community → pan).                     | Our designs use position and degree only, with no centrality or cluster encoding.                                                                                              |
| **Sound for edge meaning**              | QUARTZ's semantic comprehension gap ("causes" vs "contradicts").             | Edge labels are spoken but have no sound. The idea: user-defined edge types with distinct timbres.                                                                             |
| **Conversational questions**            | VoxLens; QUARTZ participants asked for a chat box.                           | The project deliberately avoids an LLM and backend. Any chat would have to be optional.                                                                                        |
| **Describe what a sighted reader sees** | Follows from the layout gap.                                                 | What draws the eye first, likely reading order, and nodes that look grouped because they are close but are not connected.                                                      |
| **Place nodes by intent**               | Follows from the layout gap.                                                 | "Right of Budget, near Staff", or constraints such as "A above B", instead of pixel nudges.                                                                                    |
| **Braille and haptics**                 | MAIDR and Chen et al. (braille); Zhao et al. (touch).                        | No braille status line or gamepad vibration. Touch exploration selects nodes with the existing navigation audio when enabled.                                                   |
| **Tactile export**                      | Embossers and swell paper are common in BLV education.                       | Export a simplified SVG with braille labels.                                                                                                                                   |
| **Edit as text, synced both ways**      | Text-to-diagram tools (Mermaid, PlantUML) are popular with blind developers. | Text and canvas would stay in sync, preserving positions.                                                                                                                      |
| **Other import formats**                | QUARTZ roadmap (NVivo, ATLAS.ti, MAXQDA exports).                            | JSON only today; GraphML, CSV edge lists and Mermaid are common.                                                                                                               |
| **Collaboration**                       | None of the reviewed systems; gap identified in our brainstorm.              | Real-time co-editing between blind and sighted users, with presence cues ("Alex is 2 hops away").                                                                              |
| **Comprehension check**                 | Research need: there is no in-tool measure of a user's mental model.         | Optional quiz mode ("What connects A and B?").                                                                                                                                 |
| **User evaluation**                     | QUARTZ ran a RITE study with 8 BLV participants.                             | Our audio mappings and feedback wording are untested with BLV users. This is the largest gap for any research claim.                                                           |

## 4. Design reasoning

These principles drove the decisions above and should guide future features.

1. **Fill what the visual channel gives sighted users for free.** Overlaps, crossings, isolated groups and direction are visible at a glance, so each was given a short audio or speech equivalent.
2. **Say only what changed.** Verbose feedback irritates users, so keeping speech short is a project requirement: a move with no layout change says just `Moved up.` and an edit that splits nothing gets no warning. Details live behind on-demand keys (Space, O, A).
3. **Detail is on demand, and capped.** The layout check names one node to start with, not every problem. The O list stops at 8 connections.
4. **Sound carries structure; speech carries names.** Direction is in the order of notes, layout quality in the cue shape, and position in pitch and pan. Speech adds only `to` / `from`.
5. **One spatial frame.** Both nodes in a sweep play from their real canvas positions, using positional pitch and stereo pan, so a pair sounds like a move between two real places. We rejected mixing an absolute and a relative frame as confusing.
6. **Sequences, not chords.** In review, simultaneous notes were hard to tell apart, so undirected connections are a fast back-and-forth instead of a chord.
7. **No LLM or backend in the core.** The tool stays predictable, works offline and protects privacy. LLM features are listed as missing, and any added later should be optional.

## Change log

| Date       | Change                                                                                                                                              | Reference           |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| 2026-11-02 | Layout feedback while moving, layout check (A), split warnings, look around (O)                                                                     | Issues #3–#5, PR #6 |
| 2026-11-02 | Directional sweep: note order shows direction, canvas-position tones, fast undirected pattern                                                       | Issue #7, PR #8     |
| 2026-11-03 | Simplified direct controls, first-focus instructions, nearest-node pointer selection, default browser TTS and three incoming/outgoing count designs | Local integration   |
| 2026-11-03 | Continuous touch selection, pinch zoom and panning, Ctrl/Command + arrows and modifier dragging to reposition nodes                                 | User request        |

Node recordings: Hold the record button or R and release to save. This captures up to 30 seconds of microphone audio for the starting node. P or Play recording previews it; selecting the node plays it after the navigation cue, so the position is heard first. Escape cancels a take. D or Remove recording deletes the clip. Clips support replacement, removal, undo, autosave and JSON import/export (2 MB graph limit). Microphone tracks are released after stopping or cancelling, including cancellation during permission prompts. App sound and speech are suppressed during recording.
