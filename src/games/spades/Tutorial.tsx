import { useMemo, useState } from 'react';
import type { SeatController } from '../../engine/session';
import { defaultProfile } from '../../ui/players';
import { play } from '../../ui/sound';
import { CardFace } from './Cards';
import { HandSummary, SpadesScreen } from './SpadesScreen';
import { SPADES_VIDEO_URL } from './video';
import { scoreHand, type Bid, type HandResult } from './rules';

const ORDER = ['BJ', 'LJ', '2S', 'AS', 'KS'];
const SHUFFLED = ['AS', 'KS', 'LJ', '2S', 'BJ', 'AH'];
const NAMES = ['You', 'West', 'Partner', 'East'];
const b = (n: number, nil = false, blind = false): Bid => ({ n, nil, blind });
const S = { removed: 'CH' as const, bagPenalty: 100, target: 500 };

/** Worked examples, computed by the real scoring rules. */
const EXAMPLES: { title: string; r: HandResult }[] = [
  { title: 'Making your bid, with bags', r: scoreHand([b(4), b(3), b(3), b(2)], [5, 2, 4, 2], [0, 0], [0, 0], S, 1) },
  { title: 'Getting set', r: scoreHand([b(4), b(2), b(3), b(3)], [3, 4, 3, 3], [0, 0], [120, 80], S, 2) },
  { title: 'Nil made, and nil broken', r: scoreHand([b(0, true), b(0, true), b(5), b(5)], [0, 1, 6, 6], [0, 0], [0, 0], S, 3) },
  { title: 'Ten bags cost 100', r: scoreHand([b(3), b(4), b(3), b(4)], [5, 4, 3, 1], [8, 2], [300, 250], S, 4) },
];

type Stage = 'order' | 'basics' | 'hand' | 'scored' | 'examples' | 'rules' | 'video';
const STAGES: Stage[] = ['order', 'basics', 'hand', 'scored', 'examples', 'rules', 'video'];

