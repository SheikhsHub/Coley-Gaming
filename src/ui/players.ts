/**
 * Player identity: icon + colour. To add an icon, append to PLAYER_ICONS and
 * add its SVG drawing in Icon.tsx.
 */

export const PLAYER_ICONS = [
  { id: 'crown', label: 'Crown' },
  { id: 'blow-dryer', label: 'Blow dryer' },
  { id: 'book', label: 'Book' },
  { id: 'basketball', label: 'Basketball' },
  { id: 'x', label: 'X' },
  { id: 'o', label: 'O' },
] as const;

export type IconId = (typeof PLAYER_ICONS)[number]['id'];

export const PLAYER_COLOURS = [
  { id: 'pink', label: 'Pink', hex: '#e8478b' },
  { id: 'gold', label: 'Gold', hex: '#e0a800' },
  { id: 'slate', label: 'Slate', hex: '#4b5563' },
  { id: 'teal', label: 'Teal', hex: '#0f9d8a' },
  { id: 'blue', label: 'Blue', hex: '#2f6fde' },
  { id: 'purple', label: 'Purple', hex: '#8b4fd8' },
  { id: 'orange', label: 'Orange', hex: '#ee6a1f' },
  { id: 'green', label: 'Green', hex: '#3a9d23' },
] as const;

export type ColourId = (typeof PLAYER_COLOURS)[number]['id'];

export function colourHex(id: ColourId): string {
  return PLAYER_COLOURS.find((c) => c.id === id)!.hex;
}

export interface PlayerProfile {
  name: string;
  icon: IconId;
  colour: ColourId;
}

/** Defaults for seat i so that no two seats start with the same icon or colour. */
export function defaultProfile(seat: number): PlayerProfile {
  const icon = PLAYER_ICONS[seat % PLAYER_ICONS.length]!.id;
  const colour = PLAYER_COLOURS[seat % PLAYER_COLOURS.length]!.id;
  return { name: `Player ${seat + 1}`, icon, colour };
}

/** True when two seats share a colour (icons may repeat; colours must not, so pieces stay distinguishable). */
export function hasColourClash(profiles: readonly PlayerProfile[]): boolean {
  return new Set(profiles.map((p) => p.colour)).size !== profiles.length;
}
