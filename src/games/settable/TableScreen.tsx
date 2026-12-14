import { SoloDash } from './DashScreen';
import { challengeDate } from './puzzles';

/** Set the Table is one game: Dine-In Dash, with a shared Daily Dash and free races. */
export function TableScreen({ date, onExit, onCreateDashRoom }: { date?: string; dash?: boolean; onExit: () => void; onCreateRoom?: () => void; onCreateDashRoom?: () => void }) {
  return (
    <main className="play table-screen">
      <header className="table-header">
        <button className="ghost" onClick={onExit}>← Games</button>
        <h1>Set the Table</h1>
      </header>
      <SoloDash challenge={challengeDate(date) ?? undefined} onCreateRoom={onCreateDashRoom} />
    </main>
  );
}
