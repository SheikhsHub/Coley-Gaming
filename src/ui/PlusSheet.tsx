import { useEffect, useState } from 'react';
import { Portal } from './Portal';
import { haptic } from './feedback';
import { track } from './analytics';

export type PlanId = 'annual' | 'monthly';

/**
 * All Here+ host-pays subscription sheet.
 * Web beta measures conversion intent before StoreKit 2 / RevenueCat binds on iOS.
 */
export function PlusSheet({ onClose }: { onClose: () => void }) {
  const [plan, setPlan] = useState<PlanId>('annual');
  const [claimed, setClaimed] = useState(false);

  useEffect(() => {
    track('screen_view', { screen: 'plus_sheet' });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const handleStart = () => {
    haptic('success');
    track('game_start', { game: `all_here_plus_${plan}` });
    setClaimed(true);
  };

  return (
    <Portal>
      <div className="sheet-backdrop" onClick={onClose}>
        <section
          className="sheet plus-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="All Here Plus"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="sheet-head">
            <div>
              <span className="plus-badge">All Here+</span>
              <h2>Host the whole table.</h2>
            </div>
            <button type="button" className="ghost" onClick={onClose}>
              Close
            </button>
          </div>

          <p className="note">
            Guests always join your rooms free—no login, no download required. One All Here+ host unlocks everything for the entire group.
          </p>

          <ul className="plus-perks">
            <li><strong>Full puzzle archives</strong> — all 90+ Double Take boards &amp; 31 themed Crosswise grids.</li>
            <li><strong>Unlimited Tables</strong> — persistent daily leaderboards for family, friends, and crew.</li>
            <li><strong>Unlimited Streak Freezes</strong> — never lose your daily streak on a busy week.</li>
            <li><strong>New Murder Mystery cases &amp; Sketch It packs</strong> — fresh monthly drops included.</li>
          </ul>

          <div className="plus-plans" role="radiogroup" aria-label="Choose a plan">
            <button
              type="button"
              role="radio"
              aria-checked={plan === 'annual'}
              className={`plus-plan ${plan === 'annual' ? 'on' : ''}`}
              onClick={() => {
                haptic('tap');
                setPlan('annual');
              }}
            >
              <span className="plus-save">Save 33%</span>
              <strong>Annual</strong>
              <span className="plus-price">$39.99 / yr</span>
              <span className="plus-sub">$3.33 / mo · 7-day free trial</span>
            </button>

            <button
              type="button"
              role="radio"
              aria-checked={plan === 'monthly'}
              className={`plus-plan ${plan === 'monthly' ? 'on' : ''}`}
              onClick={() => {
                haptic('tap');
                setPlan('monthly');
              }}
            >
              <strong>Monthly</strong>
              <span className="plus-price">$4.99 / mo</span>
              <span className="plus-sub">Cancel anytime · 7-day free trial</span>
            </button>
          </div>

          {claimed ? (
            <div className="plus-beta-note" role="status">
              <strong>You’re on the early-access list!</strong>
              <p>Everything is unlocked free during our web beta. Billing activates via Apple StoreKit when we launch on the iOS App Store in February.</p>
            </div>
          ) : (
            <button type="button" className="primary plus-cta" onClick={handleStart}>
              Start 7-day free trial ({plan === 'annual' ? '$39.99/yr' : '$4.99/mo'})
            </button>
          )}
        </section>
      </div>
    </Portal>
  );
}