export function SpadesTutorial({ onDone, onPractice }: { onDone: () => void; onPractice: () => void }) {
  const [stage, setStage] = useState<Stage>('order');
  const [tapped, setTapped] = useState<string[]>([]);
  const [miss, setMiss] = useState<string | null>(null);
  const [handResult, setHandResult] = useState<HandResult | null>(null);
  const [example, setExample] = useState(0);
  const profiles = useMemo(() => NAMES.map((name, i) => ({ ...defaultProfile(i), name })), []);
  const seats = useMemo<SeatController[]>(() => [{ kind: 'human' }, { kind: 'computer', level: 'challenging' }, { kind: 'computer', level: 'challenging' }, { kind: 'computer', level: 'challenging' }], []);
  const settings = useMemo(() => ({}), []);
  const i = STAGES.indexOf(stage);
  const next = () => setStage(STAGES[i + 1]!);

  if (stage === 'hand')
    return (
      <SpadesScreen
        profiles={profiles}
        seats={seats}
        timerOn={false}
        turnSeconds={15}
        settings={settings}
        seed={2026}
        onExit={onDone}
        guided={{
          onHandDone: (r) => {
            setHandResult(r);
            setStage('scored');
          },
        }}
      />
    );

  return (
    <main className="play theme-spades tutorial">
      <div className="play-bar">
        <button className="ghost" onClick={onDone}>
          ← Back
        </button>
        <h1>Learn Spades</h1>
      </div>
      <ol className="steps-dots" aria-label={`Step ${i + 1} of ${STAGES.length}`}>
        {STAGES.map((st, n) => (
          <li key={st} className={n === i ? 'on' : n < i ? 'done' : ''} />
        ))}
      </ol>

      {stage === 'order' && (
        <>
          <section className="coach" aria-live="polite">
            <h2>Card order</h2>
            {tapped.length < ORDER.length ? (
              <p>
                Spades are trump. At a cookout table the two Jokers and the 2♠ are spades too, and they are the strongest cards. Tap the trumps from <b>strongest to weakest</b>.
                {miss && <span className="sp-miss"> {miss}</span>}
              </p>
            ) : (
              <p>
                Right: Big Joker, Little Joker, 2♠, A♠, then K♠ down to 3♠. Any spade beats any heart, club or diamond. In the other suits the Ace is high. To make room for the Jokers, the 2♣ and 2♥ are taken out (your table can choose different 2s in settings).
              </p>
            )}
          </section>
          <div className="sp-lesson-cards">
            {SHUFFLED.map((c) => (
              <button
                key={c}
                className={`sp-lesson-card ${tapped.includes(c) ? 'done' : ''}`}
                disabled={tapped.includes(c) || tapped.length >= ORDER.length}
                onClick={() => {
                  const want = ORDER[tapped.length];
                  if (c === want) {
                    setTapped([...tapped, c]);
                    setMiss(null);
                    play('move');
                  } else {
                    setMiss(c === 'AH' ? 'Not that one — the A♥ is not a trump, so every spade beats it.' : 'Not yet — there is a stronger trump still on the table.');
                    play('timeout');
                  }
                }}
              >
                <CardFace card={c} />
                {tapped.includes(c) && <span className="sp-rank-no">{tapped.indexOf(c) + 1}</span>}
              </button>
            ))}
          </div>
        </>
      )}

      {stage === 'basics' && (
        <section className="coach">
          <h2>Partners, books and the bid</h2>
          <p>Four players. Your partner sits across from you; you win and lose as a team. Everyone gets 13 cards.</p>
          <p>Each round of four cards is a <b>book</b> (a trick). The highest card of the suit that was led wins it — unless someone plays a spade, then the highest spade wins.</p>
          <p>Before playing, everyone <b>bids</b> how many books they expect to win. Your team’s bid is both bids added. Every team must bid at least <b>4</b> — “the board”.</p>
          <p>You must <b>follow suit</b> if you can. If you have none of the suit that was led, you may <b>cut</b> with a spade. Spades can’t be led until someone has cut with one (“spades are broken”).</p>
          <p>Next you’ll play one full hand with a coach. The game pauses after every book to explain what happened.</p>
        </section>
      )}

      {stage === 'scored' && handResult && (
        <>
          <section className="coach">
            <h2>How your hand scored</h2>
            <p>Made your bid: 10 points for each book you bid, plus 1 for each extra book (a <b>bag</b>). Missed it (“set”): minus 10 for each book you bid.</p>
          </section>
          <HandSummary r={handResult} profiles={profiles} />
        </>
      )}

      {stage === 'examples' && (
        <>
          <section className="coach">
            <h2>Worked example {example + 1} of {EXAMPLES.length}: {EXAMPLES[example]!.title}</h2>
            <p>Your team is You & Partner; West & East are the other team.</p>
          </section>
          <HandSummary r={EXAMPLES[example]!.r} profiles={profiles} />
          <div className="actions">
            <button className="secondary" disabled={example === 0} onClick={() => setExample(example - 1)}>
              ◀ Previous example
            </button>
            <button className="secondary" disabled={example === EXAMPLES.length - 1} onClick={() => setExample(example + 1)}>
              Another example ▶
            </button>
          </div>
        </>
      )}

      {stage === 'rules' && (
        <section className="coach">
          <h2>Nil, bags, reneging and winning</h2>
          <p><b>Nil</b>: you bid zero and promise to win no books. Made: +100. Take even one: −100. Your partner’s bid still counts on its own.</p>
          <p><b>Blind Nil</b>: you bid nil before looking at your cards. Made: +200, broken: −200.</p>
          <p><b>Bags</b>: every extra book is a bag (+1 point). Every 10 bags your team collects costs 100 points, so don’t win books you don’t need.</p>
          <p><b>Reneging</b>: not following suit when you could. At a real table it costs your team <b>three books</b>. This app won’t let you renege, but people will be watching at the cookout!</p>
          <p><b>Winning</b>: first team to <b>500</b> wins. A team that falls to <b>−200</b> loses.</p>
        </section>
      )}

      {stage === 'video' && (
        <section className="coach">
          <h2>Watch it played</h2>
          {SPADES_VIDEO_URL ? (
            <p>
              <a href={SPADES_VIDEO_URL} target="_blank" rel="noreferrer">
                Open the recommended Spades video
              </a>
            </p>
          ) : (
            <p>A recommended video will appear here once the host picks one.</p>
          )}
          <p>Ready? Play a practice game against the computer. While bidding, the coach counts your books for you. While playing, tap <b>Suggest a card</b> for advice and the reason behind it.</p>
        </section>
      )}

      <div className="actions">
        {i > 0 && stage !== 'scored' && (
          <button className="secondary" onClick={() => setStage(STAGES[stage === 'examples' ? i - 2 : i - 1]!)}>
            Back
          </button>
        )}
        {stage === 'order' && tapped.length >= ORDER.length && (
          <button className="primary" onClick={next}>
            Next
          </button>
        )}
        {stage === 'basics' && (
          <button className="primary" onClick={next}>
            Deal my practice hand
          </button>
        )}
        {(stage === 'scored' || stage === 'examples' || stage === 'rules') && (
          <button className="primary" onClick={next}>
            Next
          </button>
        )}
        {stage === 'video' && (
          <button className="primary" onClick={onPractice}>
            Play a practice game
          </button>
        )}
      </div>
    </main>
  );
}
