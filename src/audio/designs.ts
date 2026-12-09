import type { Direction } from "../model";
export type VariantId = "pitch" | "rhythm" | "timbre" | "movement" | "quiet";
export const designs: { id: VariantId; name: string; guide: string }[] = [
  {
    id: "pitch",
    name: "Pitch position",
    guide:
      "Higher nodes sound higher; nodes further left or right sound from that side. Pitch follows vertical position and stereo pan follows horizontal position on the graph, not hierarchy. The highest node plays the highest tone and the lowest the lowest; the leftmost and rightmost nodes sound fully left and right. Moving a node past the current edges rescales every node.",
  },
  {
    id: "rhythm",
    name: "Connection rhythm",
    guide:
      "One pulse per connection, up to four. Five or more connections use three short pulses and one long pulse. An isolated node has one long low tone.",
  },
  {
    id: "timbre",
    name: "Node voices",
    guide:
      "Nodes receive one of four stable textures: round, hollow, bell, or soft reed. The texture stays with the node when it moves. Textures repeat.",
  },
  {
    id: "movement",
    name: "Movement motifs",
    guide:
      "Up: rising pair. Down: falling pair. Left: two lower notes. Right: two higher notes. Space repeats the selected node’s position.",
  },
  {
    id: "quiet",
    name: "Quiet landmarks",
    guide:
      "Navigation sounds only at isolated nodes or junctions with at least three connections. Space gives position on demand. Edits and boundaries still have sounds.",
  },
];
export interface CueEvent {
  kind:
    | "navigate"
    | "empty"
    | "boundary"
    | "edit"
    | "orient"
    | "split"
    | "better"
    | "worse"
    | "overlap";
  pitchStep: number;
  /** Horizontal position step, -4 (far left) to 4 (far right). */
  panStep: number;
  connections: number;
  voice: number;
  direction?: Direction;
}
export interface Tone {
  frequency: number;
  start: number;
  duration: number;
  wave: OscillatorType;
  gain: number;
  endFrequency?: number;
  /** Stereo position, -1 (left) to 1 (right). Omitted cues play centred. */
  pan?: number;
}
export interface AudioSettings {
  variant: VariantId;
  volume: number;
  delay: number;
  // Off by default: screen readers already speak the live status region,
  // so browser speech on top of them reads everything twice.
  browserSpeech: boolean;
}
export const defaultSettings: AudioSettings = {
  variant: "pitch",
  volume: 70,
  delay: 150,
  browserSpeech: false,
};
export function readSettings(value: unknown): AudioSettings {
  const s = (
    value && typeof value === "object" ? value : {}
  ) as Partial<AudioSettings>;
  return {
    variant: designs.some((d) => d.id === s.variant) ? s.variant! : "pitch",
    volume:
      typeof s.volume === "number" && Number.isFinite(s.volume)
        ? Math.max(0, Math.min(100, s.volume))
        : 70,
    delay:
      typeof s.delay === "number" && Number.isFinite(s.delay)
        ? Math.max(0, Math.min(1000, s.delay))
        : 150,
    browserSpeech: s.browserSpeech === true,
  };
}
const tone = (
  frequency: number,
  start = 0,
  duration = 0.12,
  wave: OscillatorType = "sine",
  gain = 0.65,
): Tone => ({ frequency, start, duration, wave, gain });
export interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}
/** Extent of the nodes, so cues can span the whole pitch and pan range. */
export function graphBounds(points: { x: number; y: number }[]): Bounds {
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y);
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  };
}
/** A fixed extent around the canvas's usual working area, centered near
 * where examples and new nodes are placed. Unlike graphBounds(), this does
 * not change as nodes move, so a position sounds the same place every time
 * instead of shifting as the graph's own bounding box changes around it. */
export const ABSOLUTE_BOUNDS: Bounds = {
  minX: -200,
  maxX: 1700,
  minY: -140,
  maxY: 1100,
};
/** Canvas position to pitch and pan steps, normalized to the graph's extent:
 * the top node is step 10, the bottom 0; far left is -4, far right 4. A flat
 * axis (one node, or all in a row or column) sits in the middle. */
