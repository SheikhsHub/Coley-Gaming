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

## 2026-12-11

6. **Name.** The app is called Porchlight (owner: "your call"; trademark not checked).
   Superseded by 15.
7. **Games removed:** Fact or Fib, Time Capsule, Timeline Wars, Auction House,
   Era Feud, Bluff Master, Bid & Prove, Pixel Rewind (deleted outright).
8. **Hangman → Balloon Pop.** Same game; balloons replace the hanging figure.
9. **Folders.** Dice & Domino share one light grey folder; Brain Training is a
   yellow folder (Hidden Link, Riddle Me This, Think Twice, Imposter, Murder Mystery).
10. **Think Twice** added from the supplied files. Puzzles with only a few
    possible answers are answered by tapping, not typing.
11. **Murder Mystery family names:** leave for now.
12. **Spades privacy (owner decision).** Hands live only on each player's
    own phone. A shared TV or tablet joins the room as the table screen and
    sees every hand face down. On one device Spades is solo practice only;
    two or more people must create a room. (Review branch `claude/porchlight-quality`.)
13. **Hidden Link passing (proposed in review, awaiting owner sign-off).**
    When everyone still in passes in a row, the puzzle ends and the groups
    left score nothing. Before, passing restarted the clock and the puzzle
    could never end.
14. **Room-first rooms (proposed in review, awaiting owner sign-off).**
    "Create a room" on the lobby gives a code and link before any game is
    picked; up to 8 people can wait there. Only the host picks and starts a
    game, in every room (before, anyone in the room could). A game that
    doesn't fit the group is marked ✕ with the reason, and nobody is removed.
    Anyone can still take the room back to its lobby. Known gap: if the host
    leaves, nobody else can pick or start; the others must make a new room.

## 2026-12-13

15. **Name and logo: All Here.** Owner: "Make this the logo… embed it across
    the game, favicon, etc." The app is renamed from Porchlight to All Here
    (page title, lobby heading, home-screen name). The logo is mark variant B
    from the revision-2 study: four people at a square table, seen from above.
    Masters and geometry: `docs/brand/`. Internal storage keys stay
    `coley-gaming.*`, so saved names and stats carry over. Trademark not checked.
16. **Pink last arrival (owner: "your call").** In the app, the fourth head is
    pink only when everyone is in: in the lobby lockup and in the room's
    roll call (heads fill as seats fill, scaled to four). It uses the lobby
    pink `--pink` (#E8478B), because the pale brand blush disappears on the
    light background. Favicons and app icons stay one colour: pink muddies at
    16-60 px.

