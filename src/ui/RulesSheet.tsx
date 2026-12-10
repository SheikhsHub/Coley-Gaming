import { useEffect } from 'react';
import { QUICK_RULES } from '../games/quickRules';

/** Quick rules and tips for a game, opened from the "?" button during play. */
export function RulesSheet({ gameId, title, onClose }: { gameId: string; title: string; onClose: () => void }) {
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
          <h2>{title}: rules &amp; tips</h2>
          <button className="ghost" onClick={onClose} autoFocus>
            Close
          </button>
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
      </section>
    </div>
  );
}
