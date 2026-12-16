/** Sharing a result: the phone's share sheet, or the text copied when there is none. */
export const SITE_URL = 'https://coley-gaming.vercel.app';

let sharedGame: string | undefined;
/** The game on screen now, so a score screen can name it when it shares. */
export function setShareGame(name: string | undefined): void {
  sharedGame = name;
}
export const shareGame = () => sharedGame;

export type ShareResult = 'shared' | 'copied' | 'failed';

/** `text` should already hold the score; the site link is added here. */
export async function shareResult(text: string): Promise<ShareResult> {
  const full = `${text}\n${SITE_URL}`;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      await navigator.share({ text, url: SITE_URL });
      return 'shared';
    }
  } catch (e) {
    // The person closed the share sheet: nothing more to do.
    if ((e as { name?: string })?.name === 'AbortError') return 'failed';
  }
  try {
    await navigator.clipboard.writeText(full);
    return 'copied';
  } catch {
    return 'failed';
  }
}

/** The default text for a finished game when the game gives none. */
export function defaultShareText(title: string): string {
  return sharedGame ? `${title} ${sharedGame} on All Here.` : `${title} All Here.`;
}
