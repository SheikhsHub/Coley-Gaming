import { useEffect } from 'react';
import { QUICK_RULES } from '../games/quickRules';

const SEEN = 'allhere.seenRules';
export function seenRules(): string[] {
  try { return JSON.parse(localStorage.getItem(SEEN) ?? '[]') as string[]; } catch { return []; }
}
export function markRulesSeen(id: string) {
  try { localStorage.setItem(SEEN, JSON.stringify([...new Set([...seenRules(), id])])); } catch { /* storage unavailable */ }
}

/** Quick rules and tips for a game, opened from the "?" button during play, and once on a game's first open. */
export function RulesSheet({ gameId, title, onClose, intro = false }: { gameId: string; title: string; onClose: () => void; intro?: boolean }) {
  const sections = QUICK_RULES[gameId] ?? [];
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <section className="sheet" role="dialog" aria-modal="true" aria-label={`${title} rules`} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h2>{intro ? `How to play ${title}` : `${title}: rules & tips`}</h2>
          {!intro && (
            <button className="ghost" onClick={onClose} autoFocus>
              Close
            </button>
          )}
        </div>
        {sections.map((s) => (
          <div key={s.title} className="sheet-section">
            <h3>{s.title}</h3>
            <ul>
              {s.items.map((it) => (
                <li key={it}>{it}</li>
              ))}
            </ul>
          </div>
        ))}
        {intro && (
          <button className="primary sheet-gotit" onClick={onClose} autoFocus>
            Got it — let’s play
          </button>
        )}
      </section>
    </div>
  );
}
