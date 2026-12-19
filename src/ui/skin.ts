import data from './skins.json';

/**
 * Skins: swappable palettes. Edit src/ui/skins.json, then run `npm run skin:build` (regenerates
 * src/ui/skin.css and the brand icons). Change "default" to switch the app for everyone.
 * To try one on a device without a deploy, open the app with ?skin=summer, ?skin=tropical or
 * ?skin=beaches (remembered on that device); ?skin=default forgets it.
 * Player token colours and game pieces are not part of a skin.
 */
export type SkinId = keyof typeof data.skins;
export const SKINS = data.skins;
export const DEFAULT_SKIN = data.default as SkinId;
const KEY = 'allhere-skin';

function isSkin(id: unknown): id is SkinId {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(SKINS, id);
}

export function getSkinId(): SkinId {
  try {
    const asked = new URLSearchParams(globalThis.location?.search ?? '').get('skin');
    if (asked === 'default') localStorage.removeItem(KEY);
    else if (isSkin(asked)) localStorage.setItem(KEY, asked);
    const saved = localStorage.getItem(KEY);
    if (isSkin(saved)) return saved;
  } catch {
    /* storage unavailable: use the default */
  }
  return DEFAULT_SKIN;
}

export const ACTIVE_SKIN = getSkinId();
export interface Skin {
  name: string;
  theme: string;
  vars: Record<string, string>;
  logo: { light: LogoTone; dark: LogoTone; dot: string };
  confetti: string[];
}
interface LogoTone {
  tile: string;
  table: string;
  rim: string;
  seats: string[];
}
export const skin: Skin = SKINS[ACTIVE_SKIN];

/** Sets data-skin and the browser theme colour. Call before the first render. */
export function applySkin(): void {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.skin = ACTIVE_SKIN;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', skin.theme);
}
