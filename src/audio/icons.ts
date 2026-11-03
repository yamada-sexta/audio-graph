import type { Tone } from "./designs";

export type AudioIconId = "bell" | "wood" | "pluck" | "reed" | "chime" | "drum";
interface AudioIcon {
  id: AudioIconId;
  name: string;
  description: string;
  tones: Tone[];
}
const note = (
  frequency: number,
  duration: number,
  gain: number,
  wave: OscillatorType = "sine",
  start = 0,
  attack = 0.008,
): Tone => ({ frequency, duration, gain, wave, start, attack });

export const audioIcons: AudioIcon[] = [
  {
    id: "bell",
    name: "Soft bell",
    description: "A quiet, high bell with a long, shimmering decay.",
    tones: [
      note(659.25, 0.6, 0.28),
      note(1845.9, 0.35, 0.1),
      note(3559.95, 0.16, 0.04),
    ],
  },
  {
    id: "wood",
    name: "Wood block",
    description: "A low, short wooden knock with a dry, noisy attack.",
    tones: [
      note(220, 0.09, 0.3),
      note(650, 0.045, 0.12),
      { ...note(0, 0.035, 0.12), noise: true },
    ],
  },
  {
    id: "pluck",
    name: "Plucked string",
    description:
      "A medium-low string pluck, louder than the bell, with a quick attack.",
    tones: [note(196, 0.3, 0.4, "triangle", 0, 0.004), note(392, 0.12, 0.08)],
  },
  {
    id: "reed",
    name: "Warm reed",
    description: "A warm, middle-pitched reed with a slow, sustained swell.",
    tones: [
      note(293.66, 0.5, 0.35, "triangle", 0, 0.07),
      note(880.98, 0.4, 0.08, "sine", 0, 0.07),
    ],
  },
  {
    id: "chime",
    name: "Rising chime",
    description: "Three bright, high notes rising in a short melody.",
    tones: [
      note(523.25, 0.16, 0.28),
      note(783.99, 0.16, 0.28, "sine", 0.14),
      note(1046.5, 0.24, 0.28, "sine", 0.28),
    ],
  },
  {
    id: "drum",
    name: "Soft drum",
    description:
      "A deep drum thump with falling pitch and a short noise texture.",
    tones: [
      { ...note(140, 0.22, 0.4, "sine", 0, 0.004), endFrequency: 48 },
      { ...note(0, 0.1, 0.12), noise: true },
    ],
  },
];
export function isAudioIconId(value: unknown): value is AudioIconId {
  return audioIcons.some((icon) => icon.id === value);
}
export function audioIcon(id: AudioIconId | undefined): AudioIcon | undefined {
  return audioIcons.find((icon) => icon.id === id);
}
/** Keep the identity icon separate in time from the connection count cue. */
export function prependAudioIcon(
  id: AudioIconId | undefined,
  following: Tone[],
): Tone[] {
  const icon = audioIcon(id);
  if (!icon) return following;
  const offset =
    Math.max(...icon.tones.map((tone) => tone.start + tone.duration)) + 0.14;
  return [
    ...icon.tones,
    ...following.map((tone) => ({ ...tone, start: tone.start + offset })),
  ];
}
