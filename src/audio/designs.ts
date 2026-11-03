export type VariantId = "pitch" | "rhythm" | "separator";
export const designs: { id: VariantId; name: string; guide: string }[] = [
  {
    id: "pitch",
    name: "Two tones",
    guide:
      "Incoming first, low tone. Outgoing second, high tone. Each connection raises its tone one semitone, up to 12. The lowest tone means zero.",
  },
  {
    id: "rhythm",
    name: "Counted sounds",
    guide:
      "One low sound per incoming edge, a pause, then one high sound per outgoing edge. Zero edges means no sounds in that group.",
  },
  {
    id: "separator",
    name: "Counted sounds + separator",
    guide:
      "One beep per incoming edge, one unpitched noise marker, then one beep per outgoing edge. Both counts use the same sound. Zero edges means silence in that group.",
  },
];
export interface CueEvent {
  kind:
    | "navigate"
    | "boundary"
    | "edit"
    | "orient"
    | "split"
    | "better"
    | "worse"
    | "overlap";
  panStep?: number;
  incoming: number;
  outgoing: number;
}
export interface Tone {
  frequency: number;
  start: number;
  duration: number;
  wave: OscillatorType;
  gain: number;
  endFrequency?: number;
  /** Time to reach peak loudness; defaults to a short percussive attack. */
  attack?: number;
  /** Unpitched noise texture for separators; frequency and wave are ignored. */
  noise?: boolean;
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
      typeof s.volume === "number" && Number.isFinite(s.volume) && s.volume > 0
        ? Math.max(1, Math.min(100, s.volume))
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
  duration = 0.14,
  wave: OscillatorType = "sine",
  gain = 0.65,
): Tone => ({
  frequency,
  start,
  duration,
  wave,
  gain,
});
function pulseGroup(count: number, frequency: number): Tone[] {
  return Array.from({ length: count }, (_, i) =>
    tone(frequency, i * 0.12, 0.06),
  );
}
/** Canvas position to pitch and pan steps: higher nodes are higher steps. */
export function positionSteps(x: number, y: number) {
  return {
    pitchStep: Math.round(10 - y / 80),
    panStep: Math.round((x - 380) / 140),
  };
}
const PENTATONIC = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
function stepFrequency(step: number) {
  return (
    261.63 * 2 ** (PENTATONIC[Math.max(0, Math.min(10, Math.round(step)))] / 12)
  );
}
// Stop short of hard left/right, which is fatiguing on headphones.
function stepPan(step: number) {
  return Math.max(-4, Math.min(4, Math.round(step))) * 0.2;
}
export function cueFor(variant: VariantId, event: CueEvent): Tone[] {
  if (event.kind === "boundary")
    return [
      {
        ...tone(180, 0, 0.16, "triangle", 0.55),
        wave: "triangle",
        endFrequency: 120,
      },
    ];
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
  if (variant === "pitch")
    return [
      {
        ...tone(220 * 2 ** (Math.min(12, event.incoming) / 12)),
        pan: stepPan(event.panStep ?? 0),
      },
      {
        ...tone(660 * 2 ** (Math.min(12, event.outgoing) / 12), 0.22),
        pan: stepPan(event.panStep ?? 0),
      },
    ];
  if (variant === "separator") {
    const incoming = pulseGroup(event.incoming, 440);
    const markerStart =
      (incoming.length
        ? incoming.at(-1)!.start + incoming.at(-1)!.duration
        : 0) + 0.12;
    const separator = [
      { ...tone(0, markerStart, 0.1, "sine", 0.4), noise: true },
    ];
    const outgoingStart = markerStart + 0.22;
    return incoming.concat(
      separator,
      pulseGroup(event.outgoing, 440).map((t) => ({
        ...t,
        start: t.start + outgoingStart,
      })),
    );
  }
  const incoming = pulseGroup(event.incoming, 220);
  const outgoingStart =
    (incoming.length ? incoming.at(-1)!.start + incoming.at(-1)!.duration : 0) +
    0.3;
  return incoming.concat(
    pulseGroup(event.outgoing, 660).map((t) => ({
      ...t,
      start: t.start + outgoingStart,
    })),
  );
}

/** Sweep, one connection at a time in clock order. Each plays the selected
 * node (hollow tone) and the connected node (plain tone), each at its own
 * canvas position using positional pitch and stereo pan. Order shows direction:
 * outgoing this→other, incoming other→this, both ways this→other→this,
 * undirected a fast this→other→this→other. */
export function sweepTones(
  origin: { x: number; y: number },
  items: { x: number; y: number; relation: "out" | "in" | "both" | "none" }[],
): Tone[] {
  const GAP = 0.4;
  const placed = (
    node: { x: number; y: number },
    wave: OscillatorType,
    at: number,
    duration: number,
  ): Tone => {
    const { pitchStep, panStep } = positionSteps(node.x, node.y);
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