export function positionSteps(x: number, y: number, bounds: Bounds) {
  const fraction = (v: number, min: number, max: number) =>
    max > min ? (v - min) / (max - min) : 0.5;
  return {
    pitchStep: Math.round(10 * (1 - fraction(y, bounds.minY, bounds.maxY))),
    panStep: Math.round(8 * fraction(x, bounds.minX, bounds.maxX) - 4),
  };
}
const PENTATONIC = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
function stepFrequency(step: number) {
  return (
    261.63 * 2 ** (PENTATONIC[Math.max(0, Math.min(10, Math.round(step)))] / 12)
  );
}
// The outermost nodes pan fully left and right.
function stepPan(step: number) {
  return Math.max(-4, Math.min(4, Math.round(step))) * 0.25;
}
export function cueFor(variant: VariantId, event: CueEvent): Tone[] {
  const frequency = stepFrequency(event.pitchStep);
  const pan = stepPan(event.panStep);
  // Position tones carry both axes: pitch for vertical, pan for horizontal.
  const at = (...args: Parameters<typeof tone>): Tone => ({
    ...tone(...args),
    pan,
  });
  if (event.kind === "boundary")
    return [{ ...tone(180, 0, 0.16, "triangle", 0.55), endFrequency: 120 }];
  if (event.kind === "edit")
    return [tone(523.25, 0, 0.09), tone(659.25, 0.11, 0.14)];
  // Layout and connectivity cues are shared by all designs.
  if (event.kind === "better")
    return [tone(659.25, 0, 0.07), tone(987.77, 0.08, 0.1)];
  if (event.kind === "worse")
    return [
      tone(493.88, 0, 0.07, "triangle"),
      tone(329.63, 0.08, 0.1, "triangle"),
    ];
  if (event.kind === "overlap")
    // Two close frequencies beat audibly, like a rough buzz.
    return [
      tone(220, 0, 0.22, "triangle", 0.4),
      tone(233, 0, 0.22, "triangle", 0.4),
    ];
  if (event.kind === "split")
    return [
      tone(523.25, 0, 0.1),
      tone(415.3, 0.12, 0.1),
      tone(311.13, 0.24, 0.18, "triangle"),
    ];
  // An empty grid cell is two quiet ticks at the cell's position in every
  // design, since grid mode is about where the cursor is.
  if (event.kind === "empty")
    return [
      at(frequency, 0, 0.04, "triangle", 0.3),
      at(frequency, 0.08, 0.04, "triangle", 0.3),
    ];
  if (variant === "pitch") return [at(frequency)];
  if (variant === "rhythm") {
    if (!event.connections) return [tone(220, 0, 0.22)];
    if (event.connections > 4)
      return [0, 0.09, 0.18]
        .map((t) => tone(440, t, 0.05))
        .concat(tone(440, 0.32, 0.16));
    return Array.from({ length: event.connections }, (_, i) =>
      tone(440, i * 0.12, 0.06),
    );
  }
  if (variant === "timbre") {
    switch (event.voice) {
      case 0:
        return [tone(392, 0, 0.17)];
      case 1:
        return [tone(392, 0, 0.17, "triangle", 0.7)];
      case 2:
        return [
          tone(392, 0, 0.2, "sine", 0.5),
          tone(784, 0, 0.1, "sine", 0.18),
        ];
      default:
        return [
          tone(392, 0, 0.17, "sine", 0.48),
          tone(1176, 0, 0.17, "sine", 0.13),
        ];
    }
  }
  if (variant === "movement") {
    if (event.kind === "orient" || !event.direction)
      return [at(frequency, 0, 0.08), at(frequency, 0.13, 0.1)];
    switch (event.direction) {
      case "up":
        return [tone(392, 0, 0.08), tone(523.25, 0.12, 0.1)];
      case "down":
        return [tone(523.25, 0, 0.08), tone(392, 0.12, 0.1)];
      case "left":
        return [tone(329.63, 0, 0.07), tone(329.63, 0.12, 0.07)];
      case "right":
        return [tone(523.25, 0, 0.07), tone(523.25, 0.12, 0.07)];
    }
  }
  if (event.kind === "orient") return [at(frequency, 0, 0.2)];
  if (!event.connections) return [tone(220, 0, 0.18)];
  if (event.connections >= 3)
    return [tone(329.63, 0, 0.12), tone(493.88, 0.15, 0.18, "sine", 0.45)];
  return [];
}

/** Sweep, one connection at a time in clock order. Each plays the selected
 * node (hollow tone) and the connected node (plain tone), each at its own
 * canvas position, as in "Pitch position". Order shows direction:
 * outgoing this→other, incoming other→this, both ways this→other→this,
 * undirected a fast this→other→this→other. */
export function sweepTones(
  origin: { x: number; y: number },
  items: { x: number; y: number; relation: "out" | "in" | "both" | "none" }[],
  bounds: Bounds,
): Tone[] {
  const GAP = 0.4;
  const placed = (
    node: { x: number; y: number },
    wave: OscillatorType,
    at: number,
    duration: number,
  ): Tone => {
    const { pitchStep, panStep } = positionSteps(node.x, node.y, bounds);
    return {
      ...tone(stepFrequency(pitchStep), at, duration, wave, 0.55),
      pan: stepPan(panStep),
    };
  };
  const tones: Tone[] = [];
  let start = 0;
  for (const item of items.slice(0, 8)) {
    const here = (at: number, d: number) => placed(origin, "triangle", at, d);
    const there = (at: number, d: number) => placed(item, "sine", at, d);
    const fast = item.relation === "none";
    const order = {
      out: [here, there],
      in: [there, here],
      both: [here, there, here],
      none: [here, there, here, there],
    }[item.relation];
    const step = fast ? 0.09 : 0.17;
    order.forEach((t, i) =>
      tones.push(t(start + i * step, fast ? 0.07 : 0.12)),
    );
    start += order.length * step + GAP;
  }
  return tones;
}
