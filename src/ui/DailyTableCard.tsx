import { useEffect, useState } from 'react';
import { DAILY_ANCHORS, summarizeDailyProgress, type DailyAnchorId } from './dailyProgress';
import {
  createGroup,
  groupShareText,
  joinOrUpdateGroup,
  leaveGroup,
  loadGroups,
  normaliseGroupCode,
  syncGroupRemote,
  type FriendGroup,
} from './groups';
import { savedName } from './RoomScreen';
import { shareResult } from './share';
import { haptic } from './feedback';
import { PlusSheet } from './PlusSheet';

const RING_R = 22;
const RING_C = 2 * Math.PI * RING_R;

export function DailyTableCard({
  onLaunchDaily,
  onCreateRoom,
}: {
  onLaunchDaily: (id: DailyAnchorId) => void;
  onCreateRoom?: () => void;
}) {
  const [summary, setSummary] = useState(() => summarizeDailyProgress());
  const [groups, setGroups] = useState<FriendGroup[]>(() => loadGroups());
  const [creating, setCreating] = useState(false);
  const [joining, setJoining] = useState(false);
  const [plusOpen, setPlusOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [shareNote, setShareNote] = useState<string | null>(null);

  const syncRemote = (g: Pick<FriendGroup, 'code' | 'name'>, snap = summary) => {
    void syncGroupRemote(g, savedName() || 'You', snap.completed, snap.streak, snap.today).then((synced) => {
      if (synced) setGroups(loadGroups());
    });
  };

  // Refresh Today's Table & active Friend Table immediately on focus or after completing a daily game.
  useEffect(() => {
    const refresh = () => {
      const latest = summarizeDailyProgress();
      setSummary(latest);
      const local = loadGroups();
      setGroups(local);
      if (local[0]) syncRemote(local[0], latest);
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    window.addEventListener('focus', refresh);
    window.addEventListener('pageshow', refresh);
    window.addEventListener('allhere:daily-updated', refresh);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('focus', refresh);
      window.removeEventListener('pageshow', refresh);
      window.removeEventListener('allhere:daily-updated', refresh);
      document.removeEventListener('visibilitychange', onVis);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Auto-join a shared Group link (?group=CODE&gname=NAME) cleanly on landing, or sync existing Table.
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const code = params.get('group');
      if (code) {
        const gname = params.get('gname') ?? undefined;
        const joined = joinOrUpdateGroup(code, gname, savedName() || 'You', summary.completed, summary.streak, summary.today);
        if (joined) {
          setGroups(loadGroups());
          syncRemote(joined);
        }
        params.delete('group');
        params.delete('gname');
        const nextSearch = params.toString();
        window.history.replaceState(null, '', `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}`);
        return;
      }
      const existing = loadGroups()[0];
      if (existing) syncRemote(existing);
    } catch {
      /* ignore URL parsing errors */
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary.completed, summary.streak, summary.today]);

  const ratio = summary.total > 0 ? summary.completed.length / summary.total : 0;
  const dashOffset = RING_C * (1 - ratio);
  const activeGroup = groups[0] ?? null;
  const showPlusPill =
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('plus') === '1';

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupName.trim()) return;
    haptic('success');
    const created = createGroup(groupName, savedName() || 'You', summary.completed, summary.streak, summary.today);
    setGroups(loadGroups());
    syncRemote(created);
    setGroupName('');
    setCreating(false);
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = normaliseGroupCode(joinCode);
    if (clean.length < 4) return;
    haptic('success');
    const joined = joinOrUpdateGroup(clean, undefined, savedName() || 'You', summary.completed, summary.streak, summary.today);
    setGroups(loadGroups());
    if (joined) syncRemote(joined);
    setJoinCode('');
    setJoining(false);
  };

  const handleShareGroup = async (g: FriendGroup) => {
    haptic('tap');
    const res = await shareResult(groupShareText(g, summary.completed, summary.streak));
    setShareNote(res === 'copied' ? 'Table link copied!' : res === 'shared' ? 'Shared!' : 'Copy the code to invite friends.');
    window.setTimeout(() => setShareNote(null), 2600);
  };

  return (
    <section className="dt-card" aria-label="Today's Table">
      {plusOpen && <PlusSheet onClose={() => setPlusOpen(false)} />}
      <div className="dt-top">
        <div className="dt-ring-wrap" aria-hidden="true">
          <svg className="dt-ring" width="56" height="56" viewBox="0 0 56 56">
            <circle className="dt-ring-bg" cx="28" cy="28" r={RING_R} fill="none" strokeWidth="5.5" />
            <circle
              className="dt-ring-fill"
              cx="28"
              cy="28"
              r={RING_R}
              fill="none"
              strokeWidth="5.5"
              strokeDasharray={RING_C}
              strokeDashoffset={dashOffset}
              strokeLinecap="round"
            />
          </svg>
          <span className="dt-ring-val">
            {summary.completed.length}/{summary.total}
          </span>
        </div>

        <div className="dt-meta">
          <div className="dt-kicker-row">
            <span className="dt-kicker">Today’s Table</span>
            <div className="dt-badges">
              <span className={`dt-freeze ${summary.freezeAvailable ? 'ready' : 'used'}`}>
                {summary.freezeAvailable ? '❄ Freeze ready' : '❄ Freeze used'}
              </span>
              {showPlusPill && (
                <button
                  type="button"
                  className="dt-plus-pill"
                  onClick={() => {
                    haptic('tap');
                    setPlusOpen(true);
                  }}
                >
                  All Here+
                </button>
              )}
            </div>
          </div>
          <strong className="dt-streak">
            {summary.streak > 0
              ? `${summary.streak}-day streak`
              : summary.completed.length > 0
                ? 'Streak started'
                : 'Play 1 daily to start your streak'}
          </strong>
        </div>
      </div>

      <div className="dt-anchors" role="group" aria-label="Daily games">
        {DAILY_ANCHORS.map((a) => {
          const done = summary.completed.includes(a.id);
          return (
            <button
              key={a.id}
              type="button"
              className={`dt-anchor ${done ? 'done' : ''}`}
              onClick={() => {
                haptic('tap');
                onLaunchDaily(a.id);
              }}
            >
              <span className="dt-check" aria-hidden="true">
                {done ? '✓' : '○'}
              </span>
              <span>{a.short}</span>
            </button>
          );
        })}
      </div>

      <div className="dt-groups">
        {activeGroup ? (
          <div className="dt-group-active">
            <div className="dt-group-head">
              <div>
                <span className="dt-group-eyebrow">Your table · {activeGroup.code}</span>
                <strong className="dt-group-name">{activeGroup.name}</strong>
              </div>
              <div className="dt-group-btns">
                <button type="button" className="dt-mini primary" onClick={() => void handleShareGroup(activeGroup)}>
                  Invite
                </button>
                {onCreateRoom && (
                  <button
                    type="button"
                    className="dt-mini"
                    onClick={() => {
                      haptic('tap');
                      onCreateRoom();
                    }}
                  >
                    Play live
                  </button>
                )}
                <button
                  type="button"
                  className="dt-mini ghost"
                  aria-label={`Leave ${activeGroup.name}`}
                  onClick={() => setGroups(leaveGroup(activeGroup.code))}
                >
                  ×
                </button>
              </div>
            </div>
            <ul className="dt-board">
              {activeGroup.members.map((m) => (
                <li key={m.name}>
                  <span className="dt-m-name">{m.name}</span>
                  <span className="dt-m-score">{m.completedToday.length}/3 today</span>
                  {m.streak > 0 && <span className="dt-m-streak">{m.streak}d</span>}
                </li>
              ))}
            </ul>
            {shareNote && (
              <p className="dt-share-note" role="status">
                {shareNote}
              </p>
            )}
          </div>
        ) : creating ? (
          <form className="dt-form" onSubmit={handleCreate}>
            <input
              type="text"
              value={groupName}
              maxLength={28}
              placeholder="Name your table (e.g. Coley Family)"
              aria-label="Table name"
              onChange={(e) => setGroupName(e.target.value)}
              autoFocus
            />
            <button type="submit" className="dt-mini primary" disabled={!groupName.trim()}>
              Create
            </button>
            <button type="button" className="dt-mini ghost" onClick={() => setCreating(false)}>
              Cancel
            </button>
          </form>
        ) : joining ? (
          <form className="dt-form" onSubmit={handleJoin}>
            <input
              type="text"
              value={joinCode}
              maxLength={6}
              placeholder="6-char table code"
              aria-label="Table code"
              autoCapitalize="characters"
              onChange={(e) => setJoinCode(e.target.value)}
              autoFocus
            />
            <button type="submit" className="dt-mini primary" disabled={normaliseGroupCode(joinCode).length < 4}>
              Join
            </button>
            <button type="button" className="dt-mini ghost" onClick={() => setJoining(false)}>
              Cancel
            </button>
          </form>
        ) : (
          <div className="dt-group-cta">
            <span className="dt-group-prompt">Compare daily scores with friends &amp; family</span>
            <div className="dt-group-btns">
              <button type="button" className="dt-mini primary" onClick={() => setCreating(true)}>
                + New table
              </button>
              <button type="button" className="dt-mini" onClick={() => setJoining(true)}>
                Join code
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
