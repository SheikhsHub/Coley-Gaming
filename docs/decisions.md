# Owner decisions

Decisions that change or fill in the build brief (`docs/build-brief.md`).

## 2026-12-10

1. **Spades timeout.** When a player's time runs out, the computer plays that
   player's lowest legal card (bidding: the lowest allowed bid). "Lose the
   turn" cannot work in Spades because a trick cannot continue without a card.
   Every other game keeps the brief's rule: the turn is lost, no move is made.
2. **Spades on one screen.** Each player uses their own phone as their hand;
   the big screen shows the table only. One shared screen never shows hands.
3. **Go turn timer.** 30 seconds per move instead of 15. Every other game: 15.
4. **Online play.** A free Supabase project, created by the owner. The owner
   gives Claude the project URL and the public (anon/publishable) key only —
   never the secret/service-role key. Steps: `docs/supabase-setup.md`.
5. **Turn timer switch.** The room host can switch the timer off (brief §3
   assumption, confirmed).
