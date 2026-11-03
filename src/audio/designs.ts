export type VariantId = "pitch" | "rhythm";
export const designs: { id: VariantId; name: string; guide: string }[] = [
  {
    id: "pitch",
    name: "Two tones",
    guide:
      "Incoming first, low tone. Outgoing second, high tone. Each connection raises its tone one semitone, up to 12. The lowest tone means zero.",
  },
  {
    id: "rhythm",
    name: "Pulse groups",
    guide:
      "Incoming first, low pulses. Outgoing second, high pulses. One pulse per connection up to four; five or more is three short pulses and one long. Zero is one soft, sustained tone.",
  },
];
export interface CueEvent {
  kind: "navigate" | "boundary" | "edit" | "orient";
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
}
export interface AudioSettings {
  variant: VariantId;
  volume: number;
  delay: number;
  cues: boolean;
  voice: boolean;
}
export const defaultSettings: AudioSettings = {
  variant: "pitch",
  volume: 25,
  delay: 150,
  cues: true,
  voice: true,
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
        : 25,
    delay:
      typeof s.delay === "number" && Number.isFinite(s.delay)
        ? Math.max(0, Math.min(1000, s.delay))
        : 150,
    cues: typeof s.cues === "boolean" ? s.cues : true,
    voice: typeof s.voice === "boolean" ? s.voice : true,
  };
}
const tone = (
  frequency: number,
  start = 0,
  duration = 0.14,
  gain = 0.65,
): Tone => ({
  frequency,
  start,
  duration,
  wave: "sine",
  gain,
});
function pulseGroup(count: number, frequency: number): Tone[] {
  if (!count) return [tone(frequency, 0, 0.22, 0.3)];
  if (count > 4)
    return [0, 0.09, 0.18]
      .map((start) => tone(frequency, start, 0.05))
      .concat(tone(frequency, 0.32, 0.16));
  return Array.from({ length: count }, (_, i) =>
    tone(frequency, i * 0.12, 0.06),
  );
}
export function cueFor(variant: VariantId, event: CueEvent): Tone[] {
  if (event.kind === "boundary")
    return [
      { ...tone(180, 0, 0.16, 0.55), wave: "triangle", endFrequency: 120 },
    ];
  if (event.kind === "edit")
    return [tone(523.25, 0, 0.09), tone(659.25, 0.11, 0.14)];
  if (variant === "pitch")
    return [
      tone(220 * 2 ** (Math.min(12, event.incoming) / 12)),
      tone(660 * 2 ** (Math.min(12, event.outgoing) / 12), 0.22),
    ];
  const incoming = pulseGroup(event.incoming, 220);
  const outgoingStart =
    Math.max(...incoming.map((t) => t.start + t.duration)) + 0.2;
  return incoming.concat(
    pulseGroup(event.outgoing, 660).map((t) => ({
      ...t,
      start: t.start + outgoingStart,
    })),
  );
}
