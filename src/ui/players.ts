export const PLAYER_ICONS = [
  { id: 'lion', label: 'Lion · Silver' },
  { id: 'blow-dryer', label: 'Blow dryer' },
  { id: 'basketball', label: 'Basketball' },
  { id: 'graduation-cap', label: 'Graduation cap' },
  { id: 'crown', label: 'Crown' },
  { id: 'keyboard', label: 'Keyboard' },
  { id: 'lightning', label: 'Lightning bolt' },
  { id: 'moon', label: 'Crescent moon' },
  { id: 'heart', label: 'Heart' },
  { id: 'flame', label: 'Flame' },
  { id: 'diamond', label: 'Diamond' },
  { id: 'controller', label: 'Game controller' },
  { id: 'phone', label: 'Phone' },
  { id: 'lion-pink', label: 'Lion · Pink' },
  { id: 'lion-yellow', label: 'Lion · Yellow' },
  { id: 'lion-red', label: 'Lion · Red' },
] as const;

export type TokenId = (typeof PLAYER_ICONS)[number]['id'];
type LegacyIconId = 'book' | 'x' | 'o';
export type IconId = TokenId | LegacyIconId;

export function isToken(id: unknown): id is TokenId {
  return PLAYER_ICONS.some((icon) => icon.id === id);
}

export function isPlayerIcon(id: unknown): id is IconId {
  return isToken(id) || id === 'book' || id === 'x' || id === 'o';
}

export const PLAYER_COLOURS = [
  { id: 'pink', label: 'Pink', hex: '#e8478b' },
  { id: 'gold', label: 'Gold', hex: '#e0a800' },
  { id: 'slate', label: 'Slate', hex: '#4b5563' },
  { id: 'teal', label: 'Teal', hex: '#0f9d8a' },
  { id: 'blue', label: 'Blue', hex: '#2f6fde' },
  { id: 'purple', label: 'Purple', hex: '#8b4fd8' },
  { id: 'orange', label: 'Orange', hex: '#ee6a1f' },
  { id: 'green', label: 'Green', hex: '#3a9d23' },
  { id: 'red', label: 'Red', hex: '#d7283d' },
  { id: 'black', label: 'Black', hex: '#161616' },
  { id: 'white', label: 'White', hex: '#f5f3ec' },
  { id: 'lilac', label: 'Lilac', hex: '#c5a1ed' },
  { id: 'navy', label: 'Navy', hex: '#132447' },
  { id: 'sky', label: 'Sky blue', hex: '#81cefa' },
  { id: 'brown', label: 'Brown', hex: '#855334' },
  { id: 'lime', label: 'Lime', hex: '#a6db4e' },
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
