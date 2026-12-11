import { createClient } from "@supabase/supabase-js";
import "react";
import "react/jsx-runtime";
// src/engine/timer.ts
/**
* Turn timer as plain data. Deadline-based (not a countdown) so it survives
* re-renders, reconnects and clock-driven tests.
*/
var DEFAULT_TURN_MS = 15e3;
function createTimer(enabled, durationMs = DEFAULT_TURN_MS) {
	return {
		enabled,
		durationMs,
		deadline: null
	};
}
function startTurn$1(timer, now) {
	return {
		...timer,
		deadline: timer.enabled ? now + timer.durationMs : null
	};
}
function stopTurn(timer) {
	return {
		...timer,
		deadline: null
	};
}
function isExpired(timer, now) {
	return timer.deadline !== null && now >= timer.deadline;
}
// src/engine/session.ts
function startSession(rules, seats, options, timer, rng, now) {
	if (seats.length < rules.minPlayers || seats.length > rules.maxPlayers) throw new Error(`${rules.id} needs ${rules.minPlayers}-${rules.maxPlayers} players`);
	const game = rules.setup(seats.length, options, rng);
	return resync(rules, {
		game,
		seats,
		timer,
		timedSeat: null,
		status: rules.status(game),
		lastEvents: []
	}, now);
}
/** Restart or stop the timer whenever the seat to move changes. */
function resync(rules, s, now) {
	const status = rules.status(s.game);
	const seat = status.kind === "playing" ? rules.currentSeat(s.game) : null;
	if (seat === null) return {
		...s,
		status,
		timedSeat: null,
		timedKey: void 0,
		timer: stopTurn(s.timer)
	};
	const key = rules.turnKey?.(s.game);
	if (key !== void 0 && key === s.timedKey && seat === s.timedSeat && s.timer.deadline !== null) return {
		...s,
		status
	};
	const timed = s.seats[seat]?.kind === "human";
	const bank = rules.turnMs?.(s.game);
	const clock = bank === void 0 ? s.timer : {
		...s.timer,
		enabled: true,
		durationMs: Math.max(0, bank)
	};
	const timer = timed ? startTurn$1(clock, now) : stopTurn(clock);
	return {
		...s,
		status,
		timedSeat: seat,
		timedKey: key,
		timer
	};
}
function playMove(rules, s, seat, move, rng, now) {
	if (s.status.kind !== "playing") throw new Error("game is over");
	if (!mayMove(rules, s.game, seat)) throw new Error(`not seat ${seat}'s turn`);
	const remainingMs = s.timedSeat === seat && s.timer.deadline !== null ? Math.max(0, s.timer.deadline - now) : void 0;
	const t = rules.applyMove(s.game, seat, move, rng, { remainingMs });
	return resync(rules, {
		...s,
		game: t.state,
		lastEvents: t.events
	}, now);
}
/** True if `seat` may move now: the current seat, or anyone the rules allow. */
function mayMove(rules, game, seat) {
	return rules.canMove ? rules.canMove(game, seat) : rules.currentSeat(game) === seat;
}
/** Applies a timeout if the running turn has expired; otherwise returns `s` unchanged. */
function tick(rules, s, now) {
	if (s.status.kind !== "playing" || s.timedSeat === null || !isExpired(s.timer, now)) return s;
	const seat = s.timedSeat;
	const t = rules.onTimeout(s.game, seat);
	const events = [{
		kind: "timeout",
		seat
	}, ...t.events];
	return resync(rules, {
		...s,
		game: t.state,
		lastEvents: events
	}, now);
}
/** Plays one computer turn if a computer seat is to move; otherwise returns `s`. */
function playComputerTurn(rules, s, rng, now) {
	if (s.status.kind !== "playing") return s;
	const seat = rules.currentSeat(s.game);
	if (seat === null) return s;
	const controller = s.seats[seat];
	if (controller?.kind !== "computer") return s;
	return playMove(rules, s, seat, rules.chooseMove(s.game, seat, controller.level, rng), rng, now);
}
// src/engine/rng.ts
/** Deterministic seeded generator (mulberry32). For tests and replays only. */
function seededRng(seed) {
	let a = seed >>> 0;
	return () => {
		a = a + 0x6d2b79f5 >>> 0;
		let t = a;
		t = Math.imul(t ^ t >>> 15, t | 1);
		t ^= t + Math.imul(t ^ t >>> 7, t | 61);
		return ((t ^ t >>> 14) >>> 0) / 4294967296;
	};
}
/** Cryptographically strong generator for real games (mine maps, deals). */
function cryptoRng() {
	const buf = /* @__PURE__ */ new Uint32Array(1);
	return () => {
		globalThis.crypto.getRandomValues(buf);
		return buf[0] / 4294967296;
	};
}
function randomInt(rng, maxExclusive) {
	return Math.floor(rng() * maxExclusive);
}
/** Fisher–Yates; returns a new array. */
function shuffle$2(items, rng) {
	const out = items.slice();
	for (let i = out.length - 1; i > 0; i--) {
		const j = randomInt(rng, i + 1);
		[out[i], out[j]] = [out[j], out[i]];
	}
	return out;
}
// src/engine/fairplay.ts
/**
* Places exactly `perRegion` mines in each region.
* Regions must not overlap and must each have at least `perRegion` cells.
*/
function placeBalancedMines(regions, perRegion, rng) {
	if (!Number.isInteger(perRegion) || perRegion < 0) throw new Error("perRegion must be a non-negative integer");
	const seen = /* @__PURE__ */ new Set();
	const cells = [];
	for (const region of regions) {
		if (region.length < perRegion) throw new Error("region smaller than mine count");
		for (const cell of region) {
			if (seen.has(cell)) throw new Error(`cell ${cell} appears in more than one region`);
			seen.add(cell);
		}
		cells.push(...shuffle$2(region, rng).slice(0, perRegion));
	}
	return { cells: cells.sort((a, b) => a - b) };
}
/** Fixed text form of the map, so the same map always hashes the same way. */
function canonicalMap(map) {
	return [...map.cells].sort((a, b) => a - b).join(",");
}
function generateSecret() {
	const bytes = /* @__PURE__ */ new Uint8Array(16);
	globalThis.crypto.getRandomValues(bytes);
	return toHex(bytes);
}
async function commit(map, secret) {
	const hash = await sha256Hex(`${canonicalMap(map)}|${secret}`);
	return {
		hash,
		short: shortCode(hash)
	};
}
/** First 8 hex digits, grouped for reading aloud: "3F2A-91C0". */
function shortCode(hash) {
	const s = hash.slice(0, 8).toUpperCase();
	return `${s.slice(0, 4)}-${s.slice(4)}`;
}
async function sha256Hex(text) {
	const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
	return toHex(new Uint8Array(digest));
}
function toHex(bytes) {
	return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
// src/ui/players.ts
/**
* Player identity: icon + colour. To add an icon, append to PLAYER_ICONS and
* add its SVG drawing in Icon.tsx.
*/
var PLAYER_ICONS = [
	{
		id: "crown",
		label: "Crown"
	},
	{
		id: "blow-dryer",
		label: "Blow dryer"
	},
	{
		id: "book",
		label: "Book"
	},
	{
		id: "basketball",
		label: "Basketball"
	},
	{
		id: "x",
		label: "X"
	},
	{
		id: "o",
		label: "O"
	}
];
var PLAYER_COLOURS = [
	{
		id: "pink",
		label: "Pink",
		hex: "#e8478b"
	},
	{
		id: "gold",
		label: "Gold",
		hex: "#e0a800"
	},
	{
		id: "slate",
		label: "Slate",
		hex: "#4b5563"
	},
	{
		id: "teal",
		label: "Teal",
		hex: "#0f9d8a"
	},
	{
		id: "blue",
		label: "Blue",
		hex: "#2f6fde"
	},
	{
		id: "purple",
		label: "Purple",
		hex: "#8b4fd8"
	},
	{
		id: "orange",
		label: "Orange",
		hex: "#ee6a1f"
	},
	{
		id: "green",
		label: "Green",
		hex: "#3a9d23"
	}
];
// src/games/uttt/rules.ts
var TRAPS = [
	"flip",
	"skip",
	"wipe"
];
var NINE_LINES = [
	[
		0,
		1,
		2
	],
	[
		3,
		4,
		5
	],
	[
		6,
		7,
		8
	],
	[
		0,
		3,
		6
	],
	[
		1,
		4,
		7
	],
	[
		2,
		5,
		8
	],
	[
		0,
		4,
		8
	],
	[
		2,
		4,
		6
	]
];
function boardOf$1(cell) {
	return Math.floor(cell / 9);
}
function localOf(cell) {
	return cell % 9;
}
/** Regions the mines are spread across. */
function mineRegions(mode) {
	if (mode === "nine") return Array.from({ length: 9 }, (_, b) => Array.from({ length: 9 }, (_, c) => b * 9 + c));
	const regions = [
		[],
		[],
		[],
		[]
	];
	for (let r = 0; r < 10; r++) for (let c = 0; c < 10; c++) regions[(r < 5 ? 0 : 2) + (c < 5 ? 0 : 1)].push(r * 10 + c);
	return regions;
}
var MINES_PER_REGION = {
	nine: 1,
	grid: 2
};
function createState$23(players, mineMap) {
	const mode = players === 2 ? "nine" : "grid";
	return {
		mode,
		players,
		cells: Array(mode === "nine" ? 81 : 100).fill(null),
		boards: Array(9).fill(null),
		forced: null,
		turn: 0,
		skipNext: Array(players).fill(false),
		mines: [...mineMap],
		mineMap: [...mineMap],
		lastMove: null,
		result: { kind: "playing" }
	};
}
function lineOwner(cells, line) {
	const first = cells[line[0]];
	if (first === null || first === void 0) return null;
	return line.every((i) => cells[i] === first) ? first : null;
}
function smallBoardResult(cells, b) {
	const local = cells.slice(b * 9, b * 9 + 9);
	for (const line of NINE_LINES) {
		const w = lineOwner(local, line);
		if (w !== null) return w;
	}
	return local.every((c) => c !== null) ? "draw" : null;
}
/** Seat with four in a row through `cell` on the big grid, or null. */
function gridFourAt(cells, cell) {
	const who = cells[cell];
	if (who === null || who === void 0) return null;
	const r0 = Math.floor(cell / 10);
	const c0 = cell % 10;
	for (const [dr, dc] of [
		[0, 1],
		[1, 0],
		[1, 1],
		[1, -1]
	]) {
		let run = 1;
		for (const sign of [1, -1]) {
			let r = r0 + dr * sign;
			let c = c0 + dc * sign;
			while (r >= 0 && r < 10 && c >= 0 && c < 10 && cells[r * 10 + c] === who) {
				run++;
				r += dr * sign;
				c += dc * sign;
			}
		}
		if (run >= 4) return who;
	}
	return null;
}
function legalMoves$22(s) {
	if (s.result.kind !== "playing") return [];
	const out = [];
	if (s.mode === "grid") {
		s.cells.forEach((v, i) => v === null && out.push(i));
		return out;
	}
	for (let b = 0; b < 9; b++) {
		if (s.boards[b] !== null) continue;
		if (s.forced !== null && s.forced !== b) continue;
		for (let c = 0; c < 9; c++) if (s.cells[b * 9 + c] === null) out.push(b * 9 + c);
	}
	return out;
}
function nextSeat(s, from) {
	return (from + 1) % s.players;
}
/** Passes the turn on, consuming any "skip next turn" penalties. */
function advanceTurn(s, events) {
	let seat = nextSeat(s, s.turn);
	for (let guard = 0; guard < s.players && s.skipNext[seat]; guard++) {
		s.skipNext[seat] = false;
		events.push({
			kind: "skipped",
			seat
		});
		seat = nextSeat(s, seat);
	}
	s.turn = seat;
}
function settle$4(s) {
	if (s.mode === "grid") {
		if (s.cells.every((c) => c !== null)) s.result = { kind: "draw" };
		return;
	}
	for (const line of NINE_LINES) {
		const owners = line.map((b) => s.boards[b]);
		const w = owners[0];
		if (typeof w === "number" && owners.every((o) => o === w)) {
			s.result = {
				kind: "won",
				winners: [w]
			};
			return;
		}
	}
	if (s.boards.every((b) => b !== null)) {
		const counts = Array(s.players).fill(0);
		for (const b of s.boards) if (typeof b === "number") counts[b]++;
		const best = Math.max(...counts);
		const winners = counts.flatMap((n, seat) => n === best ? [seat] : []);
		s.result = winners.length === 1 ? {
			kind: "won",
			winners
		} : { kind: "draw" };
	}
}
function setForced(s, cell) {
	if (s.mode !== "nine") return;
	const target = localOf(cell);
	s.forced = s.boards[target] === null ? target : null;
}
function clone$1(s) {
	return {
		...s,
		cells: s.cells.slice(),
		boards: s.boards.slice(),
		skipNext: s.skipNext.slice(),
		mines: s.mines.slice()
	};
}
function applyMove$25(state, seat, cell, rng) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("not your turn");
	if (!legalMoves$22(state).includes(cell)) throw new Error(`illegal move ${cell}`);
	const s = clone$1(state);
	const events = [{
		kind: "place",
		seat,
		cell
	}];
	s.cells[cell] = seat;
	s.lastMove = cell;
	const mineIdx = s.mines.indexOf(cell);
	if (mineIdx >= 0) {
		s.mines.splice(mineIdx, 1);
		const trap = TRAPS[randomInt(rng, TRAPS.length)];
		events.push({
			kind: "mine",
			seat,
			cell,
			trap
		});
		if (trap === "flip") s.cells[cell] = nextSeat(s, seat);
		else if (trap === "wipe") s.cells[cell] = null;
		else s.skipNext[seat] = true;
	}
	if (s.mode === "nine") {
		const b = boardOf$1(cell);
		const res = smallBoardResult(s.cells, b);
		if (res !== null) {
			s.boards[b] = res;
			events.push({
				kind: res === "draw" ? "board-full" : "board-won",
				seat: res === "draw" ? void 0 : res,
				board: b
			});
		}
		settle$4(s);
	} else {
		const w = gridFourAt(s.cells, cell);
		if (w !== null) s.result = {
			kind: "won",
			winners: [w]
		};
		else settle$4(s);
	}
	if (s.result.kind === "playing") {
		setForced(s, cell);
		advanceTurn(s, events);
		if (legalMoves$22(s).length === 0) {
			s.forced = null;
			if (legalMoves$22(s).length === 0) s.result = { kind: "draw" };
		}
	}
	if (s.result.kind === "won") events.push({
		kind: "win",
		winners: s.result.winners
	});
	return {
		state: s,
		events
	};
}
function onTimeout$22(state, seat) {
	if (seat !== state.turn) return {
		state,
		events: []
	};
	const s = clone$1(state);
	const events = [];
	advanceTurn(s, events);
	return {
		state: s,
		events
	};
}
function wouldWinBoard(s, cell, seat) {
	const cells = s.cells.slice();
	cells[cell] = seat;
	return smallBoardResult(cells, boardOf$1(cell)) === seat;
}
function wouldWinGame(s, cell, seat) {
	if (s.mode === "grid") {
		const cells = s.cells.slice();
		cells[cell] = seat;
		return gridFourAt(cells, cell) === seat;
	}
	if (!wouldWinBoard(s, cell, seat)) return false;
	const boards = s.boards.slice();
	boards[boardOf$1(cell)] = seat;
	return NINE_LINES.some((line) => line.every((b) => boards[b] === seat));
}
/** Can `seat` win small board `b` with one mark right now? */
function canWinBoardNow(s, b, seat) {
	if (s.boards[b] !== null) return false;
	for (let c = 0; c < 9; c++) if (s.cells[b * 9 + c] === null && wouldWinBoard(s, b * 9 + c, seat)) return true;
	return false;
}
function gridLineScore(s, cell, seat) {
	const r0 = Math.floor(cell / 10);
	const c0 = cell % 10;
	let score = 0;
	for (const [dr, dc] of [
		[0, 1],
		[1, 0],
		[1, 1],
		[1, -1]
	]) {
		let run = 0;
		for (const sign of [1, -1]) {
			let r = r0 + dr * sign;
			let c = c0 + dc * sign;
			while (r >= 0 && r < 10 && c >= 0 && c < 10 && s.cells[r * 10 + c] === seat) {
				run++;
				r += dr * sign;
				c += dc * sign;
			}
		}
		score += run * run;
	}
	return score;
}
function scoreMove(s, cell, seat) {
	if (wouldWinGame(s, cell, seat)) return 1e4;
	let score = 0;
	for (let o = 0; o < s.players; o++) if (o !== seat && wouldWinGame(s, cell, o)) score += 5e3;
	if (s.mode === "grid") {
		score += gridLineScore(s, cell, seat) * 10;
		for (let o = 0; o < s.players; o++) if (o !== seat) score += gridLineScore(s, cell, o) * 6;
		const r = Math.floor(cell / 10);
		const c = cell % 10;
		return score - (Math.abs(r - 4.5) + Math.abs(c - 4.5));
	}
	if (wouldWinBoard(s, cell, seat)) score += 300;
	for (let o = 0; o < s.players; o++) if (o !== seat && wouldWinBoard(s, cell, o)) score += 200;
	const target = localOf(cell);
	const opp = nextSeat(s, seat);
	const after = s.boards.slice();
	if (wouldWinBoard(s, cell, seat)) after[boardOf$1(cell)] = seat;
	if (after[target] !== null) score -= 120;
	else if (canWinBoardNow(s, target, opp)) score -= 250;
	const local = localOf(cell);
	score += local === 4 ? 15 : local % 2 === 0 ? 8 : 0;
	return score;
}
function chooseMove$23(s, seat, level, rng) {
	const moves = legalMoves$22(s);
	if (moves.length === 0) throw new Error("no legal moves");
	if (level === "simple") return moves.find((m) => wouldWinGame(s, m, seat)) ?? moves[randomInt(rng, moves.length)];
	let best = -1e400;
	let picks = [];
	for (const m of moves) {
		const v = scoreMove(s, m, seat);
		if (v > best) {
			best = v;
			picks = [m];
		} else if (v === best) picks.push(m);
	}
	return picks[randomInt(rng, picks.length)];
}
var utttRules = {
	id: "ultimate-ttt",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, _options, rng) => {
		const mode = players === 2 ? "nine" : "grid";
		return createState$23(players, placeBalancedMines(mineRegions(mode), MINES_PER_REGION[mode], rng).cells);
	},
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => seat === s.turn ? legalMoves$22(s) : [],
	applyMove: applyMove$25,
	onTimeout: onTimeout$22,
	status: (s) => s.result,
	chooseMove: chooseMove$23
};
var isPlant = (m) => m.kind === "plant";
var rowOf = (sq) => Math.floor(sq / 8);
var colOf = (sq) => sq % 8;
var isDark = (sq) => (rowOf(sq) + colOf(sq)) % 2 === 1;
var at = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8 ? r * 8 + c : -1;
var forward = (seat) => seat === 0 ? -1 : 1;
var homeRow = (seat) => seat === 0 ? 7 : 0;
var kingRow = (seat) => seat === 0 ? 0 : 7;
/** Dark squares in a seat's own half: where it may plant mines. */
function plantSquares(seat) {
	const out = [];
	for (let sq = 0; sq < 64; sq++) if (isDark(sq) && (seat === 0 ? rowOf(sq) >= 4 : rowOf(sq) <= 3)) out.push(sq);
	return out;
}
function randomPlant(seat, rng) {
	const pool = plantSquares(seat);
	const squares = [];
	while (squares.length < 2) {
		const sq = pool.splice(randomInt(rng, pool.length), 1)[0];
		squares.push(sq);
	}
	return {
		kind: "plant",
		squares: squares.sort((a, b) => a - b)
	};
}
/** Seats still to plant. */
var toPlant = (s) => s.phase === "plant" ? [0, 1].filter((seat) => s.planted[seat].length < 2) : [];
function createState$22(variant) {
	const board = Array(64).fill(null);
	for (let sq = 0; sq < 64; sq++) {
		if (!isDark(sq)) continue;
		if (rowOf(sq) <= 2) board[sq] = {
			seat: 1,
			king: false
		};
		if (rowOf(sq) >= 5) board[sq] = {
			seat: 0,
			king: false
		};
	}
	return {
		variant,
		board,
		turn: 0,
		phase: variant === "modern" ? "plant" : "play",
		mines: [[], []],
		planted: [[], []],
		blown: [],
		shieldUsed: [false, false],
		shielded: [null, null],
		pliesSinceCapture: 0,
		lastMove: null,
		result: { kind: "playing" }
	};
}
function dirs(p) {
	const f = forward(p.seat);
	return p.king ? [
		[-1, -1],
		[-1, 1],
		[1, -1],
		[1, 1]
	] : [[f, -1], [f, 1]];
}
/** Squares a piece may occupy mid-move: empty, or the square it started on. */
var open = (board, sq, from) => sq === from || !board[sq];
/** Flying-king jumps from `sq`: [captured square, landing square] pairs. */
function flyingJumps(board, seat, from, sq, captures, guard) {
	const out = [];
	for (const [dr, dc] of [
		[-1, -1],
		[-1, 1],
		[1, -1],
		[1, 1]
	]) {
		let r = rowOf(sq) + dr;
		let c = colOf(sq) + dc;
		while (at(r, c) >= 0 && open(board, at(r, c), from)) {
			r += dr;
			c += dc;
		}
		const victim = at(r, c);
		if (victim < 0 || board[victim].seat === seat || captures.includes(victim) || victim === guard) continue;
		r += dr;
		c += dc;
		while (at(r, c) >= 0 && open(board, at(r, c), from)) {
			out.push([victim, at(r, c)]);
			r += dr;
			c += dc;
		}
	}
	return out;
}
/** All jump sequences for the piece on `from` (American rules; flying kings in Modern). `guard` is a shielded enemy piece. */
function jumpsFrom(board, from, flying = false, guard = null) {
	const piece = board[from];
	const out = [];
	const walk = (sq, path, captures, king) => {
		let extended = false;
		if (king && flying) {
			for (const [mid, land] of flyingJumps(board, piece.seat, from, sq, captures, guard)) {
				extended = true;
				walk(land, [...path, land], [...captures, mid], king);
			}
			if (!extended && path.length > 0) out.push({
				from,
				path,
				captures
			});
			return;
		}
		for (const [dr, dc] of dirs({
			seat: piece.seat,
			king
		})) {
			const mid = at(rowOf(sq) + dr, colOf(sq) + dc);
			const land = at(rowOf(sq) + 2 * dr, colOf(sq) + 2 * dc);
			if (mid < 0 || land < 0) continue;
			const victim = board[mid];
			if (!victim || victim.seat === piece.seat || captures.includes(mid) || mid === guard) continue;
			if (board[land] && land !== from) continue;
			const nextPath = [...path, land];
			const nextCaps = [...captures, mid];
			extended = true;
			if (!king && rowOf(land) === kingRow(piece.seat)) out.push({
				from,
				path: nextPath,
				captures: nextCaps
			});
			else walk(land, nextPath, nextCaps, king);
		}
		if (!extended && path.length > 0) out.push({
			from,
			path,
			captures
		});
	};
	walk(from, [], [], piece.king);
	return out;
}
function stepsFrom(board, from, flying = false) {
	const piece = board[from];
	const out = [];
	for (const [dr, dc] of dirs(piece)) for (let k = 1; k < 8; k++) {
		const to = at(rowOf(from) + dr * k, colOf(from) + dc * k);
		if (to < 0 || board[to]) break;
		out.push({
			from,
			path: [to],
			captures: []
		});
		if (!(flying && piece.king)) break;
	}
	return out;
}
function legalMoves$21(s, seat = s.turn) {
	if (s.result.kind !== "playing" || s.phase !== "play" || seat !== s.turn) return [];
	const mine = [];
	for (let sq = 0; sq < 64; sq++) if (s.board[sq]?.seat === seat) mine.push(sq);
	const flying = s.variant === "modern";
	const guard = s.shielded[(seat + 1) % 2] ?? null;
	const jumps = mine.flatMap((sq) => jumpsFrom(s.board, sq, flying, guard));
	if (jumps.length) return jumps;
	return mine.flatMap((sq) => stepsFrom(s.board, sq, flying));
}
function pieceCount(board, seat) {
	return board.reduce((n, p) => n + (p?.seat === seat ? 1 : 0), 0);
}
function sameMove$1(a, b) {
	return a.from === b.from && a.path.length === b.path.length && a.path.every((x, i) => x === b.path[i]);
}
function clone(s) {
	return {
		...s,
		board: s.board.slice(),
		mines: s.mines.map((m) => m.slice()),
		planted: s.planted.map((m) => m.slice()),
		blown: s.blown.slice(),
		shieldUsed: s.shieldUsed.slice(),
		shielded: s.shielded.slice()
	};
}
/** Ends the turn: hands over, checks for a win or draw. */
function finishTurn(s, mover, events) {
	const next = (mover + 1) % 2;
	s.turn = next;
	s.shielded[next] = null;
	if (pieceCount(s.board, mover) === 0) s.result = {
		kind: "won",
		winners: [next]
	};
	else if (pieceCount(s.board, next) === 0) s.result = {
		kind: "won",
		winners: [mover]
	};
	else if (s.pliesSinceCapture >= 80) s.result = { kind: "draw" };
	else if (legalMoves$21(s).length === 0) s.result = {
		kind: "won",
		winners: [mover]
	};
	if (s.result.kind === "won") events.push({
		kind: "win",
		winners: s.result.winners
	});
}
/** Moves without mines. Used by play (before the mine check) and by the computer's lookahead. */
function moveCore(state, seat, move) {
	const s = clone(state);
	const piece = s.board[move.from];
	const to = move.path[move.path.length - 1];
	s.board[move.from] = null;
	for (const c of move.captures) s.board[c] = null;
	const crowned = !piece.king && rowOf(to) === kingRow(seat);
	s.board[to] = {
		seat,
		king: piece.king || crowned
	};
	s.pliesSinceCapture = move.captures.length ? 0 : s.pliesSinceCapture + 1;
	s.lastMove = move;
	const events = [{
		kind: "move",
		seat,
		from: move.from,
		to,
		captures: move.captures.length
	}];
	if (move.captures.length) events.push({
		kind: "capture",
		seat,
		squares: move.captures
	});
	if (crowned) events.push({
		kind: "crown",
		seat,
		square: to
	});
	return {
		s,
		events,
		crowned
	};
}
function plant(state, seat, move) {
	if (!toPlant(state).includes(seat)) throw new Error("Your mines are already planted.");
	const allowed = plantSquares(seat);
	const squares = [...new Set(move.squares)];
	if (squares.length !== 2 || !squares.every((sq) => Number.isInteger(sq) && allowed.includes(sq))) throw new Error(`Pick 2 dark squares in your own half.`);
	const s = clone(state);
	s.planted[seat] = squares.sort((a, b) => a - b);
	s.mines[seat] = s.planted[seat].slice();
	const events = [{
		kind: "planted",
		seat
	}];
	if (toPlant(s).length === 0) {
		s.phase = "play";
		events.push({ kind: "start" });
	}
	return {
		state: s,
		events
	};
}
function applyMove$24(state, seat, move, _rng) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (isPlant(move)) return plant(state, seat, move);
	if (state.phase !== "play") throw new Error("Plant your mines first.");
	if (seat !== state.turn) throw new Error("not your turn");
	const legal = legalMoves$21(state).find((m) => sameMove$1(m, move));
	if (!legal) throw new Error("illegal move");
	const { s, events } = moveCore(state, seat, legal);
	const to = legal.path[legal.path.length - 1];
	if (move.shield && state.variant === "modern") {
		if (state.shieldUsed[seat]) throw new Error("Your shield is already used.");
		s.shieldUsed[seat] = true;
		s.shielded[seat] = to;
		events.push({
			kind: "shield",
			seat,
			square: to
		});
	}
	const planter = (seat + 1) % 2;
	const mineIdx = s.mines[planter].indexOf(to);
	if (mineIdx >= 0) {
		s.mines[planter].splice(mineIdx, 1);
		s.blown.push(to);
		if (s.shielded[seat] === to) events.push({
			kind: "mine-blocked",
			seat,
			square: to
		});
		else {
			s.board[to] = null;
			events.push({
				kind: "mine",
				seat,
				square: to
			});
		}
	}
	finishTurn(s, seat, events);
	return {
		state: s,
		events
	};
}
function onTimeout$21(state, seat) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	if (state.phase === "plant") return toPlant(state).includes(seat) ? plant(state, seat, randomPlant(seat, cryptoRng())) : {
		state,
		events: []
	};
	if (seat !== state.turn) return {
		state,
		events: []
	};
	const s = clone(state);
	s.pliesSinceCapture += 1;
	const events = [];
	finishTurn(s, seat, events);
	return {
		state: s,
		events
	};
}
function evaluate$2(board, seat) {
	let score = 0;
	for (let sq = 0; sq < 64; sq++) {
		const p = board[sq];
		if (!p) continue;
		const advance = p.king ? 0 : p.seat === 0 ? 7 - rowOf(sq) : rowOf(sq);
		const centre = colOf(sq) >= 2 && colOf(sq) <= 5 && rowOf(sq) >= 2 && rowOf(sq) <= 5 ? 4 : 0;
		const backGuard = !p.king && rowOf(sq) === homeRow(p.seat) ? 6 : 0;
		const v = (p.king ? 175 : 100) + advance * 3 + centre + backGuard;
		score += p.seat === seat ? v : -v;
	}
	return score;
}
function search$2(s, depth, alpha, beta, me) {
	const moves = legalMoves$21(s);
	if (moves.length === 0) return s.turn === me ? -1e5 - depth : 1e5 + depth;
	if (depth === 0) return evaluate$2(s.board, me);
	const maximizing = s.turn === me;
	let best = maximizing ? -1e400 : 1e400;
	for (const m of moves) {
		const { s: next } = moveCore(s, s.turn, m);
		next.turn = (s.turn + 1) % 2;
		next.shielded = [null, null];
		const v = search$2(next, depth - 1, alpha, beta, me);
		if (maximizing) {
			best = Math.max(best, v);
			alpha = Math.max(alpha, v);
		} else {
			best = Math.min(best, v);
			beta = Math.min(beta, v);
		}
		if (beta <= alpha) break;
	}
	return best;
}
/** Would the piece that `m` moves be jumpable on the reply? */
function exposed(s, seat, m) {
	const { s: next } = moveCore(s, seat, m);
	next.turn = (seat + 1) % 2;
	next.shielded = [null, null];
	const to = m.path[m.path.length - 1];
	return legalMoves$21(next).some((r) => r.captures.includes(to));
}
function chooseMove$22(s, seat, level, rng) {
	if (s.phase === "plant") return randomPlant(seat, rng);
	const moves = legalMoves$21(s, seat);
	if (moves.length === 0) throw new Error("no legal moves");
	let pick;
	if (level === "simple") {
		const most = Math.max(...moves.map((m) => m.captures.length));
		const pool = most > 0 ? moves.filter((m) => m.captures.length === most) : moves;
		pick = pool[randomInt(rng, pool.length)];
	} else {
		let best = -1e400;
		let picks = [];
		for (const m of moves) {
			const { s: next } = moveCore(s, seat, m);
			next.turn = (seat + 1) % 2;
			next.shielded = [null, null];
			const v = search$2(next, 4, -1e400, 1e400, seat);
			if (v > best) {
				best = v;
				picks = [m];
			} else if (v === best) picks.push(m);
		}
		pick = picks[randomInt(rng, picks.length)];
	}
	return s.variant === "modern" && !s.shieldUsed[seat] && (pick.captures.length > 0 || s.board[pick.from].king) && exposed(s, seat, pick) ? {
		...pick,
		shield: true
	} : pick;
}
var checkersRules = {
	id: "checkers",
	minPlayers: 2,
	maxPlayers: 2,
	setup: (_players, options) => createState$22(options.variant),
	currentSeat: (s) => s.result.kind !== "playing" ? null : s.phase === "plant" ? toPlant(s)[0] ?? null : s.turn,
	canMove: (s, seat) => s.result.kind === "playing" && (s.phase === "plant" ? toPlant(s).includes(seat) : s.turn === seat),
	legalMoves: (s, seat) => s.phase === "plant" ? toPlant(s).includes(seat) ? [{
		kind: "plant",
		squares: plantSquares(seat).slice(0, 2)
	}] : [] : legalMoves$21(s, seat),
	applyMove: applyMove$24,
	onTimeout: onTimeout$21,
	status: (s) => s.result,
	chooseMove: chooseMove$22
};
var MILLS = (() => {
	const m = [];
	for (let ring = 0; ring < 3; ring++) {
		const o = ring * 8;
		for (let side = 0; side < 4; side++) m.push([
			o + side * 2,
			o + side * 2 + 1,
			o + (side * 2 + 2) % 8
		]);
	}
	for (const k of [
		1,
		3,
		5,
		7
	]) m.push([
		k,
		k + 8,
		k + 16
	]);
	return m;
})();
var ADJ = (() => {
	const adj = Array.from({ length: 24 }, () => []);
	const link = (a, b) => {
		adj[a].push(b);
		adj[b].push(a);
	};
	for (let ring = 0; ring < 3; ring++) for (let k = 0; k < 8; k++) link(ring * 8 + k, ring * 8 + (k + 1) % 8);
	for (const k of [
		1,
		3,
		5,
		7
	]) {
		link(k, k + 8);
		link(k + 8, k + 16);
	}
	return adj;
})();
function createState$21() {
	return {
		points: Array(24).fill(null),
		inHand: [9, 9],
		turn: 0,
		pliesSinceRemoval: 0,
		lastMove: null,
		result: { kind: "playing" }
	};
}
function onBoard(s, seat) {
	return s.points.reduce((n, p) => n + (p === seat ? 1 : 0), 0);
}
function phaseOf(s, seat) {
	if (s.inHand[seat] > 0) return "placing";
	return onBoard(s, seat) === 3 ? "flying" : "moving";
}
function inMill(points, p) {
	const who = points[p];
	if (who === null || who === void 0) return false;
	return MILLS.some((m) => m.includes(p) && m.every((q) => points[q] === who));
}
/** Points the mover may remove after making a mill. */
function removable(points, victim) {
	const theirs = points.flatMap((v, i) => v === victim ? [i] : []);
	const free = theirs.filter((p) => !inMill(points, p));
	return free.length ? free : theirs;
}
/** Piece moves before any removal: [from, to] pairs (from null = place). */
function baseMoves(s, seat) {
	const empty = s.points.flatMap((v, i) => v === null ? [i] : []);
	const phase = phaseOf(s, seat);
	if (phase === "placing") return empty.map((to) => [null, to]);
	const out = [];
	s.points.forEach((v, from) => {
		if (v !== seat) return;
		const targets = phase === "flying" ? empty : ADJ[from].filter((q) => s.points[q] === null);
		for (const to of targets) out.push([from, to]);
	});
	return out;
}
function makesMill(points, seat, from, to) {
	const next = points.slice();
	if (from !== null) next[from] = null;
	next[to] = seat;
	return inMill(next, to);
}
function legalMoves$20(s, seat = s.turn) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	const out = [];
	for (const [from, to] of baseMoves(s, seat)) {
		if (!makesMill(s.points, seat, from, to)) {
			out.push({
				from,
				to,
				remove: null
			});
			continue;
		}
		const next = s.points.slice();
		if (from !== null) next[from] = null;
		next[to] = seat;
		const victims = removable(next, 1 - seat);
		if (victims.length === 0) out.push({
			from,
			to,
			remove: null
		});
		for (const r of victims) out.push({
			from,
			to,
			remove: r
		});
	}
	return out;
}
function sameMove(a, b) {
	return a.from === b.from && a.to === b.to && a.remove === b.remove;
}
function rawApply(state, seat, move) {
	const s = {
		...state,
		points: state.points.slice(),
		inHand: state.inHand.slice()
	};
	if (move.from === null) s.inHand[seat]--;
	else s.points[move.from] = null;
	s.points[move.to] = seat;
	if (move.remove !== null) s.points[move.remove] = null;
	s.pliesSinceRemoval = move.remove !== null ? 0 : s.pliesSinceRemoval + 1;
	s.lastMove = move;
	s.turn = 1 - seat;
	return s;
}
function settle$3(s, mover) {
	const opp = 1 - mover;
	if (onBoard(s, opp) + s.inHand[opp] < 3) s.result = {
		kind: "won",
		winners: [mover]
	};
	else if (legalMoves$20(s, opp).length === 0) s.result = {
		kind: "won",
		winners: [mover]
	};
	else if (s.pliesSinceRemoval >= 100) s.result = { kind: "draw" };
}
function applyMove$23(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("not your turn");
	if (!legalMoves$20(state).some((m) => sameMove(m, move))) throw new Error("illegal move");
	const s = rawApply(state, seat, move);
	const events = [{
		kind: move.from === null ? "place" : "move",
		seat,
		from: move.from,
		to: move.to
	}];
	if (move.remove !== null) events.push({
		kind: "mill",
		seat,
		at: move.to
	}, {
		kind: "remove",
		seat,
		point: move.remove
	});
	settle$3(s, seat);
	if (s.result.kind === "won") events.push({
		kind: "win",
		winners: s.result.winners
	});
	return {
		state: s,
		events
	};
}
function onTimeout$20(state, seat) {
	if (seat !== state.turn || state.result.kind !== "playing") return {
		state,
		events: []
	};
	const s = {
		...state,
		turn: 1 - seat,
		pliesSinceRemoval: state.pliesSinceRemoval + 1
	};
	if (legalMoves$20(s).length === 0) s.result = {
		kind: "won",
		winners: [seat]
	};
	return {
		state: s,
		events: []
	};
}
/** Moves that make a mill right now. */
function millMoves(s, seat) {
	return legalMoves$20(s, seat).filter((m) => makesMill(s.points, seat, m.from, m.to));
}
function evaluate$1(s, me) {
	if (s.result.kind === "won") return s.result.winners[0] === me ? 1e5 : -1e5;
	let score = 0;
	for (const seat of [0, 1]) {
		const sign = seat === me ? 1 : -1;
		score += sign * (onBoard(s, seat) + s.inHand[seat]) * 100;
		for (const m of MILLS) {
			const mine = m.filter((p) => s.points[p] === seat).length;
			const empty = m.filter((p) => s.points[p] === null).length;
			if (mine === 2 && empty === 1) score += sign * 18;
			if (mine === 3) score += sign * 10;
		}
		if (phaseOf(s, seat) === "moving") score += sign * Math.min(baseMoves(s, seat).length, 10) * 3;
	}
	return score;
}
function search$1(s, depth, alpha, beta, me) {
	if (depth === 0 || s.result.kind !== "playing") return evaluate$1(s, me);
	const moves = legalMoves$20(s);
	const maximizing = s.turn === me;
	let best = maximizing ? -1e400 : 1e400;
	for (const m of moves) {
		const next = rawApply(s, s.turn, m);
		settle$3(next, s.turn);
		const v = search$1(next, depth - 1, alpha, beta, me);
		if (maximizing) {
			best = Math.max(best, v);
			alpha = Math.max(alpha, v);
		} else {
			best = Math.min(best, v);
			beta = Math.min(beta, v);
		}
		if (beta <= alpha) break;
	}
	return best;
}
function chooseMove$21(s, seat, level, rng) {
	const moves = legalMoves$20(s, seat);
	if (moves.length === 0) throw new Error("no legal moves");
	if (level === "simple") {
		const mills = millMoves(s, seat);
		const pool = mills.length ? mills : moves;
		return pool[randomInt(rng, pool.length)];
	}
	let best = -1e400;
	let picks = [];
	const depth = phaseOf(s, seat) === "flying" || phaseOf(s, 1 - seat) === "flying" ? 2 : 3;
	for (const m of moves) {
		const next = rawApply(s, seat, m);
		settle$3(next, seat);
		const v = search$1(next, depth - 1, -1e400, 1e400, seat) + (m.remove !== null ? 5 : 0);
		if (v > best) {
			best = v;
			picks = [m];
		} else if (v === best) picks.push(m);
	}
	return picks[randomInt(rng, picks.length)];
}
var morrisRules = {
	id: "morris",
	minPlayers: 2,
	maxPlayers: 2,
	setup: () => createState$21(),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => legalMoves$20(s, seat),
	applyMove: (s, seat, m) => applyMove$23(s, seat, m),
	onTimeout: onTimeout$20,
	status: (s) => s.result,
	chooseMove: chooseMove$21
};
function createState$20() {
	return {
		cells: Array(42).fill(null),
		turn: 0,
		lastCell: null,
		line: [],
		result: { kind: "playing" }
	};
}
/** The cell a disc dropped in `col` lands on, or -1 if the column is full. */
function dropCell(cells, col) {
	for (let r = 5; r >= 0; r--) if (cells[r * 7 + col] === null) return r * 7 + col;
	return -1;
}
function legalMoves$19(s, seat = s.turn) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	return Array.from({ length: 7 }, (_, c) => c).filter((c) => s.cells[c] === null);
}
var DIRS = [
	[0, 1],
	[1, 0],
	[1, 1],
	[1, -1]
];
/** The winning line through `cell`, if its disc makes four. */
function lineThrough(cells, cell) {
	const who = cells[cell];
	if (who === null || who === void 0) return [];
	const r0 = Math.floor(cell / 7);
	const c0 = cell % 7;
	for (const [dr, dc] of DIRS) {
		const line = [cell];
		for (const sign of [1, -1]) {
			let r = r0 + dr * sign;
			let c = c0 + dc * sign;
			while (r >= 0 && r < 6 && c >= 0 && c < 7 && cells[r * 7 + c] === who) {
				line.push(r * 7 + c);
				r += dr * sign;
				c += dc * sign;
			}
		}
		if (line.length >= 4) return line.sort((a, b) => a - b);
	}
	return [];
}
function applyMove$22(state, seat, col) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("not your turn");
	if (!Number.isInteger(col) || col < 0 || col >= 7) throw new Error("bad column");
	const cell = dropCell(state.cells, col);
	if (cell < 0) throw new Error("column full");
	const cells = state.cells.slice();
	cells[cell] = seat;
	const line = lineThrough(cells, cell);
	const events = [{
		kind: "drop",
		seat,
		cell
	}];
	let result = { kind: "playing" };
	if (line.length) {
		result = {
			kind: "won",
			winners: [seat]
		};
		events.push({
			kind: "win",
			winners: [seat]
		});
	} else if (cells.every((c) => c !== null)) {
		result = { kind: "draw" };
		events.push({ kind: "draw" });
	}
	return {
		state: {
			cells,
			turn: (seat + 1) % 2,
			lastCell: cell,
			line,
			result
		},
		events
	};
}
/** Time ran out: the player loses that turn (brief default). */
function onTimeout$19(state, seat) {
	if (seat !== state.turn || state.result.kind !== "playing") return {
		state,
		events: []
	};
	return {
		state: {
			...state,
			turn: (seat + 1) % 2
		},
		events: []
	};
}
/** Centre columns first: better moves are searched first, so pruning bites. */
var ORDER = [
	3,
	2,
	4,
	1,
	5,
	0,
	6
];
function score$1(cells, me) {
	let total = 0;
	for (let r = 0; r < 6; r++) for (let c = 0; c < 7; c++) for (const [dr, dc] of DIRS) {
		const er = r + dr * 3;
		const ec = c + dc * 3;
		if (er < 0 || er >= 6 || ec < 0 || ec >= 7) continue;
		let mine = 0;
		let theirs = 0;
		for (let k = 0; k < 4; k++) {
			const v = cells[(r + dr * k) * 7 + c + dc * k];
			if (v === me) mine++;
			else if (v !== null) theirs++;
		}
		if (theirs === 0) total += mine === 3 ? 5 : mine === 2 ? 2 : 0;
		if (mine === 0) total -= theirs === 3 ? 6 : theirs === 2 ? 2 : 0;
	}
	for (let r = 0; r < 6; r++) {
		const v = cells[r * 7 + 3];
		if (v === me) total += 3;
		else if (v !== null) total -= 3;
	}
	return total;
}
function search(cells, turn, me, depth, alpha, beta) {
	const cols = ORDER.filter((c) => cells[c] === null);
	if (cols.length === 0) return 0;
	if (depth === 0) return score$1(cells, me);
	let best = turn === me ? -1e400 : 1e400;
	for (const col of cols) {
		const cell = dropCell(cells, col);
		cells[cell] = turn;
		const v = lineThrough(cells, cell).length > 0 ? turn === me ? 1e4 + depth : -1e4 - depth : search(cells, (turn + 1) % 2, me, depth - 1, alpha, beta);
		cells[cell] = null;
		if (turn === me) {
			best = Math.max(best, v);
			alpha = Math.max(alpha, v);
		} else {
			best = Math.min(best, v);
			beta = Math.min(beta, v);
		}
		if (beta <= alpha) break;
	}
	return best;
}
function chooseMove$20(s, seat, level, rng) {
	const moves = legalMoves$19(s, seat);
	if (moves.length === 0) throw new Error("no legal moves");
	const cells = s.cells.slice();
	const wins = (col, who) => {
		const cell = dropCell(cells, col);
		cells[cell] = who;
		const w = lineThrough(cells, cell).length > 0;
		cells[cell] = null;
		return w;
	};
	const win = moves.find((c) => wins(c, seat));
	if (win !== void 0) return win;
	const block = moves.find((c) => wins(c, (seat + 1) % 2));
	if (block !== void 0) return block;
	if (level === "simple") return moves[randomInt(rng, moves.length)];
	let best = -1e400;
	let picks = [];
	for (const col of ORDER.filter((c) => moves.includes(c))) {
		const cell = dropCell(cells, col);
		cells[cell] = seat;
		const v = search(cells, (seat + 1) % 2, seat, 5, -1e400, 1e400);
		cells[cell] = null;
		if (v > best) {
			best = v;
			picks = [col];
		} else if (v === best) picks.push(col);
	}
	return picks[randomInt(rng, picks.length)];
}
var fourRules = {
	id: "four",
	minPlayers: 2,
	maxPlayers: 2,
	setup: () => createState$20(),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => legalMoves$19(s, seat),
	applyMove: (s, seat, move) => applyMove$22(s, seat, move),
	onTimeout: onTimeout$19,
	status: (s) => s.result,
	chooseMove: chooseMove$20
};
// src/games/ttt/rules.ts
function createState$19(players, variant = "classic") {
	const v = players > 2 ? "modern" : variant;
	const size = v === "classic" ? 3 : 6;
	return {
		variant: v,
		size,
		need: v === "classic" ? 3 : 4,
		players,
		cells: Array(size * size).fill(null),
		turn: 0,
		lastCell: null,
		line: [],
		result: { kind: "playing" }
	};
}
/** Every line of `need` cells on the board. */
var linesCache = /* @__PURE__ */ new Map();
function lines(size, need) {
	const key = `${size}/${need}`;
	const hit = linesCache.get(key);
	if (hit) return hit;
	const out = [];
	for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) for (const [dr, dc] of [
		[0, 1],
		[1, 0],
		[1, 1],
		[1, -1]
	]) {
		const er = r + dr * (need - 1);
		const ec = c + dc * (need - 1);
		if (er < 0 || er >= size || ec < 0 || ec >= size) continue;
		out.push(Array.from({ length: need }, (_, k) => (r + dr * k) * size + c + dc * k));
	}
	linesCache.set(key, out);
	return out;
}
function winLine(s, cells, cell) {
	const who = cells[cell];
	if (who === null || who === void 0) return [];
	return lines(s.size, s.need).find((l) => l.includes(cell) && l.every((i) => cells[i] === who)) ?? [];
}
function legalMoves$18(s, seat = s.turn) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	return s.cells.flatMap((c, i) => c === null ? [i] : []);
}
function applyMove$21(state, seat, cell) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("not your turn");
	if (!Number.isInteger(cell) || cell < 0 || cell >= state.cells.length || state.cells[cell] !== null) throw new Error("That square is taken.");
	const cells = state.cells.slice();
	cells[cell] = seat;
	const line = winLine(state, cells, cell);
	const events = [{
		kind: "mark",
		seat,
		cell
	}];
	let result = { kind: "playing" };
	if (line.length) {
		result = {
			kind: "won",
			winners: [seat]
		};
		events.push({
			kind: "win",
			winners: [seat]
		});
	} else if (cells.every((c) => c !== null)) {
		result = { kind: "draw" };
		events.push({ kind: "draw" });
	}
	return {
		state: {
			...state,
			cells,
			turn: (seat + 1) % state.players,
			lastCell: cell,
			line,
			result
		},
		events
	};
}
/** Time ran out: the player loses that turn. */
function onTimeout$18(state, seat) {
	if (seat !== state.turn || state.result.kind !== "playing") return {
		state,
		events: []
	};
	return {
		state: {
			...state,
			turn: (seat + 1) % state.players
		},
		events: [{
			kind: "timeout",
			seat
		}]
	};
}
function wins(s, cell, who) {
	const cells = s.cells.slice();
	cells[cell] = who;
	return winLine(s, cells, cell).length > 0;
}
/** Perfect play on the 3×3 board (two players). */
function minimax(s, cells, turn, me, depth) {
	let best = turn === me ? -1e400 : 1e400;
	let any = false;
	for (let i = 0; i < 9; i++) {
		if (cells[i] !== null) continue;
		any = true;
		cells[i] = turn;
		const v = winLine(s, cells, i).length ? turn === me ? 10 - depth : depth - 10 : minimax(s, cells, (turn + 1) % 2, me, depth + 1);
		cells[i] = null;
		best = turn === me ? Math.max(best, v) : Math.min(best, v);
	}
	return any ? best : 0;
}
/** How good a cell is: lines it builds for `me` and lines it breaks for others. */
function cellValue(s, cell, me) {
	let v = 0;
	for (const l of lines(s.size, s.need)) {
		if (!l.includes(cell)) continue;
		const owners = new Set(l.map((i) => s.cells[i]).filter((x) => x !== null));
		const mine = l.filter((i) => s.cells[i] === me).length;
		if (owners.size === 0) v += 1;
		else if (owners.size === 1 && owners.has(me)) v += 4 ** mine;
		else if (owners.size === 1) {
			const theirs = l.filter((i) => s.cells[i] !== null).length;
			v += .8 * 4 ** theirs;
		}
	}
	return v;
}
function chooseMove$19(s, seat, level, rng) {
	const moves = legalMoves$18(s, seat);
	if (moves.length === 0) throw new Error("no legal moves");
	const pick = (xs) => xs[randomInt(rng, xs.length)];
	const win = moves.filter((c) => wins(s, c, seat));
	if (win.length) return pick(win);
	for (let k = 1; k < s.players; k++) {
		const block = moves.filter((c) => wins(s, c, (seat + k) % s.players));
		if (block.length) return pick(block);
	}
	if (level === "simple") return pick(moves);
	if (s.variant === "classic" && s.players === 2) {
		const cells = s.cells.slice();
		let best = -1e400;
		let top = [];
		for (const c of moves) {
			cells[c] = seat;
			const v = minimax(s, cells, (seat + 1) % 2, seat, 1);
			cells[c] = null;
			if (v > best) [best, top] = [v, [c]];
			else if (v === best) top.push(c);
		}
		return pick(top);
	}
	const scored = moves.map((c) => ({
		c,
		v: cellValue(s, c, seat)
	}));
	const best = Math.max(...scored.map((x) => x.v));
	return pick(scored.filter((x) => x.v >= best - 1e-9).map((x) => x.c));
}
var tttRules = {
	id: "ttt",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, o) => createState$19(players, o?.variant ?? "classic"),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => legalMoves$18(s, seat),
	applyMove: (s, seat, move) => applyMove$21(s, seat, move),
	onTimeout: onTimeout$18,
	status: (s) => s.result,
	chooseMove: chooseMove$19
};
/** Absolute squares where pieces cannot be captured: starts and stars. */
var SAFE = /* @__PURE__ */ new Set([
	0,
	8,
	13,
	21,
	26,
	34,
	39,
	47
]);
/** Two players sit opposite each other. */
function armsFor(players) {
	return players === 2 ? [0, 2] : Array.from({ length: players }, (_, i) => i);
}
function createState$18(players) {
	if (players < 2 || players > 4) throw new Error("Ludi needs 2–4 players");
	return {
		players,
		arms: armsFor(players),
		pieces: Array.from({ length: players }, () => [
			-1,
			-1,
			-1,
			-1
		]),
		turn: 0,
		phase: "roll",
		die: null,
		sixes: 0,
		last: null,
		result: { kind: "playing" }
	};
}
/** The absolute track square of a piece, or null when it is off the shared track. */
function square(arm, pos) {
	return pos >= 0 && pos <= 50 ? (arm * 13 + pos) % 52 : null;
}
/** Where a piece would land with this roll, or null if it cannot move. */
function target(pos, die) {
	if (pos === -1) return die === 6 ? 0 : null;
	if (pos === 56) return null;
	return pos + die <= 56 ? pos + die : null;
}
function movable(s, seat) {
	if (s.phase !== "move" || s.die === null || seat !== s.turn) return [];
	return s.pieces[seat].flatMap((p, i) => target(p, s.die) !== null ? [i] : []);
}
function legalMoves$17(s, seat) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	if (s.phase === "roll") return [{ kind: "roll" }];
	return movable(s, seat).map((piece) => ({
		kind: "move",
		piece
	}));
}
var next$1 = (s, seat) => (seat + 1) % s.players;
function applyMove$20(state, seat, move, rng) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("not your turn");
	const events = [];
	if (move?.kind === "roll") {
		if (state.phase !== "roll") throw new Error("Move a piece first.");
		const die = 1 + randomInt(rng, 6);
		const sixes = die === 6 ? state.sixes + 1 : 0;
		events.push({
			kind: "roll",
			seat,
			die
		});
		if (sixes === 3) {
			events.push({
				kind: "threesixes",
				seat
			});
			return {
				state: {
					...state,
					die,
					sixes: 0,
					phase: "roll",
					turn: next$1(state, seat)
				},
				events
			};
		}
		const s = {
			...state,
			die,
			sixes,
			phase: "move"
		};
		if (movable(s, seat).length === 0) {
			events.push({
				kind: "nomove",
				seat
			});
			return {
				state: {
					...s,
					phase: "roll",
					sixes: die === 6 ? sixes : 0,
					turn: die === 6 ? seat : next$1(state, seat)
				},
				events
			};
		}
		return {
			state: s,
			events
		};
	}
	if (move?.kind !== "move") throw new Error("bad move");
	if (state.phase !== "move" || state.die === null) throw new Error("Roll first.");
	const from = state.pieces[seat][move.piece];
	const to = from === void 0 ? null : target(from, state.die);
	if (from === void 0 || to === null) throw new Error("That piece cannot move.");
	const pieces = state.pieces.map((p) => [...p]);
	pieces[seat][move.piece] = to;
	const captured = [];
	const sq = square(state.arms[seat], to);
	if (sq !== null && !SAFE.has(sq)) pieces.forEach((ps, other) => {
		if (other === seat) return;
		ps.forEach((p, i) => {
			if (square(state.arms[other], p) === sq) {
				ps[i] = -1;
				captured.push({
					seat: other,
					piece: i
				});
			}
		});
	});
	events.push({
		kind: from === -1 ? "enter" : to === 56 ? "home" : "move",
		seat,
		piece: move.piece,
		from,
		to
	});
	if (captured.length) events.push({
		kind: "capture",
		seat,
		captured
	});
	const last = {
		seat,
		piece: move.piece,
		from,
		to,
		captured
	};
	if (pieces[seat].every((p) => p === 56)) {
		events.push({
			kind: "win",
			winners: [seat]
		});
		return {
			state: {
				...state,
				pieces,
				phase: "roll",
				last,
				result: {
					kind: "won",
					winners: [seat]
				}
			},
			events
		};
	}
	const again = state.die === 6;
	return {
		state: {
			...state,
			pieces,
			phase: "roll",
			last,
			sixes: again ? state.sixes : 0,
			turn: again ? seat : next$1(state, seat)
		},
		events
	};
}
/** Time ran out: the player loses the turn. */
function onTimeout$17(state, seat) {
	if (seat !== state.turn || state.result.kind !== "playing") return {
		state,
		events: []
	};
	return {
		state: {
			...state,
			phase: "roll",
			sixes: 0,
			turn: next$1(state, seat)
		},
		events: [{
			kind: "timeout",
			seat
		}]
	};
}
/** Can another player's piece reach `sq` with one roll? */
function threatened(s, seat, sq, pieces) {
	if (SAFE.has(sq)) return false;
	return pieces.some((ps, other) => {
		if (other === seat) return false;
		return ps.some((p) => {
			const at = square(s.arms[other], p);
			if (at === null) return false;
			const gap = (sq - at + 52) % 52;
			return gap >= 1 && gap <= 6 && p + gap <= 50;
		});
	});
}
function chooseMove$18(s, seat, level, rng) {
	const moves = legalMoves$17(s, seat);
	if (moves.length === 0) throw new Error("no legal moves");
	if (moves[0].kind === "roll" || level === "simple") return moves[randomInt(rng, moves.length)];
	const arm = s.arms[seat];
	let best = -1e400;
	let picks = [];
	for (const m of moves) {
		const from = s.pieces[seat][m.piece];
		const to = target(from, s.die);
		const after = s.pieces.map((p) => [...p]);
		after[seat][m.piece] = to;
		const sq = square(arm, to);
		let v = to - Math.max(from, 0);
		if (to === 56) v += 60;
		if (from === -1) v += 35;
		if (sq !== null && !SAFE.has(sq) && s.pieces.some((ps, o) => o !== seat && ps.some((p) => square(s.arms[o], p) === sq))) v += 80;
		if (to > 50) v += 20;
		const fromSq = square(arm, from);
		if (fromSq !== null && threatened(s, seat, fromSq, s.pieces)) v += 25;
		if (sq !== null && threatened(s, seat, sq, after)) v -= 30;
		if (sq !== null && SAFE.has(sq)) v += 10;
		if (v > best) [best, picks] = [v, [m]];
		else if (v === best) picks.push(m);
	}
	return picks[randomInt(rng, picks.length)];
}
var ludiRules = {
	id: "ludi",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players) => createState$18(players),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: legalMoves$17,
	applyMove: applyMove$20,
	onTimeout: onTimeout$17,
	status: (s) => s.result,
	chooseMove: chooseMove$18
};
// src/games/timecapsule/events.ts
var EVENTS = [
	{
		"y": 1985,
		"cat": "Tech",
		"t": "The Nintendo Entertainment System launches in North America",
		"v": 400,
		"note": "Test-launched in New York in October 1985.",
		"era": "classic"
	},
	{
		"y": 1985,
		"cat": "Tech",
		"t": "Microsoft releases Windows 1.0",
		"v": 600,
		"note": "November 1985.",
		"era": "classic"
	},
	{
		"y": 1989,
		"cat": "Tech",
		"t": "The original Game Boy goes on sale in North America",
		"v": 400,
		"note": "Came bundled with Tetris.",
		"era": "classic"
	},
	{
		"y": 1989,
		"cat": "Tech",
		"t": "The Sega Genesis launches in North America",
		"v": 600,
		"note": "August 1989, two years before the Super Nintendo.",
		"era": "classic"
	},
	{
		"y": 1991,
		"cat": "Tech",
		"t": "The Super Nintendo launches in North America",
		"v": 400,
		"note": "August 1991, bundled with Super Mario World.",
		"era": "classic"
	},
	{
		"y": 1991,
		"cat": "Games",
		"t": "Sonic the Hedgehog makes his first video game appearance",
		"v": 400,
		"note": "Sega Genesis, June 1991.",
		"era": "classic"
	},
	{
		"y": 1991,
		"cat": "Games",
		"t": "Street Fighter II hits arcades",
		"v": 600,
		"note": "February 1991.",
		"era": "classic"
	},
	{
		"y": 1992,
		"cat": "Games",
		"t": "Mortal Kombat hits arcades",
		"v": 600,
		"note": "October 1992. Its violence helped create the ESRB ratings in 1994.",
		"era": "classic"
	},
	{
		"y": 1995,
		"cat": "Tech",
		"t": "Windows 95 launches with the Start button",
		"v": 200,
		"note": "August 24, 1995. Commercial used the Rolling Stones' \"Start Me Up.\"",
		"era": "classic"
	},
	{
		"y": 1995,
		"cat": "Tech",
		"t": "The Sony PlayStation launches in North America",
		"v": 400,
		"note": "September 9, 1995, priced at $299.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "Tech",
		"t": "The Nintendo 64 launches in North America",
		"v": 400,
		"note": "September 1996 with Super Mario 64.",
		"era": "classic"
	},
	{
		"y": 1997,
		"cat": "Games",
		"t": "GoldenEye 007 comes out on the Nintendo 64",
		"v": 600,
		"note": "August 1997.",
		"era": "classic"
	},
	{
		"y": 1997,
		"cat": "Tech",
		"t": "DVD players go on sale in the United States",
		"v": 600,
		"note": "March 1997.",
		"era": "classic"
	},
	{
		"y": 1997,
		"cat": "Tech",
		"t": "AOL Instant Messenger (AIM) launches",
		"v": 600,
		"note": "May 1997.",
		"era": "classic"
	},
	{
		"y": 1998,
		"cat": "Tech",
		"t": "Google is founded in a Menlo Park garage",
		"v": 400,
		"note": "September 1998, by Larry Page and Sergey Brin.",
		"era": "classic"
	},
	{
		"y": 1998,
		"cat": "Games",
		"t": "Pokémon Red and Blue come out in North America",
		"v": 400,
		"note": "September 1998.",
		"era": "classic"
	},
	{
		"y": 1998,
		"cat": "Tech",
		"t": "The candy-colored iMac G3 is released",
		"v": 600,
		"note": "August 1998, in Bondi Blue.",
		"era": "classic"
	},
	{
		"y": 1999,
		"cat": "Tech",
		"t": "Napster launches and music sharing explodes",
		"v": 400,
		"note": "June 1999.",
		"era": "classic"
	},
	{
		"y": 2e3,
		"cat": "Tech",
		"t": "The PlayStation 2 launches in North America",
		"v": 400,
		"note": "October 2000. Best-selling console ever.",
		"era": "classic"
	},
	{
		"y": 2e3,
		"cat": "Games",
		"t": "The Sims is released",
		"v": 600,
		"note": "February 2000.",
		"era": "classic"
	},
	{
		"y": 2001,
		"cat": "Tech",
		"t": "Apple unveils the first iPod",
		"v": 200,
		"note": "\"1,000 songs in your pocket,\" October 2001.",
		"era": "classic"
	},
	{
		"y": 2001,
		"cat": "Tech",
		"t": "The original Xbox launches",
		"v": 400,
		"note": "November 2001 with Halo: Combat Evolved.",
		"era": "classic"
	},
	{
		"y": 2001,
		"cat": "Tech",
		"t": "Wikipedia goes online",
		"v": 600,
		"note": "January 15, 2001.",
		"era": "classic"
	},
	{
		"y": 2001,
		"cat": "Games",
		"t": "Grand Theft Auto III is released",
		"v": 600,
		"note": "October 2001.",
		"era": "classic"
	},
	{
		"y": 2003,
		"cat": "Tech",
		"t": "MySpace launches",
		"v": 400,
		"note": "August 2003. Tom was everyone's first friend.",
		"era": "classic"
	},
	{
		"y": 2004,
		"cat": "Tech",
		"t": "\"TheFacebook\" launches at Harvard",
		"v": 200,
		"note": "February 2004.",
		"era": "classic"
	},
	{
		"y": 2004,
		"cat": "Tech",
		"t": "Gmail launches on April Fools' Day",
		"v": 600,
		"note": "April 1, 2004, invite-only with 1 GB of storage.",
		"era": "classic"
	},
	{
		"y": 2004,
		"cat": "Tech",
		"t": "The Motorola Razr V3 flip phone is released",
		"v": 400,
		"note": "Late 2004.",
		"era": "classic"
	},
	{
		"y": 2004,
		"cat": "Games",
		"t": "World of Warcraft launches",
		"v": 600,
		"note": "November 2004.",
		"era": "classic"
	},
	{
		"y": 2005,
		"cat": "Tech",
		"t": "The first YouTube video, \"Me at the zoo,\" is uploaded",
		"v": 400,
		"note": "April 23, 2005.",
		"era": "classic"
	},
	{
		"y": 2005,
		"cat": "Tech",
		"t": "The Xbox 360 launches",
		"v": 400,
		"note": "November 2005.",
		"era": "classic"
	},
	{
		"y": 2006,
		"cat": "Tech",
		"t": "Twitter sends its first tweet",
		"v": 400,
		"note": "March 2006, by Jack Dorsey.",
		"era": "classic"
	},
	{
		"y": 2006,
		"cat": "Tech",
		"t": "The Nintendo Wii launches",
		"v": 200,
		"note": "November 2006. Wii Sports was in the box.",
		"era": "classic"
	},
	{
		"y": 2007,
		"cat": "Tech",
		"t": "The first iPhone goes on sale",
		"v": 200,
		"note": "June 29, 2007.",
		"era": "classic"
	},
	{
		"y": 2007,
		"cat": "Tech",
		"t": "Netflix starts streaming movies online",
		"v": 600,
		"note": "January 2007. It had mailed DVDs since 1998.",
		"era": "classic"
	},
	{
		"y": 2008,
		"cat": "Tech",
		"t": "Apple's App Store opens",
		"v": 400,
		"note": "July 2008 with about 500 apps.",
		"era": "classic"
	},
	{
		"y": 2009,
		"cat": "Games",
		"t": "Angry Birds is released",
		"v": 400,
		"note": "December 2009, first on iPhone.",
		"era": "classic"
	},
	{
		"y": 2010,
		"cat": "Tech",
		"t": "The first iPad goes on sale",
		"v": 200,
		"note": "April 2010.",
		"era": "classic"
	},
	{
		"y": 2010,
		"cat": "Tech",
		"t": "Instagram launches",
		"v": 400,
		"note": "October 2010, iPhone only.",
		"era": "classic"
	},
	{
		"y": 2011,
		"cat": "Tech",
		"t": "Snapchat launches (first called Picaboo)",
		"v": 600,
		"note": "July 2011.",
		"era": "classic"
	},
	{
		"y": 1997,
		"cat": "Tech",
		"t": "Netflix is founded as a DVD-by-mail company",
		"v": 600,
		"note": "Founded August 1997; DVD rentals began in 1998.",
		"era": "classic"
	},
	{
		"y": 1995,
		"cat": "Tech",
		"t": "Amazon.com opens for business, selling books",
		"v": 600,
		"note": "July 1995.",
		"era": "classic"
	},
	{
		"y": 1995,
		"cat": "Tech",
		"t": "eBay is founded (originally AuctionWeb)",
		"v": 600,
		"note": "September 1995. The first item sold was a broken laser pointer.",
		"era": "classic"
	},
	{
		"y": 1990,
		"cat": "Science",
		"t": "The Hubble Space Telescope is launched",
		"v": 400,
		"note": "April 1990 aboard Space Shuttle Discovery.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "Science",
		"t": "Dolly the sheep, the first cloned mammal, is born",
		"v": 400,
		"note": "July 1996. Announced to the world in February 1997.",
		"era": "classic"
	},
	{
		"y": 1997,
		"cat": "Science",
		"t": "Mars Pathfinder lands its Sojourner rover on Mars",
		"v": 600,
		"note": "July 4, 1997.",
		"era": "classic"
	},
	{
		"y": 2006,
		"cat": "Science",
		"t": "Pluto is demoted to a dwarf planet",
		"v": 400,
		"note": "August 2006, by the International Astronomical Union.",
		"era": "classic"
	},
	{
		"y": 2011,
		"cat": "Science",
		"t": "The final Space Shuttle mission lands",
		"v": 600,
		"note": "Atlantis, July 2011.",
		"era": "classic"
	},
	{
		"y": 2003,
		"cat": "Science",
		"t": "The Human Genome Project is declared complete",
		"v": 600,
		"note": "April 2003.",
		"era": "classic"
	},
	{
		"y": 1993,
		"cat": "Toys",
		"t": "Beanie Babies are introduced by Ty",
		"v": 400,
		"note": "The \"Original Nine\" came out in 1993.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "Toys",
		"t": "Tickle Me Elmo causes holiday shopping stampedes",
		"v": 200,
		"note": "Christmas 1996.",
		"era": "classic"
	},
	{
		"y": 1998,
		"cat": "Toys",
		"t": "Furby is released",
		"v": 200,
		"note": "October 1998.",
		"era": "classic"
	},
	{
		"y": 1997,
		"cat": "Toys",
		"t": "Tamagotchi virtual pets arrive in the United States",
		"v": 400,
		"note": "May 1997. Launched in Japan in 1996.",
		"era": "classic"
	},
	{
		"y": 1999,
		"cat": "Toys",
		"t": "Pokémon trading cards are released in the United States",
		"v": 400,
		"note": "January 1999 by Wizards of the Coast.",
		"era": "classic"
	},
	{
		"y": 2001,
		"cat": "Toys",
		"t": "Bratz dolls are launched",
		"v": 600,
		"note": "June 2001.",
		"era": "classic"
	},
	{
		"y": 2e3,
		"cat": "Toys",
		"t": "The Razor kick scooter becomes the must-have toy",
		"v": 600,
		"note": "Its big year was 2000.",
		"era": "classic"
	},
	{
		"y": 1987,
		"cat": "Toys",
		"t": "The Teenage Mutant Ninja Turtles cartoon premieres",
		"v": 600,
		"note": "December 1987 as a five-part miniseries.",
		"era": "classic"
	},
	{
		"y": 1993,
		"cat": "TV",
		"t": "Mighty Morphin Power Rangers premieres in the US",
		"v": 400,
		"note": "August 1993.",
		"era": "classic"
	},
	{
		"y": 1990,
		"cat": "Toys",
		"t": "The Super Soaker water gun is introduced",
		"v": 600,
		"note": "1990, first sold as the \"Power Drencher.\"",
		"era": "classic"
	},
	{
		"y": 1989,
		"cat": "Toys",
		"t": "Reebok releases The Pump sneaker",
		"v": 600,
		"note": "November 1989.",
		"era": "classic"
	},
	{
		"y": 1985,
		"cat": "Style",
		"t": "Nike releases the first Air Jordan sneaker",
		"v": 400,
		"note": "The Air Jordan 1, 1985.",
		"era": "classic"
	},
	{
		"y": 1988,
		"cat": "Style",
		"t": "Nike debuts its \"Just Do It\" slogan",
		"v": 600,
		"note": "1988.",
		"era": "classic"
	},
	{
		"y": 2002,
		"cat": "Style",
		"t": "Crocs foam clogs debut",
		"v": 600,
		"note": "At a Florida boat show in 2002.",
		"era": "classic"
	},
	{
		"y": 2004,
		"cat": "Style",
		"t": "Yellow Livestrong wristbands become a craze",
		"v": 600,
		"note": "Launched May 2004.",
		"era": "classic"
	},
	{
		"y": 1985,
		"cat": "Movies",
		"t": "Back to the Future is released",
		"v": 200,
		"note": "July 1985.",
		"era": "classic"
	},
	{
		"y": 1986,
		"cat": "Movies",
		"t": "Top Gun is released",
		"v": 200,
		"note": "May 1986.",
		"era": "classic"
	},
	{
		"y": 1988,
		"cat": "Movies",
		"t": "Coming to America is released",
		"v": 200,
		"note": "June 1988.",
		"era": "classic"
	},
	{
		"y": 1989,
		"cat": "Movies",
		"t": "Do the Right Thing is released",
		"v": 400,
		"note": "Spike Lee, June 1989.",
		"era": "classic"
	},
	{
		"y": 1989,
		"cat": "Movies",
		"t": "Tim Burton's Batman, with Michael Keaton, is released",
		"v": 400,
		"note": "June 1989.",
		"era": "classic"
	},
	{
		"y": 1990,
		"cat": "Movies",
		"t": "Home Alone is released",
		"v": 200,
		"note": "November 1990.",
		"era": "classic"
	},
	{
		"y": 1990,
		"cat": "Movies",
		"t": "House Party, starring Kid 'n Play, is released",
		"v": 400,
		"note": "March 1990.",
		"era": "classic"
	},
	{
		"y": 1991,
		"cat": "Movies",
		"t": "Boyz n the Hood is released",
		"v": 400,
		"note": "July 1991.",
		"era": "classic"
	},
	{
		"y": 1991,
		"cat": "Movies",
		"t": "Terminator 2: Judgment Day is released",
		"v": 400,
		"note": "July 1991.",
		"era": "classic"
	},
	{
		"y": 1991,
		"cat": "Movies",
		"t": "Disney's animated Beauty and the Beast is released",
		"v": 400,
		"note": "November 1991.",
		"era": "classic"
	},
	{
		"y": 1992,
		"cat": "Movies",
		"t": "Disney's Aladdin is released",
		"v": 200,
		"note": "November 1992.",
		"era": "classic"
	},
	{
		"y": 1992,
		"cat": "Movies",
		"t": "The Bodyguard, with Whitney Houston, is released",
		"v": 400,
		"note": "November 1992.",
		"era": "classic"
	},
	{
		"y": 1993,
		"cat": "Movies",
		"t": "Jurassic Park is released",
		"v": 200,
		"note": "June 1993.",
		"era": "classic"
	},
	{
		"y": 1993,
		"cat": "Movies",
		"t": "Menace II Society is released",
		"v": 600,
		"note": "May 1993.",
		"era": "classic"
	},
	{
		"y": 1994,
		"cat": "Movies",
		"t": "The Lion King is released",
		"v": 200,
		"note": "June 1994.",
		"era": "classic"
	},
	{
		"y": 1994,
		"cat": "Movies",
		"t": "Forrest Gump is released",
		"v": 200,
		"note": "July 1994.",
		"era": "classic"
	},
	{
		"y": 1994,
		"cat": "Movies",
		"t": "Pulp Fiction is released",
		"v": 400,
		"note": "October 1994.",
		"era": "classic"
	},
	{
		"y": 1995,
		"cat": "Movies",
		"t": "Friday, with Ice Cube and Chris Tucker, is released",
		"v": 400,
		"note": "April 1995.",
		"era": "classic"
	},
	{
		"y": 1995,
		"cat": "Movies",
		"t": "Toy Story, the first fully computer-animated feature, is released",
		"v": 200,
		"note": "November 1995.",
		"era": "classic"
	},
	{
		"y": 1995,
		"cat": "Movies",
		"t": "Bad Boys, with Will Smith and Martin Lawrence, is released",
		"v": 400,
		"note": "April 1995.",
		"era": "classic"
	},
	{
		"y": 1995,
		"cat": "Movies",
		"t": "Waiting to Exhale is released",
		"v": 400,
		"note": "December 1995.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "Movies",
		"t": "Independence Day is released",
		"v": 200,
		"note": "July 1996.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "Movies",
		"t": "Space Jam, with Michael Jordan, is released",
		"v": 200,
		"note": "November 1996.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "Movies",
		"t": "Set It Off is released",
		"v": 600,
		"note": "November 1996.",
		"era": "classic"
	},
	{
		"y": 1997,
		"cat": "Movies",
		"t": "Titanic is released",
		"v": 200,
		"note": "December 1997.",
		"era": "classic"
	},
	{
		"y": 1997,
		"cat": "Movies",
		"t": "Men in Black is released",
		"v": 200,
		"note": "July 1997.",
		"era": "classic"
	},
	{
		"y": 1998,
		"cat": "Movies",
		"t": "Armageddon is released",
		"v": 400,
		"note": "July 1998.",
		"era": "classic"
	},
	{
		"y": 1998,
		"cat": "Movies",
		"t": "Rush Hour is released",
		"v": 400,
		"note": "September 1998.",
		"era": "classic"
	},
	{
		"y": 1999,
		"cat": "Movies",
		"t": "The Matrix is released",
		"v": 200,
		"note": "March 1999.",
		"era": "classic"
	},
	{
		"y": 1999,
		"cat": "Movies",
		"t": "Star Wars: Episode I – The Phantom Menace is released",
		"v": 400,
		"note": "May 1999.",
		"era": "classic"
	},
	{
		"y": 2e3,
		"cat": "Movies",
		"t": "Gladiator is released",
		"v": 400,
		"note": "May 2000.",
		"era": "classic"
	},
	{
		"y": 2e3,
		"cat": "Movies",
		"t": "Love & Basketball is released",
		"v": 400,
		"note": "April 2000.",
		"era": "classic"
	},
	{
		"y": 2001,
		"cat": "Movies",
		"t": "Shrek is released",
		"v": 200,
		"note": "May 2001.",
		"era": "classic"
	},
	{
		"y": 2001,
		"cat": "Movies",
		"t": "The first Harry Potter film is released",
		"v": 200,
		"note": "November 2001.",
		"era": "classic"
	},
	{
		"y": 2001,
		"cat": "Movies",
		"t": "The Lord of the Rings: The Fellowship of the Ring is released",
		"v": 400,
		"note": "December 2001.",
		"era": "classic"
	},
	{
		"y": 2002,
		"cat": "Movies",
		"t": "Spider-Man, with Tobey Maguire, is released",
		"v": 400,
		"note": "May 2002.",
		"era": "classic"
	},
	{
		"y": 2002,
		"cat": "Movies",
		"t": "Barbershop, with Ice Cube, is released",
		"v": 400,
		"note": "September 2002.",
		"era": "classic"
	},
	{
		"y": 2003,
		"cat": "Movies",
		"t": "Finding Nemo is released",
		"v": 200,
		"note": "May 2003.",
		"era": "classic"
	},
	{
		"y": 2003,
		"cat": "Movies",
		"t": "Elf is released",
		"v": 400,
		"note": "November 2003.",
		"era": "classic"
	},
	{
		"y": 2004,
		"cat": "Movies",
		"t": "Mean Girls is released",
		"v": 400,
		"note": "April 2004.",
		"era": "classic"
	},
	{
		"y": 2004,
		"cat": "Movies",
		"t": "The Incredibles is released",
		"v": 400,
		"note": "November 2004.",
		"era": "classic"
	},
	{
		"y": 2005,
		"cat": "Movies",
		"t": "Diary of a Mad Black Woman, the first Madea movie, is released",
		"v": 400,
		"note": "February 2005.",
		"era": "classic"
	},
	{
		"y": 2005,
		"cat": "Movies",
		"t": "Batman Begins is released",
		"v": 400,
		"note": "June 2005.",
		"era": "classic"
	},
	{
		"y": 2006,
		"cat": "Movies",
		"t": "Dreamgirls is released",
		"v": 400,
		"note": "December 2006.",
		"era": "classic"
	},
	{
		"y": 2008,
		"cat": "Movies",
		"t": "Iron Man launches the Marvel Cinematic Universe",
		"v": 200,
		"note": "May 2008.",
		"era": "classic"
	},
	{
		"y": 2008,
		"cat": "Movies",
		"t": "The Dark Knight is released",
		"v": 400,
		"note": "July 2008.",
		"era": "classic"
	},
	{
		"y": 2009,
		"cat": "Movies",
		"t": "James Cameron's Avatar is released",
		"v": 200,
		"note": "December 2009.",
		"era": "classic"
	},
	{
		"y": 2012,
		"cat": "Movies",
		"t": "The Avengers assemble in theaters",
		"v": 200,
		"note": "May 2012.",
		"era": "classic"
	},
	{
		"y": 1995,
		"cat": "Movies",
		"t": "Clueless is released",
		"v": 400,
		"note": "July 1995.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "Movies",
		"t": "Scream is released",
		"v": 600,
		"note": "December 1996.",
		"era": "classic"
	},
	{
		"y": 1999,
		"cat": "Movies",
		"t": "The Sixth Sense is released",
		"v": 400,
		"note": "August 1999.",
		"era": "classic"
	},
	{
		"y": 1989,
		"cat": "TV",
		"t": "The Simpsons premieres as a weekly series",
		"v": 400,
		"note": "December 17, 1989.",
		"era": "classic"
	},
	{
		"y": 1989,
		"cat": "TV",
		"t": "Seinfeld premieres",
		"v": 600,
		"note": "July 1989, as The Seinfeld Chronicles.",
		"era": "classic"
	},
	{
		"y": 1989,
		"cat": "TV",
		"t": "Family Matters premieres",
		"v": 600,
		"note": "September 1989. Urkel showed up in season one.",
		"era": "classic"
	},
	{
		"y": 1990,
		"cat": "TV",
		"t": "The Fresh Prince of Bel-Air premieres",
		"v": 200,
		"note": "September 1990.",
		"era": "classic"
	},
	{
		"y": 1990,
		"cat": "TV",
		"t": "In Living Color premieres",
		"v": 400,
		"note": "April 1990.",
		"era": "classic"
	},
	{
		"y": 1992,
		"cat": "TV",
		"t": "Martin premieres on Fox",
		"v": 400,
		"note": "August 1992.",
		"era": "classic"
	},
	{
		"y": 1992,
		"cat": "TV",
		"t": "MTV's The Real World premieres",
		"v": 600,
		"note": "May 1992.",
		"era": "classic"
	},
	{
		"y": 1993,
		"cat": "TV",
		"t": "Living Single premieres",
		"v": 400,
		"note": "August 1993.",
		"era": "classic"
	},
	{
		"y": 1994,
		"cat": "TV",
		"t": "Friends premieres",
		"v": 200,
		"note": "September 1994.",
		"era": "classic"
	},
	{
		"y": 1994,
		"cat": "TV",
		"t": "Sister, Sister premieres",
		"v": 600,
		"note": "April 1994.",
		"era": "classic"
	},
	{
		"y": 1991,
		"cat": "TV",
		"t": "Rugrats premieres on Nickelodeon",
		"v": 400,
		"note": "August 1991, one of the first three Nicktoons.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "TV",
		"t": "Moesha premieres",
		"v": 600,
		"note": "January 1996.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "TV",
		"t": "Arthur premieres on PBS",
		"v": 600,
		"note": "October 1996.",
		"era": "classic"
	},
	{
		"y": 1998,
		"cat": "TV",
		"t": "The Pokémon cartoon debuts in the United States",
		"v": 400,
		"note": "September 1998.",
		"era": "classic"
	},
	{
		"y": 1998,
		"cat": "TV",
		"t": "MTV's Total Request Live (TRL) premieres",
		"v": 600,
		"note": "September 1998.",
		"era": "classic"
	},
	{
		"y": 1998,
		"cat": "TV",
		"t": "The final episode of Seinfeld airs",
		"v": 400,
		"note": "May 14, 1998.",
		"era": "classic"
	},
	{
		"y": 1999,
		"cat": "TV",
		"t": "SpongeBob SquarePants premieres",
		"v": 200,
		"note": "May 1, 1999.",
		"era": "classic"
	},
	{
		"y": 1999,
		"cat": "TV",
		"t": "The Sopranos premieres",
		"v": 400,
		"note": "January 1999.",
		"era": "classic"
	},
	{
		"y": 2e3,
		"cat": "TV",
		"t": "BET's 106 & Park premieres",
		"v": 400,
		"note": "September 2000.",
		"era": "classic"
	},
	{
		"y": 2e3,
		"cat": "TV",
		"t": "Survivor premieres in the United States",
		"v": 400,
		"note": "May 2000.",
		"era": "classic"
	},
	{
		"y": 2e3,
		"cat": "TV",
		"t": "Dora the Explorer premieres",
		"v": 600,
		"note": "August 2000.",
		"era": "classic"
	},
	{
		"y": 2002,
		"cat": "TV",
		"t": "American Idol premieres",
		"v": 200,
		"note": "June 2002. Kelly Clarkson won season one.",
		"era": "classic"
	},
	{
		"y": 2003,
		"cat": "TV",
		"t": "Chappelle's Show premieres",
		"v": 400,
		"note": "January 2003.",
		"era": "classic"
	},
	{
		"y": 2004,
		"cat": "TV",
		"t": "The final episode of Friends airs",
		"v": 400,
		"note": "May 6, 2004.",
		"era": "classic"
	},
	{
		"y": 2005,
		"cat": "TV",
		"t": "The Office (US) premieres",
		"v": 400,
		"note": "March 2005.",
		"era": "classic"
	},
	{
		"y": 2005,
		"cat": "TV",
		"t": "Grey's Anatomy premieres",
		"v": 400,
		"note": "March 2005.",
		"era": "classic"
	},
	{
		"y": 2005,
		"cat": "TV",
		"t": "Avatar: The Last Airbender premieres",
		"v": 600,
		"note": "February 2005.",
		"era": "classic"
	},
	{
		"y": 2008,
		"cat": "TV",
		"t": "Breaking Bad premieres",
		"v": 400,
		"note": "January 2008.",
		"era": "classic"
	},
	{
		"y": 2011,
		"cat": "TV",
		"t": "Game of Thrones premieres",
		"v": 400,
		"note": "April 2011.",
		"era": "classic"
	},
	{
		"y": 2011,
		"cat": "TV",
		"t": "The final episode of The Oprah Winfrey Show airs",
		"v": 400,
		"note": "May 25, 2011, after 25 seasons.",
		"era": "classic"
	},
	{
		"y": 1984,
		"cat": "TV",
		"t": "The Cosby Show premieres",
		"v": 600,
		"note": "September 1984.",
		"era": "classic"
	},
	{
		"y": 1991,
		"cat": "TV",
		"t": "Home Improvement premieres",
		"v": 600,
		"note": "September 1991.",
		"era": "classic"
	},
	{
		"y": 1993,
		"cat": "TV",
		"t": "The X-Files premieres",
		"v": 600,
		"note": "September 1993.",
		"era": "classic"
	},
	{
		"y": 1997,
		"cat": "TV",
		"t": "South Park premieres",
		"v": 600,
		"note": "August 1997.",
		"era": "classic"
	},
	{
		"y": 2006,
		"cat": "TV",
		"t": "Hannah Montana premieres",
		"v": 400,
		"note": "March 2006.",
		"era": "classic"
	},
	{
		"y": 2006,
		"cat": "TV",
		"t": "High School Musical premieres on Disney Channel",
		"v": 400,
		"note": "January 2006.",
		"era": "classic"
	},
	{
		"y": 2007,
		"cat": "TV",
		"t": "Keeping Up with the Kardashians premieres",
		"v": 400,
		"note": "October 2007.",
		"era": "classic"
	},
	{
		"y": 1985,
		"cat": "Music",
		"t": "\"We Are the World\" is released",
		"v": 400,
		"note": "March 1985.",
		"era": "classic"
	},
	{
		"y": 1985,
		"cat": "Music",
		"t": "Live Aid concerts are held in London and Philadelphia",
		"v": 600,
		"note": "July 13, 1985.",
		"era": "classic"
	},
	{
		"y": 1986,
		"cat": "Music",
		"t": "Run-DMC and Aerosmith release \"Walk This Way\"",
		"v": 600,
		"note": "1986.",
		"era": "classic"
	},
	{
		"y": 1987,
		"cat": "Music",
		"t": "Michael Jackson releases the album Bad",
		"v": 400,
		"note": "August 1987.",
		"era": "classic"
	},
	{
		"y": 1990,
		"cat": "Music",
		"t": "MC Hammer's \"U Can't Touch This\" is released",
		"v": 400,
		"note": "January 1990.",
		"era": "classic"
	},
	{
		"y": 1990,
		"cat": "Music",
		"t": "\"Ice Ice Baby\" becomes the first rap single to top the Hot 100",
		"v": 600,
		"note": "November 1990.",
		"era": "classic"
	},
	{
		"y": 1991,
		"cat": "Music",
		"t": "Nirvana releases \"Smells Like Teen Spirit\"",
		"v": 400,
		"note": "September 1991.",
		"era": "classic"
	},
	{
		"y": 1992,
		"cat": "Music",
		"t": "Dr. Dre releases The Chronic",
		"v": 400,
		"note": "December 1992.",
		"era": "classic"
	},
	{
		"y": 1992,
		"cat": "Music",
		"t": "Whitney Houston releases \"I Will Always Love You\"",
		"v": 400,
		"note": "November 1992, from The Bodyguard.",
		"era": "classic"
	},
	{
		"y": 1993,
		"cat": "Music",
		"t": "Snoop Doggy Dogg releases Doggystyle",
		"v": 400,
		"note": "November 1993.",
		"era": "classic"
	},
	{
		"y": 1993,
		"cat": "Music",
		"t": "Wu-Tang Clan releases Enter the Wu-Tang (36 Chambers)",
		"v": 600,
		"note": "November 1993.",
		"era": "classic"
	},
	{
		"y": 1994,
		"cat": "Music",
		"t": "The Notorious B.I.G. releases Ready to Die",
		"v": 400,
		"note": "September 1994.",
		"era": "classic"
	},
	{
		"y": 1994,
		"cat": "Music",
		"t": "Nas releases Illmatic",
		"v": 600,
		"note": "April 1994.",
		"era": "classic"
	},
	{
		"y": 1994,
		"cat": "Music",
		"t": "Mariah Carey releases \"All I Want for Christmas Is You\"",
		"v": 400,
		"note": "October 1994.",
		"era": "classic"
	},
	{
		"y": 1994,
		"cat": "Music",
		"t": "TLC releases CrazySexyCool",
		"v": 400,
		"note": "November 1994.",
		"era": "classic"
	},
	{
		"y": 1995,
		"cat": "Music",
		"t": "Alanis Morissette releases Jagged Little Pill",
		"v": 600,
		"note": "June 1995.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "Music",
		"t": "\"Macarena\" tops the Billboard Hot 100",
		"v": 200,
		"note": "August 1996, for 14 weeks.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "Music",
		"t": "The Fugees release The Score",
		"v": 400,
		"note": "February 1996.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "Music",
		"t": "Jay-Z releases his debut album Reasonable Doubt",
		"v": 600,
		"note": "June 1996.",
		"era": "classic"
	},
	{
		"y": 1997,
		"cat": "Music",
		"t": "Puff Daddy and Faith Evans release \"I'll Be Missing You\"",
		"v": 400,
		"note": "May 1997.",
		"era": "classic"
	},
	{
		"y": 1998,
		"cat": "Music",
		"t": "Lauryn Hill releases The Miseducation of Lauryn Hill",
		"v": 400,
		"note": "August 1998.",
		"era": "classic"
	},
	{
		"y": 1998,
		"cat": "Music",
		"t": "Britney Spears releases \"...Baby One More Time\"",
		"v": 200,
		"note": "October 1998 (the album followed in January 1999).",
		"era": "classic"
	},
	{
		"y": 1999,
		"cat": "Music",
		"t": "Backstreet Boys release Millennium",
		"v": 400,
		"note": "May 1999.",
		"era": "classic"
	},
	{
		"y": 2e3,
		"cat": "Music",
		"t": "NSYNC sells 2.4 million copies of No Strings Attached in one week",
		"v": 400,
		"note": "March 2000.",
		"era": "classic"
	},
	{
		"y": 2e3,
		"cat": "Music",
		"t": "Eminem releases The Marshall Mathers LP",
		"v": 400,
		"note": "May 2000.",
		"era": "classic"
	},
	{
		"y": 2001,
		"cat": "Music",
		"t": "Destiny's Child releases \"Survivor\"",
		"v": 400,
		"note": "2001.",
		"era": "classic"
	},
	{
		"y": 2003,
		"cat": "Music",
		"t": "Beyoncé releases \"Crazy in Love\"",
		"v": 200,
		"note": "May 2003.",
		"era": "classic"
	},
	{
		"y": 2003,
		"cat": "Music",
		"t": "OutKast releases \"Hey Ya!\"",
		"v": 400,
		"note": "2003.",
		"era": "classic"
	},
	{
		"y": 2004,
		"cat": "Music",
		"t": "Usher releases Confessions",
		"v": 400,
		"note": "March 2004.",
		"era": "classic"
	},
	{
		"y": 2004,
		"cat": "Music",
		"t": "Kanye West releases The College Dropout",
		"v": 400,
		"note": "February 2004.",
		"era": "classic"
	},
	{
		"y": 2007,
		"cat": "Music",
		"t": "Prince plays the Super Bowl halftime show in the rain",
		"v": 600,
		"note": "February 2007.",
		"era": "classic"
	},
	{
		"y": 2007,
		"cat": "Music",
		"t": "Rihanna releases \"Umbrella\"",
		"v": 200,
		"note": "March 2007.",
		"era": "classic"
	},
	{
		"y": 2007,
		"cat": "Music",
		"t": "Soulja Boy releases \"Crank That\"",
		"v": 400,
		"note": "2007.",
		"era": "classic"
	},
	{
		"y": 2012,
		"cat": "Music",
		"t": "\"Gangnam Style\" becomes the first YouTube video to hit 1 billion views",
		"v": 400,
		"note": "December 2012.",
		"era": "classic"
	},
	{
		"y": 1997,
		"cat": "Music",
		"t": "Celine Dion's \"My Heart Will Go On\" is released",
		"v": 400,
		"note": "1997, from Titanic.",
		"era": "classic"
	},
	{
		"y": 1986,
		"cat": "Sports",
		"t": "The Chicago Bears win Super Bowl XX after \"The Super Bowl Shuffle\"",
		"v": 600,
		"note": "January 1986.",
		"era": "classic"
	},
	{
		"y": 1991,
		"cat": "Sports",
		"t": "Michael Jordan wins his first NBA championship",
		"v": 400,
		"note": "June 1991 over the Lakers.",
		"era": "classic"
	},
	{
		"y": 1992,
		"cat": "Sports",
		"t": "The original Dream Team plays at the Barcelona Olympics",
		"v": 400,
		"note": "Summer 1992.",
		"era": "classic"
	},
	{
		"y": 1992,
		"cat": "Sports",
		"t": "Shaquille O'Neal is drafted No. 1 overall",
		"v": 600,
		"note": "By the Orlando Magic, June 1992.",
		"era": "classic"
	},
	{
		"y": 1993,
		"cat": "Sports",
		"t": "Michael Jordan retires for the first time",
		"v": 400,
		"note": "October 1993.",
		"era": "classic"
	},
	{
		"y": 1995,
		"cat": "Sports",
		"t": "Michael Jordan returns with a two-word fax: \"I'm back\"",
		"v": 400,
		"note": "March 1995.",
		"era": "classic"
	},
	{
		"y": 1995,
		"cat": "Sports",
		"t": "Cal Ripken Jr. breaks Lou Gehrig's consecutive-games record",
		"v": 600,
		"note": "September 1995.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "Sports",
		"t": "The Bulls finish a 72–10 season",
		"v": 600,
		"note": "1995–96 season, finished in April 1996.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "Sports",
		"t": "Kobe Bryant is drafted straight out of high school",
		"v": 400,
		"note": "June 1996.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "Sports",
		"t": "Kerri Strug sticks her vault on an injured ankle",
		"v": 600,
		"note": "Atlanta Olympics, July 1996.",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "Sports",
		"t": "Muhammad Ali lights the Olympic cauldron in Atlanta",
		"v": 400,
		"note": "July 1996.",
		"era": "classic"
	},
	{
		"y": 1997,
		"cat": "Sports",
		"t": "Tiger Woods wins his first Masters",
		"v": 400,
		"note": "April 1997, by 12 strokes.",
		"era": "classic"
	},
	{
		"y": 1998,
		"cat": "Sports",
		"t": "Michael Jordan hits \"The Last Shot\" to win his sixth title",
		"v": 400,
		"note": "June 1998 against Utah.",
		"era": "classic"
	},
	{
		"y": 1998,
		"cat": "Sports",
		"t": "Mark McGwire hits 70 home runs in a season",
		"v": 600,
		"note": "1998.",
		"era": "classic"
	},
	{
		"y": 1999,
		"cat": "Sports",
		"t": "Serena Williams wins her first Grand Slam at the US Open",
		"v": 600,
		"note": "September 1999.",
		"era": "classic"
	},
	{
		"y": 1999,
		"cat": "Sports",
		"t": "Brandi Chastain's penalty kick wins the Women's World Cup",
		"v": 600,
		"note": "July 1999.",
		"era": "classic"
	},
	{
		"y": 2001,
		"cat": "Sports",
		"t": "Barry Bonds hits 73 home runs",
		"v": 600,
		"note": "2001.",
		"era": "classic"
	},
	{
		"y": 2002,
		"cat": "Sports",
		"t": "Allen Iverson's \"We talkin' about practice\" press conference",
		"v": 400,
		"note": "May 2002.",
		"era": "classic"
	},
	{
		"y": 2003,
		"cat": "Sports",
		"t": "LeBron James is drafted No. 1 overall",
		"v": 400,
		"note": "June 2003.",
		"era": "classic"
	},
	{
		"y": 2004,
		"cat": "Sports",
		"t": "The Boston Red Sox end their 86-year championship drought",
		"v": 400,
		"note": "October 2004.",
		"era": "classic"
	},
	{
		"y": 2006,
		"cat": "Sports",
		"t": "Kobe Bryant scores 81 points in one game",
		"v": 400,
		"note": "January 22, 2006.",
		"era": "classic"
	},
	{
		"y": 2008,
		"cat": "Sports",
		"t": "Michael Phelps wins eight gold medals at one Olympics",
		"v": 400,
		"note": "Beijing, August 2008.",
		"era": "classic"
	},
	{
		"y": 2008,
		"cat": "Sports",
		"t": "The Giants beat the undefeated Patriots in Super Bowl XLII",
		"v": 600,
		"note": "February 2008. Remember the helmet catch?",
		"era": "classic"
	},
	{
		"y": 2009,
		"cat": "Sports",
		"t": "Usain Bolt runs the 100 meters in 9.58 seconds",
		"v": 600,
		"note": "Berlin, August 2009.",
		"era": "classic"
	},
	{
		"y": 2010,
		"cat": "Sports",
		"t": "LeBron announces \"The Decision\" to join Miami",
		"v": 400,
		"note": "July 2010.",
		"era": "classic"
	},
	{
		"y": 2002,
		"cat": "Sports",
		"t": "The Lakers complete their three-peat with Shaq and Kobe",
		"v": 600,
		"note": "June 2002.",
		"era": "classic"
	},
	{
		"y": 1986,
		"cat": "World",
		"t": "The Chernobyl nuclear disaster",
		"v": 400,
		"note": "April 26, 1986.",
		"era": "classic"
	},
	{
		"y": 1986,
		"cat": "World",
		"t": "Martin Luther King Jr. Day is observed as a federal holiday for the first time",
		"v": 600,
		"note": "January 1986.",
		"era": "classic"
	},
	{
		"y": 1989,
		"cat": "World",
		"t": "The Berlin Wall falls",
		"v": 200,
		"note": "November 9, 1989.",
		"era": "classic"
	},
	{
		"y": 1989,
		"cat": "World",
		"t": "The Exxon Valdez oil spill in Alaska",
		"v": 600,
		"note": "March 1989.",
		"era": "classic"
	},
	{
		"y": 1990,
		"cat": "World",
		"t": "Nelson Mandela is released from prison",
		"v": 400,
		"note": "February 11, 1990.",
		"era": "classic"
	},
	{
		"y": 1991,
		"cat": "World",
		"t": "The Soviet Union dissolves",
		"v": 400,
		"note": "December 1991.",
		"era": "classic"
	},
	{
		"y": 1994,
		"cat": "World",
		"t": "Nelson Mandela becomes president of South Africa",
		"v": 400,
		"note": "May 1994.",
		"era": "classic"
	},
	{
		"y": 1997,
		"cat": "World",
		"t": "Hong Kong is handed back to China",
		"v": 600,
		"note": "July 1, 1997.",
		"era": "classic"
	},
	{
		"y": 2002,
		"cat": "World",
		"t": "Euro coins and notes go into circulation",
		"v": 600,
		"note": "January 1, 2002.",
		"era": "classic"
	},
	{
		"y": 2005,
		"cat": "World",
		"t": "Hurricane Katrina floods New Orleans",
		"v": 200,
		"note": "August 2005.",
		"era": "classic"
	},
	{
		"y": 2008,
		"cat": "World",
		"t": "Lehman Brothers collapses as the financial crisis hits",
		"v": 400,
		"note": "September 2008.",
		"era": "classic"
	},
	{
		"y": 2010,
		"cat": "World",
		"t": "A massive earthquake strikes Haiti",
		"v": 400,
		"note": "January 12, 2010.",
		"era": "classic"
	},
	{
		"y": 2011,
		"cat": "World",
		"t": "Prince William marries Kate Middleton",
		"v": 400,
		"note": "April 29, 2011.",
		"era": "classic"
	},
	{
		"y": 2010,
		"cat": "World",
		"t": "Blockbuster files for bankruptcy",
		"v": 600,
		"note": "September 2010.",
		"era": "classic"
	},
	{
		"y": 1985,
		"cat": "Food & Ads",
		"t": "Coca-Cola launches \"New Coke\"",
		"v": 400,
		"note": "April 1985. Classic Coke returned 79 days later.",
		"era": "classic"
	},
	{
		"y": 1992,
		"cat": "Food & Ads",
		"t": "Crystal Pepsi hits shelves",
		"v": 600,
		"note": "1992 (nationwide in early 1993).",
		"era": "classic"
	},
	{
		"y": 1993,
		"cat": "Food & Ads",
		"t": "The \"Got Milk?\" campaign begins",
		"v": 600,
		"note": "1993.",
		"era": "classic"
	},
	{
		"y": 1995,
		"cat": "Food & Ads",
		"t": "Starbucks introduces the Frappuccino",
		"v": 600,
		"note": "1995.",
		"era": "classic"
	},
	{
		"y": 1997,
		"cat": "Food & Ads",
		"t": "The Taco Bell chihuahua says \"¡Yo quiero Taco Bell!\"",
		"v": 600,
		"note": "1997.",
		"era": "classic"
	},
	{
		"y": 1999,
		"cat": "Food & Ads",
		"t": "Budweiser's \"Whassup?!\" ads first air",
		"v": 600,
		"note": "December 1999.",
		"era": "classic"
	},
	{
		"y": 2007,
		"cat": "Pop culture",
		"t": "\"Charlie bit my finger\" is uploaded to YouTube",
		"v": 600,
		"note": "May 2007.",
		"era": "classic"
	},
	{
		"y": 2014,
		"cat": "Pop culture",
		"t": "The Ice Bucket Challenge sweeps social media",
		"v": 400,
		"note": "Summer 2014.",
		"era": "classic"
	},
	{
		"y": 1998,
		"cat": "Books",
		"t": "Harry Potter and the Sorcerer's Stone is published in the US",
		"v": 400,
		"note": "September 1998 (UK edition 1997).",
		"era": "classic"
	},
	{
		"y": 1996,
		"cat": "Books",
		"t": "Oprah's Book Club begins",
		"v": 600,
		"note": "September 1996.",
		"era": "classic"
	},
	{
		"y": 2010,
		"cat": "Gen Alpha",
		"t": "Justin Bieber's \"Baby\" music video drops",
		"v": 400,
		"note": "January 2010. It became the most-disliked video on YouTube for years.",
		"era": "now"
	},
	{
		"y": 2010,
		"cat": "Gen Alpha",
		"t": "Toy Story 3 hits theaters",
		"v": 400,
		"note": "June 2010. Andy finally leaves for college.",
		"era": "now"
	},
	{
		"y": 2011,
		"cat": "Gen Alpha",
		"t": "Minecraft officially leaves beta (version 1.0)",
		"v": 400,
		"note": "November 2011 at MineCon. Mojang had sold early versions since 2009.",
		"era": "now"
	},
	{
		"y": 2011,
		"cat": "Gen Alpha",
		"t": "Siri arrives on the iPhone 4S",
		"v": 600,
		"note": "October 2011.",
		"era": "now"
	},
	{
		"y": 2012,
		"cat": "Gen Alpha",
		"t": "NASA's Curiosity rover lands on Mars",
		"v": 600,
		"note": "August 2012, after the \"seven minutes of terror.\"",
		"era": "now"
	},
	{
		"y": 2013,
		"cat": "Gen Alpha",
		"t": "Disney's Frozen comes out and \"Let It Go\" takes over every house",
		"v": 200,
		"note": "November 2013.",
		"era": "now"
	},
	{
		"y": 2013,
		"cat": "Gen Alpha",
		"t": "Paw Patrol premieres",
		"v": 600,
		"note": "August 2013 on Nickelodeon.",
		"era": "now"
	},
	{
		"y": 2013,
		"cat": "Gen Alpha",
		"t": "Vine launches six-second videos",
		"v": 400,
		"note": "January 2013. Shut down in January 2017.",
		"era": "now"
	},
	{
		"y": 2013,
		"cat": "Gen Alpha",
		"t": "The Harlem Shake meme takes over the internet",
		"v": 600,
		"note": "February 2013.",
		"era": "now"
	},
	{
		"y": 2013,
		"cat": "Gen Alpha",
		"t": "\"What Does the Fox Say?\" goes viral",
		"v": 600,
		"note": "September 2013, by Ylvis.",
		"era": "now"
	},
	{
		"y": 2013,
		"cat": "Gen Alpha",
		"t": "Grand Theft Auto V is released",
		"v": 400,
		"note": "September 2013. Still selling over a decade later.",
		"era": "now"
	},
	{
		"y": 2014,
		"cat": "Gen Alpha",
		"t": "Flappy Bird is pulled from the app stores",
		"v": 600,
		"note": "February 2014. Phones with it installed sold on eBay.",
		"era": "now"
	},
	{
		"y": 2014,
		"cat": "Gen Alpha",
		"t": "Microsoft buys Minecraft for $2.5 billion",
		"v": 600,
		"note": "September 2014.",
		"era": "now"
	},
	{
		"y": 2014,
		"cat": "Gen Alpha",
		"t": "Amazon introduces the Echo and Alexa",
		"v": 600,
		"note": "November 2014.",
		"era": "now"
	},
	{
		"y": 2015,
		"cat": "Gen Alpha",
		"t": "\"The Dress\": blue and black, or white and gold?",
		"v": 400,
		"note": "February 2015.",
		"era": "now"
	},
	{
		"y": 2015,
		"cat": "Gen Alpha",
		"t": "The Minions get their own movie",
		"v": 600,
		"note": "July 2015.",
		"era": "now"
	},
	{
		"y": 2015,
		"cat": "Gen Alpha",
		"t": "The first Apple Watch goes on sale",
		"v": 400,
		"note": "April 2015.",
		"era": "now"
	},
	{
		"y": 2015,
		"cat": "Gen Alpha",
		"t": "Star Wars: The Force Awakens opens",
		"v": 400,
		"note": "December 2015.",
		"era": "now"
	},
	{
		"y": 2015,
		"cat": "Gen Alpha",
		"t": "Hamilton opens on Broadway",
		"v": 600,
		"note": "August 2015.",
		"era": "now"
	},
	{
		"y": 2016,
		"cat": "Gen Alpha",
		"t": "Pokémon Go sends everyone outside chasing Pokémon",
		"v": 200,
		"note": "July 2016.",
		"era": "now"
	},
	{
		"y": 2016,
		"cat": "Gen Alpha",
		"t": "The Mannequin Challenge goes viral",
		"v": 400,
		"note": "October and November 2016.",
		"era": "now"
	},
	{
		"y": 2016,
		"cat": "Gen Alpha",
		"t": "The water bottle flip craze hits schools",
		"v": 600,
		"note": "2016, after a talent-show flip went viral.",
		"era": "now"
	},
	{
		"y": 2016,
		"cat": "Gen Alpha",
		"t": "Stranger Things premieres on Netflix",
		"v": 200,
		"note": "July 2016.",
		"era": "now"
	},
	{
		"y": 2016,
		"cat": "Gen Alpha",
		"t": "Moana sails into theaters",
		"v": 400,
		"note": "November 2016.",
		"era": "now"
	},
	{
		"y": 2016,
		"cat": "Gen Alpha",
		"t": "Apple drops the headphone jack with the iPhone 7",
		"v": 600,
		"note": "September 2016.",
		"era": "now"
	},
	{
		"y": 2016,
		"cat": "Gen Alpha",
		"t": "The first AirPods go on sale",
		"v": 400,
		"note": "December 2016.",
		"era": "now"
	},
	{
		"y": 2016,
		"cat": "Gen Alpha",
		"t": "The Chicago Cubs win their first World Series in 108 years",
		"v": 400,
		"note": "November 2016.",
		"era": "now"
	},
	{
		"y": 2017,
		"cat": "Gen Alpha",
		"t": "The Nintendo Switch launches",
		"v": 200,
		"note": "March 2017.",
		"era": "now"
	},
	{
		"y": 2017,
		"cat": "Gen Alpha",
		"t": "Fidget spinners become the must-have toy",
		"v": 200,
		"note": "Spring 2017. Many schools banned them.",
		"era": "now"
	},
	{
		"y": 2017,
		"cat": "Gen Alpha",
		"t": "Fortnite Battle Royale launches",
		"v": 400,
		"note": "September 2017. Free to play.",
		"era": "now"
	},
	{
		"y": 2017,
		"cat": "Gen Alpha",
		"t": "The Floss dance blows up after the Backpack Kid dances on SNL",
		"v": 600,
		"note": "May 2017, behind Katy Perry.",
		"era": "now"
	},
	{
		"y": 2017,
		"cat": "Gen Alpha",
		"t": "\"Despacito\" featuring Justin Bieber dominates the summer",
		"v": 400,
		"note": "2017. It tied the record with 16 weeks at No. 1.",
		"era": "now"
	},
	{
		"y": 2017,
		"cat": "Gen Alpha",
		"t": "A total solar eclipse crosses the United States",
		"v": 400,
		"note": "August 21, 2017.",
		"era": "now"
	},
	{
		"y": 2017,
		"cat": "Gen Alpha",
		"t": "The iPhone X brings Face ID",
		"v": 400,
		"note": "November 2017.",
		"era": "now"
	},
	{
		"y": 2017,
		"cat": "Gen Alpha",
		"t": "Pixar's Coco is released",
		"v": 400,
		"note": "November 2017.",
		"era": "now"
	},
	{
		"y": 2018,
		"cat": "Gen Alpha",
		"t": "Black Panther opens in theaters",
		"v": 400,
		"note": "February 2018. \"Wakanda forever.\"",
		"era": "now"
	},
	{
		"y": 2018,
		"cat": "Gen Alpha",
		"t": "Ninja and Drake play Fortnite on a record-breaking stream",
		"v": 600,
		"note": "March 2018.",
		"era": "now"
	},
	{
		"y": 2018,
		"cat": "Gen Alpha",
		"t": "Yanny or Laurel? The internet argues about an audio clip",
		"v": 400,
		"note": "May 2018.",
		"era": "now"
	},
	{
		"y": 2018,
		"cat": "Gen Alpha",
		"t": "Musical.ly is merged into TikTok",
		"v": 400,
		"note": "August 2018.",
		"era": "now"
	},
	{
		"y": 2018,
		"cat": "Gen Alpha",
		"t": "Among Us is released",
		"v": 600,
		"note": "June 2018. It did not blow up until 2020.",
		"era": "now"
	},
	{
		"y": 2018,
		"cat": "Gen Alpha",
		"t": "Bluey premieres in Australia",
		"v": 600,
		"note": "October 2018. It reached Disney+ in the US in 2020.",
		"era": "now"
	},
	{
		"y": 2018,
		"cat": "Gen Alpha",
		"t": "Incredibles 2 comes out, 14 years after the first",
		"v": 600,
		"note": "June 2018.",
		"era": "now"
	},
	{
		"y": 2019,
		"cat": "Gen Alpha",
		"t": "\"Baby Shark\" enters the Billboard Hot 100",
		"v": 400,
		"note": "January 2019. Doo doo doo doo doo doo.",
		"era": "now"
	},
	{
		"y": 2019,
		"cat": "Gen Alpha",
		"t": "\"Old Town Road\" spends a record 19 weeks at No. 1",
		"v": 400,
		"note": "2019, Lil Nas X with Billy Ray Cyrus.",
		"era": "now"
	},
	{
		"y": 2019,
		"cat": "Gen Alpha",
		"t": "Avengers: Endgame opens",
		"v": 200,
		"note": "April 2019. \"I am Iron Man.\"",
		"era": "now"
	},
	{
		"y": 2019,
		"cat": "Gen Alpha",
		"t": "Disney+ launches",
		"v": 400,
		"note": "November 2019.",
		"era": "now"
	},
	{
		"y": 2019,
		"cat": "Gen Alpha",
		"t": "Baby Yoda appears in The Mandalorian",
		"v": 400,
		"note": "November 2019.",
		"era": "now"
	},
	{
		"y": 2019,
		"cat": "Gen Alpha",
		"t": "A 16-year-old named Bugha wins $3 million at the Fortnite World Cup",
		"v": 600,
		"note": "July 2019.",
		"era": "now"
	},
	{
		"y": 2019,
		"cat": "Gen Alpha",
		"t": "The first picture of a black hole is released",
		"v": 600,
		"note": "April 2019.",
		"era": "now"
	},
	{
		"y": 2019,
		"cat": "Gen Alpha",
		"t": "The Renegade dance is created by 14-year-old Jalaiah Harmon",
		"v": 600,
		"note": "Fall 2019, to K Camp's \"Lottery.\"",
		"era": "now"
	},
	{
		"y": 2019,
		"cat": "Gen Alpha",
		"t": "The \"Storm Area 51\" meme event",
		"v": 600,
		"note": "September 2019.",
		"era": "now"
	},
	{
		"y": 2019,
		"cat": "Gen Alpha",
		"t": "Frozen II opens",
		"v": 400,
		"note": "November 2019. \"Into the Unknown.\"",
		"era": "now"
	},
	{
		"y": 2019,
		"cat": "Gen Alpha",
		"t": "MrBeast launches #TeamTrees to plant 20 million trees",
		"v": 600,
		"note": "October 2019.",
		"era": "now"
	},
	{
		"y": 2020,
		"cat": "Gen Alpha",
		"t": "Schools close and classes move to Zoom for COVID-19",
		"v": 200,
		"note": "March 2020.",
		"era": "now"
	},
	{
		"y": 2020,
		"cat": "Gen Alpha",
		"t": "Travis Scott performs a concert inside Fortnite",
		"v": 600,
		"note": "April 2020. Over 12 million watched live.",
		"era": "now"
	},
	{
		"y": 2020,
		"cat": "Gen Alpha",
		"t": "The PlayStation 5 launches",
		"v": 200,
		"note": "November 2020.",
		"era": "now"
	},
	{
		"y": 2020,
		"cat": "Gen Alpha",
		"t": "Charli D'Amelio becomes the first TikToker with 100 million followers",
		"v": 600,
		"note": "November 2020.",
		"era": "now"
	},
	{
		"y": 2020,
		"cat": "Gen Alpha",
		"t": "\"Baby Shark Dance\" becomes the most-viewed YouTube video ever",
		"v": 600,
		"note": "November 2020, passing \"Despacito.\"",
		"era": "now"
	},
	{
		"y": 2021,
		"cat": "Gen Alpha",
		"t": "Olivia Rodrigo releases \"drivers license\"",
		"v": 400,
		"note": "January 2021.",
		"era": "now"
	},
	{
		"y": 2021,
		"cat": "Gen Alpha",
		"t": "GameStop stock skyrockets thanks to Reddit",
		"v": 600,
		"note": "January 2021.",
		"era": "now"
	},
	{
		"y": 2021,
		"cat": "Gen Alpha",
		"t": "NASA's Perseverance rover lands on Mars",
		"v": 600,
		"note": "February 2021.",
		"era": "now"
	},
	{
		"y": 2021,
		"cat": "Gen Alpha",
		"t": "Roblox goes public on the stock market",
		"v": 600,
		"note": "March 2021.",
		"era": "now"
	},
	{
		"y": 2021,
		"cat": "Gen Alpha",
		"t": "The Tokyo Olympics are held one year late",
		"v": 400,
		"note": "Summer 2021.",
		"era": "now"
	},
	{
		"y": 2021,
		"cat": "Gen Alpha",
		"t": "Squid Game premieres on Netflix",
		"v": 200,
		"note": "September 2021.",
		"era": "now"
	},
	{
		"y": 2021,
		"cat": "Gen Alpha",
		"t": "Facebook renames its company Meta",
		"v": 400,
		"note": "October 2021.",
		"era": "now"
	},
	{
		"y": 2021,
		"cat": "Gen Alpha",
		"t": "MrBeast films a real-life Squid Game",
		"v": 600,
		"note": "November 2021, with a $456,000 prize.",
		"era": "now"
	},
	{
		"y": 2021,
		"cat": "Gen Alpha",
		"t": "Encanto is released",
		"v": 400,
		"note": "November 2021.",
		"era": "now"
	},
	{
		"y": 2021,
		"cat": "Gen Alpha",
		"t": "Spider-Man: No Way Home brings back three Spider-Men",
		"v": 400,
		"note": "December 2021.",
		"era": "now"
	},
	{
		"y": 2021,
		"cat": "Gen Alpha",
		"t": "The James Webb Space Telescope launches",
		"v": 600,
		"note": "December 25, 2021.",
		"era": "now"
	},
	{
		"y": 2022,
		"cat": "Gen Alpha",
		"t": "Logan Paul and KSI launch Prime Hydration",
		"v": 400,
		"note": "January 2022. Kids lined up at stores for it.",
		"era": "now"
	},
	{
		"y": 2022,
		"cat": "Gen Alpha",
		"t": "MrBeast launches Feastables chocolate",
		"v": 600,
		"note": "January 2022.",
		"era": "now"
	},
	{
		"y": 2022,
		"cat": "Gen Alpha",
		"t": "Wordle goes viral and is bought by The New York Times",
		"v": 400,
		"note": "January 2022.",
		"era": "now"
	},
	{
		"y": 2022,
		"cat": "Gen Alpha",
		"t": "\"We Don't Talk About Bruno\" hits No. 1",
		"v": 600,
		"note": "February 2022.",
		"era": "now"
	},
	{
		"y": 2022,
		"cat": "Gen Alpha",
		"t": "Wednesday premieres and everyone learns the dance",
		"v": 400,
		"note": "November 2022.",
		"era": "now"
	},
	{
		"y": 2022,
		"cat": "Gen Alpha",
		"t": "ChatGPT is released to the public",
		"v": 200,
		"note": "November 30, 2022.",
		"era": "now"
	},
	{
		"y": 2022,
		"cat": "Gen Alpha",
		"t": "Messi and Argentina win the World Cup",
		"v": 400,
		"note": "December 2022 in Qatar.",
		"era": "now"
	},
	{
		"y": 2023,
		"cat": "Gen Alpha",
		"t": "Skibidi Toilet's first episode is posted",
		"v": 400,
		"note": "February 2023.",
		"era": "now"
	},
	{
		"y": 2023,
		"cat": "Gen Alpha",
		"t": "Taylor Swift's Eras Tour begins",
		"v": 200,
		"note": "March 2023.",
		"era": "now"
	},
	{
		"y": 2023,
		"cat": "Gen Alpha",
		"t": "The Super Mario Bros. Movie opens",
		"v": 400,
		"note": "April 2023.",
		"era": "now"
	},
	{
		"y": 2023,
		"cat": "Gen Alpha",
		"t": "The Grimace Shake trend",
		"v": 400,
		"note": "June 2023.",
		"era": "now"
	},
	{
		"y": 2023,
		"cat": "Gen Alpha",
		"t": "Twitter is renamed X",
		"v": 400,
		"note": "July 2023.",
		"era": "now"
	},
	{
		"y": 2023,
		"cat": "Gen Alpha",
		"t": "Barbenheimer: Barbie and Oppenheimer open the same day",
		"v": 200,
		"note": "July 21, 2023.",
		"era": "now"
	},
	{
		"y": 2023,
		"cat": "Gen Alpha",
		"t": "Messi joins Inter Miami",
		"v": 400,
		"note": "July 2023.",
		"era": "now"
	},
	{
		"y": 2023,
		"cat": "Gen Alpha",
		"t": "Taylor Swift shows up at a Kansas City Chiefs game",
		"v": 400,
		"note": "September 2023.",
		"era": "now"
	},
	{
		"y": 2023,
		"cat": "Gen Alpha",
		"t": "\"Rizz\" is named Oxford's Word of the Year",
		"v": 400,
		"note": "December 2023.",
		"era": "now"
	},
	{
		"y": 2024,
		"cat": "Gen Alpha",
		"t": "Shoppers camp outside Target for Stanley cups",
		"v": 400,
		"note": "January 2024.",
		"era": "now"
	},
	{
		"y": 2024,
		"cat": "Gen Alpha",
		"t": "A total solar eclipse crosses North America",
		"v": 400,
		"note": "April 8, 2024.",
		"era": "now"
	},
	{
		"y": 2024,
		"cat": "Gen Alpha",
		"t": "Sabrina Carpenter releases \"Espresso\"",
		"v": 400,
		"note": "April 2024.",
		"era": "now"
	},
	{
		"y": 2024,
		"cat": "Gen Alpha",
		"t": "Kendrick Lamar releases \"Not Like Us\"",
		"v": 400,
		"note": "May 2024.",
		"era": "now"
	},
	{
		"y": 2024,
		"cat": "Gen Alpha",
		"t": "MrBeast becomes the most-subscribed channel on YouTube",
		"v": 400,
		"note": "June 2024, passing T-Series.",
		"era": "now"
	},
	{
		"y": 2024,
		"cat": "Gen Alpha",
		"t": "Inside Out 2 opens",
		"v": 400,
		"note": "June 2024. Anxiety joins the crew.",
		"era": "now"
	},
	{
		"y": 2024,
		"cat": "Gen Alpha",
		"t": "The Olympics are held in Paris",
		"v": 400,
		"note": "Summer 2024.",
		"era": "now"
	},
	{
		"y": 2024,
		"cat": "Gen Alpha",
		"t": "Lunchly launches to take on Lunchables",
		"v": 600,
		"note": "September 2024, from MrBeast, Logan Paul and KSI.",
		"era": "now"
	},
	{
		"y": 2024,
		"cat": "Gen Alpha",
		"t": "Wicked the movie opens",
		"v": 400,
		"note": "November 2024.",
		"era": "now"
	},
	{
		"y": 2024,
		"cat": "Gen Alpha",
		"t": "\"Brain rot\" is named Oxford's Word of the Year",
		"v": 600,
		"note": "December 2024.",
		"era": "now"
	},
	{
		"y": 2024,
		"cat": "Gen Alpha",
		"t": "Dubai chocolate goes viral on TikTok",
		"v": 600,
		"note": "2024. Pistachio and crunchy kataifi inside.",
		"era": "now"
	},
	{
		"y": 2025,
		"cat": "Gen Alpha",
		"t": "Kendrick Lamar headlines the Super Bowl halftime show",
		"v": 400,
		"note": "February 2025.",
		"era": "now"
	},
	{
		"y": 2025,
		"cat": "Gen Alpha",
		"t": "Italian brainrot characters like Tung Tung Tung Sahur take over",
		"v": 400,
		"note": "Early 2025.",
		"era": "now"
	},
	{
		"y": 2025,
		"cat": "Gen Alpha",
		"t": "A Minecraft Movie opens and theaters erupt at \"Chicken jockey!\"",
		"v": 200,
		"note": "April 2025.",
		"era": "now"
	},
	{
		"y": 2025,
		"cat": "Gen Alpha",
		"t": "Labubu dolls become a worldwide craze",
		"v": 400,
		"note": "2025.",
		"era": "now"
	},
	{
		"y": 2025,
		"cat": "Gen Alpha",
		"t": "The Nintendo Switch 2 launches",
		"v": 200,
		"note": "June 2025.",
		"era": "now"
	},
	{
		"y": 2025,
		"cat": "Gen Alpha",
		"t": "KPop Demon Hunters hits Netflix",
		"v": 200,
		"note": "June 2025. \"Golden\" topped the charts.",
		"era": "now"
	},
	{
		"y": 2025,
		"cat": "Gen Alpha",
		"t": "Grow a Garden breaks Roblox's player records",
		"v": 600,
		"note": "Summer 2025.",
		"era": "now"
	},
	{
		"y": 2025,
		"cat": "Gen Alpha",
		"t": "\"6-7\" becomes the thing every kid yells",
		"v": 200,
		"note": "2025, from Skrilla's song \"Doot Doot (6 7).\"",
		"era": "now"
	}
];
// src/games/timecapsule/rules.ts
var EVENT_OPTIONS = [8, 12];
var ERAS = [
	"all",
	"classic",
	"now"
];
var eventOf = (s) => EVENTS[s.deck[s.idx]];
var isSudden$2 = (s) => s.idx >= s.total;
/** The last event of the match (not sudden death) is worth double. */
var isDouble$2 = (s) => s.idx === s.total - 1;
/** The years an era's events span, for the year picker. */
function yearRange(era) {
	const ys = EVENTS.filter((e) => era === "all" || e.era === era).map((e) => e.y);
	return [Math.min(...ys), Math.max(...ys)];
}
function createState$17(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Time Capsule needs 2–4 players");
	const total = EVENT_OPTIONS.includes(options.events) ? options.events : 12;
	const era = ERAS.includes(options.era) ? options.era : "all";
	const ids = EVENTS.flatMap((e, i) => era === "all" || e.era === era ? [i] : []);
	const seats = Array.from({ length: players }, (_, i) => i);
	return {
		players,
		era,
		deck: shuffle$2(ids, rng),
		total,
		idx: 0,
		inPlay: seats,
		guesses: seats.map(() => null),
		order: [],
		scores: seats.map(() => 0),
		last: null,
		result: { kind: "playing" }
	};
}
var waiting$5 = (s) => s.inPlay.filter((i) => !s.order.includes(i));
function leaders$3(scores, among) {
	const best = Math.max(...among.map((i) => scores[i]));
	return among.filter((i) => scores[i] === best);
}
function reveal$3(s, events) {
	const ev = eventOf(s);
	const double = isDouble$2(s);
	const gains = s.scores.map(() => 0);
	const dist = (i) => s.guesses[i] === null || s.guesses[i] === void 0 ? 1e400 : Math.abs(s.guesses[i] - ev.y);
	const best = Math.min(...s.inPlay.map(dist));
	if (best !== 1e400) {
		for (const i of s.inPlay) if (dist(i) === best) gains[i] = ev.v * (best === 0 ? 2 : 1) * (double ? 2 : 1);
	}
	const scores = s.scores.map((n, i) => n + gains[i]);
	const last = {
		event: s.deck[s.idx],
		guesses: [...s.guesses],
		gains,
		sudden: isSudden$2(s),
		double
	};
	events.push({
		kind: "reveal",
		year: ev.y
	});
	const idx = s.idx + 1;
	const base = {
		...s,
		scores,
		last,
		idx,
		guesses: s.guesses.map(() => null),
		order: []
	};
	if (idx >= s.total) {
		const top = leaders$3(scores, idx > s.total ? s.inPlay : s.inPlay.map((_, i) => i));
		if (top.length === 1 || idx >= s.deck.length) {
			events.push({
				kind: "win",
				winners: top
			});
			return {
				...base,
				idx: s.idx,
				result: {
					kind: "won",
					winners: top
				}
			};
		}
		if (idx === s.total) events.push({
			kind: "sudden",
			seats: top
		});
		return {
			...base,
			inPlay: top
		};
	}
	return base;
}
/** Everyone still to guess this event may guess at once. */
function canMove$8(s, seat) {
	return s.result.kind === "playing" && s.inPlay.includes(seat) && !s.order.includes(seat);
}
function legalMoves$16(s, seat) {
	if (!canMove$8(s, seat)) return [];
	const [lo, hi] = yearRange(s.era);
	return Array.from({ length: hi - lo + 1 }, (_, i) => ({
		kind: "guess",
		year: lo + i
	}));
}
function applyMove$19(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!canMove$8(state, seat)) throw new Error("You already locked in.");
	const y = move?.year;
	if (move?.kind !== "guess" || !Number.isInteger(y) || y < 1980 || y > 2025) throw new Error("Pick a year.");
	const guesses = state.guesses.map((g, i) => i === seat ? y : g);
	const s = {
		...state,
		guesses,
		order: [...state.order, seat]
	};
	const events = [{
		kind: "locked",
		seat
	}];
	return {
		state: waiting$5(s).length === 0 ? reveal$3(s, events) : s,
		events
	};
}
/** Time is up: anyone who has not locked in gets nothing, and the year is revealed. */
function onTimeout$16(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	return {
		state: reveal$3(state, events),
		events
	};
}
/** The computer remembers roughly when it happened. */
function chooseMove$17(s, _seat, level, rng) {
	const spread = level === "simple" ? 6 : 2;
	const off = Math.round((rng() * 2 - 1) * spread);
	const [lo, hi] = yearRange(s.era);
	return {
		kind: "guess",
		year: Math.min(hi, Math.max(lo, eventOf(s).y + off))
	};
}
var timeCapsuleRules = {
	id: "timecapsule",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$17(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? waiting$5(s)[0] ?? null : null,
	canMove: canMove$8,
	turnKey: (s) => `${s.idx}`,
	legalMoves: legalMoves$16,
	applyMove: (s, seat, move) => applyMove$19(s, seat, move),
	onTimeout: (s) => onTimeout$16(s),
	status: (s) => s.result,
	chooseMove: chooseMove$17
};
/** Hide other players' years until the reveal. */
function redactTimeCapsule(s, seat, over) {
	if (over) return s;
	return {
		...s,
		guesses: s.guesses.map((g, i) => i === seat ? g : null)
	};
}
// src/games/timeline/rules.ts
var TURN_OPTIONS = [4, 6];
var yearOf = (i) => EVENTS[i].y;
var atOf$6 = (s) => `${s.turnsTaken}:${s.streak}:${s.phase}`;
/** Gap g sits between line[g - 1] and line[g]. Equal years fit on either side. */
function fits$1(line, gap, card) {
	const y = yearOf(card);
	const lo = gap > 0 ? yearOf(line[gap - 1]) : -1e400;
	const hi = gap < line.length ? yearOf(line[gap]) : 1e400;
	return lo <= y && y <= hi;
}
function insert(line, card) {
	const y = yearOf(card);
	const at = line.findIndex((i) => yearOf(i) > y);
	return at < 0 ? [...line, card] : [
		...line.slice(0, at),
		card,
		...line.slice(at)
	];
}
function createState$16(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Timeline Wars needs 2–4 players");
	const turnsEach = TURN_OPTIONS.includes(options.turns) ? options.turns : 4;
	const era = ERAS.includes(options.era) ? options.era : "all";
	const deck = shuffle$2(EVENTS.flatMap((e, i) => era === "all" || e.era === era ? [i] : []), rng);
	return {
		players,
		era,
		deck,
		next: 2,
		line: [deck[0]],
		turn: 0,
		turnsTaken: 0,
		turnsEach,
		phase: "place",
		card: deck[1],
		pot: 0,
		streak: 0,
		scores: Array(players).fill(0),
		last: null,
		result: { kind: "playing" }
	};
}
/** Draw the next card; the deck is far larger than any game needs. */
function draw(s) {
	return {
		card: s.deck[s.next % s.deck.length],
		next: s.next + 1
	};
}
function endTurn(s, events) {
	const turnsTaken = s.turnsTaken + 1;
	const base = {
		...s,
		...draw(s),
		turnsTaken,
		turn: (s.turn + 1) % s.players,
		phase: "place",
		pot: 0,
		streak: 0
	};
	if (turnsTaken >= s.turnsEach * s.players) {
		const best = Math.max(...s.scores);
		const winners = s.scores.flatMap((n, i) => n === best ? [i] : []);
		events.push({
			kind: "win",
			winners
		});
		return {
			...base,
			turnsTaken: s.turnsTaken,
			result: {
				kind: "won",
				winners
			}
		};
	}
	return base;
}
function legalMoves$15(s, seat) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	const at = atOf$6(s);
	if (s.phase === "decide") return [{
		kind: "bank",
		at
	}, {
		kind: "push",
		at
	}];
	return Array.from({ length: s.line.length + 1 }, (_, gap) => ({
		kind: "place",
		gap,
		at
	}));
}
function applyMove$18(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("Not your turn.");
	if (move?.at !== void 0 && move.at !== atOf$6(state)) throw new Error("Too late: that card has moved on.");
	const events = [];
	if (state.phase === "decide") {
		if (move?.kind === "push") {
			events.push({
				kind: "push",
				seat
			});
			return {
				state: {
					...state,
					...draw(state),
					phase: "place"
				},
				events
			};
		}
		if (move?.kind !== "bank") throw new Error("Bank or push.");
		const scores = state.scores.map((n, i) => i === seat ? n + state.pot : n);
		const last = {
			seat,
			card: state.card,
			gap: -1,
			right: true,
			points: state.pot,
			kind: "banked"
		};
		events.push({
			kind: "bank",
			seat,
			points: state.pot
		});
		return {
			state: endTurn({
				...state,
				scores,
				last
			}, events),
			events
		};
	}
	const gap = move?.kind === "place" ? move.gap : NaN;
	if (!Number.isInteger(gap) || gap < 0 || gap > state.line.length) throw new Error("Pick a gap.");
	return place(state, seat, gap, events);
}
function place(state, seat, gap, events) {
	const right = gap >= 0 && fits$1(state.line, gap, state.card);
	const line = insert(state.line, state.card);
	if (right) {
		const pot = state.pot + EVENTS[state.card].v;
		events.push({
			kind: "placed",
			seat,
			year: yearOf(state.card)
		});
		const last = {
			seat,
			card: state.card,
			gap,
			right,
			points: pot,
			kind: "placed"
		};
		return {
			state: {
				...state,
				line,
				pot,
				phase: "decide",
				streak: state.streak + 1,
				last
			},
			events
		};
	}
	events.push({
		kind: "missed",
		seat,
		year: yearOf(state.card)
	});
	const last = {
		seat,
		card: state.card,
		gap,
		right,
		points: state.pot,
		kind: "missed"
	};
	return {
		state: endTurn({
			...state,
			line,
			last
		}, events),
		events
	};
}
/** Out of time: an unplaced card counts as wrong; an undecided pot is banked. */
function onTimeout$15(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	if (state.phase === "decide") return applyMove$18(state, state.turn, { kind: "bank" });
	return place(state, state.turn, -1, []);
}
function chooseMove$16(s, _seat, level, rng) {
	const at = atOf$6(s);
	if (s.phase === "decide") return {
		kind: rng() < (level === "simple" ? .35 : .55) && s.pot < 1e3 ? "push" : "bank",
		at
	};
	const good = Array.from({ length: s.line.length + 1 }, (_, g) => g).filter((g) => fits$1(s.line, g, s.card));
	return {
		kind: "place",
		gap: rng() < (level === "simple" ? .5 : .75) ? good[0] : Math.floor(rng() * (s.line.length + 1)),
		at
	};
}
var timelineRules = {
	id: "timeline",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$16(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: legalMoves$15,
	applyMove: (s, seat, move) => applyMove$18(s, seat, move),
	onTimeout: (s) => onTimeout$15(s),
	status: (s) => s.result,
	chooseMove: chooseMove$16
};
// src/games/answers.ts
/** Shared helpers for games where players type answers. */
/** Lowercase letters and digits only, without a leading "a", "an", "the" or "your". */
function norm(text) {
	return String(text).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/['’]/g, "").replace(/[^a-z0-9]+/g, " ").trim().replace(/^(a|an|the|your|its|it is|its a|its an|is it|i am|im)\s+/, "").replace(/^(a|an|the)\s+/, "");
}
/** Typos: insertions, deletions, swaps of one letter, and two letters typed the wrong way round. */
function editDistance$1(a, b) {
	const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => i === 0 ? j : j === 0 ? i : 0));
	for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
		const cost = a[i - 1] === b[j - 1] ? 0 : 1;
		d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
		if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
	}
	return d[a.length][b.length];
}
/** Same words, ignoring spaces, or a small typo on a longer word. */
function closeEnough(guess, target) {
	if (!guess || !target) return false;
	if (guess === target || guess.replace(/ /g, "") === target.replace(/ /g, "")) return true;
	return target.length >= 5 && editDistance$1(guess, target) <= (target.length >= 9 ? 2 : 1);
}
// src/games/auction/questions.ts
var QUESTIONS = [
	{
		"q": "Apple's 2001 music player: '1,000 songs in your pocket'",
		"a": "iPod (Classic)",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["iPod"]
	},
	{
		"q": "Nearly indestructible Nokia phone that came with Snake II (2000)",
		"a": "Nokia 3310",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["3310"]
	},
	{
		"q": "Razor-thin Motorola flip phone of 2004",
		"a": "Motorola Razr",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Razr", "RAZR V3"]
	},
	{
		"q": "Keyboard smartphone so addictive it was nicknamed 'Crack' this",
		"a": "BlackBerry",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["CrackBerry"]
	},
	{
		"q": "Handheld organizer you wrote on with a stylus in 'Graffiti'",
		"a": "PalmPilot",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Palm Pilot", "Palm"]
	},
	{
		"q": "Nintendo's 1998 handheld that finally added color",
		"a": "Game Boy Color",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["GBC"]
	},
	{
		"q": "Nintendo's 2004 handheld with two screens",
		"a": "Nintendo DS",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["DS"]
	},
	{
		"q": "Sony's first handheld console (2004)",
		"a": "PlayStation Portable",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["PSP"]
	},
	{
		"q": "Clip-on device that beeped with a callback number",
		"a": "Pager",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Beeper"]
	},
	{
		"q": "Sony's portable CD player",
		"a": "Discman",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Sony Discman", "CD Walkman"]
	},
	{
		"q": "Apple's 1998 translucent 'Bondi Blue' all-in-one computer",
		"a": "iMac G3",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["iMac"]
	},
	{
		"q": "Microsoft's 2006 iPod rival",
		"a": "Zune",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Microsoft Zune"]
	},
	{
		"q": "2007 device Steve Jobs called 'an iPod, a phone and an internet communicator'",
		"a": "iPhone (original)",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["iPhone"]
	},
	{
		"q": "Amazon's 2007 e-reader",
		"a": "Kindle",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Amazon Kindle"]
	},
	{
		"q": "Apple's 2010 tablet",
		"a": "iPad",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["iPad (1st gen)"]
	},
	{
		"q": "Nintendo's 2006 console with a motion-sensing remote",
		"a": "Wii",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Nintendo Wii"]
	},
	{
		"q": "Microsoft's 2010 controller-free camera for Xbox 360",
		"a": "Kinect",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Xbox Kinect"]
	},
	{
		"q": "Iomega's 100 MB 'super floppy' disk",
		"a": "Zip drive",
		"v": 600,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Zip disk", "Iomega Zip"]
	},
	{
		"q": "1999 box that let you pause live TV",
		"a": "TiVo",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["DVR"]
	},
	{
		"q": "2007 pocket camcorder with a USB arm that flipped out",
		"a": "Flip Video",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Flip camera", "Flip"]
	},
	{
		"q": "Clip-on step tracker brand founded in 2007",
		"a": "Fitbit",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia"
	},
	{
		"q": "Apple's first wearable (2015)",
		"a": "Apple Watch",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia"
	},
	{
		"q": "Amazon's 2014 smart speaker that answers to 'Alexa'",
		"a": "Amazon Echo",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Echo", "Alexa"]
	},
	{
		"q": "Google's 2013 smart glasses",
		"a": "Google Glass",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia"
	},
	{
		"q": "Sony's 1994 home console that launched in the U.S. in 1995",
		"a": "PlayStation",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["PS1", "PSX"]
	},
	{
		"q": "Screeching box that connected you to the internet over the phone line",
		"a": "Dial-up modem",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Modem", "56K modem"]
	},
	{
		"q": "Pocket storage stick that killed the floppy disk",
		"a": "USB flash drive",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Thumb drive", "Jump drive"]
	},
	{
		"q": "Disc format that beat HD DVD in 2008",
		"a": "Blu-ray",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Blu-ray Disc"]
	},
	{
		"q": "Shiny disc that replaced VHS tapes",
		"a": "DVD",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia"
	},
	{
		"q": "Suction-cupped windshield navigator from Garmin or TomTom",
		"a": "GPS navigator",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": [
			"GPS",
			"Garmin",
			"TomTom"
		]
	},
	{
		"q": "Earpiece that made people look like they were talking to themselves",
		"a": "Bluetooth headset",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Bluetooth earpiece"]
	},
	{
		"q": "Apple's 2008 laptop pulled out of a manila envelope",
		"a": "MacBook Air",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia"
	},
	{
		"q": "Cheap mini-laptops like the 2007 Asus Eee PC",
		"a": "Netbook",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Eee PC"]
	},
	{
		"q": "T-Mobile phone whose screen spun around to reveal a keyboard",
		"a": "T-Mobile Sidekick",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Sidekick", "Hiptop"]
	},
	{
		"q": "Screenless 2005 iPod you clipped to your shirt",
		"a": "iPod Shuffle",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Shuffle"]
	},
	{
		"q": "2004 iPod in colored aluminum, before the nano",
		"a": "iPod Mini",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Mini"]
	},
	{
		"q": "Pencil-thin iPod that replaced the Mini in 2005",
		"a": "iPod Nano",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Nano"]
	},
	{
		"q": "Nintendo's 2017 console you can dock or carry",
		"a": "Nintendo Switch",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Switch"]
	},
	{
		"q": "Microsoft's first game console (2001)",
		"a": "Xbox (original)",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Xbox"]
	},
	{
		"q": "Sega's last console (1999 in the U.S.)",
		"a": "Dreamcast",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Sega Dreamcast"]
	},
	{
		"q": "Nintendo console with a three-handled controller (1996)",
		"a": "Nintendo 64",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["N64"]
	},
	{
		"q": "VR headset that started on Kickstarter and was bought by Facebook",
		"a": "Oculus Rift",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Oculus"]
	},
	{
		"q": "Two-wheeled self-balancing scooter unveiled in 2001",
		"a": "Segway",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Segway PT"]
	},
	{
		"q": "Wheel-less 'hoverboard' craze of 2015",
		"a": "Self-balancing scooter",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Hoverboard"]
	},
	{
		"q": "Banana-curved slider phone from 'The Matrix' era",
		"a": "Nokia 8110",
		"v": 600,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Matrix phone", "Banana phone"]
	},
	{
		"q": "Cassette recorder Kevin used in 'Home Alone 2'",
		"a": "Talkboy",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Tiger Talkboy"]
	},
	{
		"q": "Phone service famous for its 'chirp' walkie-talkie button",
		"a": "Nextel Direct Connect",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": [
			"Nextel",
			"Push-to-talk",
			"Chirp"
		]
	},
	{
		"q": "Wearable action-camera brand",
		"a": "GoPro",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia"
	},
	{
		"q": "iRobot's 2002 robot vacuum",
		"a": "Roomba",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia"
	},
	{
		"q": "2011 'learning' thermostat",
		"a": "Nest Thermostat",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Nest"]
	},
	{
		"q": "Google's 2013 HDMI streaming stick",
		"a": "Chromecast",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia"
	},
	{
		"q": "The board you stood on for Wii Fit",
		"a": "Wii Balance Board",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Balance Board"]
	},
	{
		"q": "One of the first portable MP3 players (1998): the Diamond ___",
		"a": "Rio PMP300",
		"v": 600,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Rio", "Diamond Rio"]
	},
	{
		"q": "Sony's 1999 robot dog",
		"a": "AIBO",
		"v": 600,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Sony Aibo"]
	},
	{
		"q": "Apple's 1993 handheld PDA that flopped",
		"a": "Apple Newton",
		"v": 600,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Newton", "MessagePad"]
	},
	{
		"q": "Sony's recordable mini disc format",
		"a": "MiniDisc",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["MD"]
	},
	{
		"q": "Nintendo's 2001 widescreen handheld",
		"a": "Game Boy Advance",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["GBA"]
	},
	{
		"q": "Sony's 2000 console, the best-selling of its generation",
		"a": "PlayStation 2",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["PS2"]
	},
	{
		"q": "Samsung phone recalled in 2016 for catching fire",
		"a": "Galaxy Note 7",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Note 7"]
	},
	{
		"q": "Apple's 2016 wireless earbuds",
		"a": "AirPods",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia"
	},
	{
		"q": "Headphone brand Dr. Dre launched in 2008",
		"a": "Beats",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Beats by Dre"]
	},
	{
		"q": "Snap's 2016 camera sunglasses",
		"a": "Spectacles",
		"v": 600,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Snap Spectacles"]
	},
	{
		"q": "Nintendo's red 3D console flop of 1995",
		"a": "Virtual Boy",
		"v": 600,
		"cat": "gadgets",
		"pack": "nostalgia"
	},
	{
		"q": "Sega's 16-bit console that battled the Super Nintendo",
		"a": "Sega Genesis",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Genesis", "Mega Drive"]
	},
	{
		"q": "Denim worn with one strap hanging down",
		"a": "Overalls",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Dungarees"]
	},
	{
		"q": "Velour tracksuit brand Paris Hilton lived in",
		"a": "Juicy Couture",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Juicy"]
	},
	{
		"q": "Snap-button track pants you could rip off",
		"a": "Tear-away pants",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Tearaways", "Snap pants"]
	},
	{
		"q": "Ultra-wide-leg jeans brand of ravers and skaters",
		"a": "JNCO jeans",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["JNCO"]
	},
	{
		"q": "Animal-shaped rubber bands worn on the wrist (2008–2010)",
		"a": "Silly Bandz",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Yellow charity wristband launched in 2004",
		"a": "Livestrong wristband",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Livestrong"]
	},
	{
		"q": "Sneakers with a wheel in the heel",
		"a": "Heelys",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Foam clogs with holes, launched 2002",
		"a": "Crocs",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Sheepskin boots worn with miniskirts",
		"a": "UGG boots",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Uggs"]
	},
	{
		"q": "Trucker hat brand made famous by Ashton Kutcher",
		"a": "Von Dutch",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Tiny clips that covered every '90s hairdo",
		"a": "Butterfly clips",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Butterfly hair clips"]
	},
	{
		"q": "Stretchy plastic necklace that looked like a tattoo",
		"a": "Tattoo choker",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Choker"]
	},
	{
		"q": "Jennifer Aniston's layered 'Friends' haircut",
		"a": "The Rachel",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Rachel haircut"]
	},
	{
		"q": "Boy-band hairstyle with bleached spikes",
		"a": "Frosted tips",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Chunky British boots with yellow stitching",
		"a": "Dr. Martens",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Doc Martens", "Docs"]
	},
	{
		"q": "Towering sneakers the Spice Girls wore",
		"a": "Platform sneakers",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Buffalo platforms", "Platforms"]
	},
	{
		"q": "Floppy brimmed hat of '90s rap and 2020s revival",
		"a": "Bucket hat",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "See-through plastic sandals",
		"a": "Jelly shoes",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Jellies"]
	},
	{
		"q": "Zip pouch worn around the waist",
		"a": "Fanny pack",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Bum bag", "Belt bag"]
	},
	{
		"q": "Surfer necklace of small white shells",
		"a": "Puka shell necklace",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Puka shells"]
	},
	{
		"q": "T-shirts that changed color with body heat (1991)",
		"a": "Hypercolor",
		"v": 600,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Generra Hypercolor"]
	},
	{
		"q": "Shiny satin team jacket with a huge logo",
		"a": "Starter jacket",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Starter"]
	},
	{
		"q": "Colorful hip-hop brand Will Smith wore on 'Fresh Prince'",
		"a": "Cross Colours",
		"v": 600,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Hip-hop brand whose name stands for 'For Us, By Us'",
		"a": "FUBU",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Red, white and blue flag logo brand Aaliyah modeled for",
		"a": "Tommy Hilfiger",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Tommy"]
	},
	{
		"q": "Mall brand known for its moose logo",
		"a": "Abercrombie & Fitch",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["A&F", "Abercrombie"]
	},
	{
		"q": "Rhinestone tattoo-art T-shirts of the late 2000s",
		"a": "Ed Hardy",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Gadget that studded your jeans with rhinestones",
		"a": "Bedazzler",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Bedazzling"]
	},
	{
		"q": "Polo shirt style where the collar was flipped up",
		"a": "Popped collar",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Skate shoe brand with the 'jazz stripe' and checkerboard slip-ons",
		"a": "Vans",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Roll-on sparkle for your face and shoulders",
		"a": "Body glitter",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Glitter"]
	},
	{
		"q": "Spaghetti-strap silky dress of the '90s",
		"a": "Slip dress",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Curved, narrow sunglasses like Neo's",
		"a": "Tiny sunglasses",
		"v": 600,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Matrix sunglasses"]
	},
	{
		"q": "Cloth tied as a headband, Tupac style",
		"a": "Bandana",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Fabric-covered hair tie",
		"a": "Scrunchie",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Kimora Lee Simmons' brand with a cat logo",
		"a": "Baby Phat",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Jay-Z's clothing label",
		"a": "Rocawear",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Diddy's clothing line",
		"a": "Sean John",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Sneaker you pumped up with a basketball button",
		"a": "Reebok Pump",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["The Pump"]
	},
	{
		"q": "Nike sneaker with spring columns in the heel (2000)",
		"a": "Nike Shox",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Shox"]
	},
	{
		"q": "Knee-length shorts with big side pockets",
		"a": "Cargo shorts",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Slatted 'blinds' glasses Kanye wore in 2007",
		"a": "Shutter shades",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Baggy harem pants MC Hammer danced in",
		"a": "Hammer pants",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Clothes worn backwards, made famous by Kris Kross",
		"a": "Backwards clothes",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Backwards jeans"]
	},
	{
		"q": "Britney & Justin's matching all-denim outfits (2001)",
		"a": "Canadian tuxedo",
		"v": 600,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Double denim", "All denim"]
	},
	{
		"q": "Boy hairstyle parted down the middle",
		"a": "Curtains",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Curtain bangs", "Middle part"]
	},
	{
		"q": "Wide cropped pants of 2005",
		"a": "Gauchos",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Gaucho pants"]
	},
	{
		"q": "Big soft shawl every 2000s girl owned",
		"a": "Pashmina",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Wheat-colored work boots, aka 'Timbs'",
		"a": "Timberland boots",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Timbs", "Timberland"]
	},
	{
		"q": "Nike sneaker Nelly rapped about in 2002",
		"a": "Air Force 1",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Air Force Ones", "AF1"]
	},
	{
		"q": "Cher's yellow plaid outfit in 'Clueless'",
		"a": "Plaid skirt suit",
		"v": 600,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Yellow plaid", "Clueless outfit"]
	},
	{
		"q": "Flared low-rise jeans of the early 2000s",
		"a": "Low-rise jeans",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Hip-huggers"]
	},
	{
		"q": "Grunge staple tied around the waist",
		"a": "Flannel shirt",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Flannel"]
	},
	{
		"q": "Wrist band that 'snapped' and curled around your arm",
		"a": "Slap bracelet",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Snap bracelet"]
	},
	{
		"q": "Color-changing ring that 'read your mood'",
		"a": "Mood ring",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Rainbow 'zigzag' stretch comb headband",
		"a": "Zigzag headband",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Comb headband"]
	},
	{
		"q": "Sporty sandals with velcro straps",
		"a": "Tevas",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Teva"]
	},
	{
		"q": "Belly-baring shirt of Britney and the Spice Girls",
		"a": "Crop top",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Bracelet asking 'What Would Jesus Do?'",
		"a": "WWJD bracelet",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["WWJD"]
	},
	{
		"q": "Skate brand with a puffy-shoe and star logo",
		"a": "DC Shoes",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["DC"]
	},
	{
		"q": "Three-stripe brand behind tearaway pants and Superstars",
		"a": "Adidas",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Extreme sour candy with a puckering-face kid on the bag",
		"a": "Warheads",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Flavored powder you licked off a candy stick",
		"a": "Fun Dip",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Lik-M-Aid"]
	},
	{
		"q": "Shredded bubble gum in a pouch for ballplayers",
		"a": "Big League Chew",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Jewel-shaped lollipop you wore on your finger",
		"a": "Ring Pop",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Lollipop you pushed up out of a tube",
		"a": "Push Pop",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Lollipop in a baby bottle with dipping powder",
		"a": "Baby Bottle Pop",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Lollipop with a liquid sour gel you poured on",
		"a": "Juicy Drop Pop",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Kangaroo cookies with a tub of frosting",
		"a": "Dunkaroos",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Fruit snacks that burst with juice",
		"a": "Gushers",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Fruit Gushers"]
	},
	{
		"q": "Three feet of fruit leather rolled around paper",
		"a": "Fruit by the Foot",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "'Six feet of bubble gum' in a round case",
		"a": "Bubble Tape",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Hubba Bubba Bubble Tape"]
	},
	{
		"q": "Super-sour gum named after a crying infant",
		"a": "Cry Baby",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Cry Baby gum"]
	},
	{
		"q": "Gummy candy rope covered in tiny crunchy bits",
		"a": "Nerds Rope",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Hollow chocolate ball with a toy inside",
		"a": "Wonder Ball",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Chocolate egg with a toy capsule inside",
		"a": "Kinder Surprise",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Kinder Egg"]
	},
	{
		"q": "Taffy bars famous for the 'mystery' white flavor",
		"a": "Airheads",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Taffy with jokes printed on the wrapper",
		"a": "Laffy Taffy",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Gummies that are sour, then sweet",
		"a": "Sour Patch Kids",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Candy bar Bart Simpson said 'nobody better lay a finger on'",
		"a": "Butterfinger",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Fruit chews that told you to 'Taste the rainbow'",
		"a": "Skittles",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Jawbreaker from Willy Wonka that 'never' ends",
		"a": "Everlasting Gobstopper",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Gobstopper"]
	},
	{
		"q": "Candy that crackled and popped on your tongue",
		"a": "Pop Rocks",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Stretchy string of hard candy beads you wore",
		"a": "Candy necklace",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Colored sugar dots stuck on paper strips",
		"a": "Candy Buttons",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Candy dots"]
	},
	{
		"q": "Wax bottles filled with sugary juice",
		"a": "Nik-L-Nip",
		"v": 600,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Wax bottles"]
	},
	{
		"q": "Ultra-sour candy sold in a toxic-drum container",
		"a": "Toxic Waste",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Flavored sugar powder in paper straws",
		"a": "Pixy Stix",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Chewy fruit capsules sold in a box with two names",
		"a": "Mike and Ike",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Red, fish-shaped gummy",
		"a": "Swedish Fish",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Candy shaped like soda-bottle caps",
		"a": "Bottle Caps",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Cinnamon jawbreaker that burned your mouth",
		"a": "Atomic Fireball",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Fireball"]
	},
	{
		"q": "Fruit chews that were 'unexplainably juicy'",
		"a": "Starburst",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "'Curiously strong' mints in a tin",
		"a": "Altoids",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Mints that made Diet Coke explode (2006 viral video)",
		"a": "Mentos",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Lollipop with a chewy chocolate center: 'How many licks?'",
		"a": "Tootsie Pop",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Lollipop with a bubble gum center",
		"a": "Blow Pop",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Charms Blow Pop"]
	},
	{
		"q": "Fruit snack sheets you peeled off cellophane",
		"a": "Fruit Roll-Ups",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Candy sticks that looked like cigarettes",
		"a": "Candy cigarettes",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Sour sugar-coated licorice straws",
		"a": "Sour Punch Straws",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Sour Punch"]
	},
	{
		"q": "White chocolate bar with cookie bits Hershey's launched in 1994",
		"a": "Cookies 'n' Creme",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Hershey's Cookies 'n' Creme"]
	},
	{
		"q": "Two cookie bars, 'Left' and 'Right' factories",
		"a": "Twix",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "'Gimme a Break' chocolate wafer",
		"a": "Kit Kat",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Candy whose 1995 color vote added blue",
		"a": "M&M's",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "'You're not you when you're hungry'",
		"a": "Snickers",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Candy bar named after a large sum of money",
		"a": "100 Grand",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["100 Grand Bar"]
	},
	{
		"q": "Hard candy in Watermelon, Green Apple and Blue Raspberry",
		"a": "Jolly Rancher",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Taffy squares you could save 'for later'",
		"a": "Now and Later",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Chewy cinnamon candies in a fiery red box",
		"a": "Hot Tamales",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Sour-coated lemon balls",
		"a": "Lemonheads",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Tiny lollipops with a 'Mystery' flavor",
		"a": "Dum Dums",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Spanish lollipop whose logo Salvador Dalí designed",
		"a": "Chupa Chups",
		"v": 600,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Fruit-shaped hard candies including a banana",
		"a": "Runts",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Caramel log with a creamy filling and cow print",
		"a": "Cow Tales",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Tiny mints in a plastic flip-top box",
		"a": "Tic Tac",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Gum with a comic strip inside the wrapper",
		"a": "Bazooka",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Bazooka Joe"]
	},
	{
		"q": "Striped gum with a zebra mascot",
		"a": "Fruit Stripe",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Ring-shaped candies with a hole in the middle",
		"a": "Life Savers",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Candy you clicked out of a cartoon-head dispenser",
		"a": "Pez",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Candy that turns into gum as you chew it",
		"a": "Razzles",
		"v": 600,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Caramel-and-cream hard candies from 1998",
		"a": "Creme Savers",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Life Savers Creme Savers"]
	},
	{
		"q": "Malted milk balls in a milk-carton box",
		"a": "Whoppers",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Chocolate kiss wrapped in foil with a paper plume",
		"a": "Hershey's Kisses",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Kisses"]
	},
	{
		"q": "Peanut butter cups in orange packaging",
		"a": "Reese's Peanut Butter Cups",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Reese's"]
	},
	{
		"q": "Candy sold in a mini plastic trash can (1990s)",
		"a": "Garbage Candy",
		"v": 600,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Garbage Can-dy"]
	},
	{
		"q": "Pager-shaped candy dispenser you clipped to your waistband",
		"a": "Bubble Beeper",
		"v": 600,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Bubble gum strips sold in a fake bandage tin",
		"a": "Ouch! Bubble Gum",
		"v": 600,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Ouch gum", "Ouch"]
	},
	{
		"q": "Joey asks: 'How you doin'?'",
		"a": "Friends",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Jerry sneers: 'Hello, Newman.'",
		"a": "Seinfeld",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "A West Philadelphia teen moves in with his rich aunt and uncle",
		"a": "The Fresh Prince of Bel-Air",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia",
		"alt": ["Fresh Prince"]
	},
	{
		"q": "Steve Urkel asks: 'Did I do that?'",
		"a": "Family Matters",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "The Tanner family of San Francisco",
		"a": "Full House",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Cory Matthews and his teacher Mr. Feeny",
		"a": "Boy Meets World",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Tim 'The Tool Man' Taylor hosts 'Tool Time'",
		"a": "Home Improvement",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "A psychiatrist hosts a radio show on KACL in Seattle",
		"a": "Frasier",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Twins Tia and Tamera, separated at birth",
		"a": "Sister, Sister",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "A teen witch with a talking cat named Salem",
		"a": "Sabrina the Teenage Witch",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia",
		"alt": ["Sabrina"]
	},
	{
		"q": "Detroit DJ show with Gina, Tommy, Cole and Pam (1992)",
		"a": "Martin",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Khadijah runs 'Flavor' magazine in Brooklyn",
		"a": "Living Single",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Sportswriter Ray Barone and his meddling parents",
		"a": "Everybody Loves Raymond",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia",
		"alt": ["Raymond"]
	},
	{
		"q": "Fran Fine, the flashy nanny from Flushing",
		"a": "The Nanny",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Kelso, Hyde and Fez in Point Place, Wisconsin",
		"a": "That '70s Show",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "A gay lawyer and his straight interior-designer best friend",
		"a": "Will & Grace",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "The Conner family of Lanford, Illinois (1988)",
		"a": "Roseanne",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Al Bundy, the miserable shoe salesman",
		"a": "Married... with Children",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Brandy plays a teen in Leimert Park, L.A.",
		"a": "Moesha",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Drew works at Winfred-Louder department store in Cleveland",
		"a": "The Drew Carey Show",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Aliens pose as the Solomon family",
		"a": "3rd Rock from the Sun",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia",
		"alt": ["3rd Rock"]
	},
	{
		"q": "'Who loves orange soda?'",
		"a": "Kenan & Kel",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Frank Lambert and Carol Foster blend their families",
		"a": "Step by Step",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Zack Morris and friends at Bayside High",
		"a": "Saved by the Bell",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Shawn and Marlon run a Harlem newsstand",
		"a": "The Wayans Bros.",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Steve teaches music at Booker T. Washington High in Chicago",
		"a": "The Steve Harvey Show",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Jamie works at his family's King's Tower hotel",
		"a": "The Jamie Foxx Show",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Mark Cooper, ex-NBA player turned substitute teacher",
		"a": "Hangin' with Mr. Cooper",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "T.J. Henderson, a 10-year-old genius in high school",
		"a": "Smart Guy",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Newlyweds Paul and Jamie Buchman in Manhattan",
		"a": "Mad About You",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Sitcom about the owner of the bookstore 'Buy the Book' (1994)",
		"a": "Ellen",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "The staff of New York radio station WNYX",
		"a": "NewsRadio",
		"v": 600,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Michael J. Fox plays New York's deputy mayor",
		"a": "Spin City",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "The staff of 'Blush' fashion magazine",
		"a": "Just Shoot Me!",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "A free-spirited yoga teacher marries a buttoned-up lawyer",
		"a": "Dharma & Greg",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Doug Heffernan drives for IPS in Queens",
		"a": "The King of Queens",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Teen with a pet alligator named Elvis talks to the camera",
		"a": "Clarissa Explains It All",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia",
		"alt": ["Clarissa"]
	},
	{
		"q": "Students at Hillman College",
		"a": "A Different World",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Mayim Bialik's teen; her brother Joey says 'Whoa!'",
		"a": "Blossom",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Cousin Balki Bartokomous moves to Chicago",
		"a": "Perfect Strangers",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Candice Bergen anchors the news show 'FYI'",
		"a": "Murphy Brown",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Hayden Fox leads the Minnesota State Screaming Eagles football team",
		"a": "Coach",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Two brothers run a tiny airline on Nantucket",
		"a": "Wings",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "The Boston bar 'where everybody knows your name' (ended 1993)",
		"a": "Cheers",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "D.L. Hughley moves his family to the suburbs",
		"a": "The Hughleys",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "A family whose son talks to a stuffed bunny, Mr. Floppy",
		"a": "Unhappily Ever After",
		"v": 600,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "The Seaver family of Long Island (ended 1992)",
		"a": "Growing Pains",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Baby Sinclair yells 'Not the mama!'",
		"a": "Dinosaurs",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Robert Townsend plays a professor-dad",
		"a": "The Parent 'Hood",
		"v": 600,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "LL Cool J plays a retired football player",
		"a": "In the House",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Nikki Parker chases 'Professor Oglevee'",
		"a": "The Parkers",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Malcolm-Jamal Warner and Eddie Griffin share a sports bar",
		"a": "Malcolm & Eddie",
		"v": 600,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "A cartoonist in Manhattan, played by Lea Thompson",
		"a": "Caroline in the City",
		"v": 600,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Brooke Shields as a San Francisco magazine columnist",
		"a": "Suddenly Susan",
		"v": 600,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Ted Danson as a grumpy Bronx doctor",
		"a": "Becker",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Four older women share a house in Miami (ended 1992)",
		"a": "The Golden Girls",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Brett Butler as a single mom working at a refinery",
		"a": "Grace Under Fire",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "The Huxtables of Brooklyn (ended 1992)",
		"a": "The Cosby Show",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "1996 CBS sitcom: Hilton Lucas, laid-off airline worker",
		"a": "Cosby",
		"v": 600,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Kirstie Alley runs a Manhattan lingerie company",
		"a": "Veronica's Closet",
		"v": 600,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Nickelodeon show set on the Bar None dude ranch in Arizona",
		"a": "Hey Dude",
		"v": 600,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Talking owl-like robot that 'learned' English (1998)",
		"a": "Furby",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Bandai's egg-shaped digital pet",
		"a": "Tamagotchi",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Plush Muppet that giggled when squeezed; 1996 shopping riots",
		"a": "Tickle Me Elmo",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Ty's bean-filled collectible plush with heart tags",
		"a": "Beanie Babies",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Milk caps you flipped with a heavy slammer",
		"a": "Pogs",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Milk caps"]
	},
	{
		"q": "Tiny dolls that lived in a pocket-sized compact",
		"a": "Polly Pocket",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Pump-action water blaster (1990)",
		"a": "Super Soaker",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Pass-it game that yelled 'Twist it! Pull it!'",
		"a": "Bop It",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Mini trampolines you strapped to your feet",
		"a": "Moon Shoes",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Ankle hoop you skipped over while it spun",
		"a": "Skip-It",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Nickelodeon's squishy goo that made rude noises",
		"a": "Gak",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Bead-filled moldable foam from Nickelodeon",
		"a": "Floam",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Inflatable boxing gloves for living-room fights",
		"a": "Socker Boppers",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Foam dart and ball blaster brand",
		"a": "Nerf",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Nerf blaster"]
	},
	{
		"q": "Rubbery ball made of hundreds of floppy strands",
		"a": "Koosh ball",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Koosh"]
	},
	{
		"q": "Wild-haired dolls with a jewel in the belly",
		"a": "Treasure Trolls",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Troll dolls", "Trolls"]
	},
	{
		"q": "Morphin' action figures from the 1993 TV show",
		"a": "Power Rangers",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Mighty Morphin Power Rangers"]
	},
	{
		"q": "Pocket monster trading cards that hit the U.S. in 1999",
		"a": "Pokémon cards",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Pokémon TCG"]
	},
	{
		"q": "Tiny finger skateboards (1999)",
		"a": "Tech Deck",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Fingerboard"]
	},
	{
		"q": "The 'Brain' was this brand's yo-yo of the 1998 craze",
		"a": "Yomega",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Yomega Brain"]
	},
	{
		"q": "Tiny cars sold with ads by the world's fastest talker",
		"a": "Micro Machines",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Hero whose playsets folded out of skulls and monster heads",
		"a": "Mighty Max",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Plush dog that 'gave birth' to surprise puppies",
		"a": "Puppy Surprise",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Electronic board game where you called boys to find your secret admirer",
		"a": "Dream Phone",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Board game with a talking cash register and mall",
		"a": "Mall Madness",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Shooting-puck game: 'You'll get caught up in the ___!'",
		"a": "Crossfire",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Sneak to the fridge without waking him: 'Don't Wake ___'",
		"a": "Don't Wake Daddy",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Flying fairy dolls launched from a pull-string base",
		"a": "Sky Dancers",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "1992 Barbie with floor-length hair; best-selling Barbie ever",
		"a": "Totally Hair Barbie",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Tiger Electronics' digital pets rivaling Tamagotchi",
		"a": "Giga Pets",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Rods-and-connectors building set (1992)",
		"a": "K'NEX",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Space ranger toy that sold out after 1995's 'Toy Story'",
		"a": "Buzz Lightyear",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Tiny plastic figures you flicked across the table (1998)",
		"a": "Crazy Bones",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Half-shark, half-man action figures (1994)",
		"a": "Street Sharks",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Voice recorder toy that played your words back silly",
		"a": "Yak Bak",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Tiger Electronics' password-protected electronic diary",
		"a": "Dear Diary",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Footbag you kept in the air without hands",
		"a": "Hacky sack",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Footbag"]
	},
	{
		"q": "Bandai's 1997 'boys' virtual pet' that battled",
		"a": "Digimon",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Digivice", "Digital Monster"]
	},
	{
		"q": "Big purple dinosaur plush",
		"a": "Barney",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Barney the Dinosaur"]
	},
	{
		"q": "Plush Tinky Winky, Dipsy, Laa-Laa and Po",
		"a": "Teletubbies",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Inline skates brand name everyone used",
		"a": "Rollerblades",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Inline skates"]
	},
	{
		"q": "Folding aluminum kick scooter craze (2000)",
		"a": "Razor scooter",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Razor"]
	},
	{
		"q": "Bucket game that spits balls out and sings 'I'm ___!'",
		"a": "Mr. Bucket",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Pull-string cowboy: 'There's a snake in my boot!'",
		"a": "Woody doll",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Sheriff Woody", "Woody"]
	},
	{
		"q": "1997 dolls of Posh, Scary, Sporty, Baby and Ginger",
		"a": "Spice Girls dolls",
		"v": 600,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Golf game where a gator snaps your ball back",
		"a": "Gator Golf",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Foam planes you pumped full of air and flew (1998)",
		"a": "Air Hogs",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Pikachu virtual pet that counted your steps (1998)",
		"a": "Pokémon Pikachu",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Pocket Pikachu"]
	},
	{
		"q": "Remote-control car that flipped over and kept driving",
		"a": "Tyco Rebound",
		"v": 600,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Rebound"]
	},
	{
		"q": "Soft fabric dolls with yarn hair (1998)",
		"a": "Groovy Girls",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "1992 Barbie as tall as a 3-year-old",
		"a": "My Size Barbie",
		"v": 600,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Plush pro wrestlers you could body-slam (1990)",
		"a": "Wrestling Buddies",
		"v": 600,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["WWF Wrestling Buddies"]
	},
	{
		"q": "1995 game where you pull boogers from a kid's nose",
		"a": "Gooey Louie",
		"v": 600,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Board game where you collect jewelry to win the crown",
		"a": "Pretty Pretty Princess",
		"v": 600,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Cartridge cheat device that plugged into your NES",
		"a": "Game Genie",
		"v": 600,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Sega's 2000 robot puppy",
		"a": "Poo-Chi",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Squishy rainbow-colored tube toy you could never hold",
		"a": "Water wiggler",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Water snake", "Wiggly wiggler"]
	},
	{
		"q": "Battle tops you launched with a ripcord (2000)",
		"a": "Beyblade",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Lego's 1999 'galaxy far, far away' sets",
		"a": "LEGO Star Wars",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Plush teddy you drew on with markers, then washed clean (1996)",
		"a": "Doodle Bear",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Tiger's 2000 keychain players that played one minute of a pop song",
		"a": "Hit Clips",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Super Nintendo light-gun bazooka",
		"a": "Super Scope",
		"v": 600,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Bouncy rubber ball with a handle you sat on and hopped",
		"a": "Hoppity Hop",
		"v": 600,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Space hopper"]
	},
	{
		"q": "Mario's 1996 jump into 3D",
		"a": "Super Mario 64",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Blue hedgehog who collects rings",
		"a": "Sonic the Hedgehog",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Sonic"]
	},
	{
		"q": "Fighting game with 'Finish him!' and Fatalities",
		"a": "Mortal Kombat",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "1991 fighter where Ryu yells 'Hadouken!'",
		"a": "Street Fighter II",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Street Fighter"]
	},
	{
		"q": "Link plays a magical instrument to travel through time (1998)",
		"a": "The Legend of Zelda: Ocarina of Time",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Ocarina of Time", "Zelda"]
	},
	{
		"q": "Gotta catch 'em all on Game Boy (1998 U.S.)",
		"a": "Pokémon Red and Blue",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": [
			"Pokémon Red",
			"Pokémon Blue",
			"Pokémon"
		]
	},
	{
		"q": "1994 SNES game with Diddy and a necktie-wearing ape",
		"a": "Donkey Kong Country",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Lara Croft raids ancient ruins",
		"a": "Tomb Raider",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Orange bandicoot spinning through crates",
		"a": "Crash Bandicoot",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Purple dragon who frees his frozen elders",
		"a": "Spyro the Dragon",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Spyro"]
	},
	{
		"q": "1997 N64 James Bond shooter",
		"a": "GoldenEye 007",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["GoldenEye"]
	},
	{
		"q": "Life simulator where people speak Simlish (2000)",
		"a": "The Sims",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Skateboarding series with 'Superman' by Goldfinger",
		"a": "Tony Hawk's Pro Skater",
		"v": 600,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Tony Hawk"]
	},
	{
		"q": "Master Chief's 2001 debut",
		"a": "Halo: Combat Evolved",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Halo"]
	},
	{
		"q": "Crime series set in Liberty City and Vice City",
		"a": "Grand Theft Auto",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["GTA"]
	},
	{
		"q": "2005 game with a plastic guitar controller",
		"a": "Guitar Hero",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Arcade game where you stomp arrows on a dance pad",
		"a": "Dance Dance Revolution",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["DDR"]
	},
	{
		"q": "Block-building survival game with Creepers",
		"a": "Minecraft",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "2017 battle royale famous for its dances",
		"a": "Fortnite",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Fortnite Battle Royale"]
	},
	{
		"q": "Slingshot birds at green pigs",
		"a": "Angry Birds",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Swipe to slice flying fruit",
		"a": "Fruit Ninja",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Nintendo racer with the dreaded blue shell",
		"a": "Mario Kart",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Mario Kart 64"]
	},
	{
		"q": "Nintendo stars knock each other off the stage",
		"a": "Super Smash Bros.",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Smash Bros."]
	},
	{
		"q": "Zombies in Raccoon City",
		"a": "Resident Evil",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "2006 Wii launch title with bowling and tennis",
		"a": "Wii Sports",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "WWII shooter series that began in 2003",
		"a": "Call of Duty",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "2004 online world of Azeroth",
		"a": "World of Warcraft",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["WoW"]
	},
	{
		"q": "Cloud Strife battles Sephiroth (1997)",
		"a": "Final Fantasy VII",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["FF7"]
	},
	{
		"q": "Solid Snake hides in a cardboard box",
		"a": "Metal Gear Solid",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "1993 shooter: space marine versus demons on Mars",
		"a": "Doom",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Basketball arcade game: 'He's on fire!'",
		"a": "NBA Jam",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Football series with the infamous cover curse",
		"a": "Madden NFL",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Madden"]
	},
	{
		"q": "A bear with a bird in his backpack",
		"a": "Banjo-Kazooie",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Pay off your house loan to Tom Nook",
		"a": "Animal Crossing",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "An earthworm in a super-suit (1994)",
		"a": "Earthworm Jim",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Pink puffball who inhales enemies",
		"a": "Kirby",
		"v": 600,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Kirby's Dream Land"]
	},
	{
		"q": "'Do a barrel roll!'",
		"a": "Star Fox 64",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Star Fox"]
	},
	{
		"q": "Board game party with minigames and stars",
		"a": "Mario Party",
		"v": 600,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Gordon Freeman and his crowbar",
		"a": "Half-Life",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Real-time strategy with Terrans, Zerg and Protoss",
		"a": "StarCraft",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Build parks and rides until guests get sick",
		"a": "RollerCoaster Tycoon",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Nathan Drake, treasure hunter",
		"a": "Uncharted",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Uncharted: Drake's Fortune"]
	},
	{
		"q": "Joel and Ellie cross a fungus-ravaged America",
		"a": "The Last of Us",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Outlaw John Marston",
		"a": "Red Dead Redemption",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "'The cake is a lie'",
		"a": "Portal",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Underwater city of Rapture: 'Would you kindly?'",
		"a": "BioShock",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Commander Shepard saves the galaxy",
		"a": "Mass Effect",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "'I used to be an adventurer like you, then I took an arrow in the knee'",
		"a": "The Elder Scrolls V: Skyrim",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Skyrim"]
	},
	{
		"q": "Summoner's Rift battle arena",
		"a": "League of Legends",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["LoL"]
	},
	{
		"q": "2016 app that sent people walking to catch creatures",
		"a": "Pokémon Go",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Match-three candy game that took over Facebook",
		"a": "Candy Crush Saga",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Candy Crush"]
	},
	{
		"q": "Facebook farming game everyone sent you requests for",
		"a": "FarmVille",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Dr. Kawashima trains your brain on Nintendo DS",
		"a": "Brain Age",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Mario hops between tiny planets (2007)",
		"a": "Super Mario Galaxy",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Sora teams up with Donald and Goofy",
		"a": "Kingdom Hearts",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Lombax mechanic and his robot buddy",
		"a": "Ratchet & Clank",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Hero shooter starring Tracer (2016)",
		"a": "Overwatch",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Find the impostor among the crewmates",
		"a": "Among Us",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Tap to flap through green pipes (2013)",
		"a": "Flappy Bird",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Peashooters defend your lawn",
		"a": "Plants vs. Zombies",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Link wakes up after 100 years (2017)",
		"a": "The Legend of Zelda: Breath of the Wild",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Breath of the Wild", "BOTW"]
	},
	{
		"q": "2008 Wii game: yoga and hula hoops on a balance board",
		"a": "Wii Fit",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "SNES launch game where Mario first rides Yoshi",
		"a": "Super Mario World",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Bikini Bottom fry cook (1999)",
		"a": "SpongeBob SquarePants",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["SpongeBob"]
	},
	{
		"q": "SpongeBob's starfish best friend",
		"a": "Patrick Star",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Patrick"]
	},
	{
		"q": "Cheapskate crab who owns the Krusty Krab",
		"a": "Mr. Krabs",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Mr."]
	},
	{
		"q": "Squirrel from Texas living underwater",
		"a": "Sandy Cheeks",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Sandy"]
	},
	{
		"q": "Grumpy clarinet-playing cashier",
		"a": "Squidward Tentacles",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Squidward"]
	},
	{
		"q": "SpongeBob's pufferfish boating teacher",
		"a": "Mrs. Puff",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Mrs."]
	},
	{
		"q": "Mr. Krabs' whale daughter",
		"a": "Pearl Krabs",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Pearl"]
	},
	{
		"q": "Experiment 626 (2002)",
		"a": "Stitch",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Queen with ice powers (2013)",
		"a": "Elsa",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Snowman who likes warm hugs",
		"a": "Olaf",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Lion cub who just can't wait to be king (1994)",
		"a": "Simba",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Street rat with a magic lamp (1992)",
		"a": "Aladdin",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Phenomenal cosmic powers, itty-bitty living space",
		"a": "Genie",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Princess with 70 feet of magic hair (2010)",
		"a": "Rapunzel",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Wayfinder of Motunui (2016)",
		"a": "Moana",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Ogre with layers like an onion (2001)",
		"a": "Shrek",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Talking sidekick who loves waffles",
		"a": "Donkey",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Swashbuckling cat with big eyes",
		"a": "Puss in Boots",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Puss"]
	},
	{
		"q": "Princess by day, ogre by night",
		"a": "Princess Fiona",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Princess"]
	},
	{
		"q": "Dragon Warrior panda (2008)",
		"a": "Po",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Supervillain dad of the Minions (2010)",
		"a": "Gru",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Sega's blue speedster (1991)",
		"a": "Sonic the Hedgehog",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Sonic"]
	},
	{
		"q": "Two-tailed fox sidekick (1992)",
		"a": "Miles \"Tails\" Prower",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Miles"]
	},
	{
		"q": "Burger-shop dad (2011)",
		"a": "Bob Belcher",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Bob"]
	},
	{
		"q": "Adventure Time hero (2010)",
		"a": "Finn the Human",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Finn"]
	},
	{
		"q": "Shape-shifting magical dog",
		"a": "Jake the Dog",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Jake"]
	},
	{
		"q": "Half-Gem boy (2013)",
		"a": "Steven Universe",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Steven"]
	},
	{
		"q": "Fusion leader of the Crystal Gems",
		"a": "Garnet",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Elegant Crystal Gem",
		"a": "Pearl",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Purple Crystal Gem",
		"a": "Amethyst",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Crown-wearing wizard who kidnaps princesses",
		"a": "Ice King",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Ice"]
	},
	{
		"q": "Race car: 'Ka-chow!' (2006)",
		"a": "Lightning McQueen",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Lightning"]
	},
	{
		"q": "Rusty tow truck",
		"a": "Mater",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "One-eyed green monster (2001)",
		"a": "Mike Wazowski",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Mike"]
	},
	{
		"q": "Fish who just keeps swimming (2003)",
		"a": "Dory",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Boy with the Omnitrix (2005)",
		"a": "Ben Tennyson",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Ben"]
	},
	{
		"q": "Only boy among 10 sisters (2016)",
		"a": "Lincoln Loud",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Lincoln"]
	},
	{
		"q": "Rock-loving Loud sister",
		"a": "Luna Loud",
		"v": 600,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Luna"]
	},
	{
		"q": "Gravity Falls twin with the journal (2012)",
		"a": "Dipper Pines",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Dipper"]
	},
	{
		"q": "Sweater-loving Gravity Falls twin",
		"a": "Mabel Pines",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Mabel"]
	},
	{
		"q": "Mystery Shack owner",
		"a": "Grunkle Stan",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Grunkle"]
	},
	{
		"q": "Human girl at a witch school (2020)",
		"a": "Luz Noceda",
		"v": 600,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Luz"]
	},
	{
		"q": "Rival witch at Hexside (2020)",
		"a": "Amity Blight",
		"v": 600,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Amity"]
	},
	{
		"q": "Girl stranded in Amphibia (2019)",
		"a": "Anne Boonchuy",
		"v": 600,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Anne"]
	},
	{
		"q": "Secret agent pet (2007)",
		"a": "Perry the Platypus",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Perry"]
	},
	{
		"q": "Triangle-headed summer inventor",
		"a": "Phineas Flynn",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Phineas"]
	},
	{
		"q": "Evil scientist of Danville",
		"a": "Dr. Heinz Doofenshmirtz",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Dr."]
	},
	{
		"q": "Teen hero: 'Call me, beep me' (2002)",
		"a": "Kim Possible",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Kim"]
	},
	{
		"q": "Bald baby with a screwdriver in 'Rugrats'",
		"a": "Tommy Pickles",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Tommy"]
	},
	{
		"q": "Spoiled 3-year-old Rugrats bully",
		"a": "Angelica Pickles",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Angelica"]
	},
	{
		"q": "Football-headed kid in a tiny blue cap (Nickelodeon, 1996)",
		"a": "Arnold",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Arnold Shortman"]
	},
	{
		"q": "Unibrowed girl secretly in love with Arnold",
		"a": "Helga Pataki",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Helga"]
	},
	{
		"q": "Boy genius with a secret lab and a sister named Dee Dee",
		"a": "Dexter",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Pompadoured muscle-man: 'Man, I'm pretty!'",
		"a": "Johnny Bravo",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Pink dog terrified of everything in Nowhere, Kansas",
		"a": "Courage the Cowardly Dog",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Courage"]
	},
	{
		"q": "Sugar, spice and Chemical X heroines",
		"a": "The Powerpuff Girls",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Blossom, Bubbles and Buttercup"]
	},
	{
		"q": "Lab mice trying to take over the world",
		"a": "Pinky and the Brain",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Yakko, Wakko and Dot",
		"a": "Animaniacs",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["The Warner siblings"]
	},
	{
		"q": "Deadpan MTV teen in Lawndale",
		"a": "Daria",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Daria Morgendorffer"]
	},
	{
		"q": "Football-shaped evil baby with a British accent (1999)",
		"a": "Stewie Griffin",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Stewie"]
	},
	{
		"q": "South Park's 'Respect my authoritah!' kid",
		"a": "Eric Cartman",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Cartman"]
	},
	{
		"q": "Propane salesman from Arlen, Texas",
		"a": "Hank Hill",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Chihuahua and cat duo of Nickelodeon (1991)",
		"a": "Ren & Stimpy",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Wallaby who lives in O-Town",
		"a": "Rocko",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Conjoined cat and dog",
		"a": "CatDog",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Kid whose fairy godparents are Cosmo and Wanda",
		"a": "Timmy Turner",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Timmy"]
	},
	{
		"q": "Boy genius with a huge swirl of hair and robot dog Goddard",
		"a": "Jimmy Neutron",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Teen who is half-ghost",
		"a": "Danny Phantom",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Last airbender with an arrow tattoo",
		"a": "Aang",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Banished Fire Nation prince",
		"a": "Zuko",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Alien invader with a robot named GIR",
		"a": "Invader Zim",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Zim"]
	},
	{
		"q": "Explorer girl with Backpack and Map",
		"a": "Dora the Explorer",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Dora"]
	},
	{
		"q": "Puppy who leaves paw-print clues for Steve",
		"a": "Blue",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Blue's Clues"]
	},
	{
		"q": "Aardvark in glasses from Elwood City",
		"a": "Arthur",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Arthur Read"]
	},
	{
		"q": "Mad scientist grandpa: 'Wubba lubba dub dub!' (2013)",
		"a": "Rick Sanchez",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Rick"]
	},
	{
		"q": "Washed-up sitcom horse (2014)",
		"a": "BoJack Horseman",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["BoJack"]
	},
	{
		"q": "British piglet who loves muddy puddles",
		"a": "Peppa Pig",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Peppa"]
	},
	{
		"q": "Pull-string cowboy sheriff (1995)",
		"a": "Woody",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Sheriff Woody"]
	},
	{
		"q": "Big blue furry scarer, partner of Mike",
		"a": "Sulley",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["James P. Sullivan", "Sully"]
	},
	{
		"q": "Trash-compacting robot (2008)",
		"a": "WALL-E",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Balloon-flying widower (2009)",
		"a": "Carl Fredricksen",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Carl"]
	},
	{
		"q": "Superhero dad Bob Parr",
		"a": "Mr. Incredible",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Tiny costume designer: 'No capes!'",
		"a": "Edna Mode",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Edna"]
	},
	{
		"q": "Warrior who took her father's place in the army (1998)",
		"a": "Mulan",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Princess who loves the Beast (1991)",
		"a": "Belle",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Bell-ringer of Notre Dame (1996)",
		"a": "Quasimodo",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Hawaiian girl who adopted Stitch",
		"a": "Lilo",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Lilo Pelekai"]
	},
	{
		"q": "Emperor turned into a llama",
		"a": "Kuzco",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "New Orleans waitress turned frog (2009)",
		"a": "Tiana",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Princess Tiana"]
	},
	{
		"q": "Viking boy who trains a dragon (2010)",
		"a": "Hiccup",
		"v": 400,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Night Fury dragon",
		"a": "Toothless",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Yellow pill-shaped henchmen",
		"a": "Minions",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia",
		"alt": ["Minion"]
	},
	{
		"q": "Electric mouse: 'Pika pika!'",
		"a": "Pikachu",
		"v": 200,
		"cat": "cartoons",
		"pack": "nostalgia"
	},
	{
		"q": "Apple's first product (1976), hand-built by Steve Wozniak",
		"a": "Apple I",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Apple 1"]
	},
	{
		"q": "This 1984 computer was launched by a Super Bowl ad. Name it",
		"a": "Macintosh",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Mac", "Macintosh 128K"]
	},
	{
		"q": "Apple's laptop line from 1991, before the MacBook",
		"a": "PowerBook",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["PowerBook 100"]
	},
	{
		"q": "Apple's voice assistant that debuted on the iPhone 4S in 2011",
		"a": "Siri",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Unlock feature that replaced Touch ID on the iPhone X",
		"a": "Face ID",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Apple's 2018 smart speaker",
		"a": "HomePod",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Apple's coin-sized item tracker from 2021",
		"a": "AirTag",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["AirTags"]
	},
	{
		"q": "Apple's 2024 mixed-reality headset",
		"a": "Vision Pro",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Apple Vision Pro"]
	},
	{
		"q": "Which US carrier had the exclusive deal on this 2007 phone?",
		"a": "AT&T",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Cingular"]
	},
	{
		"q": "Name this 2013 iPhone with a colorful plastic back",
		"a": "iPhone 5c",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["5c"]
	},
	{
		"q": "The first iPhone with no home button (2017)",
		"a": "iPhone X",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["iPhone 10", "iPhone Ten"]
	},
	{
		"q": "Name this 2018 iPhone sold in yellow, coral and blue",
		"a": "iPhone XR",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["XR"]
	},
	{
		"q": "The first iPhone with three rear cameras (2019)",
		"a": "iPhone 11 Pro",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["11 Pro"]
	},
	{
		"q": "Year Apple was founded",
		"a": "1976",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "The often-forgotten third Apple co-founder who sold his stake for $800",
		"a": "Ronald Wayne",
		"v": 600,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Ron Wayne"]
	},
	{
		"q": "Director of Apple's famous '1984' Super Bowl ad",
		"a": "Ridley Scott",
		"v": 600,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Company Steve Jobs founded after leaving Apple in 1985, later bought by Apple",
		"a": "NeXT",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Animation studio Steve Jobs bought from George Lucas in 1986",
		"a": "Pixar",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "The 'i' in iMac originally stood for this",
		"a": "Internet",
		"v": 600,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Apple's two-word ad slogan from 1997",
		"a": "Think Different",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Apple's 2003 online store that sold songs for 99 cents",
		"a": "iTunes Store",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["iTunes", "iTunes Music Store"]
	},
	{
		"q": "Storage size of the very first iPod (2001)",
		"a": "5 GB",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["5 gigabytes", "5"]
	},
	{
		"q": "The touch-sensitive ring you spun to scroll on later iPods",
		"a": "Click wheel",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Chip maker Apple switched the Mac to in 2006",
		"a": "Intel",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Apple's first in-house Mac chip (2020)",
		"a": "M1",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Apple M1"]
	},
	{
		"q": "Apple's store for iPhone apps, opened in 2008",
		"a": "App Store",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "The first iPhone to drop the headphone jack",
		"a": "iPhone 7",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["7"]
	},
	{
		"q": "'You're holding it wrong': the iPhone behind Antennagate",
		"a": "iPhone 4",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["4"]
	},
	{
		"q": "Name of the fingerprint sensor that debuted on the iPhone 5s",
		"a": "Touch ID",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "The small reversible charging port introduced with the iPhone 5",
		"a": "Lightning",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Lightning connector"]
	},
	{
		"q": "Apple's streaming TV service launched in 2019",
		"a": "Apple TV+",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Apple TV Plus"]
	},
	{
		"q": "Nickname of Apple's ring-shaped Cupertino campus opened in 2017",
		"a": "Apple Park",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["The Spaceship"]
	},
	{
		"q": "Who became Apple's CEO in 2011?",
		"a": "Tim Cook",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Year Steve Jobs died",
		"a": "2011",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "The first Apple Stores opened in 2001 in Glendale, California, and Tysons Corner in this state",
		"a": "Virginia",
		"v": 600,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Tech support counter inside every Apple Store",
		"a": "Genius Bar",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Apple's colorful clamshell laptop from 1999",
		"a": "iBook",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Apple's 2000 desktop: the computer floated inside an 8-inch clear box",
		"a": "Power Mac G4 Cube",
		"v": 600,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["G4 Cube", "Cube"]
	},
	{
		"q": "Actor who played 'Mac' in the 'Get a Mac' ads",
		"a": "Justin Long",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "U2 album Apple put in everyone's iTunes library for free in 2014",
		"a": "Songs of Innocence",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "In 2018 Apple became the first US public company worth this much",
		"a": "$1 trillion",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["One trillion dollars", "A trillion"]
	},
	{
		"q": "Headphone company Apple bought in 2014 for about $3 billion",
		"a": "Beats",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Beats Electronics", "Beats by Dre"]
	},
	{
		"q": "Steve Wozniak's nickname",
		"a": "The Woz",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Woz"]
	},
	{
		"q": "1983 Apple computer that shares its name with Steve Jobs' daughter",
		"a": "Lisa",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Apple Lisa"]
	},
	{
		"q": "Scientist sitting under a tree on Apple's very first logo",
		"a": "Isaac Newton",
		"v": 600,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Newton"]
	},
	{
		"q": "Name of the twistable knob on the side of an Apple Watch",
		"a": "Digital Crown",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Apple's video-calling app introduced in 2010",
		"a": "FaceTime",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "The 2014 iPhone accused of bending in pockets ('Bendgate')",
		"a": "iPhone 6 Plus",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["6 Plus"]
	},
	{
		"q": "Apple app whose 2012 launch was so bad Tim Cook publicly apologized",
		"a": "Apple Maps",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Maps"]
	},
	{
		"q": "First macOS release named after a California place instead of a big cat (2013)",
		"a": "Mavericks",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["OS X Mavericks"]
	},
	{
		"q": "Code name of the very first Mac OS X release (2001)",
		"a": "Cheetah",
		"v": 600,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Whose catchphrase was 'One more thing...'?",
		"a": "Steve Jobs",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Jobs"]
	},
	{
		"q": "The last iPod model, discontinued in 2022",
		"a": "iPod touch",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Apple's tap-to-pay service launched in 2014",
		"a": "Apple Pay",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Apple's music streaming service launched in 2015",
		"a": "Apple Music",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Apple's cloud storage service announced in 2011",
		"a": "iCloud",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "The magnetic MacBook charger that snapped off if you tripped over the cord",
		"a": "MagSafe",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "84 ÷ 7 = ?",
		"a": "12",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "43 + 48 = ?",
		"a": "91",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "46 − 33 = ?",
		"a": "13",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "18 × 11 = ?",
		"a": "198",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "37 − 31 = ?",
		"a": "6",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "88 − 17 = ?",
		"a": "71",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "70 − 18 = ?",
		"a": "52",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "13 × 15 = ?",
		"a": "195",
		"v": 600,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "64 + 18 = ?",
		"a": "82",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "16 × 12 = ?",
		"a": "192",
		"v": 600,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "69 − 21 = ?",
		"a": "48",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "49 × 6 = ?",
		"a": "294",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "56 − 42 = ?",
		"a": "14",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "35 ÷ 7 = ?",
		"a": "5",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "56 − 49 = ?",
		"a": "7",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "23 + 71 = ?",
		"a": "94",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "42 × 6 = ?",
		"a": "252",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "57 ÷ 3 = ?",
		"a": "19",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "70 × 5 = ?",
		"a": "350",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "38 − 12 = ?",
		"a": "26",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "79 − 34 = ?",
		"a": "45",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "90 ÷ 3 = ?",
		"a": "30",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "88 ÷ 4 = ?",
		"a": "22",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "65 + 73 = ?",
		"a": "138",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "58 − 39 = ?",
		"a": "19",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "51 − 21 = ?",
		"a": "30",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "12 × 12 = ?",
		"a": "144",
		"v": 600,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "43 × 3 = ?",
		"a": "129",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "53 − 14 = ?",
		"a": "39",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "57 − 37 = ?",
		"a": "20",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "48 ÷ 6 = ?",
		"a": "8",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "16 × 9 = ?",
		"a": "144",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "36 ÷ 9 = ?",
		"a": "4",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "50 − 30 = ?",
		"a": "20",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "50 + 58 = ?",
		"a": "108",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "80 ÷ 8 = ?",
		"a": "10",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "16 × 7 = ?",
		"a": "112",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "44 × 8 = ?",
		"a": "352",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "79 + 39 = ?",
		"a": "118",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "85 + 58 = ?",
		"a": "143",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "12 × 11 = ?",
		"a": "132",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "51 + 14 = ?",
		"a": "65",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "13 × 12 = ?",
		"a": "156",
		"v": 600,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "14 + 57 = ?",
		"a": "71",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "73 − 69 = ?",
		"a": "4",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "24 ÷ 6 = ?",
		"a": "4",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "67 − 12 = ?",
		"a": "55",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "33 ÷ 3 = ?",
		"a": "11",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "72 ÷ 4 = ?",
		"a": "18",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "90 ÷ 5 = ?",
		"a": "18",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "30 ÷ 3 = ?",
		"a": "10",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "81 ÷ 9 = ?",
		"a": "9",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "80 − 66 = ?",
		"a": "14",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "81 + 38 = ?",
		"a": "119",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "12 + 92 = ?",
		"a": "104",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "99 − 52 = ?",
		"a": "47",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "38 + 83 = ?",
		"a": "121",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "57 × 3 = ?",
		"a": "171",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "44 − 35 = ?",
		"a": "9",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "51 − 36 = ?",
		"a": "15",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "20 + 40 = ?",
		"a": "60",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "30 ÷ 6 = ?",
		"a": "5",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "20 + 49 = ?",
		"a": "69",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "73 × 5 = ?",
		"a": "365",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "85 − 40 = ?",
		"a": "45",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "61 + 32 = ?",
		"a": "93",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "88 + 16 = ?",
		"a": "104",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "49 ÷ 7 = ?",
		"a": "7",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "90 ÷ 9 = ?",
		"a": "10",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "50 + 92 = ?",
		"a": "142",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "77 ÷ 7 = ?",
		"a": "11",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "90 − 29 = ?",
		"a": "61",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "56 × 6 = ?",
		"a": "336",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "36 − 14 = ?",
		"a": "22",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "80 + 13 = ?",
		"a": "93",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "22 + 37 = ?",
		"a": "59",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "55 ÷ 5 = ?",
		"a": "11",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "76 ÷ 4 = ?",
		"a": "19",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "91 − 64 = ?",
		"a": "27",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "13 × 4 = ?",
		"a": "52",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "66 + 59 = ?",
		"a": "125",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "84 ÷ 6 = ?",
		"a": "14",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "72 − 31 = ?",
		"a": "41",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "28 ÷ 4 = ?",
		"a": "7",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "93 ÷ 3 = ?",
		"a": "31",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "93 × 5 = ?",
		"a": "465",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "46 − 31 = ?",
		"a": "15",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "63 ÷ 3 = ?",
		"a": "21",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "58 × 8 = ?",
		"a": "464",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "90 − 42 = ?",
		"a": "48",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "55 × 9 = ?",
		"a": "495",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "20 ÷ 4 = ?",
		"a": "5",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "34 × 8 = ?",
		"a": "272",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "30 + 81 = ?",
		"a": "111",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "56 ÷ 7 = ?",
		"a": "8",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "36 ÷ 4 = ?",
		"a": "9",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "18 × 9 = ?",
		"a": "162",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "53 − 22 = ?",
		"a": "31",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "53 × 3 = ?",
		"a": "159",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "13 + 87 = ?",
		"a": "100",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "18 × 12 = ?",
		"a": "216",
		"v": 600,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "19 × 9 = ?",
		"a": "171",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "98 ÷ 7 = ?",
		"a": "14",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "29 + 40 = ?",
		"a": "69",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "61 − 40 = ?",
		"a": "21",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "54 − 14 = ?",
		"a": "40",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "63 ÷ 7 = ?",
		"a": "9",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "33 + 68 = ?",
		"a": "101",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "62 − 22 = ?",
		"a": "40",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "75 × 8 = ?",
		"a": "600",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "76 − 39 = ?",
		"a": "37",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "40 ÷ 4 = ?",
		"a": "10",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "37 + 46 = ?",
		"a": "83",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "99 − 11 = ?",
		"a": "88",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "67 + 45 = ?",
		"a": "112",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "24 ÷ 4 = ?",
		"a": "6",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "28 ÷ 7 = ?",
		"a": "4",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "42 ÷ 6 = ?",
		"a": "7",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "76 × 5 = ?",
		"a": "380",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "74 + 26 = ?",
		"a": "100",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "91 − 84 = ?",
		"a": "7",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "49 + 70 = ?",
		"a": "119",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "35 ÷ 5 = ?",
		"a": "7",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "33 − 29 = ?",
		"a": "4",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "62 + 21 = ?",
		"a": "83",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "70 + 98 = ?",
		"a": "168",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "72 ÷ 3 = ?",
		"a": "24",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "88 ÷ 8 = ?",
		"a": "11",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "18 × 13 = ?",
		"a": "234",
		"v": 600,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "42 − 11 = ?",
		"a": "31",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "42 ÷ 7 = ?",
		"a": "6",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "65 × 5 = ?",
		"a": "325",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "42 − 28 = ?",
		"a": "14",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "89 × 6 = ?",
		"a": "534",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "97 − 31 = ?",
		"a": "66",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "92 ÷ 4 = ?",
		"a": "23",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "48 − 44 = ?",
		"a": "4",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "14 × 13 = ?",
		"a": "182",
		"v": 600,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "48 − 41 = ?",
		"a": "7",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "29 × 4 = ?",
		"a": "116",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "36 × 9 = ?",
		"a": "324",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "64 × 6 = ?",
		"a": "384",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "48 + 14 = ?",
		"a": "62",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "60 + 64 = ?",
		"a": "124",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "85 × 8 = ?",
		"a": "680",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "79 − 31 = ?",
		"a": "48",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "73 − 36 = ?",
		"a": "37",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "15 × 9 = ?",
		"a": "135",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "82 − 11 = ?",
		"a": "71",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "33 + 84 = ?",
		"a": "117",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "69 + 83 = ?",
		"a": "152",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "26 + 19 = ?",
		"a": "45",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "65 + 87 = ?",
		"a": "152",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "76 × 3 = ?",
		"a": "228",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "60 + 81 = ?",
		"a": "141",
		"v": 200,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "27 × 8 = ?",
		"a": "216",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "30 − 21 = ?",
		"a": "9",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "41 − 23 = ?",
		"a": "18",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "75 − 26 = ?",
		"a": "49",
		"v": 400,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "18 × 14 = ?",
		"a": "252",
		"v": 600,
		"cat": "math",
		"pack": "brain"
	},
	{
		"q": "don’t   ( ’ )",
		"a": "Apostrophe",
		"v": 200,
		"cat": "signs",
		"pack": "brain"
	},
	{
		"q": "well-known   ( - )",
		"a": "Hyphen",
		"v": 200,
		"cat": "signs",
		"pack": "brain"
	},
	{
		"q": "1990–2020   ( – )",
		"a": "En dash",
		"v": 400,
		"cat": "signs",
		"pack": "brain"
	},
	{
		"q": "Wait—what?   ( — )",
		"a": "Em dash",
		"v": 400,
		"cat": "signs",
		"pack": "brain"
	},
	{
		"q": "Jamaica's national dish",
		"a": "Ackee and saltfish",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Grilled meat with a fiery Scotch bonnet and pimento rub",
		"a": "Jerk chicken",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Sunday dinner classic, slow-cooked with curry and potato",
		"a": "Curry goat",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Braised until falling off the bone, with butter beans",
		"a": "Oxtail",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Oxtail stew", "Stew oxtail"]
	},
	{
		"q": "Fried fish under pickled onions, carrots and peppers",
		"a": "Escovitch fish",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Escoveitch fish"]
	},
	{
		"q": "Chicken browned, then stewed in a rich gravy",
		"a": "Brown stew chicken",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Sunday side made with kidney beans and coconut milk",
		"a": "Rice and peas",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Sweet fried cornmeal dough served with fish",
		"a": "Festival",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Flat cassava bread",
		"a": "Bammy",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Flaky yellow pastry stuffed with spiced beef",
		"a": "Beef patty",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Jamaican patty", "Patty"]
	},
	{
		"q": "Soft folded bread you put a patty inside",
		"a": "Coco bread",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Leafy green steamed with onion and tomato",
		"a": "Callaloo",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Fish cooked down in coconut milk",
		"a": "Rundown",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Run down", "Mackerel rundown"]
	},
	{
		"q": "Red kidney beans stewed with pig tail or beef and spinners",
		"a": "Stew peas",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Goat soup said to give a man strength",
		"a": "Mannish water",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Goat head soup"]
	},
	{
		"q": "Green soup of callaloo, okra and meat",
		"a": "Pepperpot soup",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Pepper pot soup"]
	},
	{
		"q": "Saturday soup made with red kidney beans",
		"a": "Red peas soup",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Red pea soup"]
	},
	{
		"q": "Pigeon-pea soup popular at Christmas",
		"a": "Gungo peas soup",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Gungo pea soup"]
	},
	{
		"q": "Soup made with cow heel and beans",
		"a": "Cow foot soup",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Cow foot"]
	},
	{
		"q": "Sweet ripe banana-like slices, fried",
		"a": "Fried plantain",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Plantain"]
	},
	{
		"q": "Roasted over fire, then sliced and fried",
		"a": "Roast breadfruit",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Breadfruit"]
	},
	{
		"q": "Spicy red shellfish sold at Middle Quarters",
		"a": "Peppered shrimp",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Pepper shrimp", "Swimps"]
	},
	{
		"q": "Crispy saltfish fritters",
		"a": "Stamp and go",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Saltfish fritters"]
	},
	{
		"q": "Round fried dough balls with breakfast",
		"a": "Fried dumplings",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Johnny cakes", "Fried dumpling"]
	},
	{
		"q": "Sweet cornmeal pudding wrapped and boiled in banana leaf",
		"a": "Blue drawers",
		"v": 600,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": [
			"Blue draws",
			"Dukunu",
			"Duckunoo"
		]
	},
	{
		"q": "Rasta vegetable stew with no salt or meat",
		"a": "Ital stew",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Creamy breakfast porridge with nutmeg",
		"a": "Cornmeal porridge",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Open tart filled with sweet grated coconut",
		"a": "Gizzada",
		"v": 600,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Pinch-me-round"]
	},
	{
		"q": "Dense coconut cake",
		"a": "Toto",
		"v": 600,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Dark, flat molasses and ginger cake",
		"a": "Bulla cake",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Bulla"]
	},
	{
		"q": "Red fruit that is poisonous until it opens",
		"a": "Ackee",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Sweet fried banana patties",
		"a": "Banana fritters",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Fish browned, then stewed in gravy",
		"a": "Brown stew fish",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Easter pairing",
		"a": "Bun and cheese",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Easter bun and cheese"]
	},
	{
		"q": "Pale green squash also called chayote",
		"a": "Chocho",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Chayote"]
	},
	{
		"q": "Chewy candy made with coconut chunks and ginger",
		"a": "Coconut drops",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Drops"]
	},
	{
		"q": "Seafood soup from a big sea snail",
		"a": "Conch soup",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Tin meat cooked with cabbage",
		"a": "Corned beef and cabbage",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Bully beef and cabbage"]
	},
	{
		"q": "Yellow-gravy chicken",
		"a": "Curry chicken",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Spicy, light fish broth served as a starter",
		"a": "Fish tea",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Ice cream with breakfast cereal mixed in",
		"a": "Grape-Nut ice cream",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Grape nut ice cream"]
	},
	{
		"q": "Pink-and-white coconut candy squares",
		"a": "Grater cake",
		"v": 600,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Boiled breakfast 'food' with ackee",
		"a": "Green banana",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Boiled banana"]
	},
	{
		"q": "Big square loaf of slightly sweet bread",
		"a": "Hard dough bread",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Hardo bread", "Hard dough"]
	},
	{
		"q": "Thick seaweed drink said to be a strength tonic",
		"a": "Irish moss",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Irish moss drink"]
	},
	{
		"q": "Huge spiky fruit with sweet yellow pods",
		"a": "Jackfruit",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Rum-soaked Christmas fruit cake",
		"a": "Black cake",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": [
			"Jamaican black cake",
			"Christmas cake",
			"Fruit cake"
		]
	},
	{
		"q": "Pork cooked Boston Bay style",
		"a": "Jerk pork",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Bitter tree-bark drink",
		"a": "Mauby",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Brown, sugary fruit also called sapodilla",
		"a": "Naseberry",
		"v": 600,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Sapodilla"]
	},
	{
		"q": "Brittle candy clusters of peanuts and ginger",
		"a": "Peanut drops",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Morning porridge made with blended nuts",
		"a": "Peanut porridge",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Saturday soup made with orange squash",
		"a": "Pumpkin soup",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Pumpkin chicken soup"]
	},
	{
		"q": "Craggy coconut cookie",
		"a": "Rock cake",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Rock cakes"]
	},
	{
		"q": "Jamaica's famous hot pepper",
		"a": "Scotch bonnet",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Scotch bonnet pepper"]
	},
	{
		"q": "Deep red Christmas drink with ginger",
		"a": "Sorrel",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Spiky green fruit with creamy white flesh",
		"a": "Soursop",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Guanabana"]
	},
	{
		"q": "Sweet Easter loaf",
		"a": "Spice bun",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Easter bun", "Bun"]
	},
	{
		"q": "Purple fruit with a star pattern inside",
		"a": "Star apple",
		"v": 600,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Breakfast side with carrot and saltfish",
		"a": "Steamed cabbage",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Cabbage"]
	},
	{
		"q": "Whole fish steamed with okra and water crackers",
		"a": "Steamed fish",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Dense spiced pudding made from a root vegetable",
		"a": "Sweet potato pudding",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Potato pudding"]
	},
	{
		"q": "Sweet-and-sour candy balls rolled in sugar",
		"a": "Tamarind balls",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Jamaican side",
		"a": "Boiled dumplings",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Dumplings", "Spinners"]
	},
	{
		"q": "Jamaican drink",
		"a": "Carrot juice",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Carrot punch"]
	},
	{
		"q": "Jamaican soup",
		"a": "Chicken foot soup",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Chicken feet soup"]
	},
	{
		"q": "Jamaican seafood",
		"a": "Curry conch",
		"v": 600,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Curried conch"]
	},
	{
		"q": "Jamaican fruit",
		"a": "Guava",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Jamaican dish",
		"a": "Pepper steak",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "Jamaican dessert",
		"a": "Rum raisin ice cream",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Rum and raisin"]
	},
	{
		"q": "Jamaican seasoning",
		"a": "Scallion",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Escallion", "Green onion"]
	},
	{
		"q": "Jamaican ground provision",
		"a": "Yam",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Yellow yam", "White yam"]
	},
	{
		"q": "Jamaica's grapefruit soda, sold in a green bottle",
		"a": "Ting",
		"v": 200,
		"cat": "yardfood",
		"pack": "nostalgia"
	},
	{
		"q": "World-famous coffee grown on Jamaica's highest peaks",
		"a": "Blue Mountain coffee",
		"v": 400,
		"cat": "yardfood",
		"pack": "nostalgia",
		"alt": ["Blue Mountain"]
	},
	{
		"q": "Texas Instruments graphing calculator every '90s algebra class required",
		"a": "TI-83",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": [
			"TI-83 Plus",
			"TI-84",
			"Graphing calculator"
		]
	},
	{
		"q": "Sony's 1979 portable cassette player that ruled before the Discman",
		"a": "Walkman",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Sony Walkman"]
	},
	{
		"q": "Microsoft's 2001 operating system with the green-hill 'Bliss' wallpaper",
		"a": "Windows XP",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["XP"]
	},
	{
		"q": "Nintendo's 2001 cube-shaped console with a handle",
		"a": "GameCube",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Nintendo GameCube"]
	},
	{
		"q": "Sony's 2006 console that launched at $599",
		"a": "PlayStation 3",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["PS3"]
	},
	{
		"q": "Microsoft's 2005 console infamous for the 'Red Ring of Death'",
		"a": "Xbox 360",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["360"]
	},
	{
		"q": "Casio wristwatch with tiny number buttons for doing math",
		"a": "Calculator watch",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Casio calculator watch", "Databank"]
	},
	{
		"q": "Discs mailed by the millions offering hundreds of free hours online",
		"a": "AOL CD",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["AOL", "AOL disc"]
	},
	{
		"q": "Motorola's 1996 clamshell phone shaped like a Star Trek communicator",
		"a": "StarTAC",
		"v": 600,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Motorola StarTAC"]
	},
	{
		"q": "Nokia's 2003 taco-shaped phone that doubled as a game console",
		"a": "N-Gage",
		"v": 600,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Nokia N-Gage"]
	},
	{
		"q": "Palm's early-2000s smartphone line with a tiny keyboard",
		"a": "Treo",
		"v": 600,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Palm Treo"]
	},
	{
		"q": "Amazon's 2011 low-cost color tablet",
		"a": "Kindle Fire",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Fire tablet"]
	},
	{
		"q": "Clip-on camera that let your AIM buddies see you",
		"a": "Webcam",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Web camera"]
	},
	{
		"q": "Square disk that held 1.44 MB",
		"a": "Floppy disk",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["3.5-inch floppy", "Diskette"]
	},
	{
		"q": "Home phone with no cord you could walk around the house with",
		"a": "Cordless phone",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia"
	},
	{
		"q": "Box that recorded messages on a tiny cassette when you missed a call",
		"a": "Answering machine",
		"v": 200,
		"cat": "gadgets",
		"pack": "nostalgia"
	},
	{
		"q": "Little screen next to the phone that showed who was calling",
		"a": "Caller ID box",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Caller ID"]
	},
	{
		"q": "Samsung's Android phone line launched in 2010 to fight the iPhone",
		"a": "Galaxy S",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["Samsung Galaxy", "Galaxy"]
	},
	{
		"q": "The first Android phone, sold by T-Mobile in 2008",
		"a": "T-Mobile G1",
		"v": 600,
		"cat": "gadgets",
		"pack": "nostalgia",
		"alt": ["HTC Dream", "G1"]
	},
	{
		"q": "Wireless clicker that let one remote control the TV, VCR and cable box",
		"a": "Universal remote",
		"v": 400,
		"cat": "gadgets",
		"pack": "nostalgia"
	},
	{
		"q": "Chunky sneaker brand the Spice Girls made famous",
		"a": "Skechers",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Jeans worn low enough to show your boxers",
		"a": "Sagging pants",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Sagging", "Sagging jeans"]
	},
	{
		"q": "Spiky plastic hair clips worn in rows across the head",
		"a": "Snap clips",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Mini claw clips"]
	},
	{
		"q": "Bold face-framing streaks of blond in dark hair",
		"a": "Chunky highlights",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Highlights"]
	},
	{
		"q": "Belly-button jewelry trend of the low-rise era",
		"a": "Belly ring",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Navel ring", "Belly button ring"]
	},
	{
		"q": "Mesh-back cap Ashton Kutcher made a 2003 must-have",
		"a": "Trucker hat",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Belt covered in metal pyramid studs",
		"a": "Studded belt",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Fingerless sleeves worn by scene kids",
		"a": "Arm warmers",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia"
	},
	{
		"q": "Bleach-splotched denim",
		"a": "Acid wash jeans",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Acid wash", "Stonewash"]
	},
	{
		"q": "Shiny faux-leather pants",
		"a": "Pleather pants",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Pleather", "Leather pants"]
	},
	{
		"q": "Retro sports jersey worn as a fashion statement",
		"a": "Throwback jersey",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Jersey"]
	},
	{
		"q": "Strapless top that's just a band of stretchy fabric",
		"a": "Tube top",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Bandeau"]
	},
	{
		"q": "Crinkly nylon jacket in color-block panels",
		"a": "Windbreaker",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Track jacket"]
	},
	{
		"q": "Bucket-style cap brand LL Cool J wore backwards",
		"a": "Kangol",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Kangol hat"]
	},
	{
		"q": "Canvas high-tops with a star on the ankle patch",
		"a": "Chuck Taylors",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Converse", "Chucks"]
	},
	{
		"q": "Flat-brimmed cap with a button on top, a.k.a. 'paperboy cap'",
		"a": "Newsboy cap",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Newsboy hat"]
	},
	{
		"q": "Jeans that flare a little at the ankle to fit over boots",
		"a": "Bootcut jeans",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Bootcut"]
	},
	{
		"q": "Shorts disguised as a skirt",
		"a": "Skort",
		"v": 200,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Skorts"]
	},
	{
		"q": "Tiny cropped cardigan that only covers the shoulders",
		"a": "Shrug",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Bolero", "Bolero shrug"]
	},
	{
		"q": "Long-sleeve shirt worn under a short-sleeve tee",
		"a": "Layered tees",
		"v": 400,
		"cat": "fashion",
		"pack": "nostalgia",
		"alt": ["Layering", "Shirt over long sleeve"]
	},
	{
		"q": "Crispy rice in milk chocolate, made by Nestlé",
		"a": "Nestlé Crunch",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Crunch"]
	},
	{
		"q": "Fluffy nougat bar named for a trio of swordsmen",
		"a": "3 Musketeers",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Three Musketeers"]
	},
	{
		"q": "Candy bar mistaken for something gross in a pool in Caddyshack",
		"a": "Baby Ruth",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Salted peanuts on caramel with no chocolate",
		"a": "PayDay",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Pay Day"]
	},
	{
		"q": "Chewy vanilla nougat bar you froze and smashed",
		"a": "Charleston Chew",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Caramel slab on a stick; its bite-size little sibling is the 'Baby'",
		"a": "Sugar Daddy",
		"v": 600,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Sour neon gummies shaped like creepy crawlers",
		"a": "Gummy worms",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Sour gummy worms", "Trolli"]
	},
	{
		"q": "Licorice twists that 'make mouths happy'",
		"a": "Twizzlers",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Marshmallow chicks rolled in colored sugar",
		"a": "Peeps",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Thin green-layered mint squares handed out at Olive Garden",
		"a": "Andes mints",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Andes"]
	},
	{
		"q": "Chocolate-covered English toffee bar",
		"a": "Heath bar",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["Heath"]
	},
	{
		"q": "Dark chocolate mint disc that gives you 'the sensation'",
		"a": "York Peppermint Pattie",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia",
		"alt": ["York"]
	},
	{
		"q": "Gourmet jelly beans famously loved by Ronald Reagan",
		"a": "Jelly Belly",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "'Sometimes you feel like a nut' — the one WITH almonds",
		"a": "Almond Joy",
		"v": 400,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Gum brand famous for being 'not sticky' — maker of Bubble Tape",
		"a": "Hubba Bubba",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Caramel popcorn with a prize inside the box",
		"a": "Cracker Jack",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Pastel chalky tablets in a twisted plastic roll",
		"a": "Smarties",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Tri-colored Halloween candy shaped like kernels",
		"a": "Candy corn",
		"v": 200,
		"cat": "candy",
		"pack": "nostalgia"
	},
	{
		"q": "Comedian raises his sister's three kids and talks to 'America' through the camera",
		"a": "The Bernie Mac Show",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia",
		"alt": ["Bernie Mac"]
	},
	{
		"q": "Damon Wayans as dad Michael Kyle (2001)",
		"a": "My Wife and Kids",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Joan Clayton and her three best friends in L.A. (UPN, 2000)",
		"a": "Girlfriends",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Gifted kid stuck between brothers, with mom Lois in charge",
		"a": "Malcolm in the Middle",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "J.D.'s daydreams at Sacred Heart Hospital",
		"a": "Scrubs",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "The Bluth family loses its fortune; there's always money in the banana stand",
		"a": "Arrested Development",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Jingle writer Charlie, his brother Alan and nephew Jake",
		"a": "Two and a Half Men",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Paper company in Scranton, PA, filmed like a documentary",
		"a": "The Office",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "A famous comedian's 1980s Brooklyn childhood, narrated by him",
		"a": "Everybody Hates Chris",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Ted tells his kids a very long story about meeting their mother",
		"a": "How I Met Your Mother",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia",
		"alt": ["HIMYM"]
	},
	{
		"q": "Liz Lemon runs a sketch show called TGS",
		"a": "30 Rock",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Texas mom whose ex left her for Barbra Jean",
		"a": "Reba",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Teen with psychic visions on Disney Channel",
		"a": "That's So Raven",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Kevin Arnold grows up in the '60s, narrated by his older self",
		"a": "The Wonder Years",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Teen with an animated alter ego, played by Hilary Duff",
		"a": "Lizzie McGuire",
		"v": 200,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Charles S. Dutton as a Baltimore garbage man; season 2 aired live",
		"a": "Roc",
		"v": 600,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "John Ritter's last sitcom, raising two teen daughters",
		"a": "8 Simple Rules",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia",
		"alt": ["8 Simple Rules for Dating My Teenage Daughter"]
	},
	{
		"q": "Half-sisters living in the same San Francisco building (UPN)",
		"a": "Half & Half",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia",
		"alt": ["Half and Half"]
	},
	{
		"q": "L.A. TV reporter juggles his ex-wife and new fiancée; produced by Will & Jada",
		"a": "All of Us",
		"v": 400,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Sportscaster dad Flex raises his teen daughter (UPN, 2001)",
		"a": "One on One",
		"v": 600,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Young Staten Island parents, told out of order (Fox, 2001)",
		"a": "Grounded for Life",
		"v": 600,
		"cat": "sitcoms",
		"pack": "nostalgia"
	},
	{
		"q": "Twisting 3×3 color puzzle",
		"a": "Rubik's Cube",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Rubik's"]
	},
	{
		"q": "Squeeze the dough through shapes in this Play-Doh press",
		"a": "Play-Doh Fun Factory",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Fun Factory"]
	},
	{
		"q": "Colored pegs that glow in a light box",
		"a": "Lite-Brite",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Kids' oven that baked with a light bulb",
		"a": "Easy-Bake Oven",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Red frame with two white knobs for drawing",
		"a": "Etch A Sketch",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Magnetic drawing board with a slider eraser",
		"a": "Magna Doodle",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Four-colored memory game that lights up and beeps",
		"a": "Simon",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Soft dolls that came with adoption papers",
		"a": "Cabbage Patch Kids",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Cabbage Patch"]
	},
	{
		"q": "Smash the lever to make your plastic animal gobble marbles",
		"a": "Hungry Hungry Hippos",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Remove the funny bone without touching the sides and buzzing his nose",
		"a": "Operation",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Big-headed fashion dolls that challenged Barbie in 2001",
		"a": "Bratz",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Website where you raised virtual pets in Neopia",
		"a": "Neopets",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Plush animals with a secret code for an online world (2005)",
		"a": "Webkinz",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Duel-monster trading cards from the anime",
		"a": "Yu-Gi-Oh! cards",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Yu-Gi-Oh"]
	},
	{
		"q": "Shake it and ask a question: 'Outlook not so good'",
		"a": "Magic 8 Ball",
		"v": 200,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["8 Ball"]
	},
	{
		"q": "LEGO's 2001 bio-mechanical warrior line",
		"a": "Bionicle",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["LEGO Bionicle"]
	},
	{
		"q": "Rubbery muscleman you could stretch to four times his size",
		"a": "Stretch Armstrong",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Gear-shaped plastic wheels for drawing swirling patterns",
		"a": "Spirograph",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia"
	},
	{
		"q": "Robotic hamsters that zoomed around in 2009",
		"a": "Zhu Zhu Pets",
		"v": 400,
		"cat": "toys",
		"pack": "nostalgia",
		"alt": ["Zhu Zhu"]
	},
	{
		"q": "Falling-block puzzle bundled with the Game Boy",
		"a": "Tetris",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Mario's 1990 U.S. adventure with the raccoon tail and Tanooki suit",
		"a": "Super Mario Bros. 3",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Mario 3", "SMB3"]
	},
	{
		"q": "Mario as a flat paper cutout in a 2001 N64 RPG",
		"a": "Paper Mario",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Mario's brother vacuums up ghosts (GameCube launch, 2001)",
		"a": "Luigi's Mansion",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Samus Aran goes first-person on GameCube (2002)",
		"a": "Metroid Prime",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "A boy and his weasel-like buddy on PS2 (2001)",
		"a": "Jak and Daxter",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Raccoon master thief on PS2 (2002)",
		"a": "Sly Cooper",
		"v": 600,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "'The Real Driving Simulator' on PlayStation (1997)",
		"a": "Gran Turismo",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Car-combat game with the killer clown ice-cream truck Sweet Tooth",
		"a": "Twisted Metal",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "1996 dungeon crawler where you hunt the Lord of Terror",
		"a": "Diablo",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "1997 strategy game where you advance from Stone Age to Iron Age",
		"a": "Age of Empires",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Terrorists vs. counter-terrorists Half-Life mod (1999)",
		"a": "Counter-Strike",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["CS"]
	},
	{
		"q": "3D fighting game with the Mishima family (1994)",
		"a": "Tekken",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Weapon-based fighting game on Dreamcast (1999)",
		"a": "Soulcalibur",
		"v": 600,
		"cat": "videogames",
		"pack": "nostalgia",
		"alt": ["Soul Calibur"]
	},
	{
		"q": "N64 game where you photograph wild Pokémon",
		"a": "Pokémon Snap",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Squid-kids shooting ink on Wii U (2015)",
		"a": "Splatoon",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Soccer with rocket-powered cars (2015)",
		"a": "Rocket League",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "1930s cartoon-style run-and-gun boss rush (2017)",
		"a": "Cuphead",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Dance along to on-screen dancers with a Wii remote (2009)",
		"a": "Just Dance",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Plastic drums, guitar and mic for a full band (2007)",
		"a": "Rock Band",
		"v": 200,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "Marcus Fenix and the chainsaw gun (Xbox 360, 2006)",
		"a": "Gears of War",
		"v": 400,
		"cat": "videogames",
		"pack": "nostalgia"
	},
	{
		"q": "In what California city is Apple headquartered?",
		"a": "Cupertino",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "What was the name of the original iMac G3's blue-green color?",
		"a": "Bondi Blue",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Bondi"]
	},
	{
		"q": "The iTunes Store launched in 2003 selling songs for how much each?",
		"a": "99 cents",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["$0.99"]
	},
	{
		"q": "What is the Apple Watch's operating system called?",
		"a": "watchOS",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Watch OS"]
	},
	{
		"q": "Which Apple laptop line replaced the PowerBook in 2006?",
		"a": "MacBook Pro",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "What is the Mac's operating system called since 2016?",
		"a": "macOS",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Mac OS"]
	},
	{
		"q": "What is the iPhone's operating system called?",
		"a": "iOS",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "What is Apple's stylus for the iPad called?",
		"a": "Apple Pencil",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Until 2007, what was Apple's full company name?",
		"a": "Apple Computer",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Apple Computer, Inc."]
	},
	{
		"q": "What are Apple's 2020 over-ear noise-canceling headphones called?",
		"a": "AirPods Max",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "What is Apple's pro video-editing app?",
		"a": "Final Cut Pro",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Final Cut"]
	},
	{
		"q": "Which free Apple app lets beginners make music with virtual instruments?",
		"a": "GarageBand",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "What is Apple's web browser called?",
		"a": "Safari",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "What is Apple's word-processing app called?",
		"a": "Pages",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "What is Apple's spreadsheet app called?",
		"a": "Numbers",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "What is Apple's presentation app called?",
		"a": "Keynote",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "What Apple set-top box first went on sale in 2007?",
		"a": "Apple TV",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "What 2020 Apple subscription bundles Music, TV+, Arcade and iCloud+?",
		"a": "Apple One",
		"v": 600,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "What is Apple's 2019 game subscription service called?",
		"a": "Apple Arcade",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "What credit card did Apple launch with Goldman Sachs in 2019?",
		"a": "Apple Card",
		"v": 200,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "What are the animated emoji that copy your face, introduced with iPhone X?",
		"a": "Animoji",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia",
		"alt": ["Memoji"]
	},
	{
		"q": "Mac OS X 10.4 was named after which big cat?",
		"a": "Tiger",
		"v": 400,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Mac OS X 10.5 was named after which big cat?",
		"a": "Leopard",
		"v": 600,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "macOS 10.13 (2017) was named after which California mountain range?",
		"a": "High Sierra",
		"v": 600,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "What wireless charging mat did Apple announce in 2017 and cancel in 2019?",
		"a": "AirPower",
		"v": 600,
		"cat": "apple",
		"pack": "nostalgia"
	},
	{
		"q": "Let's eat Grandma! → Which mark saves Grandma?",
		"a": "Comma",
		"v": 200,
		"cat": "signs",
		"pack": "brain"
	},
	{
		"q": "Its raining. → Which mark fixes 'Its'?",
		"a": "Apostrophe",
		"v": 200,
		"cat": "signs",
		"pack": "brain"
	},
	{
		"q": "You need three things ___ flour, eggs, milk",
		"a": "Colon",
		"v": 200,
		"cat": "signs",
		"pack": "brain"
	},
	{
		"q": "I came; I saw; I conquered. → Name the mark joining the parts",
		"a": "Semicolon",
		"v": 400,
		"cat": "signs",
		"pack": "brain"
	},
	{
		"q": "Mark that shows words were left out of a quote",
		"a": "Ellipsis",
		"v": 200,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Dot dot dot"]
	},
	{
		"q": "Joins the two words in 'well-known'",
		"a": "Hyphen",
		"v": 200,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Dash"]
	},
	{
		"q": "Shows a range, like pages 10–20",
		"a": "En dash",
		"v": 600,
		"cat": "signs",
		"pack": "brain"
	},
	{
		"q": "Sets off a sudden break in thought — like this",
		"a": "Em dash",
		"v": 400,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Dash"]
	},
	{
		"q": "Ends a shout or a strong command",
		"a": "Exclamation point",
		"v": 200,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Exclamation mark"]
	},
	{
		"q": "What the British call a 'full stop'",
		"a": "Period",
		"v": 200,
		"cat": "signs",
		"pack": "brain"
	},
	{
		"q": "Wraps around someone's exact words",
		"a": "Quotation marks",
		"v": 200,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Quotes"]
	},
	{
		"q": "A quote inside a quote (American style) uses these",
		"a": "Single quotation marks",
		"v": 400,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Single quotes"]
	},
	{
		"q": "Holds extra information (like this)",
		"a": "Parentheses",
		"v": 200,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Brackets"]
	},
	{
		"q": "Adds your own words inside a quote: 'He [the coach] agreed'",
		"a": "Square brackets",
		"v": 400,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Brackets"]
	},
	{
		"q": "The comma right before 'and' in 'red, white, and blue'",
		"a": "Oxford comma",
		"v": 400,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Serial comma"]
	},
	{
		"q": "Starts a question in Spanish",
		"a": "Inverted question mark",
		"v": 400,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Upside-down question mark"]
	},
	{
		"q": "Symbol in the middle of every email address",
		"a": "At sign",
		"v": 200,
		"cat": "signs",
		"pack": "brain",
		"alt": ["At symbol"]
	},
	{
		"q": "Twitter turned this symbol into the 'hashtag'",
		"a": "Number sign",
		"v": 200,
		"cat": "signs",
		"pack": "brain",
		"alt": [
			"Hashtag",
			"Hash",
			"Pound key"
		]
	},
	{
		"q": "Means 'and', as in Ben & Jerry's",
		"a": "Ampersand",
		"v": 200,
		"cat": "signs",
		"pack": "brain"
	},
	{
		"q": "Points you to a footnote at the bottom of the page",
		"a": "Asterisk",
		"v": 200,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Star"]
	},
	{
		"q": "Separates choices, as in and/or",
		"a": "Slash",
		"v": 200,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Forward slash"]
	},
	{
		"q": "Windows file paths use it: C:\\Users",
		"a": "Backslash",
		"v": 400,
		"cat": "signs",
		"pack": "brain"
	},
	{
		"q": "Texting shorthand for 'about': ~5 minutes",
		"a": "Tilde",
		"v": 400,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Squiggle"]
	},
	{
		"q": "Calculator symbol for 'to the power of': 2^3",
		"a": "Caret",
		"v": 400,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Hat"]
	},
	{
		"q": "One mark that means 'What?!' combined",
		"a": "Interrobang",
		"v": 600,
		"cat": "signs",
		"pack": "brain"
	},
	{
		"q": "The dot used to start each item in a list",
		"a": "Bullet",
		"v": 400,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Bullet point"]
	},
	{
		"q": "Mark that ends a question",
		"a": "Question mark",
		"v": 200,
		"cat": "signs",
		"pack": "brain"
	},
	{
		"q": "In 'the dog's bone', the apostrophe shows this",
		"a": "Possession",
		"v": 400,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Ownership", "Possessive"]
	},
	{
		"q": "Two short horizontal lines that mean 'equals'",
		"a": "Equals sign",
		"v": 200,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Equal sign"]
	},
	{
		"q": "A dot used between web address parts like google.com",
		"a": "Dot",
		"v": 200,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Period", "Full stop"]
	},
	{
		"q": "Mark between a speaker's name and their line in a script",
		"a": "Colon",
		"v": 400,
		"cat": "signs",
		"pack": "brain"
	},
	{
		"q": "Writer's term for the mark ¶ that starts a new paragraph",
		"a": "Pilcrow",
		"v": 600,
		"cat": "signs",
		"pack": "brain",
		"alt": ["Paragraph mark"]
	},
	{
		"q": "Means 'for real, no lie'",
		"a": "No cap",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "Means you're lying (it's also a hat)",
		"a": "Cap",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "When something is done perfectly, it 'ate' and left no ___",
		"a": "Crumbs",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "Means 'kind of, secretly': 'I ___ want pizza right now'",
		"a": "Lowkey",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "The opposite of lowkey: 'I ___ love this song'",
		"a": "Highkey",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "What you call a cool outfit or style",
		"a": "Drip",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Fit"]
	},
	{
		"q": "Typed at the end of a match to say 'good game'",
		"a": "GG",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "Charm or flirting skills. 2023 Oxford Word of the Year",
		"a": "Rizz",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "Means average, nothing special: 'That movie was ___'",
		"a": "Mid",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "What does 'IRL' stand for?",
		"a": "In real life",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "Means upset or bitter after losing",
		"a": "Salty",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "When food is amazing, it's ___",
		"a": "Bussin",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Bussin'"]
	},
	{
		"q": "'He's the ___' means he's the greatest of all time",
		"a": "GOAT",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["G.O.A.T."]
	},
	{
		"q": "A player who tries way too hard to win",
		"a": "Sweat",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Tryhard", "Sweaty"]
	},
	{
		"q": "'Sus' is short for what word?",
		"a": "Suspicious",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Suspect"]
	},
	{
		"q": "Embarrassing, awkward, makes you want to hide",
		"a": "Cringe",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "What does 'SMH' stand for?",
		"a": "Shaking my head",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "'I'm ___ 💀' means that was SO funny",
		"a": "Dead",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Deceased", "Crying"]
	},
	{
		"q": "What does 'BRB' stand for?",
		"a": "Be right back",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "Means 'cool' or 'amazing': 'That song is ___' (4 letters, hot)",
		"a": "Fire",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Lit"]
	},
	{
		"q": "One word meaning 'OK, deal, I'm in'",
		"a": "Bet",
		"v": 400,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "To show off or brag, especially about money or clothes",
		"a": "Flex",
		"v": 400,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "An enemy or rival: 'watch out for the ___'",
		"a": "Opp",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Opps"]
	},
	{
		"q": "Means 'end of discussion', with an extra T at the end",
		"a": "Periodt",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Period"]
	},
	{
		"q": "What does 'NGL' stand for?",
		"a": "Not gonna lie",
		"v": 400,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "The energy or feeling of a place or person",
		"a": "Vibe",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Vibes"]
	},
	{
		"q": "'Main ___ energy' means acting like the star of the show",
		"a": "Character",
		"v": 400,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "'Slay' means you did something how?",
		"a": "Amazingly",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Really well", "Killed it"]
	},
	{
		"q": "What do 'W' and 'L' mean?",
		"a": "Win and loss",
		"v": 400,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "'I'm about to ___' means I'm leaving",
		"a": "Dip",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Bounce"]
	},
	{
		"q": "To vanish and stop answering someone's messages",
		"a": "Ghost",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Ghosting"]
	},
	{
		"q": "When a song is stuck in your head, it 'lives ___ free'",
		"a": "Rent",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Rent free"]
	},
	{
		"q": "Means 'that's true, I agree'",
		"a": "Facts",
		"v": 400,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "Means you're overreacting or being too dramatic: 'Stop being so ___'",
		"a": "Extra",
		"v": 400,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "What does 'TBH' stand for?",
		"a": "To be honest",
		"v": 400,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "Means looking amazing, especially your outfit or hair",
		"a": "Snatched",
		"v": 400,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "When you suddenly get way better-looking, that's a glow ___",
		"a": "Up",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Glow up"]
	},
	{
		"q": "Means 'delusional' — some say it's the only solution",
		"a": "Delulu",
		"v": 600,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "When someone 'mogs' you, they do what?",
		"a": "Look way better than you",
		"v": 600,
		"cat": "slang",
		"pack": "now",
		"alt": ["Outshine you", "Dominate"]
	},
	{
		"q": "A confident person has a lot of this, counted in points",
		"a": "Aura",
		"v": 600,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "Silly, nonstop internet content that 'rots' your brain",
		"a": "Brainrot",
		"v": 600,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "Someone who spends way too much time online is 'chronically ___'",
		"a": "Online",
		"v": 600,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "Calling someone a 'pick me' means they're doing what?",
		"a": "Trying hard to be chosen or liked",
		"v": 600,
		"cat": "slang",
		"pack": "now",
		"alt": ["Seeking attention"]
	},
	{
		"q": "More than friends but not officially dating",
		"a": "Situationship",
		"v": 600,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "What does 'fanum tax' mean?",
		"a": "Taking a bite of someone's food",
		"v": 600,
		"cat": "slang",
		"pack": "now",
		"alt": ["Stealing food"]
	},
	{
		"q": "A quick, nonchalant 'shrug it off' attitude: acting ___",
		"a": "Nonchalant",
		"v": 600,
		"cat": "slang",
		"pack": "now",
		"alt": ["Unbothered"]
	},
	{
		"q": "'Ate and left no crumbs' means you did what?",
		"a": "Did it perfectly",
		"v": 600,
		"cat": "slang",
		"pack": "now",
		"alt": ["Nailed it"]
	},
	{
		"q": "What does 'ick' mean?",
		"a": "Something that suddenly turns you off",
		"v": 600,
		"cat": "slang",
		"pack": "now",
		"alt": ["Turn-off"]
	},
	{
		"q": "What does 'it's giving' mean?",
		"a": "It looks or feels like something",
		"v": 600,
		"cat": "slang",
		"pack": "now",
		"alt": ["It's showing vibes of"]
	},
	{
		"q": "'Caught in 4K' means you were caught how?",
		"a": "Clearly, with proof",
		"v": 600,
		"cat": "slang",
		"pack": "now",
		"alt": ["On camera"]
	},
	{
		"q": "Means 'yes, absolutely' — 'Fr fr' is short for…",
		"a": "For real",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["For real for real"]
	},
	{
		"q": "Word for your best friend, short for 'bestie'",
		"a": "Bestie",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["BFF"]
	},
	{
		"q": "Means 'oh my gosh' in three letters",
		"a": "OMG",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "When something is extremely funny you might type this skull emoji meaning…",
		"a": "I'm dead",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Dying laughing"]
	},
	{
		"q": "Something perfect gets a ___ out of 10",
		"a": "10",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Ten"]
	},
	{
		"q": "Means 'what's up' in three letters",
		"a": "Sup",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Wassup"]
	},
	{
		"q": "'Bruh' is mostly used when something is…",
		"a": "Dumb or disappointing",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Ridiculous"]
	},
	{
		"q": "A 'hater' is someone who…",
		"a": "Is always negative about you",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Hates on you"]
	},
	{
		"q": "What does 'BFF' stand for?",
		"a": "Best friends forever",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Best friend forever"]
	},
	{
		"q": "What does 'ILY' stand for?",
		"a": "I love you",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "Means 'I don't know' in three letters",
		"a": "IDK",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "'Yeet' means to…",
		"a": "Throw something hard",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Throw"]
	},
	{
		"q": "'Vibe check' means checking someone's…",
		"a": "Mood or energy",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Vibes"]
	},
	{
		"q": "To 'roast' someone means to…",
		"a": "Make fun of them",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Tease them"]
	},
	{
		"q": "'Lit' means…",
		"a": "Exciting or amazing",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Fun"]
	},
	{
		"q": "'Simp' means someone who…",
		"a": "Does way too much for a crush",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Tries too hard for someone"]
	},
	{
		"q": "'Shook' means you are…",
		"a": "Shocked",
		"v": 200,
		"cat": "slang",
		"pack": "now",
		"alt": ["Surprised"]
	},
	{
		"q": "Means legendary or unforgettable: 'That outfit is ___'",
		"a": "Iconic",
		"v": 200,
		"cat": "slang",
		"pack": "now"
	},
	{
		"q": "'Hits different' means…",
		"a": "It feels extra special",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Better than usual"]
	},
	{
		"q": "'Boujee' means…",
		"a": "Fancy or luxurious",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Fancy"]
	},
	{
		"q": "'Clapback' means…",
		"a": "A sharp comeback",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Comeback"]
	},
	{
		"q": "'Tea' means…",
		"a": "Gossip",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Drama"]
	},
	{
		"q": "'Receipts' means…",
		"a": "Proof",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Screenshots"]
	},
	{
		"q": "'Snack' means a person who is…",
		"a": "Good-looking",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Attractive"]
	},
	{
		"q": "'Finna' means…",
		"a": "Going to",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["About to"]
	},
	{
		"q": "'Deadass' means…",
		"a": "Seriously",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["For real"]
	},
	{
		"q": "'Cheugy' means…",
		"a": "Out of date or trying too hard",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Uncool"]
	},
	{
		"q": "'Pressed' means…",
		"a": "Upset or bothered",
		"v": 400,
		"cat": "slang",
		"pack": "now",
		"alt": ["Mad"]
	},
	{
		"q": "'Touch grass' means…",
		"a": "Go outside and get offline",
		"v": 600,
		"cat": "slang",
		"pack": "now",
		"alt": ["Go outside"]
	},
	{
		"q": "'Era' as in 'my villain era' means…",
		"a": "A phase of your life",
		"v": 600,
		"cat": "slang",
		"pack": "now",
		"alt": ["A phase"]
	},
	{
		"q": "'Rizzler' means…",
		"a": "Someone with lots of charm",
		"v": 600,
		"cat": "slang",
		"pack": "now",
		"alt": ["Smooth talker"]
	},
	{
		"q": "Video app where you scroll a 'For You Page'",
		"a": "TikTok",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "App with disappearing pictures and a yellow ghost logo",
		"a": "Snapchat",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Photo app owned by Meta where people post Stories and Reels",
		"a": "Instagram",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Biggest video site: 'like and subscribe'",
		"a": "YouTube",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Live-streaming site for gamers with a purple logo",
		"a": "Twitch",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Chat app with servers, popular with gamers; its mascot is Clyde",
		"a": "Discord",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "YouTube's short vertical videos are called YouTube ___",
		"a": "Shorts",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Instagram posts that disappear after 24 hours",
		"a": "Stories",
		"v": 200,
		"cat": "social",
		"pack": "now",
		"alt": ["Story"]
	},
	{
		"q": "YouTuber famous for giant challenges and giveaways; real name Jimmy Donaldson",
		"a": "MrBeast",
		"v": 200,
		"cat": "social",
		"pack": "now",
		"alt": ["Mr Beast"]
	},
	{
		"q": "Minecraft YouTuber whose avatar is a green guy with a white smiley mask",
		"a": "Dream",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Hit this so you see new videos: '___ and hit the bell'",
		"a": "Subscribe",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "When a video gets super popular fast, it goes ___",
		"a": "Viral",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Snapchat's dog ears and flower crowns are called ___",
		"a": "Filters",
		"v": 200,
		"cat": "social",
		"pack": "now",
		"alt": ["Lenses"]
	},
	{
		"q": "Button you press to show you love a post",
		"a": "Like",
		"v": 200,
		"cat": "social",
		"pack": "now",
		"alt": ["Heart"]
	},
	{
		"q": "What does 'FYP' stand for on TikTok?",
		"a": "For You Page",
		"v": 400,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Formerly Twitter, renamed in 2023",
		"a": "X",
		"v": 400,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Snapchat feature that shows where your friends are on a map",
		"a": "Snap Map",
		"v": 400,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "A post made just to get clicks, often with a misleading title",
		"a": "Clickbait",
		"v": 400,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "MrBeast's chocolate bar brand",
		"a": "Feastables",
		"v": 400,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "App that buzzes once a day: post a photo from your front and back cameras",
		"a": "BeReal",
		"v": 400,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "The lip-sync app that became TikTok in 2018",
		"a": "Musical.ly",
		"v": 400,
		"cat": "social",
		"pack": "now",
		"alt": ["Musically"]
	},
	{
		"q": "British YouTuber and boxer who co-founded Prime drinks with Logan Paul",
		"a": "KSI",
		"v": 400,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Fortnite streamer famous for his blue hair; real name Tyler Blevins",
		"a": "Ninja",
		"v": 400,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "What does 'POV' stand for in TikTok captions?",
		"a": "Point of view",
		"v": 400,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Short vertical videos on Instagram",
		"a": "Reels",
		"v": 400,
		"cat": "social",
		"pack": "now",
		"alt": ["Reel"]
	},
	{
		"q": "YouTuber brothers Logan and Jake share this last name",
		"a": "Paul",
		"v": 400,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Instagram list with a green ring for sharing with only your besties",
		"a": "Close Friends",
		"v": 400,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Snapchat's built-in chatbot is called My ___",
		"a": "AI",
		"v": 400,
		"cat": "social",
		"pack": "now",
		"alt": ["My AI"]
	},
	{
		"q": "When a creator sells hoodies and cups to fans, that's called ___",
		"a": "Merch",
		"v": 400,
		"cat": "social",
		"pack": "now",
		"alt": ["Merchandise"]
	},
	{
		"q": "Year TikTok launched worldwide outside China, merging with Musical.ly",
		"a": "2018",
		"v": 600,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "App whose logo was a blue bird until 2023",
		"a": "Twitter",
		"v": 600,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Swedish gamer who was YouTube's most-subscribed creator for years; real name Felix",
		"a": "PewDiePie",
		"v": 600,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Kid who became famous reviewing toys on YouTube: ___'s World",
		"a": "Ryan",
		"v": 600,
		"cat": "social",
		"pack": "now",
		"alt": ["Ryan's World"]
	},
	{
		"q": "Meta's text app launched in 2023 to rival Twitter",
		"a": "Threads",
		"v": 600,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Company that owns TikTok",
		"a": "ByteDance",
		"v": 600,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Streamer known for barking, yelling 'SEWEY' and loving Ronaldo",
		"a": "IShowSpeed",
		"v": 600,
		"cat": "social",
		"pack": "now",
		"alt": ["Speed"]
	},
	{
		"q": "Twitch streamer who set a subscriber record in 2023 and is known for 'W' and 'L' chants; first name Kai",
		"a": "Kai Cenat",
		"v": 600,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "What is 'doomscrolling'?",
		"a": "Scrolling endlessly, usually bad news",
		"v": 600,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "TikTok star who made the 'Renegade' dance famous; her sister is Dixie",
		"a": "Charli D'Amelio",
		"v": 600,
		"cat": "social",
		"pack": "now",
		"alt": ["Charli"]
	},
	{
		"q": "What does it mean to get 'ratioed'?",
		"a": "A reply gets more likes than your post",
		"v": 600,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "What does 'NPC' mean when someone acts like one?",
		"a": "Acting like a background video game character",
		"v": 600,
		"cat": "social",
		"pack": "now",
		"alt": ["Non-player character"]
	},
	{
		"q": "App with a music note logo where you learn dances",
		"a": "TikTok",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "What do you call someone with millions of followers who promotes stuff?",
		"a": "Influencer",
		"v": 200,
		"cat": "social",
		"pack": "now",
		"alt": ["Creator"]
	},
	{
		"q": "What 'goes up' on YouTube when people watch your video?",
		"a": "Views",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Snapchat's little cartoon version of you on the map",
		"a": "Bitmoji",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "The blue checkmark next to a name means the account is…",
		"a": "Verified",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "YouTube star 'Unspeakable' is famous for videos about which block game?",
		"a": "Minecraft",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "The little circle you swipe on Instagram is a ___",
		"a": "Story",
		"v": 200,
		"cat": "social",
		"pack": "now",
		"alt": ["Stories"]
	},
	{
		"q": "What's a 'collab'?",
		"a": "When creators make content together",
		"v": 200,
		"cat": "social",
		"pack": "now",
		"alt": ["Collaboration"]
	},
	{
		"q": "Picture you post of yourself, taken by yourself",
		"a": "Selfie",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Kids' YouTube channel with JJ and nursery rhymes",
		"a": "Cocomelon",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "What you call a live video on TikTok or Instagram",
		"a": "Live",
		"v": 200,
		"cat": "social",
		"pack": "now",
		"alt": ["Livestream"]
	},
	{
		"q": "TikTok sound clips people copy are called…",
		"a": "Trends",
		"v": 200,
		"cat": "social",
		"pack": "now",
		"alt": ["Sounds"]
	},
	{
		"q": "MrBeast's burger brand",
		"a": "MrBeast Burger",
		"v": 200,
		"cat": "social",
		"pack": "now",
		"alt": ["Beast Burger"]
	},
	{
		"q": "Video game YouTuber 'Preston' is famous for which game?",
		"a": "Minecraft",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "What does 'DM' stand for?",
		"a": "Direct message",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "The heart button on TikTok means you ___ the video",
		"a": "Like",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "YouTube's button that makes a video play later: Watch ___",
		"a": "Later",
		"v": 200,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Kids' lunch brand Lunchly was started by MrBeast, KSI and ___",
		"a": "Logan Paul",
		"v": 400,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Snapchat's yellow 'Spotlight' tab is for…",
		"a": "Public short videos",
		"v": 400,
		"cat": "social",
		"pack": "now",
		"alt": ["Viral snaps"]
	},
	{
		"q": "Who is the YouTube gamer 'Jacksepticeye' from?",
		"a": "Ireland",
		"v": 400,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "Popular YouTube group of British creators who play football and challenges",
		"a": "Sidemen",
		"v": 400,
		"cat": "social",
		"pack": "now",
		"alt": ["The Sidemen"]
	},
	{
		"q": "What does 'GRWM' stand for?",
		"a": "Get ready with me",
		"v": 400,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "What does 'OOTD' stand for?",
		"a": "Outfit of the day",
		"v": 400,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "What is a 'Finsta'?",
		"a": "A fake or private Instagram",
		"v": 400,
		"cat": "social",
		"pack": "now",
		"alt": ["Fake Instagram"]
	},
	{
		"q": "Year YouTube was created",
		"a": "2005",
		"v": 600,
		"cat": "social",
		"pack": "now"
	},
	{
		"q": "What does 'algorithm' decide on TikTok?",
		"a": "Which videos you see",
		"v": 600,
		"cat": "social",
		"pack": "now",
		"alt": ["Your feed"]
	},
	{
		"q": "What does 'shadowbanned' mean?",
		"a": "Your posts are secretly hidden",
		"v": 600,
		"cat": "social",
		"pack": "now",
		"alt": ["Hidden by the app"]
	},
	{
		"q": "Roblox's money; you buy it with real cash",
		"a": "Robux",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox game where you adopt, raise and trade pets",
		"a": "Adopt Me!",
		"v": 200,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Adopt Me"]
	},
	{
		"q": "Roblox game with a murderer, a sheriff and innocents",
		"a": "Murder Mystery 2",
		"v": 200,
		"cat": "roblox",
		"pack": "now",
		"alt": ["MM2"]
	},
	{
		"q": "Roblox roleplay town where you drive cars and own houses",
		"a": "Brookhaven",
		"v": 200,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Brookhaven RP"]
	},
	{
		"q": "Roblox game: cops vs criminals breaking out of prison",
		"a": "Jailbreak",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox obstacle-course games are called ___s",
		"a": "Obby",
		"v": 200,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Obbies"]
	},
	{
		"q": "Roblox game where you dress up for a theme and get voted on",
		"a": "Dress to Impress",
		"v": 200,
		"cat": "roblox",
		"pack": "now",
		"alt": ["DTI"]
	},
	{
		"q": "Roblox horror hotel game with monsters like Rush, Seek and Figure",
		"a": "Doors",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "The classic yellow Roblox 'noob' wears a shirt of what color?",
		"a": "Blue",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "The sound Roblox characters made when they died until 2022",
		"a": "Oof",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox game where you plant seeds, grow crops and sell them; a 2025 megahit",
		"a": "Grow a Garden",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox job game where you make pizzas and deliver: Work at a ___ Place",
		"a": "Pizza",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox game where you eat devil fruits to get powers: ___ Fruits",
		"a": "Blox",
		"v": 200,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Blox Fruits"]
	},
	{
		"q": "Roblox horror game where a pig hunts you",
		"a": "Piggy",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Old Roblox currency removed in 2016",
		"a": "Tix",
		"v": 400,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Tickets"]
	},
	{
		"q": "Roblox fighting game based on One Punch Man: The ___ Battlegrounds",
		"a": "Strongest",
		"v": 400,
		"cat": "roblox",
		"pack": "now",
		"alt": ["The Strongest Battlegrounds"]
	},
	{
		"q": "Roblox pet-collecting series: Pet Simulator ___",
		"a": "99",
		"v": 400,
		"cat": "roblox",
		"pack": "now",
		"alt": ["X"]
	},
	{
		"q": "People who make Roblox games are called ___",
		"a": "Developers",
		"v": 400,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Devs", "Creators"]
	},
	{
		"q": "Programming language Roblox games are written in",
		"a": "Lua",
		"v": 400,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Luau"]
	},
	{
		"q": "Free app you use to build your own Roblox games",
		"a": "Roblox Studio",
		"v": 400,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Studio"]
	},
	{
		"q": "Roblox monthly subscription that gives you Robux, once called Builders Club",
		"a": "Premium",
		"v": 400,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Roblox Premium"]
	},
	{
		"q": "Roblox game where you survive tsunamis, tornadoes and meteors",
		"a": "Natural Disaster Survival",
		"v": 400,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Fast Roblox shooter where every kill gives you a new weapon",
		"a": "Arsenal",
		"v": 400,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox rhythm-battle game: Funky ___",
		"a": "Friday",
		"v": 400,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Funky Friday"]
	},
	{
		"q": "Roblox game where you deflect a speeding ball with a sword",
		"a": "Blade Ball",
		"v": 400,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "In Murder Mystery 2, what does the sheriff use?",
		"a": "A gun",
		"v": 400,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Gun"]
	},
	{
		"q": "Year Roblox was released",
		"a": "2006",
		"v": 600,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox co-founder and CEO, David ___",
		"a": "Baszucki",
		"v": 600,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Nickname for the default brown Roblox hairstyle",
		"a": "Bacon Hair",
		"v": 600,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Bacon"]
	},
	{
		"q": "Rapper who held a virtual concert inside Roblox in November 2020",
		"a": "Lil Nas X",
		"v": 600,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "In Doors, which monster makes the lights flicker so you must hide in a closet?",
		"a": "Rush",
		"v": 600,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "In Adopt Me!, how many Neon pets do you combine to make a Mega Neon?",
		"a": "4",
		"v": 600,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Four"]
	},
	{
		"q": "In Adopt Me!, how many of the same pet do you combine to make a Neon?",
		"a": "4",
		"v": 600,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Four"]
	},
	{
		"q": "What does 'UGC' stand for in the Roblox catalog?",
		"a": "User-generated content",
		"v": 600,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox's yearly developer conference is called ___",
		"a": "RDC",
		"v": 600,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Roblox Developers Conference"]
	},
	{
		"q": "The block-shaped head and body of a Roblox character is called your…",
		"a": "Avatar",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox game where you run a restaurant — Restaurant ___",
		"a": "Tycoon",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox game where you jump to avoid lava: The Floor Is ___",
		"a": "Lava",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox game where you hide while a monster hunts: Flee the ___",
		"a": "Facility",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox game: Bee ___ Simulator, where you collect pollen",
		"a": "Swarm",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox game where you become a 'Royale High' princess at a magical ___",
		"a": "School",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox horror game with Blue, Green and Orange monsters: Rainbow ___",
		"a": "Friends",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Blue monster from Rainbow Friends",
		"a": "Blue",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox game where you build a boat for ___",
		"a": "Treasure",
		"v": 200,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Build a Boat for Treasure"]
	},
	{
		"q": "Roblox game: Speed Run ___",
		"a": "4",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox game where you survive the night in a forest: 99 Nights in the ___",
		"a": "Forest",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "What do you call a Roblox player who is new and doesn't know anything?",
		"a": "Noob",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "What do you press to jump in Roblox on a computer?",
		"a": "Spacebar",
		"v": 200,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Space"]
	},
	{
		"q": "Roblox feature where you can talk out loud to others",
		"a": "Voice chat",
		"v": 200,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "The Roblox shop where you buy clothes and accessories",
		"a": "Avatar Shop",
		"v": 200,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Catalog", "Marketplace"]
	},
	{
		"q": "Roblox game: Bloxburg is about building a ___",
		"a": "House",
		"v": 200,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Home"]
	},
	{
		"q": "In Brookhaven, what can you do with cars?",
		"a": "Drive them",
		"v": 200,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Spawn and drive"]
	},
	{
		"q": "Roblox game where you dig for treasure: Dig ___",
		"a": "It",
		"v": 400,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox fishing game, a 2024 hit",
		"a": "Fisch",
		"v": 400,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "In Adopt Me!, the 'Shadow Dragon' is what rarity?",
		"a": "Legendary",
		"v": 400,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "In Doors, the monster that is blind and hunts by sound in the library",
		"a": "Figure",
		"v": 400,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "What's a 'game pass' in Roblox?",
		"a": "A paid perk in one game",
		"v": 400,
		"cat": "roblox",
		"pack": "now",
		"alt": ["Paid upgrade"]
	},
	{
		"q": "Roblox anime game where you become a pirate and find fruits",
		"a": "Blox Fruits",
		"v": 400,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox game where you sell stolen 'brainrot' characters, a 2025 hit",
		"a": "Steal a Brainrot",
		"v": 400,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Roblox's mascot-free logo is a tilted ___",
		"a": "Square",
		"v": 600,
		"cat": "roblox",
		"pack": "now"
	},
	{
		"q": "Fortnite's money for skins and the Battle Pass",
		"a": "V-Bucks",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["V Bucks"]
	},
	{
		"q": "The flying bus that drops players onto the island",
		"a": "Battle Bus",
		"v": 200,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "The circle that shrinks and hurts you outside it",
		"a": "The Storm",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Storm"]
	},
	{
		"q": "Dance where you swing your arms side to side through your hips",
		"a": "Floss",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["The Floss"]
	},
	{
		"q": "Llama-shaped box full of ammo and materials",
		"a": "Supply Llama",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Llama"]
	},
	{
		"q": "What you win when you're the last one standing: Victory ___",
		"a": "Royale",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Victory Royale"]
	},
	{
		"q": "Fortnite's three building materials: wood, brick and ___",
		"a": "Metal",
		"v": 200,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Banana-man skin",
		"a": "Peely",
		"v": 200,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Tool you use to break things and gather materials",
		"a": "Pickaxe",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Harvesting tool"]
	},
	{
		"q": "Small blue potion that gives you 25 shield",
		"a": "Small Shield Potion",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Mini shield", "Minis"]
	},
	{
		"q": "Pad that launches you high into the air",
		"a": "Launch Pad",
		"v": 200,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Fortnite mode with no building, added in 2022",
		"a": "Zero Build",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["No Build"]
	},
	{
		"q": "Famous Fortnite town everyone dropped into: Tilted ___",
		"a": "Towers",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Tilted Towers"]
	},
	{
		"q": "What you open to fly down after jumping off the bus",
		"a": "Glider",
		"v": 200,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Skin that looks like a fish in a suit",
		"a": "Fishstick",
		"v": 200,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Big blue jug that fully heals you and your shield: Chug ___",
		"a": "Jug",
		"v": 400,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Chug Jug"]
	},
	{
		"q": "The first dance every player owns",
		"a": "Default Dance",
		"v": 400,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Default"]
	},
	{
		"q": "Company that makes Fortnite",
		"a": "Epic Games",
		"v": 400,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Epic"]
	},
	{
		"q": "Rapper who held a giant Fortnite concert in 2020 called 'Astronomical'",
		"a": "Travis Scott",
		"v": 400,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Fortnite Chapter 1 town: ___ Park",
		"a": "Pleasant",
		"v": 400,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Pleasant Park"]
	},
	{
		"q": "What does 'cranking 90s' mean?",
		"a": "Building ramps and walls super fast",
		"v": 400,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Fast building"]
	},
	{
		"q": "A black hole swallowed the whole map at the end of which chapter?",
		"a": "Chapter 1",
		"v": 400,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Golden-touch boss who turns everything to gold",
		"a": "Midas",
		"v": 400,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Weapon rarity color for Legendary",
		"a": "Orange",
		"v": 400,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Gold"]
	},
	{
		"q": "Weapon rarity color for Epic",
		"a": "Purple",
		"v": 400,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "How many players start a standard battle royale match?",
		"a": "100",
		"v": 400,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Short name for the original Chapter 1 map when it returned in 2023",
		"a": "OG",
		"v": 400,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Fortnite OG"]
	},
	{
		"q": "Fortnite's version of a season pass with tiers of rewards",
		"a": "Battle Pass",
		"v": 400,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Year Fortnite Battle Royale came out",
		"a": "2017",
		"v": 600,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Fortnite's first mode, where you fight zombie-like husks with friends",
		"a": "Save the World",
		"v": 600,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Teen who won the 2019 Fortnite World Cup solo and $3 million",
		"a": "Bugha",
		"v": 600,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Kyle Giersdorf"]
	},
	{
		"q": "Weapon rarity color for Mythic",
		"a": "Gold",
		"v": 600,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Name of the purple cube that rolled around the map in Chapter 1",
		"a": "Kevin",
		"v": 600,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Kevin the Cube"]
	},
	{
		"q": "Rapper who headlined Fortnite's 'Big Bang' live event in December 2023",
		"a": "Eminem",
		"v": 600,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Year LEGO Fortnite came out",
		"a": "2023",
		"v": 600,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Weapon rarity color for Uncommon",
		"a": "Green",
		"v": 600,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Weapon rarity color for Rare",
		"a": "Blue",
		"v": 600,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Engine Fortnite is built on: ___ Engine",
		"a": "Unreal",
		"v": 600,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Unreal Engine"]
	},
	{
		"q": "Fortnite's main default boy skin",
		"a": "Jonesy",
		"v": 200,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Dance where you do a knee kick and arm twist: Orange ___",
		"a": "Justice",
		"v": 200,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "What happens when you get eliminated in squads? Your team can ___ you",
		"a": "Revive",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Reboot"]
	},
	{
		"q": "Van that brings dead teammates back",
		"a": "Reboot Van",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Reboot card"]
	},
	{
		"q": "What do you call a dance in Fortnite?",
		"a": "Emote",
		"v": 200,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Item that makes walls instantly: Port-a-___",
		"a": "Fort",
		"v": 200,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "What do you collect from chests?",
		"a": "Loot",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Weapons"]
	},
	{
		"q": "The golden box you open for loot",
		"a": "Chest",
		"v": 200,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Item that makes a bush you can hide in",
		"a": "Bush",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Bush Bomb"]
	},
	{
		"q": "What do you use to catch fish in Fortnite?",
		"a": "Fishing rod",
		"v": 200,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "White first aid box that heals you to full health",
		"a": "Med Kit",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Medkit"]
	},
	{
		"q": "What do you call the game's island map's 'storm eye'?",
		"a": "Safe zone",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Circle"]
	},
	{
		"q": "Fortnite collab with the 'Star Wars' lightsabers — what color is Darth Vader's?",
		"a": "Red",
		"v": 200,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "You land on the map by jumping out of the ___",
		"a": "Battle Bus",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Bus"]
	},
	{
		"q": "Shooting a teammate in Fortnite does what?",
		"a": "Nothing",
		"v": 200,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["No damage"]
	},
	{
		"q": "Fortnite mode where you build bases without guns? Creative mode lets you…",
		"a": "Build your own islands",
		"v": 400,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Make maps"]
	},
	{
		"q": "Fortnite's racing mode with cars, 2023",
		"a": "Rocket Racing",
		"v": 400,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Fortnite's music game mode with guitars, 2023",
		"a": "Fortnite Festival",
		"v": 400,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Festival"]
	},
	{
		"q": "Fortnite collab with 'Family Guy' gave a skin of…",
		"a": "Peter Griffin",
		"v": 400,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "What does 'third partying' mean?",
		"a": "Attacking two players who are already fighting",
		"v": 400,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Jumping a fight"]
	},
	{
		"q": "The best gun in 'Fortnite' Chapter 1 everyone wanted: the gold ___",
		"a": "SCAR",
		"v": 400,
		"cat": "fortnite",
		"pack": "now",
		"alt": ["Assault rifle"]
	},
	{
		"q": "Name of the Fortnite agent in Chapter 2 with a cat-like face",
		"a": "Meowscles",
		"v": 400,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Giant Marvel villain who tried to devour the island in the 2020 Chapter 2 Season 4 finale",
		"a": "Galactus",
		"v": 600,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Fortnite's company co-founder and CEO",
		"a": "Tim Sweeney",
		"v": 600,
		"cat": "fortnite",
		"pack": "now"
	},
	{
		"q": "Blue monster who LOVES cookies",
		"a": "Cookie Monster",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Red furry monster who talks about himself in the third person",
		"a": "Elmo",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Very tall yellow bird",
		"a": "Big Bird",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Grumpy green monster who lives in a trash can",
		"a": "Oscar the Grouch",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Oscar"]
	},
	{
		"q": "Purple vampire who loves to count",
		"a": "Count von Count",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["The Count"]
	},
	{
		"q": "Best friends: Bert and ___",
		"a": "Ernie",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Best friends: ___ and Ernie",
		"a": "Bert",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Big brown woolly friend of Big Bird with a long trunk",
		"a": "Mr. Snuffleupagus",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Snuffy"]
	},
	{
		"q": "Furry blue monster who is sometimes 'Super' and sometimes a waiter",
		"a": "Grover",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Little fairy monster girl who goes to fairy school",
		"a": "Abby Cadabby",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Abby"]
	},
	{
		"q": "Turquoise monster who speaks Spanish and English",
		"a": "Rosita",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Elmo's pet goldfish",
		"a": "Dorothy",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Oscar the Grouch's pet worm",
		"a": "Slimey",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Each episode is 'brought to you by' a letter and a ___",
		"a": "Number",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Big Bird's color",
		"a": "Yellow",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Where Oscar lives",
		"a": "Trash can",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Garbage can"]
	},
	{
		"q": "Green frog who used to report the news on Sesame Street",
		"a": "Kermit the Frog",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Kermit"]
	},
	{
		"q": "Ernie's bathtub toy he sings to",
		"a": "Rubber Duckie",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Rubber Duck"]
	},
	{
		"q": "Which Muppet has a unibrow and a long pointy head?",
		"a": "Bert",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Cookie Monster's famous line: 'Me want ___!'",
		"a": "Cookie",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Cookies"]
	},
	{
		"q": "Big Bird's teddy bear",
		"a": "Radar",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Sesame Street's address number",
		"a": "123",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["123 Sesame Street"]
	},
	{
		"q": "Sesame Street Muppet with autism, introduced in 2017",
		"a": "Julia",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Segment where Elmo learns about something with Mr. Noodle: Elmo's ___",
		"a": "World",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Elmo's World"]
	},
	{
		"q": "Cookie Monster's fur color",
		"a": "Blue",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Who says 'One! Ah ah ah!'?",
		"a": "The Count",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Count von Count"]
	},
	{
		"q": "Who loves the number one and counts bats?",
		"a": "The Count",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Count von Count"]
	},
	{
		"q": "Orange monster girl, best friends with Elmo, with a pet rock",
		"a": "Zoe",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "TV network that started airing new Sesame Street episodes in 2016",
		"a": "HBO",
		"v": 400,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Max", "HBO Max"]
	},
	{
		"q": "The silent man in Elmo's World: Mr. ___",
		"a": "Noodle",
		"v": 400,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Who created the Muppets?",
		"a": "Jim Henson",
		"v": 400,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Grover's job in restaurant sketches",
		"a": "Waiter",
		"v": 400,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Bert's pet pigeon",
		"a": "Bernice",
		"v": 400,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Oscar's grouchy girlfriend",
		"a": "Grundgetta",
		"v": 400,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "How tall is Big Bird? 6, 8 or 10 feet?",
		"a": "8 feet",
		"v": 400,
		"cat": "sesame",
		"pack": "now",
		"alt": ["8 ft 2"]
	},
	{
		"q": "Alien Muppets who say 'Yip yip yip, uh-huh'",
		"a": "The Martians",
		"v": 400,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Yip Yips"]
	},
	{
		"q": "Zoe's pet rock",
		"a": "Rocco",
		"v": 400,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Hairy orange monster who reports the 'Word on the Street'",
		"a": "Murray",
		"v": 400,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Murray Monster"]
	},
	{
		"q": "Furry Muppet with two heads that sounds out words together",
		"a": "The Two-Headed Monster",
		"v": 400,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Two-Headed Monster"]
	},
	{
		"q": "Year Sesame Street first aired",
		"a": "1969",
		"v": 600,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Mr. Snuffleupagus was Big Bird's 'imaginary' friend until the grown-ups finally saw him in what year?",
		"a": "1985",
		"v": 600,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Cookie Monster learned cookies are a '___ food'",
		"a": "Sometimes",
		"v": 600,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Sometimes food"]
	},
	{
		"q": "Elmo's puppeteer for 28 years, Kevin ___",
		"a": "Clash",
		"v": 600,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Who lives in a trash can and says 'Scram!'?",
		"a": "Oscar the Grouch",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Oscar"]
	},
	{
		"q": "Who says 'Me love cookies'?",
		"a": "Cookie Monster",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Big Bird's best friend who is big and woolly",
		"a": "Mr. Snuffleupagus",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Snuffy"]
	},
	{
		"q": "What does the Count count?",
		"a": "Everything",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Numbers", "Bats"]
	},
	{
		"q": "Elmo's favorite thing to say: 'Elmo loves ___!'",
		"a": "You",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Bert loves what kind of birds?",
		"a": "Pigeons",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Ernie sings to his rubber ___",
		"a": "Duckie",
		"v": 200,
		"cat": "sesame",
		"pack": "now",
		"alt": ["Duck"]
	},
	{
		"q": "Sesame Street's grown-up neighborhood shopkeeper Mr. ___ (Hooper's Store)",
		"a": "Hooper",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Grover's fur color",
		"a": "Blue",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Oscar's fur color",
		"a": "Green",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Elmo's fur color",
		"a": "Red",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Rubber clogs with holes you clip charms into",
		"a": "Crocs",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Charms you clip into Crocs",
		"a": "Jibbitz",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Nike's all-white classic sneaker, the 'AF1'",
		"a": "Air Force 1",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Air Force Ones", "AF1"]
	},
	{
		"q": "Basketball sneakers named after Michael Jordan",
		"a": "Jordans",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Air Jordan"]
	},
	{
		"q": "Fluffy sheepskin boots from Australia",
		"a": "Uggs",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Ugg boots"]
	},
	{
		"q": "Giant 40-ounce cup with a handle everyone carried in 2023",
		"a": "Stanley cup",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Stanley"]
	},
	{
		"q": "Nike's sweat suit with a slim zip jacket: Nike Tech ___",
		"a": "Fleece",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Tech Fleece"]
	},
	{
		"q": "Baggy pants with lots of side pockets",
		"a": "Cargo pants",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Cargos"]
	},
	{
		"q": "Floppy round hat, popular again",
		"a": "Bucket hat",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Shirt that stops above the belly button",
		"a": "Crop top",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Fabric hair tie, a VSCO girl essential",
		"a": "Scrunchie",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Hair clip shaped like a claw",
		"a": "Claw clip",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Apple's big over-ear headphones",
		"a": "AirPods Max",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Canvas sneakers with a star logo on the ankle",
		"a": "Converse",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Chucks"]
	},
	{
		"q": "Skate shoes with a side stripe and checkerboard slip-ons",
		"a": "Vans",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Trendy plush monster with pointy ears and a toothy grin, a 2025 craze",
		"a": "Labubu",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Swedish fast-fashion store with a red logo",
		"a": "H&M",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Cute white cat brand with a red bow",
		"a": "Hello Kitty",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Kanye West's former Adidas sneaker line",
		"a": "Yeezy",
		"v": 400,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Adidas indoor soccer shoe that became a huge 2023 trend",
		"a": "Samba",
		"v": 400,
		"cat": "drip",
		"pack": "now",
		"alt": ["Adidas Samba"]
	},
	{
		"q": "Nike skate shoe in tons of colors, 'Panda' is the famous one",
		"a": "Dunk",
		"v": 400,
		"cat": "drip",
		"pack": "now",
		"alt": ["Nike Dunk", "Dunks"]
	},
	{
		"q": "New Balance's retro basketball sneaker number, 5-5-0",
		"a": "550",
		"v": 400,
		"cat": "drip",
		"pack": "now",
		"alt": ["New Balance 550"]
	},
	{
		"q": "Yoga-pants brand with an Omega-like logo",
		"a": "Lululemon",
		"v": 400,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Red box-logo streetwear brand from New York",
		"a": "Supreme",
		"v": 400,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Kim Kardashian's shapewear and clothing brand",
		"a": "Skims",
		"v": 400,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Online fast-fashion site with super cheap clothes",
		"a": "Shein",
		"v": 400,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Gym clothing brand with a shark-like logo",
		"a": "Gymshark",
		"v": 400,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "The North Face's famous puffy jacket",
		"a": "Nuptse",
		"v": 400,
		"cat": "drip",
		"pack": "now",
		"alt": ["North Face puffer", "Puffer"]
	},
	{
		"q": "Luxury Paris brand with oversized sneakers called Triple S",
		"a": "Balenciaga",
		"v": 400,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Japanese streetwear brand with a camo ape-head logo",
		"a": "BAPE",
		"v": 400,
		"cat": "drip",
		"pack": "now",
		"alt": ["A Bathing Ape"]
	},
	{
		"q": "Canadian brand of expensive parkas with a round patch",
		"a": "Canada Goose",
		"v": 400,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Brand of hoodies with 'Essentials' in big letters, by Fear of ___",
		"a": "God",
		"v": 400,
		"cat": "drip",
		"pack": "now",
		"alt": ["Fear of God"]
	},
	{
		"q": "Virgil Abloh's brand with diagonal stripes and zip ties",
		"a": "Off-White",
		"v": 400,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Small bag worn across the chest, made famous by Lululemon: ___ bag",
		"a": "Belt",
		"v": 400,
		"cat": "drip",
		"pack": "now",
		"alt": ["Belt bag", "Fanny pack"]
	},
	{
		"q": "Sneaker company with an 'N' logo",
		"a": "New Balance",
		"v": 400,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "London streetwear brand with a '© Alcatraz' logo",
		"a": "Corteiz",
		"v": 600,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Spider web-print hoodie brand worn by Young Thug",
		"a": "Sp5der",
		"v": 600,
		"cat": "drip",
		"pack": "now",
		"alt": ["Spider"]
	},
	{
		"q": "Brand of 'distressed' luxury sneakers that look dirty on purpose",
		"a": "Golden Goose",
		"v": 600,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Shopping bag-shaped purse with a T logo, 'the Bushwick Birkin'",
		"a": "Telfar",
		"v": 600,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Luxury silver jewelry brand with crosses and a gothic font",
		"a": "Chrome Hearts",
		"v": 600,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Birkenstock's closed-toe suede clog",
		"a": "Boston",
		"v": 600,
		"cat": "drip",
		"pack": "now",
		"alt": ["Boston clog"]
	},
	{
		"q": "Ugg's low slipper with a braided collar",
		"a": "Tasman",
		"v": 600,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "French luxury puffer jacket brand",
		"a": "Moncler",
		"v": 600,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "'Kids' streetwear brand with a hand-drawn signature logo",
		"a": "Stüssy",
		"v": 600,
		"cat": "drip",
		"pack": "now",
		"alt": ["Stussy"]
	},
	{
		"q": "Fashion term for clothes from 'quiet luxury' with no logos",
		"a": "Quiet luxury",
		"v": 600,
		"cat": "drip",
		"pack": "now",
		"alt": ["Old money"]
	},
	{
		"q": "Sneakers with a wheel hidden in the heel",
		"a": "Heelys",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Long baggy shorts made for basketball",
		"a": "Basketball shorts",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Shorts"]
	},
	{
		"q": "Sweatshirt with a hood",
		"a": "Hoodie",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Brand with three stripes",
		"a": "Adidas",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Brand with a swoosh",
		"a": "Nike",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Brand with a jumping cat logo",
		"a": "Puma",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Comfy pants with elastic at the ankles",
		"a": "Joggers",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Sweatpants"]
	},
	{
		"q": "Plastic hair clips shaped like butterflies, back in style",
		"a": "Butterfly clips",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Tie-___ shirts with swirly colors",
		"a": "Dye",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Tie-dye"]
	},
	{
		"q": "Shoes you slip on with no laces, by Nike: Nike ___",
		"a": "Slides",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Benassi"]
	},
	{
		"q": "Tiny bag you wear across your chest",
		"a": "Crossbody bag",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Belt bag"]
	},
	{
		"q": "Wide jeans that are loose all the way down",
		"a": "Baggy jeans",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Wide-leg jeans"]
	},
	{
		"q": "Bracelets made from colorful beads with your name",
		"a": "Friendship bracelets",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Bead bracelets"]
	},
	{
		"q": "Hat with a flat brim and a snap in the back",
		"a": "Snapback",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Knit hat for winter",
		"a": "Beanie",
		"v": 200,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Matching top and bottom outfit",
		"a": "Set",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Matching set"]
	},
	{
		"q": "Warm boots from Timberland, usually tan",
		"a": "Timbs",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Timberlands"]
	},
	{
		"q": "Sneakers from Nike with a big air bubble you can see",
		"a": "Air Max",
		"v": 200,
		"cat": "drip",
		"pack": "now",
		"alt": ["Nike Air Max"]
	},
	{
		"q": "Puffy jacket with lots of padding",
		"a": "Puffer",
		"v": 400,
		"cat": "drip",
		"pack": "now",
		"alt": ["Puffer jacket"]
	},
	{
		"q": "Sneaker 'reseller' app where you buy rare shoes",
		"a": "StockX",
		"v": 400,
		"cat": "drip",
		"pack": "now",
		"alt": ["GOAT"]
	},
	{
		"q": "What does 'DS' mean when buying sneakers?",
		"a": "Deadstock (brand new)",
		"v": 400,
		"cat": "drip",
		"pack": "now",
		"alt": ["Brand new"]
	},
	{
		"q": "Sportswear brand with a 'C' logo on its hoodies",
		"a": "Champion",
		"v": 400,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "'Old money' style means looking…",
		"a": "Rich and classy without logos",
		"v": 400,
		"cat": "drip",
		"pack": "now",
		"alt": ["Classy"]
	},
	{
		"q": "Sneakers famous for being worn by Travis Scott with a backwards swoosh",
		"a": "Travis Scott Jordans",
		"v": 400,
		"cat": "drip",
		"pack": "now",
		"alt": ["Air Jordan 1 Travis Scott"]
	},
	{
		"q": "French brand with a crocodile logo",
		"a": "Lacoste",
		"v": 600,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "Italian brand with interlocking G's",
		"a": "Gucci",
		"v": 600,
		"cat": "drip",
		"pack": "now"
	},
	{
		"q": "The purple Titan who snapped away half of all life",
		"a": "Thanos",
		"v": 200,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "How many Infinity Stones are there?",
		"a": "6",
		"v": 200,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Six"]
	},
	{
		"q": "Thor's hammer",
		"a": "Mjölnir",
		"v": 200,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Mjolnir"]
	},
	{
		"q": "Black Panther's African home country",
		"a": "Wakanda",
		"v": 200,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Metal Captain America's shield is made of",
		"a": "Vibranium",
		"v": 200,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Tree hero who only says 'I am Groot'",
		"a": "Groot",
		"v": 200,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Peter Parker's aunt",
		"a": "Aunt May",
		"v": 200,
		"cat": "mcu",
		"pack": "now",
		"alt": ["May"]
	},
	{
		"q": "Actor who plays Spider-Man in the MCU",
		"a": "Tom Holland",
		"v": 200,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Bruce Banner turns into…",
		"a": "The Hulk",
		"v": 200,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Hulk"]
	},
	{
		"q": "Thor's mischievous adopted brother",
		"a": "Loki",
		"v": 200,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Tony Stark's superhero name",
		"a": "Iron Man",
		"v": 200,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Talking raccoon of the Guardians",
		"a": "Rocket",
		"v": 200,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Rocket Raccoon"]
	},
	{
		"q": "Black Panther's real name",
		"a": "T'Challa",
		"v": 200,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Black Panther's genius little sister",
		"a": "Shuri",
		"v": 200,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "The 2019 movie where the Avengers 'assemble' to beat Thanos",
		"a": "Avengers: Endgame",
		"v": 200,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Endgame"]
	},
	{
		"q": "Iron Man's final words in Endgame: 'I am ___'",
		"a": "Iron Man",
		"v": 200,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Sorcerer who uses the Time Stone",
		"a": "Doctor Strange",
		"v": 200,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Strange"]
	},
	{
		"q": "Hero who can shrink to the size of an ant",
		"a": "Ant-Man",
		"v": 200,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Leader of the Guardians of the Galaxy",
		"a": "Star-Lord",
		"v": 200,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Peter Quill"]
	},
	{
		"q": "First MCU movie (2008)",
		"a": "Iron Man",
		"v": 400,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Black Widow's real name",
		"a": "Natasha Romanoff",
		"v": 400,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Natasha"]
	},
	{
		"q": "Hawkeye's real name",
		"a": "Clint Barton",
		"v": 400,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Clint"]
	},
	{
		"q": "Captain Marvel's real name",
		"a": "Carol Danvers",
		"v": 400,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Carol"]
	},
	{
		"q": "Infinity Stone in Vision's forehead",
		"a": "Mind Stone",
		"v": 400,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Mind"]
	},
	{
		"q": "Thor's axe that he forged in 'Infinity War'",
		"a": "Stormbreaker",
		"v": 400,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Spy agency that Nick Fury runs",
		"a": "S.H.I.E.L.D.",
		"v": 400,
		"cat": "mcu",
		"pack": "now",
		"alt": ["SHIELD"]
	},
	{
		"q": "Evil organization: 'Hail ___!'",
		"a": "Hydra",
		"v": 400,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Gold glove that holds the Infinity Stones",
		"a": "Infinity Gauntlet",
		"v": 400,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Gauntlet"]
	},
	{
		"q": "Wanda Maximoff's hero name",
		"a": "Scarlet Witch",
		"v": 400,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Jersey City teen hero, Kamala Khan",
		"a": "Ms. Marvel",
		"v": 400,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Hero who 'wields' the Ten Rings",
		"a": "Shang-Chi",
		"v": 400,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Captain America's best friend who became the Winter Soldier",
		"a": "Bucky",
		"v": 400,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Bucky Barnes"]
	},
	{
		"q": "2024 movie pairing Ryan Reynolds and Hugh Jackman",
		"a": "Deadpool & Wolverine",
		"v": 400,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Agency that watches the timeline in the 'Loki' show",
		"a": "TVA",
		"v": 400,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Time Variance Authority"]
	},
	{
		"q": "Particles that let Ant-Man shrink",
		"a": "Pym Particles",
		"v": 600,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Pym"]
	},
	{
		"q": "Infinity Stone hidden on Vormir",
		"a": "Soul Stone",
		"v": 600,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Soul"]
	},
	{
		"q": "Actor who plays Thanos",
		"a": "Josh Brolin",
		"v": 600,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Thanos' adopted daughter who was sacrificed for the Soul Stone",
		"a": "Gamora",
		"v": 600,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Villain 'who remains' at the end of time in Loki season 1",
		"a": "He Who Remains",
		"v": 600,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Kang"]
	},
	{
		"q": "Black Panther's heart-shaped plant that gives him powers",
		"a": "Heart-Shaped Herb",
		"v": 600,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Peter Parker's best friend in the MCU Spider-Man films",
		"a": "Ned",
		"v": 600,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Ned Leeds"]
	},
	{
		"q": "Name of Tony Stark's AI after JARVIS",
		"a": "FRIDAY",
		"v": 600,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Name of Tony Stark's first AI butler",
		"a": "JARVIS",
		"v": 600,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "He walks into your room without ___",
		"a": "Knocking",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Asking"]
	},
	{
		"q": "He hogs the TV ___",
		"a": "Remote",
		"v": 200,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He eats the last of the ___ and puts the empty box back",
		"a": "Cereal",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": [
			"Snacks",
			"Chips",
			"Cookies"
		]
	},
	{
		"q": "He takes forever in the ___",
		"a": "Bathroom",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Shower"]
	},
	{
		"q": "He says 'I'm not touching you!' with his finger an inch from your ___",
		"a": "Face",
		"v": 200,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He runs to tell ___ on you",
		"a": "Mom",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Mommy", "Dad"]
	},
	{
		"q": "He leaves his dirty ___ on the floor",
		"a": "Socks",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Clothes"]
	},
	{
		"q": "He calls ___ for the front seat",
		"a": "Shotgun",
		"v": 200,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He leaves the toilet ___ up",
		"a": "Seat",
		"v": 200,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He drinks straight out of the milk ___",
		"a": "Carton",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Jug"]
	},
	{
		"q": "He farts and holds you under the ___",
		"a": "Blanket",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Covers"]
	},
	{
		"q": "He hides behind the door to ___ you",
		"a": "Scare",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Jump-scare"]
	},
	{
		"q": "He copies every ___ you say",
		"a": "Word",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Thing"]
	},
	{
		"q": "He burps the whole ___",
		"a": "Alphabet",
		"v": 200,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He yells at the ___ when he loses a game",
		"a": "TV",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Screen", "Controller"]
	},
	{
		"q": "He grabs the bigger ___ of pizza",
		"a": "Slice",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Piece"]
	},
	{
		"q": "He uses all the hot ___",
		"a": "Water",
		"v": 200,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He tells you that you were ___",
		"a": "Adopted",
		"v": 200,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He tickles you until you ___",
		"a": "Scream",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Cry"]
	},
	{
		"q": "He 'borrows' your phone ___ and never gives it back",
		"a": "Charger",
		"v": 400,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He wears your ___ without asking",
		"a": "Hoodie",
		"v": 400,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Clothes"]
	},
	{
		"q": "He reads your ___ over your shoulder",
		"a": "Texts",
		"v": 400,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Messages", "Phone"]
	},
	{
		"q": "He sings the same song over and over ___",
		"a": "Again",
		"v": 400,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He bounces a ___ against your wall at night",
		"a": "Ball",
		"v": 400,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Basketball"]
	},
	{
		"q": "He plays his game with the volume all the way ___",
		"a": "Up",
		"v": 400,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He says 'Mom, she ___ it!' after HE did it",
		"a": "Started",
		"v": 400,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Did"]
	},
	{
		"q": "He wipes his ___ on you",
		"a": "Boogers",
		"v": 400,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He ruins the ___ of a movie you haven't seen",
		"a": "Ending",
		"v": 400,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Spoils it"]
	},
	{
		"q": "He uses your ___ when you're not looking",
		"a": "Stuff",
		"v": 400,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Things"]
	},
	{
		"q": "He calls ___ on the last slice before it's even out of the oven",
		"a": "Dibs",
		"v": 600,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He 'accidentally' leaves you on ___",
		"a": "Read",
		"v": 600,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Seen"]
	},
	{
		"q": "He films you being embarrassing and posts it on ___",
		"a": "TikTok",
		"v": 600,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Snapchat", "Instagram"]
	},
	{
		"q": "He asks 'are you ___?' every time you cry",
		"a": "Crying",
		"v": 600,
		"cat": "brothers",
		"pack": "now",
		"alt": ["OK"]
	},
	{
		"q": "He chews with his mouth ___",
		"a": "Open",
		"v": 600,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He changes the Wi-Fi ___ to something embarrassing",
		"a": "Name",
		"v": 600,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He 'accidentally' trips you in the ___",
		"a": "Hallway",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Hall"]
	},
	{
		"q": "He sits on you and won't get ___",
		"a": "Off",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Up"]
	},
	{
		"q": "He eats all the ___ fries before dinner",
		"a": "French",
		"v": 200,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He breaks your ___ and says it was already broken",
		"a": "Toy",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Stuff"]
	},
	{
		"q": "He makes his eyes cross and says they'll ___ like that",
		"a": "Stay",
		"v": 200,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He pokes you over and ___",
		"a": "Over",
		"v": 200,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He says 'You're not my ___!' when you tell him what to do",
		"a": "Boss",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Mom"]
	},
	{
		"q": "He laughs when you get in ___",
		"a": "Trouble",
		"v": 200,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He hogs the ___ (gaming console) all day",
		"a": "Xbox",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["PlayStation", "Switch"]
	},
	{
		"q": "He takes the last ___ of chicken nuggets",
		"a": "Nugget",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Piece"]
	},
	{
		"q": "He makes fart noises with his ___",
		"a": "Armpit",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Hand"]
	},
	{
		"q": "He kicks your seat in the ___",
		"a": "Car",
		"v": 200,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He shows his chewed ___ with his mouth open",
		"a": "Food",
		"v": 200,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He puts his stinky ___ on your bed",
		"a": "Feet",
		"v": 200,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Socks"]
	},
	{
		"q": "He says 'Made you ___!' when you look",
		"a": "Look",
		"v": 200,
		"cat": "brothers",
		"pack": "now"
	},
	{
		"q": "He spends 3 hours playing video games and yells 'One more ___!'",
		"a": "Game",
		"v": 400,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Round"]
	},
	{
		"q": "He uses up all the ___ in the bathroom (and doesn't tell anyone)",
		"a": "Toilet paper",
		"v": 400,
		"cat": "brothers",
		"pack": "now",
		"alt": ["TP"]
	},
	{
		"q": "He tells your crush your ___",
		"a": "Secrets",
		"v": 400,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Secret"]
	},
	{
		"q": "He hides your ___ before school",
		"a": "Shoes",
		"v": 400,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Phone", "Backpack"]
	},
	{
		"q": "He narrates everything you do like a sports ___",
		"a": "Announcer",
		"v": 400,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Commentator"]
	},
	{
		"q": "He 'borrows' your ___ to play his games and drains the battery",
		"a": "Controller",
		"v": 600,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Phone"]
	},
	{
		"q": "He says 'Bro thinks he's ___' about everything you do",
		"a": "Him",
		"v": 600,
		"cat": "brothers",
		"pack": "now",
		"alt": ["Him/The main character"]
	},
	{
		"q": "She borrows your ___ without asking",
		"a": "Clothes",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Hoodie", "Shirt"]
	},
	{
		"q": "She hogs the bathroom ___",
		"a": "Mirror",
		"v": 200,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She takes FOREVER to do her ___",
		"a": "Hair",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Makeup"]
	},
	{
		"q": "She uses all the ___ in the shower",
		"a": "Shampoo",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Hot water", "Conditioner"]
	},
	{
		"q": "She screams when she sees a ___",
		"a": "Bug",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Spider"]
	},
	{
		"q": "She says 'I'm ___!' every time you do anything",
		"a": "Telling",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Telling Mom"]
	},
	{
		"q": "She takes a hundred ___ before posting one",
		"a": "Selfies",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Pictures", "Photos"]
	},
	{
		"q": "She leaves her hair in the ___",
		"a": "Drain",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Shower", "Brush"]
	},
	{
		"q": "She plays her music way too ___",
		"a": "Loud",
		"v": 200,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She talks on FaceTime for ___",
		"a": "Hours",
		"v": 200,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She blames YOU for ___",
		"a": "Everything",
		"v": 200,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She slams the ___",
		"a": "Door",
		"v": 200,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She rolls her ___ at everything you say",
		"a": "Eyes",
		"v": 200,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She sprays way too much ___",
		"a": "Perfume",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Body spray"]
	},
	{
		"q": "She makes you film her ___ dances",
		"a": "TikTok",
		"v": 200,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She changes the TV ___ in the middle of your show",
		"a": "Channel",
		"v": 200,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She cries to get her ___",
		"a": "Way",
		"v": 200,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She takes the last ___ of ice cream",
		"a": "Scoop",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Bit"]
	},
	{
		"q": "She leaves makeup all over the bathroom ___",
		"a": "Counter",
		"v": 400,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Sink"]
	},
	{
		"q": "She steals your ___ and says she's 'borrowing' it",
		"a": "Charger",
		"v": 400,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Headphones", "AirPods"]
	},
	{
		"q": "She tells Mom your ___",
		"a": "Secrets",
		"v": 400,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Business"]
	},
	{
		"q": "She reads your ___ diary",
		"a": "Secret",
		"v": 400,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She makes you ___ her picture 20 times until it's perfect",
		"a": "Retake",
		"v": 400,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Take"]
	},
	{
		"q": "She uses her ___ voice when Mom is around",
		"a": "Sweet",
		"v": 400,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Innocent", "Baby"]
	},
	{
		"q": "She takes the ___ seat and says 'I called it'",
		"a": "Front",
		"v": 400,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Front seat"]
	},
	{
		"q": "She says 'Get out of my ___!'",
		"a": "Room",
		"v": 400,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She sings every ___ wrong at the top of her lungs",
		"a": "Song",
		"v": 400,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Lyric"]
	},
	{
		"q": "She 'sweetly' says 'Can you get me some ___?' while you're comfy",
		"a": "Water",
		"v": 400,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Snacks"]
	},
	{
		"q": "She leaves you on ___ but posts a Story",
		"a": "Read",
		"v": 600,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Delivered", "Seen"]
	},
	{
		"q": "She does a full 10-step ___ routine while you need the sink",
		"a": "Skincare",
		"v": 600,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She says 'It's giving ___' about your outfit",
		"a": "Cringe",
		"v": 600,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Nothing", "Mid"]
	},
	{
		"q": "She 'accidentally' spills your business in the family ___ chat",
		"a": "Group",
		"v": 600,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Group chat"]
	},
	{
		"q": "She rearranges the ___ in the fridge and blames you",
		"a": "Food",
		"v": 600,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Leftovers"]
	},
	{
		"q": "She cleans her room by shoving everything in the ___",
		"a": "Closet",
		"v": 600,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She says 'Get ___ of my room!'",
		"a": "Out",
		"v": 200,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She tells on you for ___ at her",
		"a": "Looking",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Breathing"]
	},
	{
		"q": "She takes your ___ seat on the couch",
		"a": "Spot",
		"v": 200,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She sings in the ___ for an hour",
		"a": "Shower",
		"v": 200,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She talks to her friends on the phone ___",
		"a": "All night",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Forever"]
	},
	{
		"q": "She says 'Mom, he's looking at ___!'",
		"a": "Me",
		"v": 200,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She uses your ___ without asking (and leaves it dirty)",
		"a": "Brush",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Hairbrush"]
	},
	{
		"q": "She plays with her slime and gets it on the ___",
		"a": "Carpet",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Couch"]
	},
	{
		"q": "She hogs the ___ (to watch her shows)",
		"a": "TV",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Remote"]
	},
	{
		"q": "She gets mad when you touch her ___",
		"a": "Stuff",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Things"]
	},
	{
		"q": "She makes you play ___ and she's the boss",
		"a": "House",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["School"]
	},
	{
		"q": "She paints her ___ and the whole house smells",
		"a": "Nails",
		"v": 200,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She dresses the ___ up in costumes",
		"a": "Dog",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Cat", "Pet"]
	},
	{
		"q": "She cries and you get in ___",
		"a": "Trouble",
		"v": 200,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She leaves her ___ on the floor for you to step on",
		"a": "Hair clips",
		"v": 200,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Bobby pins", "Shoes"]
	},
	{
		"q": "She asks your opinion on 20 ___ then picks the first one",
		"a": "Outfits",
		"v": 400,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She posts you on her ___ without asking",
		"a": "Story",
		"v": 400,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Instagram", "TikTok"]
	},
	{
		"q": "She narrates her 'day in my ___' videos all around the house",
		"a": "Life",
		"v": 400,
		"cat": "sisters",
		"pack": "now"
	},
	{
		"q": "She tells you what to do because she's the ___",
		"a": "Oldest",
		"v": 400,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Older one"]
	},
	{
		"q": "She says 'You're so ___' when you're being normal",
		"a": "Annoying",
		"v": 600,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Weird", "Cringe"]
	},
	{
		"q": "She uses all of your phone's ___ for her videos",
		"a": "Storage",
		"v": 600,
		"cat": "sisters",
		"pack": "now",
		"alt": ["Data"]
	},
	{
		"q": "Blue heeler puppy who plays games with her sister Bingo",
		"a": "Bluey",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Bluey's little sister",
		"a": "Bingo",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Paw Patrol's police pup",
		"a": "Chase",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Paw Patrol's boy leader",
		"a": "Ryder",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Paris superhero girl with a ladybug suit",
		"a": "Ladybug",
		"v": 200,
		"cat": "toons",
		"pack": "now",
		"alt": ["Marinette", "Miraculous Ladybug"]
	},
	{
		"q": "Ladybug's black-cat partner",
		"a": "Cat Noir",
		"v": 200,
		"cat": "toons",
		"pack": "now",
		"alt": ["Chat Noir", "Adrien"]
	},
	{
		"q": "SpongeBob's pet snail",
		"a": "Gary",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Tiny green villain who wants the Krabby Patty formula",
		"a": "Plankton",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Phineas's stepbrother who barely talks",
		"a": "Ferb",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Phineas's big sister who always tries to bust them",
		"a": "Candace",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Peppa Pig's little brother",
		"a": "George",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Spider-Man from Brooklyn in 'Into the Spider-Verse'",
		"a": "Miles Morales",
		"v": 200,
		"cat": "toons",
		"pack": "now",
		"alt": ["Miles"]
	},
	{
		"q": "Girl with no magic gift in 'Encanto'",
		"a": "Mirabel",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "'We don't talk about him!' — Encanto",
		"a": "Bruno",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Bunny police officer in 'Zootopia'",
		"a": "Judy Hopps",
		"v": 200,
		"cat": "toons",
		"pack": "now",
		"alt": ["Judy"]
	},
	{
		"q": "Sly fox from 'Zootopia'",
		"a": "Nick Wilde",
		"v": 200,
		"cat": "toons",
		"pack": "now",
		"alt": ["Nick"]
	},
	{
		"q": "Boy who visits the Land of the Dead in 'Coco'",
		"a": "Miguel",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Yellow emotion who leads in 'Inside Out'",
		"a": "Joy",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Gru's youngest girl who loves unicorns",
		"a": "Agnes",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Small yellow helpers with goggles who love bananas",
		"a": "Minions",
		"v": 200,
		"cat": "toons",
		"pack": "now",
		"alt": ["Minion"]
	},
	{
		"q": "Pink happy Troll queen",
		"a": "Poppy",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Toothless's rider in 'How to Train Your Dragon'",
		"a": "Hiccup",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Black dragon with one tail fin",
		"a": "Toothless",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Princess Peach's turtle-dragon kidnapper",
		"a": "Bowser",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Teen girl who turns into a giant red panda",
		"a": "Mei",
		"v": 200,
		"cat": "toons",
		"pack": "now",
		"alt": ["Meilin", "Turning Red"]
	},
	{
		"q": "Ice queen from 'Frozen' who sings 'Let It Go'",
		"a": "Elsa",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Elsa's little sister",
		"a": "Anna",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Paw Patrol's firefighter Dalmatian",
		"a": "Marshall",
		"v": 200,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Orange emotion who takes over in 'Inside Out 2'",
		"a": "Anxiety",
		"v": 400,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Sea monster boy who lives in Italy in a 2021 Pixar film",
		"a": "Luca",
		"v": 400,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Fire girl in Pixar's 'Elemental'",
		"a": "Ember",
		"v": 400,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Koala who runs the theater in 'Sing'",
		"a": "Buster Moon",
		"v": 400,
		"cat": "toons",
		"pack": "now",
		"alt": ["Buster"]
	},
	{
		"q": "Grumpy gray Troll who loves Poppy",
		"a": "Branch",
		"v": 400,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Gravity Falls' big lovable handyman",
		"a": "Soos",
		"v": 400,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Tiger warrior of the Furious Five",
		"a": "Tigress",
		"v": 400,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Big City Greens' wild country boy",
		"a": "Cricket",
		"v": 400,
		"cat": "toons",
		"pack": "now",
		"alt": ["Cricket Green"]
	},
	{
		"q": "Skeleton musician who helps Miguel in 'Coco'",
		"a": "Héctor",
		"v": 400,
		"cat": "toons",
		"pack": "now",
		"alt": ["Hector"]
	},
	{
		"q": "The Loud House: how many Loud sisters does Lincoln have?",
		"a": "10",
		"v": 400,
		"cat": "toons",
		"pack": "now",
		"alt": ["Ten"]
	},
	{
		"q": "Boss Baby's big brother",
		"a": "Tim",
		"v": 400,
		"cat": "toons",
		"pack": "now",
		"alt": ["Tim Templeton"]
	},
	{
		"q": "Wolf who is 'Death' chasing Puss in Boots in 'The Last Wish'",
		"a": "Death",
		"v": 400,
		"cat": "toons",
		"pack": "now",
		"alt": ["The Wolf"]
	},
	{
		"q": "Gru's nerdy rival in an orange tracksuit who stole a pyramid",
		"a": "Vector",
		"v": 400,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Triangle demon with one eye in 'Gravity Falls'",
		"a": "Bill Cipher",
		"v": 600,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Luz's demon roommate who calls himself the King of Demons",
		"a": "King",
		"v": 600,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Blue-haired girl explorer with a wood man and a fox in a Netflix show",
		"a": "Hilda",
		"v": 600,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Lincoln Loud's oldest sister",
		"a": "Lori",
		"v": 600,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Lincoln Loud's best friend",
		"a": "Clyde",
		"v": 600,
		"cat": "toons",
		"pack": "now",
		"alt": ["Clyde McBride"]
	},
	{
		"q": "Ronnie Anne's family show spin-off from The Loud House",
		"a": "The Casagrandes",
		"v": 600,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Phineas and Ferb's evil company name: Doofenshmirtz Evil ___",
		"a": "Incorporated",
		"v": 600,
		"cat": "toons",
		"pack": "now",
		"alt": ["Inc."]
	},
	{
		"q": "Name of the town in 'Gravity Falls' (in Oregon)",
		"a": "Gravity Falls",
		"v": 600,
		"cat": "toons",
		"pack": "now"
	},
	{
		"q": "Blue cat who goes to Elmore Junior High with his goldfish brother",
		"a": "Gumball Watterson",
		"v": 200,
		"cat": "cn",
		"pack": "now",
		"alt": ["Gumball"]
	},
	{
		"q": "Gumball's goldfish brother who grew legs",
		"a": "Darwin",
		"v": 200,
		"cat": "cn",
		"pack": "now",
		"alt": ["Darwin Watterson"]
	},
	{
		"q": "The three bear brothers: Grizzly, Panda and ___",
		"a": "Ice Bear",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Show about a blue jay and a raccoon who work at a park",
		"a": "Regular Show",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "The blue jay from 'Regular Show'",
		"a": "Mordecai",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "The raccoon from 'Regular Show'",
		"a": "Rigby",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Show about Finn and his magical dog in the Land of Ooo",
		"a": "Adventure Time",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Silly superhero show with Robin, Raven, Beast Boy, Cyborg and Starfire",
		"a": "Teen Titans Go!",
		"v": 200,
		"cat": "cn",
		"pack": "now",
		"alt": ["Teen Titans Go"]
	},
	{
		"q": "Kid who explores the creek with his friends Kelsey and JP",
		"a": "Craig of the Creek",
		"v": 200,
		"cat": "cn",
		"pack": "now",
		"alt": ["Craig"]
	},
	{
		"q": "Three superpowered sisters: Blossom, Bubbles and Buttercup",
		"a": "The Powerpuff Girls",
		"v": 200,
		"cat": "cn",
		"pack": "now",
		"alt": ["Powerpuff Girls"]
	},
	{
		"q": "Green Teen Titan who turns into animals",
		"a": "Beast Boy",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "The smallest of the We Bare Bears, who loves his phone",
		"a": "Panda",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Gumball's super-smart little sister",
		"a": "Anais",
		"v": 200,
		"cat": "cn",
		"pack": "now",
		"alt": ["Anais Watterson"]
	},
	{
		"q": "Gumball's lazy pink rabbit dad",
		"a": "Richard Watterson",
		"v": 200,
		"cat": "cn",
		"pack": "now",
		"alt": ["Richard"]
	},
	{
		"q": "Adventure Time's pink ruler of the Candy Kingdom",
		"a": "Princess Bubblegum",
		"v": 200,
		"cat": "cn",
		"pack": "now",
		"alt": ["PB"]
	},
	{
		"q": "Vampire queen who plays an axe bass in Adventure Time",
		"a": "Marceline",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Half-robot Teen Titan",
		"a": "Cyborg",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Regular Show's grumpy gumball-machine boss",
		"a": "Benson",
		"v": 400,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Regular Show's gentle old man with a lollipop-shaped head",
		"a": "Pops",
		"v": 400,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Gumball's hard-working blue cat mom",
		"a": "Nicole Watterson",
		"v": 400,
		"cat": "cn",
		"pack": "now",
		"alt": ["Nicole"]
	},
	{
		"q": "Ben 10's grandpa",
		"a": "Grandpa Max",
		"v": 400,
		"cat": "cn",
		"pack": "now",
		"alt": ["Max Tennyson"]
	},
	{
		"q": "Ben 10's cousin with magic powers",
		"a": "Gwen",
		"v": 400,
		"cat": "cn",
		"pack": "now",
		"alt": ["Gwen Tennyson"]
	},
	{
		"q": "2014 miniseries about brothers Wirt and Greg lost in a spooky forest",
		"a": "Over the Garden Wall",
		"v": 400,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "CN show about two food best friends in a big city: Apple & ___",
		"a": "Onion",
		"v": 400,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Purple kid apprentice chef to Mung Daal",
		"a": "Chowder",
		"v": 400,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Steven Universe's dad, a rock musician who lives in a van",
		"a": "Greg Universe",
		"v": 400,
		"cat": "cn",
		"pack": "now",
		"alt": ["Greg"]
	},
	{
		"q": "The Teen Titans live in a tower shaped like this letter",
		"a": "T",
		"v": 400,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Gumball's crush, a peanut with antlers",
		"a": "Penny Fitzgerald",
		"v": 400,
		"cat": "cn",
		"pack": "now",
		"alt": ["Penny"]
	},
	{
		"q": "Name of Ben 10's alien-changing watch",
		"a": "Omnitrix",
		"v": 400,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Year Adventure Time premiered",
		"a": "2010",
		"v": 600,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Town where 'The Amazing World of Gumball' takes place",
		"a": "Elmore",
		"v": 600,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Adventure Time's skeletal villain who wants to end all life",
		"a": "The Lich",
		"v": 600,
		"cat": "cn",
		"pack": "now",
		"alt": ["Lich"]
	},
	{
		"q": "Regular Show's park worker: a ghost with a hand on his head",
		"a": "Hi Five Ghost",
		"v": 600,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Steven Universe's mom",
		"a": "Rose Quartz",
		"v": 600,
		"cat": "cn",
		"pack": "now",
		"alt": ["Pink Diamond"]
	},
	{
		"q": "City the Powerpuff Girls protect",
		"a": "Townsville",
		"v": 600,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Ice Bear always talks about himself in the ___ person",
		"a": "Third",
		"v": 600,
		"cat": "cn",
		"pack": "now",
		"alt": ["Third person"]
	},
	{
		"q": "Victor and Valentino is set in the town of Monte ___",
		"a": "Macabre",
		"v": 600,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Regular Show's big green guy with a 'My mom!' joke",
		"a": "Muscle Man",
		"v": 600,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Steven Universe's hometown",
		"a": "Beach City",
		"v": 600,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "We Bare Bears: the biggest, brown bear",
		"a": "Grizzly",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Teen Titans Go!'s leader, a boy wonder",
		"a": "Robin",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Teen Titans Go!'s alien princess who loves everyone",
		"a": "Starfire",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Teen Titans Go!'s dark, spooky girl",
		"a": "Raven",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "The pink Powerpuff Girl",
		"a": "Blossom",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "The blue Powerpuff Girl",
		"a": "Bubbles",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "The green Powerpuff Girl",
		"a": "Buttercup",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Powerpuff Girls' monkey villain",
		"a": "Mojo Jojo",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Adventure Time's lumpy purple princess: 'Oh my glob!'",
		"a": "Lumpy Space Princess",
		"v": 200,
		"cat": "cn",
		"pack": "now",
		"alt": ["LSP"]
	},
	{
		"q": "Adventure Time's game console character",
		"a": "BMO",
		"v": 200,
		"cat": "cn",
		"pack": "now",
		"alt": ["Beemo"]
	},
	{
		"q": "Ben 10 alien made of fire",
		"a": "Heatblast",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Ben 10 super-fast alien",
		"a": "XLR8",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Ben 10 giant alien who grows huge",
		"a": "Way Big",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Gumball's tall, clumsy T-rex classmate",
		"a": "Tina",
		"v": 200,
		"cat": "cn",
		"pack": "now",
		"alt": ["Tina Rex"]
	},
	{
		"q": "CN show about a sheriff cat and his partner Badgerclops",
		"a": "Mao Mao: Heroes of Pure Heart",
		"v": 200,
		"cat": "cn",
		"pack": "now",
		"alt": ["Mao Mao"]
	},
	{
		"q": "CN show where Oscar and Hedgehog go to a magical camp: Summer Camp ___",
		"a": "Island",
		"v": 200,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Name of Gumball's best friend who is a goldfish",
		"a": "Darwin",
		"v": 400,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "LEGO ninja show that started on Cartoon Network in 2011",
		"a": "Ninjago",
		"v": 400,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Name the Adventure Time unicorn who speaks Korean",
		"a": "Lady Rainicorn",
		"v": 400,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Show where Mordecai and Rigby slack off",
		"a": "Regular Show",
		"v": 400,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Cartoon Network's adult late-night block",
		"a": "Adult Swim",
		"v": 600,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Year Cartoon Network launched",
		"a": "1992",
		"v": 600,
		"cat": "cn",
		"pack": "now"
	},
	{
		"q": "Marvel villain",
		"a": "Venom",
		"v": 400,
		"cat": "mcu",
		"pack": "now"
	},
	{
		"q": "Marvel character",
		"a": "Black Widow",
		"v": 200,
		"cat": "mcu",
		"pack": "now",
		"alt": ["Natasha Romanoff"]
	},
	{
		"q": "Keyboard phone so addictive it was nicknamed 'Crack' this",
		"a": "BlackBerry",
		"v": 200,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["CrackBerry"]
	},
	{
		"q": "Super-thin flip phone from Motorola, 2004 to 2008 status symbol",
		"a": "Motorola Razr",
		"v": 200,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["Razr"]
	},
	{
		"q": "Apple's original 2007 phone",
		"a": "iPhone",
		"v": 200,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["Original iPhone"]
	},
	{
		"q": "Apple's tiny, colorful music player that came in a 'nano' size",
		"a": "iPod Nano",
		"v": 200,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["iPod"]
	},
	{
		"q": "Nintendo's 2006 console with a motion-control remote",
		"a": "Wii",
		"v": 200,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["Nintendo Wii"]
	},
	{
		"q": "Nintendo's two-screen handheld",
		"a": "Nintendo DS",
		"v": 200,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["DS"]
	},
	{
		"q": "Apple's first tablet, 2010",
		"a": "iPad",
		"v": 200,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["Original iPad"]
	},
	{
		"q": "Clip-on iPod with no screen",
		"a": "iPod Shuffle",
		"v": 400,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["Shuffle"]
	},
	{
		"q": "Pocket video camera with a flip-out USB arm",
		"a": "Flip Video",
		"v": 400,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["Flip camera", "Flip"]
	},
	{
		"q": "Xbox 360 camera you played with your whole body, 2010",
		"a": "Kinect",
		"v": 400,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["Xbox Kinect"]
	},
	{
		"q": "Amazon's e-reader, launched 2007",
		"a": "Kindle",
		"v": 400,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["Amazon Kindle"]
	},
	{
		"q": "T-Mobile phone whose screen swiveled to reveal a keyboard",
		"a": "Sidekick",
		"v": 400,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["T-Mobile Sidekick", "Hiptop"]
	},
	{
		"q": "Tiny cheap laptops that were everywhere in 2008 to 2010",
		"a": "Netbook",
		"v": 400,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["Netbooks"]
	},
	{
		"q": "Laptop Steve Jobs pulled out of a manila envelope in 2008",
		"a": "MacBook Air",
		"v": 400,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["MacBook"]
	},
	{
		"q": "Microsoft's iPod rival, 2006",
		"a": "Zune",
		"v": 400,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["Microsoft Zune"]
	},
	{
		"q": "Sony's handheld console with a wide screen, 2004 to 2014",
		"a": "PSP",
		"v": 400,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["PlayStation Portable"]
	},
	{
		"q": "Dr. Dre's headphone brand with a lowercase 'b'",
		"a": "Beats",
		"v": 400,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["Beats by Dre"]
	},
	{
		"q": "Clip-on step-counter brand that became a wristband",
		"a": "Fitbit",
		"v": 400,
		"cat": "throwtech",
		"pack": "nostalgia"
	},
	{
		"q": "Small, tough action camera you strap to a helmet",
		"a": "GoPro",
		"v": 400,
		"cat": "throwtech",
		"pack": "nostalgia"
	},
	{
		"q": "Google's smart glasses with a tiny screen, 2013",
		"a": "Google Glass",
		"v": 600,
		"cat": "throwtech",
		"pack": "nostalgia"
	},
	{
		"q": "Google's $35 TV dongle, 2013",
		"a": "Chromecast",
		"v": 600,
		"cat": "throwtech",
		"pack": "nostalgia"
	},
	{
		"q": "Smart thermostat started by an ex-Apple engineer, 2011",
		"a": "Nest",
		"v": 600,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["Nest Thermostat"]
	},
	{
		"q": "The 2010 iPhone with a glass back and 'antennagate'",
		"a": "iPhone 4",
		"v": 600,
		"cat": "throwtech",
		"pack": "nostalgia"
	},
	{
		"q": "Microsoft's tablet line launched in 2012",
		"a": "Surface",
		"v": 600,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["Microsoft Surface"]
	},
	{
		"q": "What does 'MP3' player play?",
		"a": "Music files",
		"v": 600,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["Music", "Songs"]
	},
	{
		"q": "The jack where you plugged in wired headphones (iPhone 7 removed it)",
		"a": "Headphone jack",
		"v": 600,
		"cat": "throwtech",
		"pack": "nostalgia",
		"alt": ["Aux", "3.5 mm jack"]
	},
	{
		"q": "Website where you rented movies by mail in red envelopes",
		"a": "Netflix",
		"v": 200,
		"cat": "throwtech",
		"pack": "nostalgia"
	},
	{
		"q": "Red kiosk outside stores that rented DVDs for $1",
		"a": "Redbox",
		"v": 200,
		"cat": "throwtech",
		"pack": "nostalgia"
	},
	{
		"q": "Apple's wireless earbuds, 2016",
		"a": "AirPods",
		"v": 200,
		"cat": "throwtech",
		"pack": "now"
	},
	{
		"q": "Nintendo's console you can play on the TV or take with you, 2017",
		"a": "Nintendo Switch",
		"v": 200,
		"cat": "throwtech",
		"pack": "now",
		"alt": ["Switch"]
	},
	{
		"q": "Amazon's smart speaker you call 'Alexa'",
		"a": "Amazon Echo",
		"v": 200,
		"cat": "throwtech",
		"pack": "now",
		"alt": ["Echo", "Alexa"]
	},
	{
		"q": "Self-balancing board everyone got for Christmas 2015 (and some caught fire)",
		"a": "Hoverboard",
		"v": 200,
		"cat": "throwtech",
		"pack": "now"
	},
	{
		"q": "Apple's smartwatch",
		"a": "Apple Watch",
		"v": 200,
		"cat": "throwtech",
		"pack": "now"
	},
	{
		"q": "Samsung phone recalled in 2016 because batteries caught fire",
		"a": "Galaxy Note 7",
		"v": 400,
		"cat": "throwtech",
		"pack": "now",
		"alt": ["Note 7"]
	},
	{
		"q": "Snapchat's camera sunglasses, 2016",
		"a": "Spectacles",
		"v": 400,
		"cat": "throwtech",
		"pack": "now",
		"alt": ["Snap Spectacles"]
	},
	{
		"q": "Facebook-owned VR headset brand, first sold in 2016",
		"a": "Oculus",
		"v": 400,
		"cat": "throwtech",
		"pack": "now",
		"alt": ["Oculus Rift", "Meta Quest"]
	},
	{
		"q": "Sony console released in 2020",
		"a": "PlayStation 5",
		"v": 200,
		"cat": "throwtech",
		"pack": "now",
		"alt": ["PS5"]
	},
	{
		"q": "Small Bluetooth tag you stick on keys so your iPhone can find them",
		"a": "AirTag",
		"v": 200,
		"cat": "throwtech",
		"pack": "now"
	},
	{
		"q": "Apple's $3,499 'spatial computer' headset, 2024",
		"a": "Vision Pro",
		"v": 400,
		"cat": "throwtech",
		"pack": "now",
		"alt": ["Apple Vision Pro"]
	},
	{
		"q": "Valve's handheld PC for Steam games, 2022",
		"a": "Steam Deck",
		"v": 400,
		"cat": "throwtech",
		"pack": "now"
	},
	{
		"q": "Phone that folds in half like a book, from Samsung",
		"a": "Galaxy Z Fold",
		"v": 400,
		"cat": "throwtech",
		"pack": "now",
		"alt": ["Galaxy Fold", "Fold"]
	},
	{
		"q": "Chatbot from OpenAI that went viral in late 2022",
		"a": "ChatGPT",
		"v": 400,
		"cat": "throwtech",
		"pack": "now"
	},
	{
		"q": "Ring light's best friend: the stand you clip a phone into for TikToks",
		"a": "Tripod",
		"v": 400,
		"cat": "throwtech",
		"pack": "now",
		"alt": ["Selfie stick"]
	},
	{
		"q": "Chargers changed from Lightning to this on the iPhone 15",
		"a": "USB-C",
		"v": 400,
		"cat": "throwtech",
		"pack": "now"
	},
	{
		"q": "Meta's smart sunglasses made with Ray-Ban",
		"a": "Ray-Ban Meta",
		"v": 600,
		"cat": "throwtech",
		"pack": "now",
		"alt": ["Meta glasses", "Ray-Ban Stories"]
	},
	{
		"q": "Year the iPhone X brought Face ID",
		"a": "2017",
		"v": 600,
		"cat": "throwtech",
		"pack": "now"
	},
	{
		"q": "Electric scooter app brands like Bird and Lime are called ___-share",
		"a": "Scooter",
		"v": 600,
		"cat": "throwtech",
		"pack": "now",
		"alt": ["Micromobility"]
	},
	{
		"q": "Apple's 2023 feature that lets two iPhones share contacts by touching",
		"a": "NameDrop",
		"v": 600,
		"cat": "throwtech",
		"pack": "now"
	},
	{
		"q": "Name of Nintendo's console after the Switch, 2025",
		"a": "Switch 2",
		"v": 600,
		"cat": "throwtech",
		"pack": "now",
		"alt": ["Nintendo Switch 2"]
	},
	{
		"q": "What does 'Wi-Fi' let you do without a cable?",
		"a": "Get on the internet",
		"v": 200,
		"cat": "throwtech",
		"pack": "now",
		"alt": ["Connect to the internet"]
	},
	{
		"q": "Before streaming, you 'burned' songs onto one of these",
		"a": "CD",
		"v": 400,
		"cat": "throwtech",
		"pack": "now",
		"alt": ["Burned CD", "Mix CD"]
	},
	{
		"q": "Song and dance where you jump while doing a horse-riding move, 2012",
		"a": "Gangnam Style",
		"v": 200,
		"cat": "viral",
		"pack": "nostalgia",
		"alt": ["Gangnam"]
	},
	{
		"q": "2014 challenge: dump a bucket of ice on your head for ALS",
		"a": "Ice Bucket Challenge",
		"v": 200,
		"cat": "viral",
		"pack": "nostalgia",
		"alt": ["ALS Ice Bucket Challenge"]
	},
	{
		"q": "2009 video of a little boy: 'David after ___'",
		"a": "Dentist",
		"v": 200,
		"cat": "viral",
		"pack": "nostalgia",
		"alt": ["David After Dentist"]
	},
	{
		"q": "Song from a 2013 viral: 'What Does the Fox ___?'",
		"a": "Say",
		"v": 200,
		"cat": "viral",
		"pack": "nostalgia",
		"alt": ["What Does the Fox Say"]
	},
	{
		"q": "Laying flat face-down in a weird spot for a photo, 2011",
		"a": "Planking",
		"v": 200,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "Kneeling with your fist to your forehead like Tim Tebow",
		"a": "Tebowing",
		"v": 200,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "2015 photo argument: was it blue and black or white and ___?",
		"a": "Gold",
		"v": 400,
		"cat": "viral",
		"pack": "nostalgia",
		"alt": ["The Dress"]
	},
	{
		"q": "2013 dance where everyone goes crazy after the bass drops",
		"a": "Harlem Shake",
		"v": 400,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "'Charlie bit my ___!'",
		"a": "Finger",
		"v": 400,
		"cat": "viral",
		"pack": "nostalgia",
		"alt": ["Charlie Bit My Finger"]
	},
	{
		"q": "Grumpy-faced internet cat",
		"a": "Grumpy Cat",
		"v": 400,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "Animated cat with a Pop-Tart body flying through space",
		"a": "Nyan Cat",
		"v": 400,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "Prank where you trick someone into watching Rick Astley",
		"a": "Rickroll",
		"v": 400,
		"cat": "viral",
		"pack": "nostalgia",
		"alt": ["Rickrolling"]
	},
	{
		"q": "Two-second 'Hide yo kids, hide yo wife' interview remix star",
		"a": "Antoine Dodson",
		"v": 400,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "Doge meme dog breed",
		"a": "Shiba Inu",
		"v": 400,
		"cat": "viral",
		"pack": "nostalgia",
		"alt": ["Shiba"]
	},
	{
		"q": "'Leave Britney ___!'",
		"a": "Alone",
		"v": 400,
		"cat": "viral",
		"pack": "nostalgia",
		"alt": ["Leave Britney Alone"]
	},
	{
		"q": "2015 Silentó hit: 'Now watch me whip, now watch me ___'",
		"a": "Nae Nae",
		"v": 600,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "Short looping video app Twitter shut down in 2017",
		"a": "Vine",
		"v": 600,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "2010 'Double Rainbow' guy asked: 'What does it ___?'",
		"a": "Mean",
		"v": 600,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "Year of the Mannequin Challenge",
		"a": "2016",
		"v": 600,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "Gotye 2011 hit that got parodied everywhere: 'Somebody That I Used to ___'",
		"a": "Know",
		"v": 600,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "2016 trend where everyone froze in place for a video",
		"a": "Mannequin Challenge",
		"v": 200,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "Dance from Fortnite that Backpack Kid made famous",
		"a": "Floss",
		"v": 200,
		"cat": "viral",
		"pack": "now",
		"alt": ["The Floss"]
	},
	{
		"q": "2018 challenge of jumping out of a moving car to dance to Drake",
		"a": "In My Feelings",
		"v": 200,
		"cat": "viral",
		"pack": "now",
		"alt": ["Kiki Challenge", "Keke"]
	},
	{
		"q": "Rapper Lil Nas X's 2019 country-rap mega hit",
		"a": "Old Town Road",
		"v": 200,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "TikTok dance famous from Charli D'Amelio",
		"a": "Renegade",
		"v": 200,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "2018 meme: Yanny or ___?",
		"a": "Laurel",
		"v": 200,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "Netflix show about a big-cat owner that everyone watched in March 2020",
		"a": "Tiger King",
		"v": 400,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "Dance where you 'hit the ___' — swinging arms like a football celebration",
		"a": "Griddy",
		"v": 400,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "'It's corn!' kid's name",
		"a": "Tariq",
		"v": 400,
		"cat": "viral",
		"pack": "now",
		"alt": ["Corn Kid"]
	},
	{
		"q": "2018 challenge where teens ate laundry detergent pods (don't!)",
		"a": "Tide Pod Challenge",
		"v": 400,
		"cat": "viral",
		"pack": "now",
		"alt": ["Tide Pods"]
	},
	{
		"q": "2023 'Grimace Shake' came from which restaurant?",
		"a": "McDonald's",
		"v": 400,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "What 'Skibidi Toilet' is: a YouTube series about singing heads in…",
		"a": "Toilets",
		"v": 400,
		"cat": "viral",
		"pack": "now",
		"alt": ["A toilet"]
	},
	{
		"q": "2021 Netflix show where losers get eliminated in kids' games",
		"a": "Squid Game",
		"v": 400,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "2020 viral sourdough and banana bread baking happened during…",
		"a": "Lockdown",
		"v": 400,
		"cat": "viral",
		"pack": "now",
		"alt": ["COVID", "Quarantine"]
	},
	{
		"q": "Company behind the 'Baby Shark' video",
		"a": "Pinkfong",
		"v": 400,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "'Very demure, very ___'",
		"a": "Mindful",
		"v": 600,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "Moo Deng is a famous baby what?",
		"a": "Pygmy hippo",
		"v": 600,
		"cat": "viral",
		"pack": "now",
		"alt": ["Hippo"]
	},
	{
		"q": "Chewing a hot chip from a coffin box: One Chip ___",
		"a": "Challenge",
		"v": 600,
		"cat": "viral",
		"pack": "now",
		"alt": ["One Chip Challenge"]
	},
	{
		"q": "2024 Olympic breakdancer who went viral for her kangaroo moves",
		"a": "Raygun",
		"v": 600,
		"cat": "viral",
		"pack": "now",
		"alt": ["Rachael Gunn"]
	},
	{
		"q": "'Bing chilling' is a meme of John Cena eating what?",
		"a": "Ice cream",
		"v": 600,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "'Roman Empire' trend: how often do men think about…",
		"a": "The Roman Empire",
		"v": 600,
		"cat": "viral",
		"pack": "now",
		"alt": ["Ancient Rome"]
	},
	{
		"q": "A funny picture with words on it shared online",
		"a": "Meme",
		"v": 200,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "Sending everyone a video that tricks them into a song is a ___roll",
		"a": "Rick",
		"v": 400,
		"cat": "viral",
		"pack": "now",
		"alt": ["Rickroll"]
	},
	{
		"q": "Korean rapper behind the 2012 horse-dance song 'Gangnam Style'",
		"a": "PSY",
		"v": 200,
		"cat": "viral",
		"pack": "nostalgia",
		"alt": ["Psy"]
	},
	{
		"q": "Song by Rebecca Black about the best day of the week (2011)",
		"a": "Friday",
		"v": 200,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "2011 'Nyan Cat' is a cat made of what pastry?",
		"a": "Pop-Tart",
		"v": 200,
		"cat": "viral",
		"pack": "nostalgia",
		"alt": ["Poptart"]
	},
	{
		"q": "'Keyboard ___' — a cat in a blue shirt playing piano",
		"a": "Cat",
		"v": 200,
		"cat": "viral",
		"pack": "nostalgia",
		"alt": ["Keyboard Cat"]
	},
	{
		"q": "'Chocolate Rain' singer with the deep voice, 2007",
		"a": "Tay Zonday",
		"v": 400,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "'Sneezing baby ___' — a famous 2006 YouTube animal video",
		"a": "Panda",
		"v": 400,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "Kid who said 'Charlie bit me' — what's his brother's name?",
		"a": "Harry",
		"v": 400,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "2007 'Leave Britney Alone' guy's name",
		"a": "Chris Crocker",
		"v": 400,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "The 2016 Running Man Challenge danced to which 1996 song by Ghost Town DJ's?",
		"a": "My Boo",
		"v": 400,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "What did people 'Dougie' to in 2010? Cali Swag District's song 'Teach Me How to ___'",
		"a": "Dougie",
		"v": 600,
		"cat": "viral",
		"pack": "nostalgia"
	},
	{
		"q": "What was 'Kony 2012'?",
		"a": "A viral documentary about a warlord",
		"v": 600,
		"cat": "viral",
		"pack": "nostalgia",
		"alt": ["Documentary"]
	},
	{
		"q": "2016 trick of flipping a water bottle so it lands upright",
		"a": "Bottle flip",
		"v": 200,
		"cat": "viral",
		"pack": "now",
		"alt": ["Water bottle flip"]
	},
	{
		"q": "2016 trend: dabbing. What do you do with your arm?",
		"a": "Drop your head into your elbow",
		"v": 200,
		"cat": "viral",
		"pack": "now",
		"alt": ["Head into elbow"]
	},
	{
		"q": "'Baby Shark' became YouTube's most-viewed video. What comes after 'Baby Shark, doo doo…'?",
		"a": "Doo doo doo",
		"v": 200,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "2020 TikTok song where everyone did 'Savage' dance — which rapper?",
		"a": "Megan Thee Stallion",
		"v": 200,
		"cat": "viral",
		"pack": "now",
		"alt": ["Megan"]
	},
	{
		"q": "Popular 2020 sea shanty on TikTok: 'Wellerman' — singer Nathan ___",
		"a": "Evans",
		"v": 200,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "2019 'Area 51' plan: 'They can't stop all of ___'",
		"a": "Us",
		"v": 400,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "2018 Fortnite dance done by a kid on 'SNL' with Katy Perry",
		"a": "Floss",
		"v": 400,
		"cat": "viral",
		"pack": "now",
		"alt": ["Backpack Kid"]
	},
	{
		"q": "2017 'Cash me outside, how bout ___'",
		"a": "Dah",
		"v": 400,
		"cat": "viral",
		"pack": "now",
		"alt": ["That"]
	},
	{
		"q": "2017 'Salt Bae' is famous for sprinkling salt on…",
		"a": "Steak",
		"v": 400,
		"cat": "viral",
		"pack": "now",
		"alt": ["Meat"]
	},
	{
		"q": "2021 'Bernie mittens' meme: Bernie Sanders sat at…",
		"a": "The inauguration",
		"v": 400,
		"cat": "viral",
		"pack": "now",
		"alt": ["Inauguration"]
	},
	{
		"q": "'Chill guy' meme (2024) is a dog in a…",
		"a": "Sweater",
		"v": 600,
		"cat": "viral",
		"pack": "now",
		"alt": ["Gray sweater and jeans"]
	},
	{
		"q": "The 2024 'Apple' dance trend came from which Charli XCX album?",
		"a": "Brat",
		"v": 600,
		"cat": "viral",
		"pack": "now"
	},
	{
		"q": "2022 'Gentle Minions' trend: teens dressed in suits to see which movie?",
		"a": "Minions: The Rise of Gru",
		"v": 600,
		"cat": "viral",
		"pack": "now",
		"alt": ["Minions"]
	},
	{
		"q": "2023 'Girl dinner' means eating…",
		"a": "A snack plate",
		"v": 600,
		"cat": "viral",
		"pack": "now",
		"alt": ["Random snacks"]
	},
	{
		"q": "'Baby, baby, baby, oh!' — 2010 Canadian teen star",
		"a": "Justin Bieber",
		"v": 200,
		"cat": "music",
		"pack": "nostalgia",
		"alt": ["Bieber"]
	},
	{
		"q": "Pop star in a meat dress at the 2010 VMAs",
		"a": "Lady Gaga",
		"v": 200,
		"cat": "music",
		"pack": "nostalgia",
		"alt": ["Gaga"]
	},
	{
		"q": "'Umbrella' (ella, ella) singer from Barbados",
		"a": "Rihanna",
		"v": 200,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "'Single Ladies' singer",
		"a": "Beyoncé",
		"v": 200,
		"cat": "music",
		"pack": "nostalgia",
		"alt": ["Beyonce"]
	},
	{
		"q": "Boy band with Harry, Niall, Liam, Louis and Zayn",
		"a": "One Direction",
		"v": 200,
		"cat": "music",
		"pack": "nostalgia",
		"alt": ["1D"]
	},
	{
		"q": "Pop star who sang 'Firework' and 'Roar'",
		"a": "Katy Perry",
		"v": 200,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "Duo whose 'Party Rock Anthem' had shufflin'",
		"a": "LMFAO",
		"v": 200,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "Rapper who sang 'Thrift Shop' with Ryan Lewis",
		"a": "Macklemore",
		"v": 200,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "Singer of 'Call Me Maybe' (2012)",
		"a": "Carly Rae Jepsen",
		"v": 400,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "'Rolling in the Deep' singer",
		"a": "Adele",
		"v": 400,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "Rapper who made 'Super Bass'",
		"a": "Nicki Minaj",
		"v": 400,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "'Uptown Funk' — Mark Ronson featuring…",
		"a": "Bruno Mars",
		"v": 400,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "Singer who brought 'SexyBack' and had his own boy band past",
		"a": "Justin Timberlake",
		"v": 400,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "Rapper of 'Stronger', 'Gold Digger' and 'Heartless'",
		"a": "Kanye West",
		"v": 400,
		"cat": "music",
		"pack": "nostalgia",
		"alt": ["Ye", "Kanye"]
	},
	{
		"q": "'Hey, Soul Sister' band",
		"a": "Train",
		"v": 400,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "Group of 'I Gotta Feeling' (2009)",
		"a": "Black Eyed Peas",
		"v": 400,
		"cat": "music",
		"pack": "nostalgia",
		"alt": ["The Black Eyed Peas"]
	},
	{
		"q": "'Happy' (2013) singer in a big hat",
		"a": "Pharrell",
		"v": 400,
		"cat": "music",
		"pack": "nostalgia",
		"alt": ["Pharrell Williams"]
	},
	{
		"q": "Taylor Swift's 2014 album named after the year she was born",
		"a": "1989",
		"v": 400,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "Singer of 'Tik Tok' (2009) who once spelled her name with a dollar sign",
		"a": "Kesha",
		"v": 600,
		"cat": "music",
		"pack": "nostalgia",
		"alt": ["Ke$ha"]
	},
	{
		"q": "Band of 'Mr. Brightside' and 'Somebody Told Me'",
		"a": "The Killers",
		"v": 600,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "Rapper whose 2008 album 'Tha Carter III' had 'Lollipop'",
		"a": "Lil Wayne",
		"v": 600,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "'Soulja Boy Tell 'Em' dance song: 'Crank That (___)'",
		"a": "Soulja Boy",
		"v": 600,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "2008 singer of 'Bleeding Love', an X Factor winner",
		"a": "Leona Lewis",
		"v": 600,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "Band of 'Hey There Delilah' (2007)",
		"a": "Plain White T's",
		"v": 600,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "'Bad Guy' (2019) whispery singer",
		"a": "Billie Eilish",
		"v": 200,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Singer of 'drivers license' (2021)",
		"a": "Olivia Rodrigo",
		"v": 200,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "'Blinding Lights' singer",
		"a": "The Weeknd",
		"v": 200,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Taylor Swift's record-breaking 2023–2024 tour",
		"a": "Eras Tour",
		"v": 200,
		"cat": "music",
		"pack": "now",
		"alt": ["The Eras Tour"]
	},
	{
		"q": "'Flowers' (2023) singer, once Hannah Montana",
		"a": "Miley Cyrus",
		"v": 200,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Singer of 'Espresso' and 'Please Please Please'",
		"a": "Sabrina Carpenter",
		"v": 200,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Singer of 'Levitating' and 'Houdini'",
		"a": "Dua Lipa",
		"v": 200,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Rapper of 'Not Like Us', the 2024 diss track",
		"a": "Kendrick Lamar",
		"v": 400,
		"cat": "music",
		"pack": "now",
		"alt": ["Kendrick"]
	},
	{
		"q": "'Good Luck, Babe!' and 'Hot To Go!' singer",
		"a": "Chappell Roan",
		"v": 400,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Puerto Rican star of 'Tití Me Preguntó'",
		"a": "Bad Bunny",
		"v": 400,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "K-pop group of 'Dynamite' and 'Butter'",
		"a": "BTS",
		"v": 400,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "K-pop girl group of 'How You Like That'",
		"a": "Blackpink",
		"v": 400,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Who sang 'Old Town Road'?",
		"a": "Lil Nas X",
		"v": 400,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Rapper of 'SICKO MODE' and the Astroworld tour",
		"a": "Travis Scott",
		"v": 400,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "'Shape of You' singer",
		"a": "Ed Sheeran",
		"v": 400,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Rapper who made 'WAP' with Megan Thee Stallion",
		"a": "Cardi B",
		"v": 400,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Doja Cat's 2020 hit that blew up on TikTok",
		"a": "Say So",
		"v": 600,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Netflix movie that made 'Golden' and 'Soda Pop' huge in 2025",
		"a": "KPop Demon Hunters",
		"v": 600,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Rapper of 'Lovin On Me' (2023)",
		"a": "Jack Harlow",
		"v": 600,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Singer of 'Die With A Smile' with Bruno Mars",
		"a": "Lady Gaga",
		"v": 600,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "SZA's 2022 album",
		"a": "SOS",
		"v": 600,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Country star of 'Last Night' (2023)",
		"a": "Morgan Wallen",
		"v": 600,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Taylor Swift fans are called…",
		"a": "Swifties",
		"v": 200,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Beyoncé fans are called the Bey___",
		"a": "Hive",
		"v": 400,
		"cat": "music",
		"pack": "now",
		"alt": ["BeyHive"]
	},
	{
		"q": "Pop band of brothers Nick, Joe and Kevin",
		"a": "Jonas Brothers",
		"v": 200,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "'Party in the U.S.A.' singer",
		"a": "Miley Cyrus",
		"v": 200,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "'Love Story' and 'You Belong With Me' singer",
		"a": "Taylor Swift",
		"v": 200,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "Rapper of 'Black and Yellow' (2010)",
		"a": "Wiz Khalifa",
		"v": 200,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "TV show whose cast covered Journey's 'Don't Stop Believin'' in 2009",
		"a": "Glee",
		"v": 200,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "'Halo' singer",
		"a": "Beyoncé",
		"v": 200,
		"cat": "music",
		"pack": "nostalgia",
		"alt": ["Beyonce"]
	},
	{
		"q": "'Hotline Bling' rapper",
		"a": "Drake",
		"v": 400,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "'Pumped Up Kicks' band",
		"a": "Foster the People",
		"v": 400,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "'Shake It Off' year",
		"a": "2014",
		"v": 400,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "'Fancy' rapper from Australia (2014)",
		"a": "Iggy Azalea",
		"v": 400,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "'Grenade' and 'Just the Way You Are' singer",
		"a": "Bruno Mars",
		"v": 400,
		"cat": "music",
		"pack": "nostalgia"
	},
	{
		"q": "'Watermelon Sugar' singer, from One Direction",
		"a": "Harry Styles",
		"v": 200,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "'7 rings' singer",
		"a": "Ariana Grande",
		"v": 200,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "'Anti-Hero' singer",
		"a": "Taylor Swift",
		"v": 200,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "'Peaches' singer with Daniel Caesar, 2021",
		"a": "Justin Bieber",
		"v": 200,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "'Savage Love' TikTok song singer from New Zealand",
		"a": "Jawsh 685",
		"v": 200,
		"cat": "music",
		"pack": "now",
		"alt": ["Jason Derulo"]
	},
	{
		"q": "'Kill Bill' singer",
		"a": "SZA",
		"v": 400,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "'Snooze' and 'Saturn' singer",
		"a": "SZA",
		"v": 400,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "'Paint the Town Red' rapper",
		"a": "Doja Cat",
		"v": 400,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "'Heat Waves' band",
		"a": "Glass Animals",
		"v": 400,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "'Stay' (2021) — The Kid LAROI and…",
		"a": "Justin Bieber",
		"v": 400,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Rapper of 'Rich Flex' with Drake",
		"a": "21 Savage",
		"v": 600,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "'Texas Hold 'Em' (2024) singer",
		"a": "Beyoncé",
		"v": 600,
		"cat": "music",
		"pack": "now",
		"alt": ["Beyonce"]
	},
	{
		"q": "'A Bar Song (Tipsy)' singer",
		"a": "Shaboozey",
		"v": 600,
		"cat": "music",
		"pack": "now"
	},
	{
		"q": "Disney Channel show about a pop star with a secret identity",
		"a": "Hannah Montana",
		"v": 200,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Disney Channel musical movie set at East High (2006)",
		"a": "High School Musical",
		"v": 200,
		"cat": "screen",
		"pack": "nostalgia",
		"alt": ["HSM"]
	},
	{
		"q": "Nickelodeon show about Carly's web show",
		"a": "iCarly",
		"v": 200,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Boy wizard film series that ended in 2011",
		"a": "Harry Potter",
		"v": 200,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Teen vampire romance with Bella and Edward",
		"a": "Twilight",
		"v": 200,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Show about the Dunder Mifflin paper company",
		"a": "The Office",
		"v": 200,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "2012 movie where Katniss volunteers as tribute",
		"a": "The Hunger Games",
		"v": 200,
		"cat": "screen",
		"pack": "nostalgia",
		"alt": ["Hunger Games"]
	},
	{
		"q": "Disney Channel show about twins living in a hotel",
		"a": "The Suite Life of Zack & Cody",
		"v": 400,
		"cat": "screen",
		"pack": "nostalgia",
		"alt": ["Suite Life"]
	},
	{
		"q": "Nickelodeon show with Tori at a performing arts school",
		"a": "Victorious",
		"v": 400,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Show about the Pritchett-Dunphy family, 2009",
		"a": "Modern Family",
		"v": 400,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "High-school show with glee club singing, 2009",
		"a": "Glee",
		"v": 400,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Zombie show with Rick Grimes",
		"a": "The Walking Dead",
		"v": 400,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Show about a chemistry teacher turned meth cook (2008)",
		"a": "Breaking Bad",
		"v": 400,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "The first 'Avengers' movie came out in…",
		"a": "2012",
		"v": 400,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Fantasy show of dragons and the Iron Throne",
		"a": "Game of Thrones",
		"v": 400,
		"cat": "screen",
		"pack": "nostalgia",
		"alt": ["GoT"]
	},
	{
		"q": "Disney Channel show with Alex Russo and her magic family",
		"a": "Wizards of Waverly Place",
		"v": 400,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Show where Sheldon says 'Bazinga!'",
		"a": "The Big Bang Theory",
		"v": 600,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "The Kardashians' reality show began in what year?",
		"a": "2007",
		"v": 600,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Netflix's first big original drama (2013) set in Washington",
		"a": "House of Cards",
		"v": 600,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Movie where Ben Stiller is a museum night guard",
		"a": "Night at the Museum",
		"v": 600,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Netflix show set in Hawkins, Indiana",
		"a": "Stranger Things",
		"v": 200,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Netflix's Addams Family show starring Jenna Ortega",
		"a": "Wednesday",
		"v": 200,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Movie in pink: 2023 film by Greta Gerwig",
		"a": "Barbie",
		"v": 200,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Disney+ Star Wars show with Grogu",
		"a": "The Mandalorian",
		"v": 200,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Pixar movie about a girl's emotions; sequel 2024 added Anxiety",
		"a": "Inside Out",
		"v": 200,
		"cat": "screen",
		"pack": "now",
		"alt": ["Inside Out 2"]
	},
	{
		"q": "Netflix show of 'Red Light, Green Light' deadly games",
		"a": "Squid Game",
		"v": 200,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Netflix show of teens fighting over treasure in the Outer Banks",
		"a": "Outer Banks",
		"v": 400,
		"cat": "screen",
		"pack": "now",
		"alt": ["OBX"]
	},
	{
		"q": "Disney+ show where a chef runs his family's Chicago sandwich shop",
		"a": "The Bear",
		"v": 400,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Show about the Roy family fighting over a media empire",
		"a": "Succession",
		"v": 400,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "HBO teen drama where Zendaya plays Rue",
		"a": "Euphoria",
		"v": 400,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "2023 movie about the atomic bomb",
		"a": "Oppenheimer",
		"v": 400,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Show where Ted Lasso coaches a soccer team in…",
		"a": "England",
		"v": 400,
		"cat": "screen",
		"pack": "now",
		"alt": ["AFC Richmond", "London"]
	},
	{
		"q": "Netflix dating show where contestants can't see each other",
		"a": "Love Is Blind",
		"v": 400,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Netflix show about Regency-era romance",
		"a": "Bridgerton",
		"v": 400,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "2023 movie where Mario and Luigi end up in the Mushroom Kingdom",
		"a": "The Super Mario Bros. Movie",
		"v": 600,
		"cat": "screen",
		"pack": "now",
		"alt": ["Super Mario Bros. Movie", "Mario Movie"]
	},
	{
		"q": "2022 movie with Tom Cruise flying jets again",
		"a": "Top Gun: Maverick",
		"v": 600,
		"cat": "screen",
		"pack": "now",
		"alt": ["Top Gun Maverick"]
	},
	{
		"q": "The AMC show prequel to Breaking Bad",
		"a": "Better Call Saul",
		"v": 600,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "HBO show based on a video game, with Joel and Ellie",
		"a": "The Last of Us",
		"v": 600,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "'Everything Everywhere All at ___' (Best Picture 2023)",
		"a": "Once",
		"v": 600,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Fantasy prequel to Game of Thrones",
		"a": "House of the Dragon",
		"v": 600,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Streaming service with a red 'N'",
		"a": "Netflix",
		"v": 200,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Streaming service named after a mouse company",
		"a": "Disney+",
		"v": 400,
		"cat": "screen",
		"pack": "now",
		"alt": ["Disney Plus"]
	},
	{
		"q": "2008 Disney Channel movie with the Jonas Brothers: Camp ___",
		"a": "Rock",
		"v": 200,
		"cat": "screen",
		"pack": "nostalgia",
		"alt": ["Camp Rock"]
	},
	{
		"q": "Nickelodeon show about Spencer and Carly's web show",
		"a": "iCarly",
		"v": 200,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Disney Channel show with Jessie as a nanny",
		"a": "Jessie",
		"v": 200,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Movie about a talking car named Lightning",
		"a": "Cars",
		"v": 200,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Zac Efron played Troy Bolton in…",
		"a": "High School Musical",
		"v": 200,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Show about two teens at Malibu where one is secretly a famous singer",
		"a": "Hannah Montana",
		"v": 400,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Show about Drake and Josh's stepbrothers? Name Drake and Josh's little sister",
		"a": "Megan",
		"v": 400,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Nickelodeon show of Big Time ___ (boy band)",
		"a": "Rush",
		"v": 400,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Disney Channel show 'Shake It ___' with Zendaya",
		"a": "Up",
		"v": 400,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Funny 2009 movie with a tiger in a bathroom in Vegas",
		"a": "The Hangover",
		"v": 400,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "2010 movie with dreams within dreams",
		"a": "Inception",
		"v": 600,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Show with Leslie Knope: 'Parks and ___'",
		"a": "Recreation",
		"v": 600,
		"cat": "screen",
		"pack": "nostalgia"
	},
	{
		"q": "Netflix show set in a high school where Wednesday Addams goes",
		"a": "Wednesday",
		"v": 200,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Disney movie about a Colombian family's magical house (2021)",
		"a": "Encanto",
		"v": 200,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "2018 Marvel movie set in Wakanda",
		"a": "Black Panther",
		"v": 200,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "2024 Pixar sequel that added Anxiety and Envy",
		"a": "Inside Out 2",
		"v": 200,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Netflix show 'Cobra ___' continues The Karate Kid",
		"a": "Kai",
		"v": 400,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Netflix show where an Avatar boy learns bending, 2024 live action",
		"a": "Avatar: The Last Airbender",
		"v": 400,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Show 'Abbott ___' about a Philadelphia school",
		"a": "Elementary",
		"v": 400,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Disney+ show 'Percy Jackson and the ___'",
		"a": "Olympians",
		"v": 400,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Show 'Only Murders in the ___'",
		"a": "Building",
		"v": 600,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Movie 'Spider-Man: No Way ___' (2021)",
		"a": "Home",
		"v": 600,
		"cat": "screen",
		"pack": "now"
	},
	{
		"q": "Rainbow candy: 'Taste the rainbow'",
		"a": "Skittles",
		"v": 200,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Sour then sweet gummy kids",
		"a": "Sour Patch Kids",
		"v": 200,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Fruit snacks that burst with juice when you bite",
		"a": "Gushers",
		"v": 200,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Candy bar with two cookie sticks, caramel and chocolate",
		"a": "Twix",
		"v": 200,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Square chewy fruit candy in wrappers",
		"a": "Starburst",
		"v": 200,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Wafer bar: 'Give me a break'",
		"a": "Kit Kat",
		"v": 200,
		"cat": "snacks",
		"pack": "now",
		"alt": ["KitKat"]
	},
	{
		"q": "Chocolate candies with little letters printed on them",
		"a": "M&M's",
		"v": 200,
		"cat": "snacks",
		"pack": "now",
		"alt": ["M&Ms"]
	},
	{
		"q": "Ring-shaped lollipop you wear on your finger",
		"a": "Ring Pop",
		"v": 200,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Rolled tortilla chips that are super spicy",
		"a": "Takis",
		"v": 200,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Cheesy snack that leaves orange dust on your fingers",
		"a": "Cheetos",
		"v": 200,
		"cat": "snacks",
		"pack": "now",
		"alt": ["Flamin' Hot Cheetos"]
	},
	{
		"q": "Chicken restaurant closed on Sundays",
		"a": "Chick-fil-A",
		"v": 200,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Fast-food chain with the golden arches",
		"a": "McDonald's",
		"v": 200,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Coffee chain with a green mermaid logo",
		"a": "Starbucks",
		"v": 200,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Energy drink with a claw-mark 'M' logo",
		"a": "Monster",
		"v": 200,
		"cat": "snacks",
		"pack": "now",
		"alt": ["Monster Energy"]
	},
	{
		"q": "Drink brand by Logan Paul and KSI",
		"a": "Prime",
		"v": 200,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Chocolate-hazelnut spread in a jar",
		"a": "Nutella",
		"v": 200,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Fish-shaped crackers that 'smile back'",
		"a": "Goldfish",
		"v": 200,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Sandwich cookie: twist, lick, dunk",
		"a": "Oreo",
		"v": 200,
		"cat": "snacks",
		"pack": "now",
		"alt": ["Oreos"]
	},
	{
		"q": "Starbucks fall drink everyone waits for: Pumpkin Spice ___",
		"a": "Latte",
		"v": 200,
		"cat": "snacks",
		"pack": "now",
		"alt": ["PSL"]
	},
	{
		"q": "Sour candy powder in a stick-shaped straw",
		"a": "Pixy Stix",
		"v": 200,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Lollipop with gum in the middle",
		"a": "Blow Pop",
		"v": 200,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Spicy instant ramen from Korea in black packaging",
		"a": "Buldak",
		"v": 400,
		"cat": "snacks",
		"pack": "now",
		"alt": ["Samyang", "Fire Noodles"]
	},
	{
		"q": "Taco Bell's taco with a Doritos shell",
		"a": "Doritos Locos Taco",
		"v": 400,
		"cat": "snacks",
		"pack": "now",
		"alt": ["Doritos Locos Tacos"]
	},
	{
		"q": "McDonald's 2023 purple birthday shake",
		"a": "Grimace Shake",
		"v": 400,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Cookie shop with giant pink-box cookies and weekly flavors",
		"a": "Crumbl",
		"v": 400,
		"cat": "snacks",
		"pack": "now",
		"alt": ["Crumbl Cookies"]
	},
	{
		"q": "Popeyes' 2019 sandwich that caused a 'chicken sandwich war'",
		"a": "Chicken sandwich",
		"v": 400,
		"cat": "snacks",
		"pack": "now",
		"alt": ["Popeyes Chicken Sandwich"]
	},
	{
		"q": "Tapioca pearls in milk tea",
		"a": "Boba",
		"v": 400,
		"cat": "snacks",
		"pack": "now",
		"alt": ["Bubble tea"]
	},
	{
		"q": "Sparkling water in pastel cans, made in Wisconsin, rival of Bubly",
		"a": "LaCroix",
		"v": 400,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Dubai chocolate bar trend filling",
		"a": "Pistachio",
		"v": 400,
		"cat": "snacks",
		"pack": "now",
		"alt": ["Pistachio and kunafa", "Kataifi"]
	},
	{
		"q": "Lunch kit with crackers, meat and cheese",
		"a": "Lunchables",
		"v": 400,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Pizza chain with 'Hot-N-Ready' pizzas",
		"a": "Little Caesars",
		"v": 400,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Chipotle's famous add-on that 'costs extra'",
		"a": "Guac",
		"v": 400,
		"cat": "snacks",
		"pack": "now",
		"alt": ["Guacamole"]
	},
	{
		"q": "Wingstop's popular dry rub flavor: Lemon ___",
		"a": "Pepper",
		"v": 400,
		"cat": "snacks",
		"pack": "now",
		"alt": ["Lemon Pepper"]
	},
	{
		"q": "Freeze-dried candy trend on TikTok makes candy do what?",
		"a": "Puff up and crunch",
		"v": 600,
		"cat": "snacks",
		"pack": "now",
		"alt": ["Get crunchy"]
	},
	{
		"q": "Chips sold one at a time in a coffin for a spicy challenge",
		"a": "Paqui",
		"v": 600,
		"cat": "snacks",
		"pack": "now",
		"alt": ["One Chip Challenge"]
	},
	{
		"q": "Arizona iced tea's famous price on the can",
		"a": "99 cents",
		"v": 600,
		"cat": "snacks",
		"pack": "now",
		"alt": ["$0.99"]
	},
	{
		"q": "Water bottle brand whose 40-oz Quencher caused 2023 store stampedes",
		"a": "Stanley",
		"v": 600,
		"cat": "snacks",
		"pack": "now"
	},
	{
		"q": "Dunkin' cold brew drink named after a famous TikToker in 2020",
		"a": "The Charli",
		"v": 600,
		"cat": "snacks",
		"pack": "now",
		"alt": ["Charli"]
	},
	{
		"q": "Pringles come in what kind of container?",
		"a": "Can",
		"v": 200,
		"cat": "snacks",
		"pack": "now",
		"alt": ["Tube"]
	},
	{
		"q": "'Because I said ___!'",
		"a": "So",
		"v": 200,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Because I said so"]
	},
	{
		"q": "'We have food at ___'",
		"a": "Home",
		"v": 200,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "'I'm not asking you, I'm ___ you'",
		"a": "Telling",
		"v": 200,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Calls you by every sibling's name before getting to ___",
		"a": "Yours",
		"v": 200,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Your name"]
	},
	{
		"q": "'Do you think money grows on ___?'",
		"a": "Trees",
		"v": 200,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "'Who do you think you're ___ to?'",
		"a": "Talking",
		"v": 200,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "'Don't make me come up ___!'",
		"a": "There",
		"v": 200,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Stairs"]
	},
	{
		"q": "'If your friends jumped off a ___, would you?'",
		"a": "Bridge",
		"v": 200,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Cliff"]
	},
	{
		"q": "Yells your FULL ___ when you're in trouble",
		"a": "Name",
		"v": 200,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "'Close the door, you're letting the ___ out!'",
		"a": "Air",
		"v": 200,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["AC", "Heat"]
	},
	{
		"q": "'This house is not a ___!'",
		"a": "Hotel",
		"v": 200,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Restaurant"]
	},
	{
		"q": "'Wait until your ___ gets home'",
		"a": "Father",
		"v": 200,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Dad"]
	},
	{
		"q": "Spits on a napkin to wipe your ___",
		"a": "Face",
		"v": 200,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Posts your baby pictures on ___",
		"a": "Facebook",
		"v": 200,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Social media", "Instagram"]
	},
	{
		"q": "'Put a ___ on!' when it's barely chilly",
		"a": "Jacket",
		"v": 200,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Coat", "Sweater"]
	},
	{
		"q": "Asks 'Did you ___ your hands?'",
		"a": "Wash",
		"v": 200,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Takes your phone away at ___",
		"a": "Bedtime",
		"v": 200,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Night", "Dinner"]
	},
	{
		"q": "Turns on the light at 7 a.m. on a ___",
		"a": "Saturday",
		"v": 200,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Weekend"]
	},
	{
		"q": "'I'm going to count to ___'",
		"a": "Three",
		"v": 200,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["3"]
	},
	{
		"q": "'Go ask your ___' (and Dad says 'Ask your mom')",
		"a": "Father",
		"v": 400,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Dad"]
	},
	{
		"q": "Answers the phone in a totally different, sweet ___",
		"a": "Voice",
		"v": 400,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "'I'm not your ___' when you leave a mess",
		"a": "Maid",
		"v": 400,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Servant"]
	},
	{
		"q": "Starts cleaning loudly at 8 a.m. to wake everyone ___",
		"a": "Up",
		"v": 400,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Asks 'What's the ___ password?' for the fifth time",
		"a": "Wi-Fi",
		"v": 400,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["WiFi"]
	},
	{
		"q": "Texts 'K.' and you think you're in ___",
		"a": "Trouble",
		"v": 400,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Says 'Five more ___' at the store for an hour",
		"a": "Minutes",
		"v": 400,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Comments 'So proud of you!!' on every one of your ___",
		"a": "Posts",
		"v": 400,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Makes you take a family ___ before anyone can eat",
		"a": "Picture",
		"v": 400,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Photo"]
	},
	{
		"q": "'Did you ___ your room?' (you did… sort of)",
		"a": "Clean",
		"v": 400,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Knows everything because she has 'eyes in the back of her ___'",
		"a": "Head",
		"v": 400,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "'I brought you into this world and I can ___ you out of it'",
		"a": "Take",
		"v": 400,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Uses 'we' when she means YOU: 'We need to clean our ___'",
		"a": "Room",
		"v": 400,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Says 'Ask me again and the answer is ___'",
		"a": "No",
		"v": 600,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Puts 'Love, Mom' at the end of a ___ message",
		"a": "Text",
		"v": 600,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Uses the 😂 emoji when something is ___",
		"a": "Sad",
		"v": 600,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Not funny"]
	},
	{
		"q": "Shares 'Good ___' memes in the family group chat",
		"a": "Morning",
		"v": 600,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Saves every container in the cabinet so you open the butter tub and find ___",
		"a": "Leftovers",
		"v": 600,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Something else"]
	},
	{
		"q": "'Don't use that ___ with me'",
		"a": "Tone",
		"v": 600,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Hears you sneak a snack from three rooms ___",
		"a": "Away",
		"v": 600,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Says 'Be careful!' every time you leave the ___",
		"a": "House",
		"v": 200,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Asks 'Did you eat?' the second you walk in the ___",
		"a": "Door",
		"v": 200,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["House"]
	},
	{
		"q": "Sniffs your clothes to see if they're ___",
		"a": "Clean",
		"v": 200,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Dirty"]
	},
	{
		"q": "Hides the good snacks from the ___",
		"a": "Kids",
		"v": 200,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Uses your full name plus your ___ name when you're in big trouble",
		"a": "Middle",
		"v": 200,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Makes you go to the store with her 'for one ___' and stays an hour",
		"a": "Thing",
		"v": 400,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Talks to the cashier for 20 minutes like they're old ___",
		"a": "Friends",
		"v": 400,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Says 'You're not leaving the house in ___!'",
		"a": "That",
		"v": 400,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Calls you to come downstairs just to hand her the ___",
		"a": "Remote",
		"v": 400,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Says 'I'll think about it,' which really means ___",
		"a": "No",
		"v": 600,
		"cat": "mommoves",
		"pack": "now"
	},
	{
		"q": "Washes a container just to save it for ___",
		"a": "Later",
		"v": 600,
		"cat": "mommoves",
		"pack": "now",
		"alt": ["Leftovers"]
	},
	{
		"q": "Leaves the fridge door ___",
		"a": "Open",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Says 'I'm ___' five minutes after dinner",
		"a": "Hungry",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Starving"]
	},
	{
		"q": "Leaves dirty dishes in their ___",
		"a": "Room",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Says 'In a ___!' and never comes",
		"a": "Minute",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Second", "Sec"]
	},
	{
		"q": "Puts an empty ___ back in the fridge",
		"a": "Carton",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Jug", "Container"]
	},
	{
		"q": "Wears headphones and can't hear their ___",
		"a": "Name",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Parents"]
	},
	{
		"q": "Leaves every ___ on in the house",
		"a": "Light",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Lights"]
	},
	{
		"q": "Drops shoes right in front of the ___",
		"a": "Door",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Asks 'What's for ___?' while you're cooking it",
		"a": "Dinner",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Says 'Everybody else ___ one!'",
		"a": "Has",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Gets"]
	},
	{
		"q": "Uses up all the hot ___",
		"a": "Water",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Says 'I didn't ___ it!' when nobody else is home",
		"a": "Do",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Break"]
	},
	{
		"q": "Asks for money and says 'I'll pay you ___'",
		"a": "Back",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Finishes the toilet paper and doesn't ___ it",
		"a": "Replace",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Change"]
	},
	{
		"q": "Never closes the ___ of anything (cabinets, toothpaste…)",
		"a": "Lid",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Cap", "Door"]
	},
	{
		"q": "Rolls their ___ at everything",
		"a": "Eyes",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "'You don't ___!' (They definitely do.)",
		"a": "Understand",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Get it"]
	},
	{
		"q": "Says 'I'm bored' while holding a ___",
		"a": "Phone",
		"v": 400,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Says homework is 'done' then remembers a ___ due tomorrow",
		"a": "Project",
		"v": 400,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Takes 400 selfies but won't take a family ___",
		"a": "Picture",
		"v": 400,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Photo"]
	},
	{
		"q": "Says 'It's not my ___' about the room they share",
		"a": "Mess",
		"v": 400,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Answers every question with one ___",
		"a": "Word",
		"v": 400,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Leaves their charger plugged in and their ___ dead",
		"a": "Phone",
		"v": 400,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Texts their parent from the next ___",
		"a": "Room",
		"v": 400,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Doesn't eat leftovers but will eat ___ at a friend's house",
		"a": "Everything",
		"v": 400,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Anything"]
	},
	{
		"q": "Wakes up at noon and asks 'What's for ___?'",
		"a": "Breakfast",
		"v": 400,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Has 47 unread ___ in the family group chat",
		"a": "Messages",
		"v": 400,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Texts"]
	},
	{
		"q": "Puts clean ___ back in the hamper instead of folding them",
		"a": "Clothes",
		"v": 400,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Says 'Can you drive me?' ___ minutes before it starts",
		"a": "Five",
		"v": 600,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["5"]
	},
	{
		"q": "Plays music from their phone ___ with no headphones",
		"a": "Speaker",
		"v": 600,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Out loud"]
	},
	{
		"q": "Responds to a long text with just 'k' or a ___",
		"a": "Thumbs up",
		"v": 600,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["👍"]
	},
	{
		"q": "Says 'It's not that ___' when it is that deep",
		"a": "Deep",
		"v": 600,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Asks for an outfit, wears it once, calls it ___",
		"a": "Cringe",
		"v": 600,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Mid"]
	},
	{
		"q": "Says 'I'll do it ___' and it's still there tomorrow",
		"a": "Later",
		"v": 600,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Says 'I'm not tired!' and falls asleep in ___ seconds",
		"a": "Five",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["5", "Ten"]
	},
	{
		"q": "Asks 'Are we there ___?'",
		"a": "Yet",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Leaves wet ___ on the bed",
		"a": "Towels",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Towel"]
	},
	{
		"q": "Wants a pet and promises to ___ it every day",
		"a": "Walk",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Feed"]
	},
	{
		"q": "Uses the bathroom right before you ___",
		"a": "Leave",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Go"]
	},
	{
		"q": "Leaves the TV on in an empty ___",
		"a": "Room",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Says 'It's not fair!' when someone else gets a ___",
		"a": "Treat",
		"v": 200,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Turn"]
	},
	{
		"q": "Asks for a snack right after saying 'I'm not ___'",
		"a": "Hungry",
		"v": 400,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Takes 30 minutes in the shower and uses all the ___ water",
		"a": "Hot",
		"v": 400,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Leaves a cup with one sip of juice in the ___",
		"a": "Fridge",
		"v": 400,
		"cat": "kidmoves",
		"pack": "now"
	},
	{
		"q": "Says 'I didn't hear you' while wearing one ___",
		"a": "AirPod",
		"v": 400,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Earbud"]
	},
	{
		"q": "Asks 'Can I have money?' and leaves without saying ___",
		"a": "Thank you",
		"v": 600,
		"cat": "kidmoves",
		"pack": "now",
		"alt": ["Thanks"]
	},
	{
		"q": "Jokes so corny they're called ___ jokes",
		"a": "Dad",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Dad jokes"]
	},
	{
		"q": "Guards this house setting with his life",
		"a": "Thermostat",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["AC", "Heat"]
	},
	{
		"q": "'Do you think I'm made of ___?'",
		"a": "Money",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Falls asleep on the couch, then says 'I'm ___ it!' when you change the channel",
		"a": "Watching",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "'Turn off the lights, I'm not paying the ___ company!'",
		"a": "Electric",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Electricity", "Power"]
	},
	{
		"q": "You say 'I'm hungry.' He says 'Hi Hungry, I'm ___'",
		"a": "Dad",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Grills in ___ weather",
		"a": "Any",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["All", "Cold"]
	},
	{
		"q": "Answers 'Where are you going?' with 'Crazy, want to ___?'",
		"a": "Come",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Come along"]
	},
	{
		"q": "Wears white ___ with everything",
		"a": "Sneakers",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["New Balances", "Socks"]
	},
	{
		"q": "Claps loudly when the plane ___",
		"a": "Lands",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Checks if the door is ___ three times at night",
		"a": "Locked",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Says 'Go ask your ___'",
		"a": "Mother",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Mom"]
	},
	{
		"q": "Sneezes so loud the ___ shakes",
		"a": "House",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Leaves for the airport ___ hours early",
		"a": "Three",
		"v": 400,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["3"]
	},
	{
		"q": "Knows a 'shortcut' that's always ___",
		"a": "Longer",
		"v": 400,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Slower"]
	},
	{
		"q": "Makes the same noise every time he sits ___",
		"a": "Down",
		"v": 400,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Pretends to steal your ___ with his thumb",
		"a": "Nose",
		"v": 400,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Asks the waiter 'Is it ___?' at a buffet",
		"a": "Free",
		"v": 400,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Unlimited"]
	},
	{
		"q": "Turns down the music to look for an ___",
		"a": "Address",
		"v": 400,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["House", "Parking spot"]
	},
	{
		"q": "Says 'I'll fix it ___' (and calls someone a month later)",
		"a": "Myself",
		"v": 400,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Says 'Back in my day we walked ___ ways to school'",
		"a": "Both",
		"v": 400,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Uphill both ways"]
	},
	{
		"q": "Takes a phone call on ___ in public",
		"a": "Speaker",
		"v": 400,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Speakerphone"]
	},
	{
		"q": "Says 'When I was your age, I had a ___'",
		"a": "Job",
		"v": 600,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Watches the same war ___ every weekend",
		"a": "Movie",
		"v": 600,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Documentary"]
	},
	{
		"q": "Knows the price of ___ at every station",
		"a": "Gas",
		"v": 600,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Keeps a ___ of random screws 'just in case'",
		"a": "Drawer",
		"v": 600,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Jar", "Box"]
	},
	{
		"q": "Calls every video game console a ___",
		"a": "Nintendo",
		"v": 600,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["PlayStation"]
	},
	{
		"q": "Says 'Ask me later' and later becomes ___",
		"a": "Never",
		"v": 600,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Says 'Are you lost?' when you walk into the ___",
		"a": "Kitchen",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Dad's favorite place to take a nap",
		"a": "Couch",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Recliner"]
	},
	{
		"q": "Says 'Kids today don't know what ___ is'",
		"a": "Hard work",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Work"]
	},
	{
		"q": "Says 'Get off your phone!' while on his ___",
		"a": "Phone",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Hums or whistles the same ___ all day",
		"a": "Song",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Tune"]
	},
	{
		"q": "Laughs at his own ___ before he finishes it",
		"a": "Joke",
		"v": 200,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Stands in front of the open fridge and says 'There's nothing to ___'",
		"a": "Eat",
		"v": 400,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Asks 'Who left the ___ on?' every evening",
		"a": "Lights",
		"v": 400,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Light"]
	},
	{
		"q": "Answers 'What's for dinner?' with 'Food'",
		"a": "Food",
		"v": 400,
		"cat": "dadmoves",
		"pack": "now"
	},
	{
		"q": "Wears socks with ___",
		"a": "Sandals",
		"v": 400,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Slides"]
	},
	{
		"q": "Says 'Let me ask your ___' to escape every decision",
		"a": "Mom",
		"v": 400,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Mother"]
	},
	{
		"q": "Tells the same story every holiday about when he was ___",
		"a": "Your age",
		"v": 600,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Young"]
	},
	{
		"q": "Calls Wi-Fi 'the ___'",
		"a": "Internet",
		"v": 600,
		"cat": "dadmoves",
		"pack": "now",
		"alt": ["Wire"]
	},
	{
		"q": "2000s slang for 'awesome', an abbreviation of 'fabulous'",
		"a": "Fab",
		"v": 200,
		"cat": "slangswap",
		"pack": "nostalgia",
		"alt": ["Fabulous"]
	},
	{
		"q": "2000s word for stylish or cool; also an insect",
		"a": "Fly",
		"v": 200,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "'Talk to the ___' (cause the face ain't listening)",
		"a": "Hand",
		"v": 200,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "What does 'YOLO' stand for?",
		"a": "You only live once",
		"v": 200,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "'That's ___' — 2000s Paris Hilton catchphrase",
		"a": "Hot",
		"v": 200,
		"cat": "slangswap",
		"pack": "nostalgia",
		"alt": ["That's hot"]
	},
	{
		"q": "Text speak: 'TTYL' means…",
		"a": "Talk to you later",
		"v": 200,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "Text speak: 'BFF' means…",
		"a": "Best friends forever",
		"v": 200,
		"cat": "slangswap",
		"pack": "nostalgia",
		"alt": ["Best friend forever"]
	},
	{
		"q": "Millennial word for a sad song or sad feeling, from 'emotional'",
		"a": "Emo",
		"v": 400,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "2000s word for something that is 'not cool': 'That's so ___'",
		"a": "Lame",
		"v": 400,
		"cat": "slangswap",
		"pack": "nostalgia",
		"alt": ["Wack"]
	},
	{
		"q": "Millennial version of 'dope' or 'fire': 'That's ___' (rhymes with tight)",
		"a": "Tight",
		"v": 400,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "What is a 'bromance'?",
		"a": "A close friendship between two guys",
		"v": 400,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "'Epic ___' means a huge mistake",
		"a": "Fail",
		"v": 400,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "To 'pwn' someone in a video game means to…",
		"a": "Beat them badly",
		"v": 400,
		"cat": "slangswap",
		"pack": "nostalgia",
		"alt": ["Own them"]
	},
	{
		"q": "'Ain't nobody got ___ for that!' (2012 meme)",
		"a": "Time",
		"v": 400,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "'Swag' means…",
		"a": "Style and confidence",
		"v": 400,
		"cat": "slangswap",
		"pack": "nostalgia",
		"alt": ["Cool style"]
	},
	{
		"q": "Millennial word for a guy friend who's like a brother",
		"a": "Bro",
		"v": 400,
		"cat": "slangswap",
		"pack": "nostalgia",
		"alt": ["Bruh", "Homie"]
	},
	{
		"q": "2000s slang for 'very' that sounds like a drink measure: 'That's ___ cool'",
		"a": "Hella",
		"v": 400,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "2014 slang for perfect eyebrows: 'on ___'",
		"a": "Fleek",
		"v": 400,
		"cat": "slangswap",
		"pack": "nostalgia",
		"alt": ["On fleek"]
	},
	{
		"q": "What does 'TMI' mean?",
		"a": "Too much information",
		"v": 600,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "Calling someone a 'n00b' or 'newb' means they're…",
		"a": "A beginner",
		"v": 600,
		"cat": "slangswap",
		"pack": "nostalgia",
		"alt": ["New"]
	},
	{
		"q": "'Bling' means…",
		"a": "Flashy jewelry",
		"v": 600,
		"cat": "slangswap",
		"pack": "nostalgia",
		"alt": ["Jewelry"]
	},
	{
		"q": "'Turnt' means…",
		"a": "Hyped up or partying",
		"v": 600,
		"cat": "slangswap",
		"pack": "nostalgia",
		"alt": ["Excited"]
	},
	{
		"q": "'Ratchet' means…",
		"a": "Messy or trashy",
		"v": 600,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "'Throwing ___' means insulting someone sneakily",
		"a": "Shade",
		"v": 600,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "What did 'BRB' and 'AFK' have in common?",
		"a": "Both mean stepping away",
		"v": 600,
		"cat": "slangswap",
		"pack": "nostalgia",
		"alt": ["Being away"]
	},
	{
		"q": "'Rizz' means…",
		"a": "Charm or flirting skill",
		"v": 200,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Charm"]
	},
	{
		"q": "'No cap' means…",
		"a": "No lie",
		"v": 200,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["For real"]
	},
	{
		"q": "'Slay' means…",
		"a": "To do something amazingly",
		"v": 200,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Kill it"]
	},
	{
		"q": "'Sus' means…",
		"a": "Suspicious",
		"v": 200,
		"cat": "slangswap",
		"pack": "now"
	},
	{
		"q": "'Mid' means…",
		"a": "Average or mediocre",
		"v": 200,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Meh"]
	},
	{
		"q": "'Bussin' means…",
		"a": "Really good, especially food",
		"v": 200,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Delicious"]
	},
	{
		"q": "'Drip' means…",
		"a": "Cool style or outfit",
		"v": 200,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Style"]
	},
	{
		"q": "'Delulu' means…",
		"a": "Delusional",
		"v": 400,
		"cat": "slangswap",
		"pack": "now"
	},
	{
		"q": "'Ate' or 'ate that' means…",
		"a": "Did it perfectly",
		"v": 400,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Nailed it"]
	},
	{
		"q": "'Bet' means…",
		"a": "OK, deal",
		"v": 400,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Yes"]
	},
	{
		"q": "'Opp' means…",
		"a": "An enemy or rival",
		"v": 400,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Enemy"]
	},
	{
		"q": "'Glazing' means…",
		"a": "Over-praising someone",
		"v": 400,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Hyping too much"]
	},
	{
		"q": "'Skibidi' comes from a YouTube series about…",
		"a": "Toilets",
		"v": 400,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Singing toilets"]
	},
	{
		"q": "'Mog' means…",
		"a": "To outshine someone in looks",
		"v": 400,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Outclass"]
	},
	{
		"q": "'Fanum tax' means…",
		"a": "Taking some of someone's food",
		"v": 400,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Stealing a bite"]
	},
	{
		"q": "'Sigma' describes someone who is…",
		"a": "An independent lone wolf",
		"v": 600,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Lone wolf"]
	},
	{
		"q": "'Ohio' as slang means something is…",
		"a": "Weird or cursed",
		"v": 600,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Strange"]
	},
	{
		"q": "'Crashing out' means…",
		"a": "Losing your temper",
		"v": 600,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Freaking out"]
	},
	{
		"q": "'Aura farming' means…",
		"a": "Trying to look cool on purpose",
		"v": 600,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Building aura"]
	},
	{
		"q": "'Six seven' or '6-7' is a 2025 meme from a song by…",
		"a": "Skrilla",
		"v": 600,
		"cat": "slangswap",
		"pack": "now"
	},
	{
		"q": "'Chopped' means someone looks…",
		"a": "Ugly or bad",
		"v": 600,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Unattractive"]
	},
	{
		"q": "'Tweaking' means…",
		"a": "Acting crazy or wrong",
		"v": 600,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Overreacting"]
	},
	{
		"q": "'Totes' means…",
		"a": "Totally",
		"v": 200,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "'Adorbs' means…",
		"a": "Adorable",
		"v": 200,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "'Cray' or 'cray-cray' means…",
		"a": "Crazy",
		"v": 200,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "'Bae' means…",
		"a": "Babe or sweetheart",
		"v": 400,
		"cat": "slangswap",
		"pack": "nostalgia",
		"alt": ["Babe"]
	},
	{
		"q": "'Hangry' means…",
		"a": "Hungry and angry",
		"v": 400,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "'FOMO' stands for…",
		"a": "Fear of missing out",
		"v": 400,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "'Selfie' became Oxford Word of the Year in…",
		"a": "2013",
		"v": 400,
		"cat": "slangswap",
		"pack": "nostalgia"
	},
	{
		"q": "'Lowkey' means…",
		"a": "Secretly or kind of",
		"v": 200,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Kind of"]
	},
	{
		"q": "'Highkey' means…",
		"a": "Openly, very much",
		"v": 200,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Obviously"]
	},
	{
		"q": "'It's giving…' means…",
		"a": "It looks or feels like…",
		"v": 200,
		"cat": "slangswap",
		"pack": "now"
	},
	{
		"q": "'Cooked' means…",
		"a": "Done for, in trouble",
		"v": 400,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Finished"]
	},
	{
		"q": "'Ick' means…",
		"a": "A sudden turn-off",
		"v": 400,
		"cat": "slangswap",
		"pack": "now"
	},
	{
		"q": "'Locked in' means…",
		"a": "Fully focused",
		"v": 400,
		"cat": "slangswap",
		"pack": "now",
		"alt": ["Focused"]
	},
	{
		"q": "Social site that started at Harvard in 2004 and took over by 2008",
		"a": "Facebook",
		"v": 200,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "Social site with 'Top 8' friends and a 'Tom' as your first friend",
		"a": "Myspace",
		"v": 200,
		"cat": "apps",
		"pack": "nostalgia",
		"alt": ["MySpace"]
	},
	{
		"q": "Photo app with filters like 'Valencia', launched 2010",
		"a": "Instagram",
		"v": 200,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "Video chat app with a blue 'S'",
		"a": "Skype",
		"v": 200,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "BlackBerry's own messaging app with PINs",
		"a": "BBM",
		"v": 200,
		"cat": "apps",
		"pack": "nostalgia",
		"alt": ["BlackBerry Messenger"]
	},
	{
		"q": "Game app where you slash fruit",
		"a": "Fruit Ninja",
		"v": 200,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "Short six-second video app (2013 to 2017)",
		"a": "Vine",
		"v": 400,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "AOL's chat app with away messages",
		"a": "AIM",
		"v": 400,
		"cat": "apps",
		"pack": "nostalgia",
		"alt": ["AOL Instant Messenger"]
	},
	{
		"q": "App for asking anonymous questions, popular in 2012",
		"a": "Ask.fm",
		"v": 400,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "Ride app with a pink mustache on cars",
		"a": "Lyft",
		"v": 400,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "Blogging site of reblogs and aesthetic photo posts, huge in 2012",
		"a": "Tumblr",
		"v": 400,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "App with a pinned board of ideas and recipes",
		"a": "Pinterest",
		"v": 400,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "Photo app where pictures vanished, founded 2011",
		"a": "Snapchat",
		"v": 400,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "Facebook game with crops and animals that sent you requests",
		"a": "FarmVille",
		"v": 400,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "What was a Facebook 'poke'?",
		"a": "A nudge to get someone's attention",
		"v": 600,
		"cat": "apps",
		"pack": "nostalgia",
		"alt": ["Nudge"]
	},
	{
		"q": "Google's failed social network, 2011 to 2019",
		"a": "Google+",
		"v": 600,
		"cat": "apps",
		"pack": "nostalgia",
		"alt": ["Google Plus"]
	},
	{
		"q": "MySpace's founder who was everyone's first friend",
		"a": "Tom",
		"v": 600,
		"cat": "apps",
		"pack": "nostalgia",
		"alt": ["Tom Anderson"]
	},
	{
		"q": "Year Instagram launched",
		"a": "2010",
		"v": 600,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "Messaging app Facebook bought for $19 billion in 2014",
		"a": "WhatsApp",
		"v": 600,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "Video site 'Vine' was owned by…",
		"a": "Twitter",
		"v": 600,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "App where you 'check in' to become 'mayor' of a place",
		"a": "Foursquare",
		"v": 600,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "App where you scroll a For You Page",
		"a": "TikTok",
		"v": 200,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "Chat app built for gamers, with servers",
		"a": "Discord",
		"v": 200,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "App that buzzes once a day for a front-and-back photo",
		"a": "BeReal",
		"v": 200,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "Food-delivery app with a red logo",
		"a": "DoorDash",
		"v": 200,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "Meta's Twitter rival from 2023",
		"a": "Threads",
		"v": 200,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "Payment app where friends send money with emojis",
		"a": "Venmo",
		"v": 400,
		"cat": "apps",
		"pack": "now",
		"alt": ["Cash App"]
	},
	{
		"q": "Video-call app everyone used for school and work in 2020",
		"a": "Zoom",
		"v": 400,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "Live-streaming site Amazon bought in 2014, now huge with streamers",
		"a": "Twitch",
		"v": 400,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "Learning app with a green owl that guilt-trips you",
		"a": "Duolingo",
		"v": 400,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "Shopping app with very cheap stuff from China, 'Shop like a billionaire'",
		"a": "Temu",
		"v": 400,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "App to 'swipe right' on dates",
		"a": "Tinder",
		"v": 400,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "Audio chat app that was huge in early 2021",
		"a": "Clubhouse",
		"v": 400,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "Google's AI chatbot is called…",
		"a": "Gemini",
		"v": 600,
		"cat": "apps",
		"pack": "now",
		"alt": ["Bard"]
	},
	{
		"q": "Short videos on YouTube are called…",
		"a": "Shorts",
		"v": 600,
		"cat": "apps",
		"pack": "now",
		"alt": ["YouTube Shorts"]
	},
	{
		"q": "App where you edit TikToks, made by the same company",
		"a": "CapCut",
		"v": 600,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "The X app's owner",
		"a": "Elon Musk",
		"v": 600,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "App for posting outfits and selling used clothes",
		"a": "Depop",
		"v": 600,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "What does 'Finsta' mean?",
		"a": "Fake Instagram account",
		"v": 600,
		"cat": "apps",
		"pack": "now",
		"alt": ["Fake Insta"]
	},
	{
		"q": "'Close Friends' list belongs to which app?",
		"a": "Instagram",
		"v": 600,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "Social site where you 'tweet' in 140 characters",
		"a": "Twitter",
		"v": 200,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "Music app with a green logo, launched in the U.S. in 2011",
		"a": "Spotify",
		"v": 200,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "App with a red-and-white pin icon for recipes and crafts",
		"a": "Pinterest",
		"v": 200,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "Website where you rented movies before Netflix streaming: Block___",
		"a": "Buster",
		"v": 400,
		"cat": "apps",
		"pack": "nostalgia",
		"alt": ["Blockbuster"]
	},
	{
		"q": "Apple's video calling app, launched 2010",
		"a": "FaceTime",
		"v": 400,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "Music app where you made playlists and 'radio stations' by artist, 2005",
		"a": "Pandora",
		"v": 400,
		"cat": "apps",
		"pack": "nostalgia"
	},
	{
		"q": "App with a white ghost on yellow",
		"a": "Snapchat",
		"v": 200,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "App where kids play millions of user-made games",
		"a": "Roblox",
		"v": 200,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "Food-delivery app owned by Uber",
		"a": "Uber Eats",
		"v": 200,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "Short-form video app that let you 'duet' other videos",
		"a": "TikTok",
		"v": 400,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "App for buy-now-pay-later shopping with a pink logo",
		"a": "Klarna",
		"v": 400,
		"cat": "apps",
		"pack": "now",
		"alt": ["Afterpay"]
	},
	{
		"q": "App where you swap faces or add AI avatars, viral in 2022",
		"a": "Lensa",
		"v": 400,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "Microsoft-owned business social site",
		"a": "LinkedIn",
		"v": 600,
		"cat": "apps",
		"pack": "now"
	},
	{
		"q": "Block-building game released fully in 2011",
		"a": "Minecraft",
		"v": 200,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "2006 Nintendo game bundled with the Wii: bowling, tennis, golf",
		"a": "Wii Sports",
		"v": 200,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "Game where you fling birds at pigs",
		"a": "Angry Birds",
		"v": 200,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "Game with a plastic guitar controller",
		"a": "Guitar Hero",
		"v": 200,
		"cat": "games",
		"pack": "nostalgia",
		"alt": ["Rock Band"]
	},
	{
		"q": "Game where flowers fight the undead",
		"a": "Plants vs. Zombies",
		"v": 200,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "Military shooter: 'Call of Duty: Modern ___'",
		"a": "Warfare",
		"v": 200,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "Tiny bird game with green pipes, removed in 2014",
		"a": "Flappy Bird",
		"v": 200,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "Match-3 candy game on phones",
		"a": "Candy Crush",
		"v": 400,
		"cat": "games",
		"pack": "nostalgia",
		"alt": ["Candy Crush Saga"]
	},
	{
		"q": "Life simulation game where you remove the pool ladder",
		"a": "The Sims",
		"v": 400,
		"cat": "games",
		"pack": "nostalgia",
		"alt": ["Sims"]
	},
	{
		"q": "Car-stealing game set in Los Santos (2013)",
		"a": "Grand Theft Auto V",
		"v": 400,
		"cat": "games",
		"pack": "nostalgia",
		"alt": ["GTA V", "GTA 5"]
	},
	{
		"q": "Fighting game series with 'Finish him!'",
		"a": "Mortal Kombat",
		"v": 400,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "Wii game with a balance board for yoga and hula hoop",
		"a": "Wii Fit",
		"v": 400,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "2007 game with Master Chief, 'Finish the fight'",
		"a": "Halo 3",
		"v": 400,
		"cat": "games",
		"pack": "nostalgia",
		"alt": ["Halo"]
	},
	{
		"q": "Online game of orcs and humans, 'WoW'",
		"a": "World of Warcraft",
		"v": 400,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "Dance game that copied moves on screen, 2009",
		"a": "Just Dance",
		"v": 400,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "2011 dragon-fighting fantasy game with 'arrow to the knee'",
		"a": "Skyrim",
		"v": 600,
		"cat": "games",
		"pack": "nostalgia",
		"alt": ["The Elder Scrolls V: Skyrim"]
	},
	{
		"q": "Puzzle game with a portal gun and 'the cake is a lie'",
		"a": "Portal",
		"v": 600,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "2013 survival game with Joel and Ellie",
		"a": "The Last of Us",
		"v": 600,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "Cowboy game from Rockstar, 2010",
		"a": "Red Dead Redemption",
		"v": 600,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "Nintendo's 2008 fighting game with Snake and Sonic",
		"a": "Super Smash Bros. Brawl",
		"v": 600,
		"cat": "games",
		"pack": "nostalgia",
		"alt": ["Smash Bros. Brawl", "Brawl"]
	},
	{
		"q": "Battle royale with building, 2017",
		"a": "Fortnite",
		"v": 200,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "Space game with crewmates and an impostor, a 2020 hit",
		"a": "Among Us",
		"v": 200,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "Augmented-reality game of catching creatures outdoors, 2016",
		"a": "Pokémon Go",
		"v": 200,
		"cat": "games",
		"pack": "now",
		"alt": ["Pokemon Go"]
	},
	{
		"q": "Platform where you play millions of user-made games",
		"a": "Roblox",
		"v": 200,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "Cozy 2020 island game everyone played in lockdown",
		"a": "Animal Crossing: New Horizons",
		"v": 200,
		"cat": "games",
		"pack": "now",
		"alt": ["Animal Crossing"]
	},
	{
		"q": "Soccer with rocket-powered cars",
		"a": "Rocket League",
		"v": 400,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "Nintendo's 2017 open-world Zelda game",
		"a": "Breath of the Wild",
		"v": 400,
		"cat": "games",
		"pack": "now",
		"alt": ["Zelda: Breath of the Wild"]
	},
	{
		"q": "Horror game in a pizza place with killer animatronics",
		"a": "Five Nights at Freddy's",
		"v": 400,
		"cat": "games",
		"pack": "now",
		"alt": ["FNAF"]
	},
	{
		"q": "Shooter with agents and spike plants, from Riot Games",
		"a": "Valorant",
		"v": 400,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "Free battle royale from Call of Duty, 2020",
		"a": "Warzone",
		"v": 400,
		"cat": "games",
		"pack": "now",
		"alt": ["Call of Duty: Warzone"]
	},
	{
		"q": "Nintendo's racing game with blue shells, best-seller on Switch",
		"a": "Mario Kart 8",
		"v": 400,
		"cat": "games",
		"pack": "now",
		"alt": ["Mario Kart"]
	},
	{
		"q": "Pokémon open-world game, 2022: Pokémon Scarlet and ___",
		"a": "Violet",
		"v": 400,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "2023 game where Link builds vehicles: Tears of the ___",
		"a": "Kingdom",
		"v": 600,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "2018 Rockstar cowboy sequel",
		"a": "Red Dead Redemption 2",
		"v": 600,
		"cat": "games",
		"pack": "now",
		"alt": ["RDR2"]
	},
	{
		"q": "Spider-Man game where you play as Miles, 2020",
		"a": "Spider-Man: Miles Morales",
		"v": 600,
		"cat": "games",
		"pack": "now",
		"alt": ["Miles Morales"]
	},
	{
		"q": "2023 game of the year with a dungeon party and a bear scene",
		"a": "Baldur's Gate 3",
		"v": 600,
		"cat": "games",
		"pack": "now",
		"alt": ["BG3"]
	},
	{
		"q": "Elden Ring was made by which studio?",
		"a": "FromSoftware",
		"v": 600,
		"cat": "games",
		"pack": "now",
		"alt": ["From Software"]
	},
	{
		"q": "Game streamers yelled about: 'Getting Over It' with Bennett ___",
		"a": "Foddy",
		"v": 600,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "Roblox gardening game that broke player-count records in 2025",
		"a": "Grow a Garden",
		"v": 600,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "Game where you play as Mario and friends racing go-karts on the Wii, 2008",
		"a": "Mario Kart Wii",
		"v": 200,
		"cat": "games",
		"pack": "nostalgia",
		"alt": ["Mario Kart"]
	},
	{
		"q": "Phone game of slicing ropes to feed candy to Om Nom",
		"a": "Cut the Rope",
		"v": 200,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "Phone game of an endless temple run",
		"a": "Temple Run",
		"v": 200,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "Subway-surfing endless runner game, 2012",
		"a": "Subway Surfers",
		"v": 200,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "Shooter game with zombies mode from Treyarch: Call of Duty: Black ___",
		"a": "Ops",
		"v": 400,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "Game 'Guitar Hero' rival with drums and vocals",
		"a": "Rock Band",
		"v": 400,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "Nintendo DS game of training your brain with Dr. Kawashima",
		"a": "Brain Age",
		"v": 400,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "Pixel-art game of digging and building released in 2011, like a 2D Minecraft",
		"a": "Terraria",
		"v": 600,
		"cat": "games",
		"pack": "nostalgia"
	},
	{
		"q": "2020 game where you play as a jellybean in obstacle courses",
		"a": "Fall Guys",
		"v": 200,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "Supercell's 2018 brawler phone game",
		"a": "Brawl Stars",
		"v": 200,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "Game where you collect 'Pokémon' in the wild in 2022's open world",
		"a": "Pokémon Legends: Arceus",
		"v": 200,
		"cat": "games",
		"pack": "now",
		"alt": ["Pokémon Scarlet"]
	},
	{
		"q": "2023 movie and game: 'Five Nights at ___'",
		"a": "Freddy's",
		"v": 400,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "2024 Nintendo game where Princess Peach stars: Princess Peach: ___!",
		"a": "Showtime",
		"v": 400,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "Nintendo's 2025 Switch 2 racing game: Mario Kart ___",
		"a": "World",
		"v": 400,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "2024 Chinese action game based on 'Journey to the West': Black Myth: ___",
		"a": "Wukong",
		"v": 600,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "Indie 2017 game where you play a knight bug",
		"a": "Hollow Knight",
		"v": 600,
		"cat": "games",
		"pack": "now"
	},
	{
		"q": "Who is this Sesame Street friend?",
		"a": "Elmo",
		"v": 200,
		"cat": "sesame",
		"pack": "now"
	},
	{
		"q": "Who is this creator or celebrity?",
		"a": "MrBeast",
		"v": 200,
		"cat": "social",
		"pack": "now",
		"alt": ["Jimmy Donaldson", "Mr Beast"]
	},
	{
		"q": "Who is this Bob's Burgers character?",
		"a": "Teddy",
		"v": 200,
		"cat": "bobs",
		"pack": "now"
	},
	{
		"q": "Dad who runs the burger restaurant",
		"a": "Bob",
		"v": 200,
		"cat": "bobs",
		"pack": "now",
		"alt": ["Bob Belcher"]
	},
	{
		"q": "Mom who sings and says 'Alright!'",
		"a": "Linda",
		"v": 200,
		"cat": "bobs",
		"pack": "now",
		"alt": ["Linda Belcher"]
	},
	{
		"q": "Oldest Belcher kid who loves horses and zombies",
		"a": "Tina",
		"v": 200,
		"cat": "bobs",
		"pack": "now"
	},
	{
		"q": "Middle Belcher kid with the keyboard and the jokes",
		"a": "Gene",
		"v": 200,
		"cat": "bobs",
		"pack": "now"
	},
	{
		"q": "Youngest Belcher who always wears pink bunny ears",
		"a": "Louise",
		"v": 200,
		"cat": "bobs",
		"pack": "now"
	},
	{
		"q": "The Belcher kid who goes 'Uhhhhhh…'",
		"a": "Tina",
		"v": 200,
		"cat": "bobs",
		"pack": "now"
	},
	{
		"q": "Tina's crush, the boy who dances and says 'Ugh, Tina'",
		"a": "Jimmy Jr.",
		"v": 200,
		"cat": "bobs",
		"pack": "now",
		"alt": ["Jimmy Junior"]
	},
	{
		"q": "Bob's 'Burger of the ___' is written on the chalkboard every episode",
		"a": "Day",
		"v": 400,
		"cat": "bobs",
		"pack": "now"
	},
	{
		"q": "Rival restaurant across the street",
		"a": "Jimmy Pesto's Pizzeria",
		"v": 400,
		"cat": "bobs",
		"pack": "now",
		"alt": ["Jimmy Pesto's"]
	},
	{
		"q": "The Belchers' landlord with the eye patch and the bow tie",
		"a": "Mr. Fischoeder",
		"v": 400,
		"cat": "bobs",
		"pack": "now",
		"alt": ["Calvin Fischoeder"]
	},
	{
		"q": "Bob's best customer, a handyman with a beard",
		"a": "Teddy",
		"v": 400,
		"cat": "bobs",
		"pack": "now"
	},
	{
		"q": "Linda's sister who paints and is a little wild",
		"a": "Gayle",
		"v": 400,
		"cat": "bobs",
		"pack": "now",
		"alt": ["Aunt Gayle"]
	},
	{
		"q": "School the Belcher kids go to",
		"a": "Wagstaff",
		"v": 400,
		"cat": "bobs",
		"pack": "now",
		"alt": ["Wagstaff School"]
	},
	{
		"q": "Tina's favorite boy band in the show",
		"a": "Boyz 4 Now",
		"v": 600,
		"cat": "bobs",
		"pack": "now"
	},
	{
		"q": "Who runs the funeral home next door?",
		"a": "Mort",
		"v": 600,
		"cat": "bobs",
		"pack": "now"
	},
	{
		"q": "The town's health inspector who hates Bob",
		"a": "Hugo",
		"v": 600,
		"cat": "bobs",
		"pack": "now"
	},
	{
		"q": "Ocean-side amusement park next to the restaurant",
		"a": "Wonder Wharf",
		"v": 600,
		"cat": "bobs",
		"pack": "now"
	},
	{
		"q": "Louise's teenage arch-enemy",
		"a": "Logan",
		"v": 600,
		"cat": "bobs",
		"pack": "now"
	}
];
// src/games/auction/rules.ts
var LOT_OPTIONS = [8, 12];
var PACKS$2 = [
	"all",
	"nostalgia",
	"now",
	"brain"
];
var LEVELS$3 = [
	"medium",
	"challenging",
	"hard"
];
var OPENING = {
	medium: 200,
	challenging: 400,
	hard: 600
};
/** Question values each level draws from, best first. */
var TIERS = {
	medium: [[200, 400]],
	challenging: [[400], [200, 600]],
	hard: [[600], [400]]
};
var questionOf = (s) => QUESTIONS[s.deck[s.idx]];
var isGrand = (s) => s.idx === s.total - 1;
var raiseBy = (s) => OPENING[s.level] / 2;
/** The most a seat may bid. */
var capOf = (s, seat) => Math.max(0, s.scores[seat]) + 2 * OPENING[s.level];
/** The bid a raise would make. */
var nextBid = (s) => s.top === null ? OPENING[s.level] : s.bid + raiseBy(s);
var atOf$5 = (s) => `${s.idx}:${s.phase}:${s.bid}:${s.turn}:${s.top}`;
function buildDeck$3(pack, level, total, rng) {
	const deck = [];
	const used = /* @__PURE__ */ new Set();
	for (const vals of TIERS[level]) {
		const pool = shuffle$2(QUESTIONS.flatMap((q, i) => (pack === "all" || q.pack === pack) && vals.includes(q.v) ? [i] : []), rng);
		for (let pass = 0; pass < 3 && deck.length < total; pass++) for (const i of pool) {
			if (deck.length >= total) break;
			if (deck.includes(i) || pass === 0 && used.has(QUESTIONS[i].cat)) continue;
			used.add(QUESTIONS[i].cat);
			deck.push(i);
		}
		if (deck.length >= total) break;
	}
	return deck;
}
function createState$15(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Auction House needs 2–4 players");
	const total = LOT_OPTIONS.includes(options.lots) ? options.lots : 8;
	const pack = PACKS$2.includes(options.pack) ? options.pack : "all";
	const level = LEVELS$3.includes(options.level) ? options.level : "medium";
	return {
		players,
		level,
		deck: buildDeck$3(pack, level, total, rng),
		total,
		idx: 0,
		phase: "bid",
		hot: 0,
		turn: 0,
		bid: OPENING[level],
		top: null,
		forced: false,
		passed: [],
		answer: null,
		steals: Array.from({ length: players }, () => null),
		order: [],
		scores: Array.from({ length: players }, () => 0),
		last: null,
		result: { kind: "playing" }
	};
}
var digits$1 = (t) => t.match(/\d+/g)?.join(" ") ?? "";
var words$1 = (t) => t.split(" ").filter(Boolean);
var contains$1 = (big, small) => small.length > 0 && big.some((_, i) => small.every((w, j) => big[i + j] === w));
/** The answer or an accepted alternative, with a typo or a few extra words allowed. */
function isRight$1(text, q) {
	const g = norm(text);
	if (!g) return false;
	return [
		q.a,
		q.a.replace(/\(.*?\)/g, ""),
		...q.alt ?? []
	].map(norm).filter(Boolean).some((f) => {
		if (digits$1(g) !== digits$1(f)) return false;
		if (closeEnough(g, f)) return true;
		const gw = words$1(g);
		const fw = words$1(f);
		return f.replace(/ /g, "").length >= 3 && contains$1(gw, fw) && gw.length <= fw.length + 3;
	});
}
var seatsOf$2 = (s) => Array.from({ length: s.players }, (_, i) => i);
var thieves = (s) => seatsOf$2(s).filter((i) => i !== s.top);
function waiting$4(s) {
	if (s.result.kind !== "playing") return [];
	if (s.phase === "bid") return [s.turn];
	if (s.phase === "answer") return s.top === null ? [] : [s.top];
	return thieves(s).filter((i) => !s.order.includes(i));
}
/** The next seat after `from` still in the bidding, or null if the lot is sold. */
function nextBidder(s, from) {
	for (let k = 1; k <= s.players; k++) {
		const i = (from + k) % s.players;
		if (!s.passed.includes(i) && i !== s.top) return i;
	}
	return null;
}
function sell(s, events) {
	const forced = s.top === null;
	const top = forced ? s.hot : s.top;
	events.push({
		kind: "sold",
		seat: top
	});
	return {
		...s,
		phase: "answer",
		top,
		forced,
		bid: forced ? OPENING[s.level] : s.bid
	};
}
function finish$5(s, right, thief, events) {
	const buyer = s.top;
	const pay = isGrand(s) ? 2 * s.bid : s.bid;
	const half = Math.round(s.bid / 2);
	const gains = s.scores.map(() => 0);
	gains[buyer] = right ? pay : -s.bid;
	if (!right) for (const i of thieves(s)) {
		const t = s.steals[i];
		if (!t) continue;
		gains[i] = i === thief ? half : isRight$1(t, questionOf(s)) ? 0 : -half;
	}
	const scores = s.scores.map((n, i) => n + gains[i]);
	const last = {
		question: s.deck[s.idx],
		buyer,
		bid: s.bid,
		forced: s.forced,
		answer: s.answer,
		right,
		steals: [...s.steals],
		thief,
		gains,
		grand: isGrand(s)
	};
	events.push({
		kind: "lot",
		right,
		thief
	});
	const hot = (s.hot + 1) % s.players;
	const base = {
		...s,
		scores,
		last,
		phase: "bid",
		hot,
		turn: hot,
		bid: OPENING[s.level],
		top: null,
		forced: false,
		passed: [],
		answer: null,
		steals: s.steals.map(() => null),
		order: []
	};
	if (s.idx + 1 >= s.total) {
		const best = Math.max(...scores);
		const winners = seatsOf$2(s).filter((i) => scores[i] === best);
		events.push({
			kind: "win",
			winners
		});
		return {
			...base,
			result: {
				kind: "won",
				winners
			}
		};
	}
	return {
		...base,
		idx: s.idx + 1
	};
}
function settleSteal$1(s, events) {
	return finish$5(s, false, s.order.find((i) => isRight$1(s.steals[i] ?? "", questionOf(s))) ?? null, events);
}
function wrong(s, text, events) {
	const next = {
		...s,
		phase: "steal",
		answer: text,
		order: [],
		steals: s.steals.map(() => null)
	};
	events.push({
		kind: "miss",
		seat: s.top ?? void 0
	});
	return next;
}
function canMove$7(s, seat) {
	return waiting$4(s).includes(seat);
}
function legalMoves$14(s, seat) {
	if (!canMove$7(s, seat)) return [];
	if (s.phase === "bid") return nextBid(s) <= capOf(s, seat) ? [{ kind: "pass" }, { kind: "raise" }] : [{ kind: "pass" }];
	const q = questionOf(s);
	if (s.phase === "answer") return [{
		kind: "answer",
		text: q.a
	}];
	return [{ kind: "skip" }, {
		kind: "steal",
		text: q.a
	}];
}
function applyMove$17(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (move?.at !== void 0 && move.at !== atOf$5(state)) throw new Error("Too late, the auction moved on.");
	if (!canMove$7(state, seat)) throw new Error(state.phase === "steal" ? "You already locked in." : "It’s not your turn.");
	const events = [];
	const clean = (t) => typeof t === "string" ? t.replace(/\s+/g, " ").trim().slice(0, 60) : "";
	if (state.phase === "bid") {
		if (move?.kind === "raise") {
			const bid = nextBid(state);
			if (bid > capOf(state, seat)) throw new Error("That’s more than you can bid.");
			const s = {
				...state,
				bid,
				top: seat
			};
			events.push({
				kind: "raise",
				seat,
				bid
			});
			const n = nextBidder(s, seat);
			return {
				state: n === null ? sell(s, events) : {
					...s,
					turn: n
				},
				events
			};
		}
		if (move?.kind !== "pass") throw new Error("Raise or pass.");
		const s = {
			...state,
			passed: [...state.passed, seat]
		};
		events.push({
			kind: "pass",
			seat
		});
		const n = nextBidder(s, seat);
		return {
			state: n === null ? sell(s, events) : {
				...s,
				turn: n
			},
			events
		};
	}
	if (state.phase === "answer") {
		const text = clean(move?.kind === "answer" ? move.text : "");
		if (move?.kind !== "answer" || !norm(text)) throw new Error("Type an answer.");
		if (isRight$1(text, questionOf(state))) return {
			state: finish$5({
				...state,
				answer: text
			}, true, null, events),
			events
		};
		return {
			state: wrong(state, text, events),
			events
		};
	}
	let text = "";
	if (move?.kind === "steal") {
		text = clean(move.text);
		if (!norm(text)) throw new Error("Type an answer, or skip.");
	} else if (move?.kind !== "skip") throw new Error("Steal or skip.");
	const s = {
		...state,
		steals: state.steals.map((t, i) => i === seat ? text : t),
		order: [...state.order, seat]
	};
	events.push({
		kind: "locked",
		seat
	});
	return {
		state: waiting$4(s).length ? s : settleSteal$1(s, events),
		events
	};
}
/** Time is up: a bidder passes, a buyer is wrong, a steal goes with the answers that are in. */
function onTimeout$14(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	if (state.phase === "bid") return applyMove$17(state, state.turn, { kind: "pass" });
	if (state.phase === "answer") return {
		state: wrong(state, null, events),
		events
	};
	return {
		state: settleSteal$1(state, events),
		events
	};
}
/** The computer bids when it is ahead or the bid is cheap, and knows answers some of the time. */
function chooseMove$15(s, seat, level, rng) {
	const at = atOf$5(s);
	const q = questionOf(s);
	const knows = rng() < (level === "simple" ? .5 : .75) - (q.v - 200) / 2e3;
	if (s.phase === "bid") {
		const bid = nextBid(s);
		const keen = bid <= OPENING[s.level] * (level === "simple" ? 1.5 : 2) && rng() < .6;
		return bid <= capOf(s, seat) && keen ? {
			kind: "raise",
			at
		} : {
			kind: "pass",
			at
		};
	}
	if (s.phase === "answer") return {
		kind: "answer",
		text: knows ? q.a : "No idea",
		at
	};
	return knows ? {
		kind: "steal",
		text: q.a,
		at
	} : {
		kind: "skip",
		at
	};
}
var auctionRules = {
	id: "auction",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$15(players, options ?? {}, rng),
	currentSeat: (s) => waiting$4(s)[0] ?? null,
	canMove: canMove$7,
	turnKey: (s) => atOf$5(s),
	legalMoves: legalMoves$14,
	applyMove: (s, seat, move) => applyMove$17(s, seat, move),
	onTimeout: (s) => onTimeout$14(s),
	status: (s) => s.result,
	chooseMove: chooseMove$15
};
/** Hide other players' steal answers until they are scored. */
function redactAuction(s, seat, over) {
	if (over) return s;
	return {
		...s,
		steals: s.steals.map((t, i) => i === seat ? t : null)
	};
}
// src/games/feud/surveys.ts
var SURVEYS = [
	{
		"era": "mil",
		"q": "Name a social network from the 2000s",
		"ans": [
			{
				"t": "MySpace",
				"p": 30
			},
			{
				"t": "Facebook",
				"p": 20
			},
			{
				"t": "AIM",
				"p": 12,
				"alt": "AOL Instant Messenger"
			},
			{
				"t": "Friendster",
				"p": 8
			},
			{
				"t": "Xanga",
				"p": 7
			},
			{
				"t": "LiveJournal",
				"p": 6
			},
			{
				"t": "Bebo",
				"p": 3
			},
			{
				"t": "Hi5",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a toy every '90s kid begged for",
		"ans": [
			{
				"t": "Tamagotchi",
				"p": 32
			},
			{
				"t": "Furby",
				"p": 19
			},
			{
				"t": "Tickle Me Elmo",
				"p": 13
			},
			{
				"t": "Beanie Babies",
				"p": 10
			},
			{
				"t": "Game Boy",
				"p": 6
			},
			{
				"t": "Pogs",
				"p": 4
			},
			{
				"t": "Polly Pocket",
				"p": 3
			},
			{
				"t": "Super Soaker",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a '90s Nickelodeon show",
		"ans": [
			{
				"t": "Rugrats",
				"p": 33
			},
			{
				"t": "Hey Arnold!",
				"p": 23
			},
			{
				"t": "All That",
				"p": 13
			},
			{
				"t": "Doug",
				"p": 10
			},
			{
				"t": "Kenan & Kel",
				"p": 9
			},
			{
				"t": "Rocko's Modern Life",
				"p": 6
			},
			{
				"t": "Are You Afraid of the Dark?",
				"p": 5
			},
			{
				"t": "CatDog",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a boy band",
		"ans": [
			{
				"t": "Backstreet Boys",
				"p": 29
			},
			{
				"t": "NSYNC",
				"p": 19
			},
			{
				"t": "98 Degrees",
				"p": 16
			},
			{
				"t": "Boyz II Men",
				"p": 12
			},
			{
				"t": "New Kids on the Block",
				"p": 8
			},
			{
				"t": "O-Town",
				"p": 6
			},
			{
				"t": "Hanson",
				"p": 5
			},
			{
				"t": "LFO",
				"p": 3
			}
		]
	},
	{
		"era": "mil",
		"q": "Name something in a '90s kid's lunchbox",
		"ans": [
			{
				"t": "Lunchables",
				"p": 33
			},
			{
				"t": "Capri Sun",
				"p": 20
			},
			{
				"t": "Gushers",
				"p": 13
			},
			{
				"t": "Dunkaroos",
				"p": 8
			},
			{
				"t": "Fruit by the Foot",
				"p": 5
			},
			{
				"t": "PB&J",
				"p": 4,
				"alt": "peanut butter and jelly"
			},
			{
				"t": "Squeezits",
				"p": 3
			},
			{
				"t": "Handi-Snacks",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name something you used to play music in the '90s or 2000s",
		"ans": [
			{
				"t": "CD player",
				"p": 29,
				"alt": "Discman"
			},
			{
				"t": "iPod",
				"p": 21
			},
			{
				"t": "Walkman",
				"p": 14,
				"alt": "cassette"
			},
			{
				"t": "Boombox",
				"p": 10
			},
			{
				"t": "Radio",
				"p": 5
			},
			{
				"t": "MP3 player",
				"p": 3
			},
			{
				"t": "LimeWire",
				"p": 2,
				"alt": "Napster"
			},
			{
				"t": "Zune",
				"p": 3
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a '90s sitcom",
		"ans": [
			{
				"t": "Friends",
				"p": 31
			},
			{
				"t": "Seinfeld",
				"p": 21
			},
			{
				"t": "The Fresh Prince of Bel-Air",
				"p": 16
			},
			{
				"t": "Martin",
				"p": 9
			},
			{
				"t": "Family Matters",
				"p": 7
			},
			{
				"t": "Full House",
				"p": 5
			},
			{
				"t": "Saved by the Bell",
				"p": 4
			},
			{
				"t": "Living Single",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a 2000s fashion trend",
		"ans": [
			{
				"t": "Low-rise jeans",
				"p": 29
			},
			{
				"t": "Juicy tracksuit",
				"p": 21,
				"alt": "velour tracksuit"
			},
			{
				"t": "Trucker hat",
				"p": 12
			},
			{
				"t": "Ugg boots",
				"p": 9
			},
			{
				"t": "Frosted tips",
				"p": 8
			},
			{
				"t": "Popped collar",
				"p": 5
			},
			{
				"t": "Ed Hardy",
				"p": 4
			},
			{
				"t": "Butterfly clips",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a video game console you begged for",
		"ans": [
			{
				"t": "Nintendo 64",
				"p": 31
			},
			{
				"t": "PlayStation",
				"p": 22
			},
			{
				"t": "PlayStation 2",
				"p": 12
			},
			{
				"t": "Game Boy",
				"p": 10
			},
			{
				"t": "Xbox",
				"p": 9
			},
			{
				"t": "Sega Genesis",
				"p": 4
			},
			{
				"t": "GameCube",
				"p": 3
			},
			{
				"t": "Wii",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a sound you heard on the family computer",
		"ans": [
			{
				"t": "Dial-up modem",
				"p": 33
			},
			{
				"t": "\"You've got mail\"",
				"p": 21
			},
			{
				"t": "AIM door slam",
				"p": 15
			},
			{
				"t": "Windows startup",
				"p": 8
			},
			{
				"t": "Printer",
				"p": 7
			},
			{
				"t": "Floppy",
				"p": 6,
				"alt": "CD-ROM whirring"
			},
			{
				"t": "Error ding",
				"p": 5
			},
			{
				"t": "Solitaire win",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a place you hung out as a teen",
		"ans": [
			{
				"t": "The mall",
				"p": 33
			},
			{
				"t": "Movie theater",
				"p": 23
			},
			{
				"t": "A friend's house",
				"p": 13
			},
			{
				"t": "Blockbuster",
				"p": 10
			},
			{
				"t": "Roller rink",
				"p": 9
			},
			{
				"t": "Arcade",
				"p": 5
			},
			{
				"t": "McDonald's",
				"p": 4
			},
			{
				"t": "The park",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a '90s rapper",
		"ans": [
			{
				"t": "Tupac",
				"p": 30
			},
			{
				"t": "Biggie",
				"p": 20,
				"alt": "Notorious B.I.G."
			},
			{
				"t": "Snoop Dogg",
				"p": 16
			},
			{
				"t": "Jay-Z",
				"p": 9
			},
			{
				"t": "Nas",
				"p": 5
			},
			{
				"t": "DMX",
				"p": 4
			},
			{
				"t": "Eminem",
				"p": 3
			},
			{
				"t": "Missy Elliott",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a reason you got in trouble as a kid",
		"ans": [
			{
				"t": "Talking back",
				"p": 33
			},
			{
				"t": "Bad grades",
				"p": 23
			},
			{
				"t": "Tying up the phone line",
				"p": 15
			},
			{
				"t": "Fighting with siblings",
				"p": 8
			},
			{
				"t": "Breaking something",
				"p": 6
			},
			{
				"t": "Staying out past curfew",
				"p": 5
			},
			{
				"t": "Lying",
				"p": 2
			},
			{
				"t": "Sneaking out",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a Disney Channel Original Movie",
		"ans": [
			{
				"t": "High School Musical",
				"p": 29
			},
			{
				"t": "Halloweentown",
				"p": 22
			},
			{
				"t": "Camp Rock",
				"p": 12
			},
			{
				"t": "Zenon",
				"p": 9
			},
			{
				"t": "Smart House",
				"p": 8
			},
			{
				"t": "Cadet Kelly",
				"p": 7
			},
			{
				"t": "Twitches",
				"p": 2
			},
			{
				"t": "Brink!",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name something your parents always yelled",
		"ans": [
			{
				"t": "Close the door",
				"p": 30,
				"alt": "you're letting the heat out"
			},
			{
				"t": "Turn off the lights",
				"p": 19
			},
			{
				"t": "Money doesn't grow on trees",
				"p": 13
			},
			{
				"t": "Clean your room",
				"p": 9
			},
			{
				"t": "Wait till your father gets home",
				"p": 7
			},
			{
				"t": "Get off the phone",
				"p": 5
			},
			{
				"t": "Because I said so",
				"p": 4
			},
			{
				"t": "Do I look like an ATM?",
				"p": 3
			}
		]
	},
	{
		"era": "mil",
		"q": "Name '90s or 2000s slang",
		"ans": [
			{
				"t": "As if!",
				"p": 32
			},
			{
				"t": "Talk to the hand",
				"p": 23
			},
			{
				"t": "Da bomb",
				"p": 12
			},
			{
				"t": "Fo shizzle",
				"p": 9
			},
			{
				"t": "Whatever!",
				"p": 8
			},
			{
				"t": "Booyah",
				"p": 7
			},
			{
				"t": "Phat",
				"p": 4
			},
			{
				"t": "All that and a bag of chips",
				"p": 3
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a movie everyone quoted in the 2000s",
		"ans": [
			{
				"t": "Mean Girls",
				"p": 30
			},
			{
				"t": "Napoleon Dynamite",
				"p": 22
			},
			{
				"t": "Anchorman",
				"p": 15
			},
			{
				"t": "Elf",
				"p": 12
			},
			{
				"t": "Superbad",
				"p": 8
			},
			{
				"t": "Step Brothers",
				"p": 4
			},
			{
				"t": "Shrek",
				"p": 3
			},
			{
				"t": "The Hangover",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a cell phone from the 2000s",
		"ans": [
			{
				"t": "Motorola Razr",
				"p": 33
			},
			{
				"t": "T-Mobile Sidekick",
				"p": 20
			},
			{
				"t": "BlackBerry",
				"p": 15
			},
			{
				"t": "Nokia",
				"p": 8
			},
			{
				"t": "iPhone",
				"p": 7
			},
			{
				"t": "LG Chocolate",
				"p": 6
			},
			{
				"t": "Palm Treo",
				"p": 3
			},
			{
				"t": "Nextel chirp phone",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name something people say millennials \"killed\"",
		"ans": [
			{
				"t": "Chain restaurants",
				"p": 31,
				"alt": "Applebee's"
			},
			{
				"t": "Diamonds",
				"p": 23
			},
			{
				"t": "Cable TV",
				"p": 12
			},
			{
				"t": "Department stores",
				"p": 11
			},
			{
				"t": "Golf",
				"p": 9
			},
			{
				"t": "Napkins",
				"p": 6
			},
			{
				"t": "Bar soap",
				"p": 4
			},
			{
				"t": "Home ownership",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name something millennials say they can't afford",
		"ans": [
			{
				"t": "A house",
				"p": 30
			},
			{
				"t": "Daycare",
				"p": 19,
				"alt": "kids"
			},
			{
				"t": "A wedding",
				"p": 14
			},
			{
				"t": "Retirement",
				"p": 12
			},
			{
				"t": "Health care",
				"p": 7
			},
			{
				"t": "Avocado toast",
				"p": 6
			},
			{
				"t": "A new car",
				"p": 5
			},
			{
				"t": "Student loans",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a 2000s reality show",
		"ans": [
			{
				"t": "Survivor",
				"p": 32
			},
			{
				"t": "American Idol",
				"p": 20
			},
			{
				"t": "The Real World",
				"p": 15
			},
			{
				"t": "Jersey Shore",
				"p": 10
			},
			{
				"t": "The Bachelor",
				"p": 7
			},
			{
				"t": "Fear Factor",
				"p": 6
			},
			{
				"t": "The Simple Life",
				"p": 5
			},
			{
				"t": "Laguna Beach",
				"p": 4
			}
		]
	},
	{
		"era": "mil",
		"q": "Name something you did at a sleepover",
		"ans": [
			{
				"t": "Watched movies",
				"p": 33
			},
			{
				"t": "Prank calls",
				"p": 20
			},
			{
				"t": "Light as a feather",
				"p": 16
			},
			{
				"t": "Ate junk food",
				"p": 8
			},
			{
				"t": "Truth or dare",
				"p": 5
			},
			{
				"t": "Bloody Mary",
				"p": 4
			},
			{
				"t": "Stayed up all night",
				"p": 3
			},
			{
				"t": "Pillow fight",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a 2000s pop diva",
		"ans": [
			{
				"t": "Britney Spears",
				"p": 31
			},
			{
				"t": "Christina Aguilera",
				"p": 19
			},
			{
				"t": "Beyoncé",
				"p": 13
			},
			{
				"t": "Jennifer Lopez",
				"p": 8
			},
			{
				"t": "Mariah Carey",
				"p": 7
			},
			{
				"t": "Rihanna",
				"p": 5
			},
			{
				"t": "Jessica Simpson",
				"p": 3
			},
			{
				"t": "Mandy Moore",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a cereal from your childhood",
		"ans": [
			{
				"t": "Fruity Pebbles",
				"p": 29
			},
			{
				"t": "Lucky Charms",
				"p": 23
			},
			{
				"t": "Cinnamon Toast Crunch",
				"p": 14
			},
			{
				"t": "Frosted Flakes",
				"p": 9
			},
			{
				"t": "Cookie Crisp",
				"p": 7
			},
			{
				"t": "Trix",
				"p": 5
			},
			{
				"t": "Cap'n Crunch",
				"p": 4
			},
			{
				"t": "Oreo O's",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name something you had to rewind or wait for",
		"ans": [
			{
				"t": "VHS tapes",
				"p": 32
			},
			{
				"t": "Cassette tapes",
				"p": 22
			},
			{
				"t": "Dial-up internet",
				"p": 16
			},
			{
				"t": "A song on the radio to record",
				"p": 11
			},
			{
				"t": "Photos to be developed",
				"p": 8
			},
			{
				"t": "TV show next week",
				"p": 5
			},
			{
				"t": "A long-distance call after 9 pm",
				"p": 4
			},
			{
				"t": "Downloads on LimeWire",
				"p": 3
			}
		]
	},
	{
		"era": "mil",
		"q": "Name an early-2000s TV channel kids lived on",
		"ans": [
			{
				"t": "Nickelodeon",
				"p": 31
			},
			{
				"t": "Disney Channel",
				"p": 23
			},
			{
				"t": "Cartoon Network",
				"p": 16
			},
			{
				"t": "MTV",
				"p": 9
			},
			{
				"t": "BET",
				"p": 7,
				"alt": "106 & Park"
			},
			{
				"t": "TRL",
				"p": 6
			},
			{
				"t": "ABC Family",
				"p": 5,
				"alt": "TGIF"
			},
			{
				"t": "Fox Kids",
				"p": 4
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a social media app",
		"ans": [
			{
				"t": "TikTok",
				"p": 33
			},
			{
				"t": "Instagram",
				"p": 22
			},
			{
				"t": "Snapchat",
				"p": 13
			},
			{
				"t": "YouTube",
				"p": 9
			},
			{
				"t": "Twitter",
				"p": 8,
				"alt": "X"
			},
			{
				"t": "BeReal",
				"p": 6
			},
			{
				"t": "Discord",
				"p": 5
			},
			{
				"t": "Pinterest",
				"p": 2
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a Gen Z slang word",
		"ans": [
			{
				"t": "Slay",
				"p": 30
			},
			{
				"t": "No cap",
				"p": 22
			},
			{
				"t": "Bussin'",
				"p": 13
			},
			{
				"t": "Rizz",
				"p": 12
			},
			{
				"t": "Bet",
				"p": 7
			},
			{
				"t": "Sus",
				"p": 5
			},
			{
				"t": "It's giving",
				"p": 4
			},
			{
				"t": "Lowkey",
				"p": 2
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a famous YouTuber",
		"ans": [
			{
				"t": "MrBeast",
				"p": 30
			},
			{
				"t": "PewDiePie",
				"p": 20
			},
			{
				"t": "Logan Paul",
				"p": 16
			},
			{
				"t": "Jake Paul",
				"p": 8
			},
			{
				"t": "Dude Perfect",
				"p": 5
			},
			{
				"t": "Emma Chamberlain",
				"p": 4
			},
			{
				"t": "Markiplier",
				"p": 2
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a video game Gen Z grew up on",
		"ans": [
			{
				"t": "Minecraft",
				"p": 29
			},
			{
				"t": "Fortnite",
				"p": 21
			},
			{
				"t": "Call of Duty",
				"p": 15
			},
			{
				"t": "Roblox",
				"p": 11
			},
			{
				"t": "GTA V",
				"p": 8
			},
			{
				"t": "Among Us",
				"p": 6
			},
			{
				"t": "Pokémon Go",
				"p": 5
			},
			{
				"t": "Overwatch",
				"p": 3
			}
		]
	},
	{
		"era": "genz",
		"q": "Name something you'd do instead of answering a phone call",
		"ans": [
			{
				"t": "Text back",
				"p": 29
			},
			{
				"t": "Let it ring",
				"p": 19,
				"alt": "ignore it"
			},
			{
				"t": "Snapchat",
				"p": 15
			},
			{
				"t": "DM",
				"p": 11
			},
			{
				"t": "Voice memo",
				"p": 9
			},
			{
				"t": "Send to voicemail",
				"p": 6
			},
			{
				"t": "Check who it is on socials",
				"p": 5
			},
			{
				"t": "Email",
				"p": 4
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a fast-food spot or drink Gen Z is obsessed with",
		"ans": [
			{
				"t": "Starbucks",
				"p": 30
			},
			{
				"t": "Chick-fil-A",
				"p": 21
			},
			{
				"t": "Chipotle",
				"p": 15
			},
			{
				"t": "Raising Cane's",
				"p": 10
			},
			{
				"t": "Boba",
				"p": 7,
				"alt": "bubble tea"
			},
			{
				"t": "Dunkin'",
				"p": 6
			},
			{
				"t": "Taco Bell",
				"p": 4
			},
			{
				"t": "Wingstop",
				"p": 2
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a Gen Z fashion trend",
		"ans": [
			{
				"t": "Crocs",
				"p": 33
			},
			{
				"t": "Cargo pants",
				"p": 20
			},
			{
				"t": "Air Force 1s",
				"p": 13
			},
			{
				"t": "Oversized hoodies",
				"p": 12
			},
			{
				"t": "Mom jeans",
				"p": 6,
				"alt": "baggy jeans"
			},
			{
				"t": "Bucket hats",
				"p": 4
			},
			{
				"t": "Claw clips",
				"p": 3
			},
			{
				"t": "Stanley cup",
				"p": 2
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a Disney Channel star Gen Z grew up watching",
		"ans": [
			{
				"t": "Selena Gomez",
				"p": 30
			},
			{
				"t": "Zendaya",
				"p": 21
			},
			{
				"t": "Miley Cyrus",
				"p": 13
			},
			{
				"t": "Demi Lovato",
				"p": 10
			},
			{
				"t": "The Jonas Brothers",
				"p": 8
			},
			{
				"t": "Dove Cameron",
				"p": 7
			},
			{
				"t": "Olivia Rodrigo",
				"p": 5
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a streaming service",
		"ans": [
			{
				"t": "Netflix",
				"p": 32
			},
			{
				"t": "Disney+",
				"p": 19
			},
			{
				"t": "Hulu",
				"p": 13
			},
			{
				"t": "YouTube",
				"p": 9
			},
			{
				"t": "Max",
				"p": 6,
				"alt": "HBO Max"
			},
			{
				"t": "Prime Video",
				"p": 5
			},
			{
				"t": "Spotify",
				"p": 2
			},
			{
				"t": "Crunchyroll",
				"p": 2
			}
		]
	},
	{
		"era": "genz",
		"q": "Name something Gen Z roasts millennials for",
		"ans": [
			{
				"t": "Side part",
				"p": 32
			},
			{
				"t": "Skinny jeans",
				"p": 21
			},
			{
				"t": "Crying-laughing emoji",
				"p": 13
			},
			{
				"t": "Avocado toast",
				"p": 9
			},
			{
				"t": "Saying \"adulting\"",
				"p": 8
			},
			{
				"t": "Harry Potter houses",
				"p": 6
			},
			{
				"t": "\"Doggo\" talk",
				"p": 5
			},
			{
				"t": "Minion memes",
				"p": 2
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a TikTok dance or trend",
		"ans": [
			{
				"t": "Renegade",
				"p": 30
			},
			{
				"t": "Savage",
				"p": 19
			},
			{
				"t": "\"Oh no\" sound",
				"p": 13
			},
			{
				"t": "Wednesday dance",
				"p": 9
			},
			{
				"t": "\"It's corn\"",
				"p": 8
			},
			{
				"t": "NPC streaming",
				"p": 5
			},
			{
				"t": "Grimace Shake",
				"p": 4
			},
			{
				"t": "Thinking about the Roman Empire",
				"p": 3
			}
		]
	},
	{
		"era": "genz",
		"q": "Name something in a Gen Z dorm room",
		"ans": [
			{
				"t": "LED strip lights",
				"p": 31
			},
			{
				"t": "Mini fridge",
				"p": 22
			},
			{
				"t": "Ring light",
				"p": 16
			},
			{
				"t": "Stanley",
				"p": 11,
				"alt": "water bottle"
			},
			{
				"t": "Posters",
				"p": 9,
				"alt": "tapestry"
			},
			{
				"t": "Air fryer",
				"p": 6
			},
			{
				"t": "Gaming console",
				"p": 4
			},
			{
				"t": "Fairy lights",
				"p": 3
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a rapper Gen Z listens to",
		"ans": [
			{
				"t": "Drake",
				"p": 30
			},
			{
				"t": "Travis Scott",
				"p": 19
			},
			{
				"t": "Kendrick Lamar",
				"p": 16
			},
			{
				"t": "Lil Uzi Vert",
				"p": 8
			},
			{
				"t": "Doja Cat",
				"p": 7
			},
			{
				"t": "Cardi B",
				"p": 6
			},
			{
				"t": "Megan Thee Stallion",
				"p": 4
			},
			{
				"t": "Juice WRLD",
				"p": 3
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a reason you'd get left on read",
		"ans": [
			{
				"t": "Dry texting",
				"p": 32
			},
			{
				"t": "Double texting",
				"p": 21
			},
			{
				"t": "They're busy",
				"p": 14
			},
			{
				"t": "Said something cringe",
				"p": 10
			},
			{
				"t": "They're mad at you",
				"p": 6
			},
			{
				"t": "They fell asleep",
				"p": 5
			},
			{
				"t": "Ghosting",
				"p": 4
			},
			{
				"t": "Sent a paragraph",
				"p": 2
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a superhero movie Gen Z grew up on",
		"ans": [
			{
				"t": "Avengers: Endgame",
				"p": 32
			},
			{
				"t": "Spider-Man: No Way Home",
				"p": 20
			},
			{
				"t": "Black Panther",
				"p": 13
			},
			{
				"t": "Avengers: Infinity War",
				"p": 12
			},
			{
				"t": "Iron Man",
				"p": 8
			},
			{
				"t": "Into the Spider-Verse",
				"p": 7
			},
			{
				"t": "Guardians of the Galaxy",
				"p": 6
			},
			{
				"t": "Deadpool",
				"p": 5
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a pop star",
		"ans": [
			{
				"t": "Taylor Swift",
				"p": 33
			},
			{
				"t": "Billie Eilish",
				"p": 20
			},
			{
				"t": "Ariana Grande",
				"p": 12
			},
			{
				"t": "Olivia Rodrigo",
				"p": 9
			},
			{
				"t": "Harry Styles",
				"p": 6
			},
			{
				"t": "Sabrina Carpenter",
				"p": 5
			},
			{
				"t": "Doja Cat",
				"p": 4
			},
			{
				"t": "Dua Lipa",
				"p": 3
			}
		]
	},
	{
		"era": "genz",
		"q": "Name something Gen Z can't leave the house without",
		"ans": [
			{
				"t": "Phone",
				"p": 29
			},
			{
				"t": "AirPods",
				"p": 20
			},
			{
				"t": "Charger",
				"p": 15,
				"alt": "power bank"
			},
			{
				"t": "Stanley",
				"p": 12,
				"alt": "water bottle"
			},
			{
				"t": "Wallet",
				"p": 7,
				"alt": "card"
			},
			{
				"t": "Lip gloss",
				"p": 6,
				"alt": "Chapstick"
			},
			{
				"t": "Keys",
				"p": 3
			},
			{
				"t": "Sunglasses",
				"p": 2
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a show Gen Z binge-watched",
		"ans": [
			{
				"t": "Stranger Things",
				"p": 29
			},
			{
				"t": "Euphoria",
				"p": 22
			},
			{
				"t": "Outer Banks",
				"p": 12
			},
			{
				"t": "The Office",
				"p": 10
			},
			{
				"t": "Squid Game",
				"p": 9
			},
			{
				"t": "Wednesday",
				"p": 6
			},
			{
				"t": "Riverdale",
				"p": 4
			},
			{
				"t": "Never Have I Ever",
				"p": 2
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a sign someone is \"chronically online\"",
		"ans": [
			{
				"t": "Screen time over 8 hours",
				"p": 31
			},
			{
				"t": "Talks in memes",
				"p": 23
			},
			{
				"t": "Knows every TikTok sound",
				"p": 13
			},
			{
				"t": "Doomscrolls in bed",
				"p": 9
			},
			{
				"t": "More online friends than real",
				"p": 8
			},
			{
				"t": "Phone always at 1%",
				"p": 5
			},
			{
				"t": "Posts every meal",
				"p": 4
			},
			{
				"t": "Fights in comment sections",
				"p": 2
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a snack Gen Z loves",
		"ans": [
			{
				"t": "Takis",
				"p": 30
			},
			{
				"t": "Hot Cheetos",
				"p": 20
			},
			{
				"t": "Goldfish",
				"p": 12
			},
			{
				"t": "Doritos",
				"p": 10
			},
			{
				"t": "Oreos",
				"p": 6
			},
			{
				"t": "Little Debbie",
				"p": 5
			},
			{
				"t": "Pringles",
				"p": 4
			},
			{
				"t": "Sour Patch Kids",
				"p": 2
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a dream job for Gen Z",
		"ans": [
			{
				"t": "Influencer",
				"p": 31
			},
			{
				"t": "YouTuber",
				"p": 19
			},
			{
				"t": "Streamer",
				"p": 13
			},
			{
				"t": "Nurse",
				"p": 8
			},
			{
				"t": "Entrepreneur",
				"p": 7,
				"alt": "own business"
			},
			{
				"t": "Software engineer",
				"p": 5
			},
			{
				"t": "Doctor",
				"p": 3
			},
			{
				"t": "Pro gamer",
				"p": 2
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a reason Gen Z quits a job",
		"ans": [
			{
				"t": "Toxic boss",
				"p": 33
			},
			{
				"t": "Bad pay",
				"p": 22
			},
			{
				"t": "Burnout",
				"p": 12
			},
			{
				"t": "Bad hours",
				"p": 9
			},
			{
				"t": "Boring",
				"p": 7
			},
			{
				"t": "No remote work",
				"p": 5
			},
			{
				"t": "Found a better job",
				"p": 3
			},
			{
				"t": "The vibes were off",
				"p": 2
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a classic meme",
		"ans": [
			{
				"t": "Distracted boyfriend",
				"p": 33
			},
			{
				"t": "Woman yelling at cat",
				"p": 23
			},
			{
				"t": "Drake \"Hotline Bling\"",
				"p": 14
			},
			{
				"t": "\"This is fine\" dog",
				"p": 10
			},
			{
				"t": "Doge",
				"p": 7
			},
			{
				"t": "Kermit sipping tea",
				"p": 6
			},
			{
				"t": "Mocking SpongeBob",
				"p": 4
			},
			{
				"t": "Grumpy Cat",
				"p": 3
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a phone feature Gen Z can't live without",
		"ans": [
			{
				"t": "Location sharing",
				"p": 32,
				"alt": "Find My"
			},
			{
				"t": "Face ID",
				"p": 20
			},
			{
				"t": "Camera",
				"p": 14
			},
			{
				"t": "Do Not Disturb",
				"p": 11
			},
			{
				"t": "Snap streaks",
				"p": 8
			},
			{
				"t": "AirDrop",
				"p": 7
			},
			{
				"t": "Screen recording",
				"p": 4
			},
			{
				"t": "Dark mode",
				"p": 3
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a thing that makes something \"cringe\"",
		"ans": [
			{
				"t": "Trying too hard",
				"p": 31
			},
			{
				"t": "Millennial humor",
				"p": 23
			},
			{
				"t": "Parents on TikTok",
				"p": 14
			},
			{
				"t": "Old memes",
				"p": 9
			},
			{
				"t": "Talking about your crush",
				"p": 6
			},
			{
				"t": "Cheesy pickup lines",
				"p": 5
			},
			{
				"t": "Fake deep quotes",
				"p": 4
			},
			{
				"t": "Dancing in public",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a Gen Alpha slang word",
		"ans": [
			{
				"t": "Skibidi",
				"p": 31
			},
			{
				"t": "Rizz",
				"p": 19
			},
			{
				"t": "Six seven",
				"p": 15,
				"alt": "67"
			},
			{
				"t": "Sigma",
				"p": 11
			},
			{
				"t": "Ohio",
				"p": 4
			},
			{
				"t": "Fanum tax",
				"p": 3
			},
			{
				"t": "Aura",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a Roblox game",
		"ans": [
			{
				"t": "Adopt Me!",
				"p": 29
			},
			{
				"t": "Brookhaven",
				"p": 22
			},
			{
				"t": "Blox Fruits",
				"p": 12
			},
			{
				"t": "Grow a Garden",
				"p": 9
			},
			{
				"t": "Murder Mystery 2",
				"p": 8
			},
			{
				"t": "Dress to Impress",
				"p": 7
			},
			{
				"t": "Steal a Brainrot",
				"p": 6
			},
			{
				"t": "99 Nights in the Forest",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a YouTuber or streamer kids watch",
		"ans": [
			{
				"t": "MrBeast",
				"p": 30
			},
			{
				"t": "IShowSpeed",
				"p": 19
			},
			{
				"t": "Kai Cenat",
				"p": 16
			},
			{
				"t": "Ryan's World",
				"p": 12
			},
			{
				"t": "Unspeakable",
				"p": 6
			},
			{
				"t": "Preston",
				"p": 5
			},
			{
				"t": "Ms. Rachel",
				"p": 3
			},
			{
				"t": "Jynxzi",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a kids' show",
		"ans": [
			{
				"t": "Bluey",
				"p": 29
			},
			{
				"t": "Paw Patrol",
				"p": 19
			},
			{
				"t": "Peppa Pig",
				"p": 12
			},
			{
				"t": "Cocomelon",
				"p": 9
			},
			{
				"t": "SpongeBob",
				"p": 8
			},
			{
				"t": "Miraculous Ladybug",
				"p": 5
			},
			{
				"t": "The Amazing Digital Circus",
				"p": 4
			},
			{
				"t": "Spidey and His Amazing Friends",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a toy or collectible craze",
		"ans": [
			{
				"t": "Labubu",
				"p": 30
			},
			{
				"t": "Squishmallows",
				"p": 23
			},
			{
				"t": "Pop It",
				"p": 14
			},
			{
				"t": "Fidget spinner",
				"p": 10
			},
			{
				"t": "L.O.L. Surprise!",
				"p": 8
			},
			{
				"t": "Pokémon cards",
				"p": 6
			},
			{
				"t": "Slime",
				"p": 5
			},
			{
				"t": "Beyblade X",
				"p": 4
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name something a Gen Alpha kid begs for",
		"ans": [
			{
				"t": "iPad",
				"p": 29
			},
			{
				"t": "Robux",
				"p": 19
			},
			{
				"t": "V-Bucks",
				"p": 16
			},
			{
				"t": "A phone",
				"p": 10
			},
			{
				"t": "Nintendo Switch 2",
				"p": 5
			},
			{
				"t": "Labubu",
				"p": 4
			},
			{
				"t": "Prime drink",
				"p": 3
			},
			{
				"t": "Stanley cup",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a snack or drink Gen Alpha hypes",
		"ans": [
			{
				"t": "Prime",
				"p": 30
			},
			{
				"t": "Takis",
				"p": 22
			},
			{
				"t": "Feastables",
				"p": 16
			},
			{
				"t": "Dubai chocolate",
				"p": 11
			},
			{
				"t": "Starbucks cake pop",
				"p": 9,
				"alt": "pink drink"
			},
			{
				"t": "Lunchly",
				"p": 3
			},
			{
				"t": "Hot Cheetos",
				"p": 2
			},
			{
				"t": "Grimace Shake",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a video game Gen Alpha plays",
		"ans": [
			{
				"t": "Roblox",
				"p": 31
			},
			{
				"t": "Minecraft",
				"p": 20
			},
			{
				"t": "Fortnite",
				"p": 13
			},
			{
				"t": "Mario Kart",
				"p": 8
			},
			{
				"t": "Gorilla Tag",
				"p": 5
			},
			{
				"t": "Pokémon",
				"p": 4
			},
			{
				"t": "Brawl Stars",
				"p": 3
			},
			{
				"t": "Animal Crossing",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name an \"Italian brainrot\" or meme character",
		"ans": [
			{
				"t": "Tung Tung Tung Sahur",
				"p": 30
			},
			{
				"t": "Tralalero Tralala",
				"p": 23
			},
			{
				"t": "Ballerina Cappuccina",
				"p": 15
			},
			{
				"t": "Bombardiro Crocodilo",
				"p": 9
			},
			{
				"t": "Skibidi Toilet",
				"p": 8
			},
			{
				"t": "Brr Brr Patapim",
				"p": 7
			},
			{
				"t": "Chimpanzini Bananini",
				"p": 3
			},
			{
				"t": "Lirili Larila",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a movie Gen Alpha kids loved",
		"ans": [
			{
				"t": "KPop Demon Hunters",
				"p": 32
			},
			{
				"t": "A Minecraft Movie",
				"p": 22
			},
			{
				"t": "Frozen",
				"p": 14,
				"alt": "Frozen II"
			},
			{
				"t": "Encanto",
				"p": 8
			},
			{
				"t": "Moana",
				"p": 6,
				"alt": "Moana 2"
			},
			{
				"t": "Inside Out 2",
				"p": 5
			},
			{
				"t": "The Super Mario Bros. Movie",
				"p": 4
			},
			{
				"t": "Wicked",
				"p": 3
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a singer Gen Alpha listens to",
		"ans": [
			{
				"t": "Taylor Swift",
				"p": 31
			},
			{
				"t": "Sabrina Carpenter",
				"p": 21
			},
			{
				"t": "Olivia Rodrigo",
				"p": 12
			},
			{
				"t": "Huntr/x (KPop Demon Hunters)",
				"p": 11
			},
			{
				"t": "Billie Eilish",
				"p": 9
			},
			{
				"t": "Bad Bunny",
				"p": 5
			},
			{
				"t": "Ice Spice",
				"p": 4
			},
			{
				"t": "JoJo Siwa",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a reason a Gen Alpha kid has a meltdown",
		"ans": [
			{
				"t": "Screen time is over",
				"p": 30,
				"alt": "iPad taken"
			},
			{
				"t": "Wi-Fi is down",
				"p": 19
			},
			{
				"t": "Lost a game",
				"p": 15
			},
			{
				"t": "No Robux",
				"p": 10
			},
			{
				"t": "Bedtime",
				"p": 7
			},
			{
				"t": "Wrong snack",
				"p": 4
			},
			{
				"t": "Sibling took their stuff",
				"p": 3
			},
			{
				"t": "Homework",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a Fortnite emote or dance",
		"ans": [
			{
				"t": "The Floss",
				"p": 31
			},
			{
				"t": "Default Dance",
				"p": 22
			},
			{
				"t": "Orange Justice",
				"p": 12
			},
			{
				"t": "Take the L",
				"p": 10
			},
			{
				"t": "The Griddy",
				"p": 6
			},
			{
				"t": "Electro Shuffle",
				"p": 5
			},
			{
				"t": "Hype",
				"p": 4
			},
			{
				"t": "Gangnam Style",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name what Gen Alpha kids want to be when they grow up",
		"ans": [
			{
				"t": "YouTuber",
				"p": 32
			},
			{
				"t": "Gamer",
				"p": 19,
				"alt": "streamer"
			},
			{
				"t": "Doctor",
				"p": 12
			},
			{
				"t": "NBA",
				"p": 11,
				"alt": "NFL player"
			},
			{
				"t": "Veterinarian",
				"p": 8
			},
			{
				"t": "Influencer",
				"p": 5
			},
			{
				"t": "Teacher",
				"p": 4
			},
			{
				"t": "Astronaut",
				"p": 3
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a famous streamer",
		"ans": [
			{
				"t": "IShowSpeed",
				"p": 33
			},
			{
				"t": "Kai Cenat",
				"p": 23
			},
			{
				"t": "Ninja",
				"p": 16
			},
			{
				"t": "Jynxzi",
				"p": 12
			},
			{
				"t": "CaseOh",
				"p": 8
			},
			{
				"t": "Duke Dennis",
				"p": 6
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name something in a Gen Alpha kid's backpack",
		"ans": [
			{
				"t": "Chromebook",
				"p": 32,
				"alt": "iPad"
			},
			{
				"t": "Stanley",
				"p": 23,
				"alt": "water bottle"
			},
			{
				"t": "Squishmallow or Labubu keychain",
				"p": 16
			},
			{
				"t": "Snacks",
				"p": 8
			},
			{
				"t": "Fidget toy",
				"p": 6
			},
			{
				"t": "Phone",
				"p": 5
			},
			{
				"t": "Pencil case",
				"p": 4
			},
			{
				"t": "Headphones",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a word Gen Alpha uses for something bad",
		"ans": [
			{
				"t": "Mid",
				"p": 29
			},
			{
				"t": "Cringe",
				"p": 23
			},
			{
				"t": "Ohio",
				"p": 15
			},
			{
				"t": "Cooked",
				"p": 9
			},
			{
				"t": "L",
				"p": 6
			},
			{
				"t": "NPC",
				"p": 5
			},
			{
				"t": "Sus",
				"p": 4
			},
			{
				"t": "Skibidi",
				"p": 3
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name something Gen Alpha thinks is \"old\"",
		"ans": [
			{
				"t": "Facebook",
				"p": 32
			},
			{
				"t": "Landline phone",
				"p": 23
			},
			{
				"t": "DVDs",
				"p": 14
			},
			{
				"t": "Cash",
				"p": 11
			},
			{
				"t": "Email",
				"p": 8
			},
			{
				"t": "Crying-laughing emoji",
				"p": 4
			},
			{
				"t": "Cable TV",
				"p": 3
			},
			{
				"t": "Millennials",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a Bluey character",
		"ans": [
			{
				"t": "Bluey",
				"p": 31
			},
			{
				"t": "Bingo",
				"p": 22
			},
			{
				"t": "Bandit",
				"p": 12,
				"alt": "Dad"
			},
			{
				"t": "Chilli",
				"p": 9,
				"alt": "Mum"
			},
			{
				"t": "Muffin",
				"p": 6
			},
			{
				"t": "Socks",
				"p": 5
			},
			{
				"t": "Uncle Stripe",
				"p": 4
			},
			{
				"t": "Mackenzie",
				"p": 3
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a Pokémon",
		"ans": [
			{
				"t": "Pikachu",
				"p": 33
			},
			{
				"t": "Charizard",
				"p": 21
			},
			{
				"t": "Eevee",
				"p": 12
			},
			{
				"t": "Mewtwo",
				"p": 11
			},
			{
				"t": "Bulbasaur",
				"p": 7
			},
			{
				"t": "Squirtle",
				"p": 6
			},
			{
				"t": "Gengar",
				"p": 5
			},
			{
				"t": "Lucario",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name something parents limit for Gen Alpha",
		"ans": [
			{
				"t": "Screen time",
				"p": 29
			},
			{
				"t": "Sugar",
				"p": 21
			},
			{
				"t": "YouTube",
				"p": 15
			},
			{
				"t": "Robux",
				"p": 12,
				"alt": "in-game spending"
			},
			{
				"t": "Bedtime",
				"p": 7
			},
			{
				"t": "Phone",
				"p": 5
			},
			{
				"t": "Video games",
				"p": 4
			},
			{
				"t": "TikTok",
				"p": 3
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a hot gift for kids right now",
		"ans": [
			{
				"t": "Nintendo Switch 2",
				"p": 30
			},
			{
				"t": "Labubu",
				"p": 23
			},
			{
				"t": "iPad",
				"p": 14
			},
			{
				"t": "Pokémon cards",
				"p": 11
			},
			{
				"t": "Squishmallows",
				"p": 5
			},
			{
				"t": "Lego",
				"p": 4
			},
			{
				"t": "Robux gift card",
				"p": 3
			},
			{
				"t": "Meta Quest",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name something Gen Alpha kids yell randomly",
		"ans": [
			{
				"t": "\"Six seven!\"",
				"p": 29
			},
			{
				"t": "\"Skibidi!\"",
				"p": 20
			},
			{
				"t": "\"SIUUU!\"",
				"p": 15
			},
			{
				"t": "\"Let him cook!\"",
				"p": 12
			},
			{
				"t": "\"Sigma!\"",
				"p": 8
			},
			{
				"t": "\"W rizz!\"",
				"p": 7
			},
			{
				"t": "\"Bro thinks he's...\"",
				"p": 3
			},
			{
				"t": "\"It's corn!\"",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a way Gen Alpha kids \"mog\" or flex",
		"ans": [
			{
				"t": "Mewing",
				"p": 29,
				"alt": "jawline"
			},
			{
				"t": "Aura points",
				"p": 21
			},
			{
				"t": "New shoes",
				"p": 14,
				"alt": "drip"
			},
			{
				"t": "Rare Roblox pets",
				"p": 11
			},
			{
				"t": "Skins",
				"p": 6,
				"alt": "emotes"
			},
			{
				"t": "Labubu collection",
				"p": 5
			},
			{
				"t": "Stanley cup collection",
				"p": 4
			},
			{
				"t": "Phone or AirPods",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name something a Gen Alpha kid does on an iPad",
		"ans": [
			{
				"t": "Watch YouTube",
				"p": 30
			},
			{
				"t": "Play Roblox",
				"p": 23
			},
			{
				"t": "Play Minecraft",
				"p": 15
			},
			{
				"t": "Toca Boca",
				"p": 8
			},
			{
				"t": "Draw",
				"p": 7
			},
			{
				"t": "FaceTime",
				"p": 5
			},
			{
				"t": "Homework",
				"p": 4
			},
			{
				"t": "Watch Bluey",
				"p": 2,
				"alt": "cartoons"
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a Gen Alpha word for something cool or impressive",
		"ans": [
			{
				"t": "Aura",
				"p": 33
			},
			{
				"t": "Sigma",
				"p": 23
			},
			{
				"t": "W",
				"p": 13
			},
			{
				"t": "Goated",
				"p": 9
			},
			{
				"t": "Fire",
				"p": 6
			},
			{
				"t": "Valid",
				"p": 5
			},
			{
				"t": "Bussin'",
				"p": 4
			},
			{
				"t": "Slay",
				"p": 3
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a gadget every Gen Alpha kid wants",
		"ans": [
			{
				"t": "iPad",
				"p": 30,
				"alt": "tablet"
			},
			{
				"t": "Nintendo Switch",
				"p": 19
			},
			{
				"t": "Phone",
				"p": 12
			},
			{
				"t": "AirPods",
				"p": 11,
				"alt": "wireless headphones"
			},
			{
				"t": "Apple Watch",
				"p": 6,
				"alt": "smartwatch"
			},
			{
				"t": "VR headset",
				"p": 5,
				"alt": "Meta Quest"
			},
			{
				"t": "Gaming PC",
				"p": 3
			},
			{
				"t": "Chromebook",
				"p": 2
			}
		]
	},
	{
		"era": "alpha",
		"q": "Name a word Gen Alpha uses that parents don't understand",
		"ans": [
			{
				"t": "Skibidi",
				"p": 33
			},
			{
				"t": "Rizz",
				"p": 19
			},
			{
				"t": "Six seven",
				"p": 9,
				"alt": "6-7"
			},
			{
				"t": "Delulu",
				"p": 8
			},
			{
				"t": "Lore",
				"p": 6
			},
			{
				"t": "Fanum tax",
				"p": 5
			},
			{
				"t": "Mewing",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a hair product every Black household had in the '90s",
		"ans": [
			{
				"t": "Blue Magic",
				"p": 33
			},
			{
				"t": "Pink Lotion",
				"p": 22,
				"alt": "Luster's Pink"
			},
			{
				"t": "Eco Styler gel",
				"p": 15
			},
			{
				"t": "Just for Me relaxer",
				"p": 8
			},
			{
				"t": "Murray's pomade",
				"p": 7
			},
			{
				"t": "Dax",
				"p": 6
			},
			{
				"t": "Sulfur8",
				"p": 5
			},
			{
				"t": "Doo Gro",
				"p": 4
			}
		]
	},
	{
		"era": "genz",
		"q": "Name a Black-owned hair care brand",
		"ans": [
			{
				"t": "Mielle Organics",
				"p": 31
			},
			{
				"t": "SheaMoisture",
				"p": 23
			},
			{
				"t": "Carol's Daughter",
				"p": 13
			},
			{
				"t": "Pattern Beauty",
				"p": 9
			},
			{
				"t": "Camille Rose",
				"p": 8
			},
			{
				"t": "The Mane Choice",
				"p": 6
			},
			{
				"t": "TGIN",
				"p": 3
			},
			{
				"t": "Taliah Waajid",
				"p": 2
			}
		]
	},
	{
		"era": "mil",
		"q": "Name a Black-owned natural hair brand from the 2010s natural hair movement",
		"ans": [
			{
				"t": "Carol's Daughter",
				"p": 29
			},
			{
				"t": "Camille Rose",
				"p": 19
			},
			{
				"t": "Kinky-Curly",
				"p": 12
			},
			{
				"t": "Eden BodyWorks",
				"p": 9
			},
			{
				"t": "Jane Carter Solution",
				"p": 8
			},
			{
				"t": "Oyin Handmade",
				"p": 6
			},
			{
				"t": "Design Essentials",
				"p": 5
			},
			{
				"t": "Curls",
				"p": 4
			}
		]
	}
];
// src/games/feud/rules.ts
var ROUND_OPTIONS$4 = [4, 6];
var ERA_OPTIONS = [
	"rotate",
	"mil",
	"genz",
	"alpha"
];
var LEVELS$2 = [
	"medium",
	"challenging",
	"hard"
];
/** Answers on the board and strikes allowed, by difficulty. */
var BOARD = {
	medium: {
		answers: 6,
		strikes: 3
	},
	challenging: {
		answers: 7,
		strikes: 3
	},
	hard: {
		answers: 8,
		strikes: 2
	}
};
var surveyOf = (s) => SURVEYS[s.deck[s.idx]];
var boardSize = (s) => Math.min(BOARD[s.level].answers, surveyOf(s).ans.length);
var strikeLimit = (s) => BOARD[s.level].strikes;
/** Second-to-last round pays double, the last triple. */
function multOf(s) {
	if (s.total >= 3 && s.idx === s.total - 1) return 3;
	if (s.total >= 3 && s.idx === s.total - 2) return 2;
	return 1;
}
var atOf$4 = (s) => `${s.idx}:${s.phase}:${s.found.filter((f) => f !== null).length}:${s.strikes}`;
function buildDeck$2(era, total, rng) {
	const byEra = (e) => shuffle$2(SURVEYS.flatMap((x, i) => x.era === e ? [i] : []), rng);
	if (era !== "rotate") return byEra(era).slice(0, total);
	const piles = shuffle$2([
		"mil",
		"genz",
		"alpha"
	], rng).map(byEra);
	return Array.from({ length: total }, (_, i) => piles[i % 3][Math.floor(i / 3)]);
}
function createState$14(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Era Feud needs 2–4 players");
	const total = ROUND_OPTIONS$4.includes(options.rounds) ? options.rounds : 4;
	const era = ERA_OPTIONS.includes(options.era) ? options.era : "rotate";
	const s = {
		players,
		level: LEVELS$2.includes(options.level) ? options.level : "medium",
		deck: buildDeck$2(era, total, rng),
		total,
		idx: 0,
		phase: "faceoff",
		found: [],
		bank: 0,
		controller: null,
		strikes: 0,
		misses: [],
		guesses: Array.from({ length: players }, () => null),
		order: [],
		scores: Array.from({ length: players }, () => 0),
		last: null,
		result: { kind: "playing" }
	};
	return {
		...s,
		found: Array.from({ length: boardSize(s) }, () => null)
	};
}
var words = (t) => t.split(" ").filter(Boolean);
var digits = (t) => t.match(/\d+/g)?.join(" ") ?? "";
var contains = (big, small) => small.length > 0 && big.some((_, i) => small.every((w, j) => big[i + j] === w));
function forms$1(t, alt) {
	const base = [
		t,
		t.replace(/\(.*?\)/g, ""),
		...(t.match(/\((.*?)\)/g) ?? []).map((m) => m.slice(1, -1)),
		...alt ? alt.split(/[,/]/) : []
	];
	return [...new Set(base.map(norm).filter(Boolean))];
}
/** How well a typed answer matches a board answer: 2 = the answer itself, 1 = clearly part of it, 0 = no. */
function matchLevel(text, t, alt) {
	const g = norm(text);
	if (!g) return 0;
	let best = 0;
	for (const f of forms$1(t, alt)) {
		if (digits(g) !== digits(f)) continue;
		if (closeEnough(g, f)) return 2;
		const gw = words(g);
		const fw = words(f);
		if (g.replace(/ /g, "").length >= 4 && contains(fw, gw) && g.length * 2 >= f.length || f.replace(/ /g, "").length >= 4 && contains(gw, fw) && gw.length <= fw.length + 3) best = 1;
	}
	return best;
}
/** The board answer a typed answer names: the best match, the highest on the board first. */
function findAnswer(s, text, includeFound = false) {
	const ans = surveyOf(s).ans.slice(0, boardSize(s));
	let pick = -1;
	let level = 0;
	ans.forEach((a, i) => {
		if (!includeFound && s.found[i] !== null && s.found[i] !== void 0) return;
		const m = matchLevel(text, a.t, a.alt);
		if (m > level) {
			level = m;
			pick = i;
		}
	});
	return pick;
}
var seatsOf$1 = (s) => Array.from({ length: s.players }, (_, i) => i);
var stealers = (s) => seatsOf$1(s).filter((i) => i !== s.controller);
function waiting$3(s) {
	if (s.result.kind !== "playing") return [];
	if (s.phase === "play") return s.controller === null ? [] : [s.controller];
	return (s.phase === "faceoff" ? seatsOf$1(s) : stealers(s)).filter((i) => !s.order.includes(i));
}
function reveal$2(s, i, seat) {
	const p = surveyOf(s).ans[i].p * multOf(s);
	return {
		...s,
		found: s.found.map((f, j) => j === i ? seat : f),
		bank: s.bank + p
	};
}
var cleared = (s) => s.found.every((f) => f !== null);
function endRound$3(s, winner, how, events) {
	const scores = s.scores.map((n, i) => i === winner ? n + s.bank : n);
	const last = {
		survey: s.deck[s.idx],
		found: s.found,
		winner,
		bank: s.bank,
		how,
		mult: multOf(s)
	};
	events.push({
		kind: "round",
		winner,
		how
	});
	const base = {
		...s,
		scores,
		last,
		phase: "faceoff",
		bank: 0,
		controller: null,
		strikes: 0,
		misses: [],
		guesses: s.guesses.map(() => null),
		order: []
	};
	if (s.idx + 1 >= s.total) {
		const best = Math.max(...scores);
		const winners = seatsOf$1(s).filter((i) => scores[i] === best);
		events.push({
			kind: "win",
			winners
		});
		return {
			...base,
			result: {
				kind: "won",
				winners
			}
		};
	}
	const next = {
		...base,
		idx: s.idx + 1
	};
	return {
		...next,
		found: Array.from({ length: boardSize(next) }, () => null)
	};
}
function settleFaceoff(s, events) {
	let next = s;
	let best = 1e400;
	let controller = null;
	const order = [...s.order, ...seatsOf$1(s).filter((i) => !s.order.includes(i))];
	for (const seat of order) {
		const text = s.guesses[seat];
		if (!text) continue;
		const i = findAnswer(next, text);
		if (i < 0) {
			const dup = findAnswer(next, text, true);
			if (dup >= 0 && dup < best) {
				best = dup;
				controller = seat;
			}
			continue;
		}
		next = reveal$2(next, i, seat);
		events.push({
			kind: "hit",
			seat,
			answer: i
		});
		if (i < best) {
			best = i;
			controller = seat;
		}
	}
	if (controller === null) controller = s.idx % s.players;
	next = {
		...next,
		phase: "play",
		controller,
		guesses: s.guesses.map(() => null),
		order: []
	};
	events.push({
		kind: "control",
		seat: controller
	});
	return cleared(next) ? endRound$3(next, controller, "clear", events) : next;
}
function settleSteal(s, events) {
	for (const seat of s.order) {
		const i = findAnswer(s, s.guesses[seat] ?? "");
		if (i >= 0) {
			events.push({
				kind: "hit",
				seat,
				answer: i
			});
			return endRound$3(reveal$2(s, i, seat), seat, "steal", events);
		}
	}
	return endRound$3(s, s.controller, "held", events);
}
function strike(s, miss, events) {
	const next = {
		...s,
		strikes: s.strikes + 1,
		misses: [...s.misses, miss]
	};
	events.push({
		kind: "strike",
		count: next.strikes
	});
	return next.strikes >= strikeLimit(s) ? {
		...next,
		phase: "steal",
		order: [],
		guesses: s.guesses.map(() => null)
	} : next;
}
function canMove$6(s, seat) {
	return waiting$3(s).includes(seat);
}
function legalMoves$13(s, seat) {
	if (!canMove$6(s, seat)) return [];
	return surveyOf(s).ans.slice(0, boardSize(s)).filter((_, i) => s.found[i] === null).map((a) => ({
		kind: "guess",
		text: a.t
	}));
}
function applyMove$16(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (move?.at !== void 0 && move.at !== atOf$4(state)) throw new Error("Too late, the board moved on.");
	if (!canMove$6(state, seat)) throw new Error(state.phase === "play" ? "It’s not your turn." : "You already locked in.");
	if (move?.kind !== "guess" || typeof move.text !== "string") throw new Error("Type an answer.");
	const text = move.text.replace(/\s+/g, " ").trim().slice(0, 60);
	if (!norm(text)) throw new Error("Type an answer.");
	const events = [];
	if (state.phase === "play") {
		const i = findAnswer(state, text);
		if (i < 0 && findAnswer(state, text, true) >= 0) throw new Error("That one’s already on the board.");
		if (i < 0) return {
			state: strike(state, text, events),
			events
		};
		const s = reveal$2(state, i, seat);
		events.push({
			kind: "hit",
			seat,
			answer: i
		});
		return {
			state: cleared(s) ? endRound$3(s, seat, "clear", events) : s,
			events
		};
	}
	const s = {
		...state,
		guesses: state.guesses.map((g, i) => i === seat ? text : g),
		order: [...state.order, seat]
	};
	events.push({
		kind: "locked",
		seat
	});
	if (waiting$3(s).length) return {
		state: s,
		events
	};
	return {
		state: s.phase === "faceoff" ? settleFaceoff(s, events) : settleSteal(s, events),
		events
	};
}
/** Time is up: a face-off or steal goes with the answers that are in; in play it is a strike. */
function onTimeout$13(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	if (state.phase === "faceoff") return {
		state: settleFaceoff(state, events),
		events
	};
	if (state.phase === "steal") return {
		state: settleSteal(state, events),
		events
	};
	return {
		state: strike(state, "⏱ out of time", events),
		events
	};
}
/** The computer knows the popular answers some of the time. */
function chooseMove$14(s, _seat, level, rng) {
	const at = atOf$4(s);
	const open = legalMoves$13(s, _seat);
	const odds = level === "simple" ? .45 : .7;
	if (open.length && rng() < odds) return {
		...open[Math.min(open.length - 1, Math.floor(rng() * rng() * open.length))],
		at
	};
	const shown = new Set(surveyOf(s).ans.map((a) => norm(a.t)));
	const other = SURVEYS.flatMap((x) => x.ans.map((a) => a.t)).filter((t) => !shown.has(norm(t)) && findAnswer(s, t, true) < 0);
	return {
		kind: "guess",
		text: other[randomInt(rng, other.length)] ?? "Pass",
		at
	};
}
var feudRules = {
	id: "feud",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$14(players, options ?? {}, rng),
	currentSeat: (s) => waiting$3(s)[0] ?? null,
	canMove: canMove$6,
	turnKey: (s) => atOf$4(s),
	legalMoves: legalMoves$13,
	applyMove: (s, seat, move) => applyMove$16(s, seat, move),
	onTimeout: (s) => onTimeout$13(s),
	status: (s) => s.result,
	chooseMove: chooseMove$14
};
/** Hide other players' face-off and steal answers until they are scored. */
function redactFeud(s, seat, over) {
	if (over) return s;
	return {
		...s,
		guesses: s.guesses.map((g, i) => i === seat ? g : null)
	};
}
// src/games/bluff/prompts.ts
var PROMPTS = [
	{
		"v": 400,
		"cat": "Original Names",
		"q": "Before it was called Google, the search engine was named ___",
		"a": "BackRub",
		"fakes": ["SearchMonkey", "PageRank Plus"]
	},
	{
		"v": 400,
		"cat": "Original Names",
		"q": "When Pepsi was first sold in 1893 it was called ___",
		"a": "Brad's Drink",
		"fakes": ["Caleb's Cola", "Pep-Up Tonic"]
	},
	{
		"v": 600,
		"cat": "Original Names",
		"q": "Before Instagram, Kevin Systrom's check-in app was called ___",
		"a": "Burbn",
		"fakes": ["Snapster", "PicPost"]
	},
	{
		"v": 200,
		"cat": "Original Names",
		"q": "Nintendo was founded in 1889 to make ___",
		"a": "playing cards",
		"fakes": ["rice cookers", "silk umbrellas"]
	},
	{
		"v": 400,
		"cat": "Original Names",
		"q": "Twitter's original name in 2006 was ___",
		"a": "twttr",
		"fakes": ["Chirpr", "StatusCast"]
	},
	{
		"v": 400,
		"cat": "Original Names",
		"q": "Amazon was first incorporated in 1994 under the name ___",
		"a": "Cadabra",
		"fakes": ["BookMagic", "Jungle Inc."]
	},
	{
		"v": 600,
		"cat": "Original Names",
		"q": "When Snapchat launched in 2011 it was called ___",
		"a": "Picaboo",
		"fakes": ["Ghostly", "Vanishr"]
	},
	{
		"v": 600,
		"cat": "Original Names",
		"q": "YouTube's founders first pitched it as a ___",
		"a": "video dating site",
		"fakes": ["pet video contest site", "home shopping channel"]
	},
	{
		"v": 600,
		"cat": "Original Names",
		"q": "Dwayne \"The Rock\" Johnson's first WWF ring name was ___",
		"a": "Rocky Maivia",
		"fakes": ["Dwayne Thunder", "The Samoan Storm"]
	},
	{
		"v": 600,
		"cat": "Original Names",
		"q": "Minecraft's original name was ___",
		"a": "Cave Game",
		"fakes": ["BlockCraft", "Dig & Build"]
	},
	{
		"v": 600,
		"cat": "Original Names",
		"q": "Roblox's original name was ___",
		"a": "DynaBlocks",
		"fakes": ["BrickVerse", "BuildWorld"]
	},
	{
		"v": 200,
		"cat": "Original Names",
		"q": "Mickey Mouse was almost named ___",
		"a": "Mortimer Mouse",
		"fakes": ["Marty Mouse", "Milo Mouse"]
	},
	{
		"v": 200,
		"cat": "Original Names",
		"q": "In Donkey Kong (1981), Mario was simply called ___",
		"a": "Jumpman",
		"fakes": ["Hammer Joe", "Carpenter Bob"]
	},
	{
		"v": 400,
		"cat": "Original Names",
		"q": "Pac-Man's original Japanese name was ___",
		"a": "Puck Man",
		"fakes": ["Chomp-Chan", "Dot Eater"]
	},
	{
		"v": 400,
		"cat": "Original Names",
		"q": "Before \"Twister,\" Milton Bradley's tangle game was going to be called ___",
		"a": "Pretzel",
		"fakes": ["Knots", "Tangle Up"]
	},
	{
		"v": 600,
		"cat": "Original Names",
		"q": "\"Friends\" had the working title ___",
		"a": "Insomnia Cafe",
		"fakes": ["Coffee Talk", "Six Feet Apart"]
	},
	{
		"v": 400,
		"cat": "Original Names",
		"q": "\"Seinfeld\" first aired under the title ___",
		"a": "The Seinfeld Chronicles",
		"fakes": ["Jerry's World", "The Nothing Show"]
	},
	{
		"v": 400,
		"cat": "Original Names",
		"q": "Fortnite's original 2017 mode, before Battle Royale, was ___",
		"a": "Save the World",
		"fakes": ["Zombie Rush", "Team Survival"]
	},
	{
		"v": 200,
		"cat": "Original Names",
		"q": "TikTok merged with the lip-sync app ___ in 2018",
		"a": "Musical.ly",
		"fakes": ["Dubsmash", "Vine"]
	},
	{
		"v": 400,
		"cat": "Name Origins",
		"q": "LEGO comes from Danish words meaning ___",
		"a": "play well",
		"fakes": ["build together", "little bricks"]
	},
	{
		"v": 200,
		"cat": "Name Origins",
		"q": "Nike is named after ___",
		"a": "the Greek goddess of victory",
		"fakes": ["Phil Knight's dog", "a Roman sandal maker"]
	},
	{
		"v": 400,
		"cat": "Name Origins",
		"q": "Häagen-Dazs was founded in ___",
		"a": "the Bronx, New York",
		"fakes": ["Copenhagen, Denmark", "Oslo, Norway"]
	},
	{
		"v": 200,
		"cat": "Name Origins",
		"q": "The \"Q\" in Q-tips stands for ___",
		"a": "Quality",
		"fakes": ["Quick", "Queen"]
	},
	{
		"v": 400,
		"cat": "Name Origins",
		"q": "The two M's in M&M's stand for ___",
		"a": "Mars and Murrie",
		"fakes": ["Milk and Malt", "Melts in your Mouth"]
	},
	{
		"v": 600,
		"cat": "Name Origins",
		"q": "TASER is short for ___",
		"a": "Thomas A. Swift's Electric Rifle",
		"fakes": ["Tactical Arrest Shock Emitting Restraint", "Total Arrest System Electric Rod"]
	},
	{
		"v": 600,
		"cat": "Name Origins",
		"q": "Wi-Fi is short for ___",
		"a": "nothing, it's just a catchy brand name",
		"fakes": ["Wireless Fidelity", "Wide Frequency"]
	},
	{
		"v": 400,
		"cat": "Name Origins",
		"q": "Bluetooth is named after ___",
		"a": "a Viking king",
		"fakes": ["a blue sapphire chip", "an engineer's stained tooth"]
	},
	{
		"v": 200,
		"cat": "Name Origins",
		"q": "Starbucks is named after a character in ___",
		"a": "Moby-Dick",
		"fakes": ["Treasure Island", "The Old Man and the Sea"]
	},
	{
		"v": 200,
		"cat": "Name Origins",
		"q": "Barbie was named after ___",
		"a": "the creator's daughter",
		"fakes": ["a 1950s movie star", "Mattel's first secretary"]
	},
	{
		"v": 400,
		"cat": "Name Origins",
		"q": "Barbie's full name is ___",
		"a": "Barbara Millicent Roberts",
		"fakes": ["Barbara Anne Carlson", "Barbara Jean Hollister"]
	},
	{
		"v": 400,
		"cat": "Name Origins",
		"q": "Winnie the Pooh was named after ___",
		"a": "a black bear at the London Zoo",
		"fakes": ["a honey brand", "a circus bear in Paris"]
	},
	{
		"v": 400,
		"cat": "Name Origins",
		"q": "\"Shrek\" is a German and Yiddish word for ___",
		"a": "fear",
		"fakes": ["swamp", "green giant"]
	},
	{
		"v": 400,
		"cat": "Name Origins",
		"q": "In Swahili, \"Rafiki\" means ___",
		"a": "friend",
		"fakes": ["wise one", "monkey"]
	},
	{
		"v": 200,
		"cat": "Name Origins",
		"q": "In Swahili, \"Simba\" means ___",
		"a": "lion",
		"fakes": ["king", "brave"]
	},
	{
		"v": 600,
		"cat": "Name Origins",
		"q": "\"Tamagotchi\" mashes up the Japanese for \"egg\" and ___",
		"a": "watch",
		"fakes": ["friend", "pocket"]
	},
	{
		"v": 600,
		"cat": "Name Origins",
		"q": "\"Pikachu\" combines Japanese sounds for ___",
		"a": "an electric crackle and a mouse squeak",
		"fakes": ["yellow and cheeks", "lightning and friend"]
	},
	{
		"v": 400,
		"cat": "Name Origins",
		"q": "Rich Uncle Pennybags is the original name of ___",
		"a": "the Monopoly man",
		"fakes": ["the Pringles man", "the Quaker Oats man"]
	},
	{
		"v": 200,
		"cat": "Name Origins",
		"q": "Buzz Lightyear was named after ___",
		"a": "astronaut Buzz Aldrin",
		"fakes": ["a lawnmower brand", "Pixar's first employee"]
	},
	{
		"v": 400,
		"cat": "Name Origins",
		"q": "Woody from Toy Story's last name is ___",
		"a": "Pride",
		"fakes": ["Woodward", "Sheriff"]
	},
	{
		"v": 400,
		"cat": "Name Origins",
		"q": "Scooby-Doo's full name is ___",
		"a": "Scoobert Doo",
		"fakes": ["Scoobius Doo", "Scooby Dooberman"]
	},
	{
		"v": 400,
		"cat": "Name Origins",
		"q": "Shaggy's real first name is ___",
		"a": "Norville",
		"fakes": ["Nathaniel", "Norman"]
	},
	{
		"v": 600,
		"cat": "Name Origins",
		"q": "Cookie Monster once said his real name is ___",
		"a": "Sid",
		"fakes": ["Cecil", "Chester"]
	},
	{
		"v": 600,
		"cat": "Name Origins",
		"q": "Snoop Dogg got the name \"Snoop\" from ___",
		"a": "his mom, who said he looked like Snoopy",
		"fakes": ["a basketball coach", "his habit of snooping in kitchens"]
	},
	{
		"v": 600,
		"cat": "Name Origins",
		"q": "Jamie Foxx chose the first name \"Jamie\" because ___",
		"a": "women were called up first at comedy open mics",
		"fakes": ["it was his grandmother's name", "a casting agent misspelled \"James\""]
	},
	{
		"v": 400,
		"cat": "Name Origins",
		"q": "Mario's full name, per Nintendo's own joke, is ___",
		"a": "Mario Mario",
		"fakes": ["Mario Rossi", "Mario Bianchi"]
	},
	{
		"v": 400,
		"cat": "Weird Words",
		"q": "The dot over a lowercase \"i\" is called a ___",
		"a": "tittle",
		"fakes": ["speck", "dimple"]
	},
	{
		"v": 200,
		"cat": "Weird Words",
		"q": "The plastic tip on a shoelace is called an ___",
		"a": "aglet",
		"fakes": ["eyelock", "endcap"]
	},
	{
		"v": 400,
		"cat": "Weird Words",
		"q": "The groove between your nose and upper lip is the ___",
		"a": "philtrum",
		"fakes": ["cupid's notch", "labial furrow"]
	},
	{
		"v": 400,
		"cat": "Weird Words",
		"q": "The smell of rain on dry ground is called ___",
		"a": "petrichor",
		"fakes": ["terravapor", "geosmia"]
	},
	{
		"v": 400,
		"cat": "Weird Words",
		"q": "\"Defenestration\" means ___",
		"a": "throwing someone out a window",
		"fakes": ["tearing down a fence", "stripping bark from a tree"]
	},
	{
		"v": 600,
		"cat": "Weird Words",
		"q": "\"Borborygmus\" is ___",
		"a": "a rumbling stomach",
		"fakes": ["a nervous eye twitch", "the urge to sneeze in sunlight"]
	},
	{
		"v": 600,
		"cat": "Weird Words",
		"q": "\"Sternutation\" means ___",
		"a": "sneezing",
		"fakes": ["stargazing", "snoring"]
	},
	{
		"v": 600,
		"cat": "Weird Words",
		"q": "An \"ultracrepidarian\" is someone who ___",
		"a": "gives opinions on things they know nothing about",
		"fakes": ["sleeps more than 12 hours a day", "collects old shoes"]
	},
	{
		"v": 600,
		"cat": "Weird Words",
		"q": "\"Lethologica\" is ___",
		"a": "being unable to remember a word",
		"fakes": ["the fear of being forgotten", "talking in your sleep"]
	},
	{
		"v": 400,
		"cat": "Weird Words",
		"q": "\"Cattywampus\" means ___",
		"a": "crooked or askew",
		"fakes": ["a fight between two cats", "a lazy afternoon"]
	},
	{
		"v": 600,
		"cat": "Weird Words",
		"q": "A \"gongoozler\" is someone who ___",
		"a": "idly watches boats on a canal",
		"fakes": ["hits the gong at weddings", "eats too fast"]
	},
	{
		"v": 400,
		"cat": "Weird Words",
		"q": "\"Vexillology\" is the study of ___",
		"a": "flags",
		"fakes": ["bird calls", "annoying people"]
	},
	{
		"v": 600,
		"cat": "Weird Words",
		"q": "In chess, \"zugzwang\" is when ___",
		"a": "every move you can make hurts you",
		"fakes": ["you move your king twice", "you sacrifice your queen on purpose"]
	},
	{
		"v": 400,
		"cat": "Weird Words",
		"q": "The fear of long words is called ___",
		"a": "hippopotomonstrosesquippedaliophobia",
		"fakes": ["lexicomegaphobia", "verbosophobia"]
	},
	{
		"v": 400,
		"cat": "Animal Facts",
		"q": "A group of flamingos is called a ___",
		"a": "flamboyance",
		"fakes": ["blush", "strut"]
	},
	{
		"v": 400,
		"cat": "Animal Facts",
		"q": "A group of owls is called a ___",
		"a": "parliament",
		"fakes": ["council", "hoot"]
	},
	{
		"v": 400,
		"cat": "Animal Facts",
		"q": "A group of porcupines is called a ___",
		"a": "prickle",
		"fakes": ["pincushion", "quiver"]
	},
	{
		"v": 400,
		"cat": "Animal Facts",
		"q": "A baby puffin is called a ___",
		"a": "puffling",
		"fakes": ["puffkin", "pufflet"]
	},
	{
		"v": 200,
		"cat": "Animal Facts",
		"q": "Wombats are famous for their ___ poop",
		"a": "cube-shaped",
		"fakes": ["glow-in-the-dark", "spiral"]
	},
	{
		"v": 400,
		"cat": "Animal Facts",
		"q": "A shrimp's heart is in its ___",
		"a": "head",
		"fakes": ["tail", "back legs"]
	},
	{
		"v": 200,
		"cat": "Animal Facts",
		"q": "An octopus has ___ hearts",
		"a": "three",
		"fakes": ["two", "five"]
	},
	{
		"v": 600,
		"cat": "Animal Facts",
		"q": "Sloths can hold their breath for up to ___",
		"a": "40 minutes",
		"fakes": ["4 minutes", "2 hours"]
	},
	{
		"v": 400,
		"cat": "Animal Facts",
		"q": "Botanically, bananas count as ___ but strawberries do not",
		"a": "berries",
		"fakes": ["nuts", "grasses"]
	},
	{
		"v": 200,
		"cat": "True Stories",
		"q": "In 1932, Australia's army fought a \"war\" against ___ and lost",
		"a": "emus",
		"fakes": ["kangaroos", "rabbits"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "Abraham Lincoln is in the National ___ Hall of Fame",
		"a": "Wrestling",
		"fakes": ["Chess", "Axe-Throwing"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "After he died, the Frisbee's inventor had his ashes made into ___",
		"a": "Frisbees",
		"fakes": ["a statue", "a diamond"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "In the 1830s, ketchup was sold as ___",
		"a": "medicine",
		"fakes": ["hair dye", "rust remover"]
	},
	{
		"v": 200,
		"cat": "True Stories",
		"q": "The Statue of Liberty was originally ___ colored",
		"a": "shiny copper (brown)",
		"fakes": ["white", "gold"]
	},
	{
		"v": 600,
		"cat": "True Stories",
		"q": "In summer heat, the Eiffel Tower can grow about ___ taller",
		"a": "6 inches",
		"fakes": ["3 feet", "1 inch"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "Mister Rogers changed into sneakers on set because ___",
		"a": "they were quieter on the studio floor",
		"fakes": ["of doctor's orders for flat feet", "he lost a bet with a crew member"]
	},
	{
		"v": 200,
		"cat": "True Stories",
		"q": "Before acting, Harrison Ford worked as a ___",
		"a": "carpenter",
		"fakes": ["lifeguard", "taxi driver"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "Before fame, Brad Pitt dressed up as a giant ___ for El Pollo Loco",
		"a": "chicken",
		"fakes": ["hot dog", "taco"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "Before fame, Chris Pratt was ___",
		"a": "homeless, living in a van in Maui",
		"fakes": ["a Navy SEAL trainee", "a rodeo clown"]
	},
	{
		"v": 600,
		"cat": "True Stories",
		"q": "Ice Cube studied ___ before rap took off",
		"a": "architectural drafting",
		"fakes": ["accounting", "culinary arts"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "Will Smith got the nickname \"Prince\" from ___",
		"a": "a teacher, for charming his way out of trouble",
		"fakes": ["Quincy Jones", "DJ Jazzy Jeff"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "SpongeBob's creator Stephen Hillenburg used to be a ___",
		"a": "marine biology teacher",
		"fakes": ["fishing boat captain", "sushi chef"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "The Simpsons are yellow so that ___",
		"a": "channel-surfers would stop and look",
		"fakes": ["yellow ink was cheapest", "the creator is colorblind"]
	},
	{
		"v": 600,
		"cat": "True Stories",
		"q": "Big Bird is officially ___ tall",
		"a": "8 feet 2 inches",
		"fakes": ["6 feet 4 inches", "10 feet even"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "In Sesame Street's first season, Oscar the Grouch was ___",
		"a": "orange",
		"fakes": ["purple", "blue"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "The first Kermit was made from ___",
		"a": "Jim Henson's mother's old coat",
		"fakes": ["a green bath towel", "a felt Christmas stocking"]
	},
	{
		"v": 600,
		"cat": "True Stories",
		"q": "The first Pokémon ever designed was ___",
		"a": "Rhydon",
		"fakes": ["Bulbasaur", "Mew"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "MrBeast's first big viral video was him counting to ___",
		"a": "100,000",
		"fakes": ["1 million", "50,000"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "Among Us came out in ___ but did not blow up until 2020",
		"a": "2018",
		"fakes": ["2016", "2019"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "Usain Bolt's go-to meal at the 2008 Beijing Olympics was ___",
		"a": "Chicken McNuggets",
		"fakes": ["jerk chicken", "ackee and saltfish"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "The Jamaican bobsled team made its Olympic debut in ___",
		"a": "1988, in Calgary",
		"fakes": ["1992, in Albertville", "1984, in Sarajevo"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "Jamaica's national bird is the ___",
		"a": "doctor bird",
		"fakes": ["John Crow", "green parrot"]
	},
	{
		"v": 600,
		"cat": "True Stories",
		"q": "Bob Marley was buried with ___",
		"a": "his red Gibson guitar",
		"fakes": ["his first vinyl record", "a sack of Blue Mountain coffee"]
	},
	{
		"v": 200,
		"cat": "True Stories",
		"q": "The Hollywood sign originally read ___",
		"a": "HOLLYWOODLAND",
		"fakes": ["HOLLYWOOD STUDIOS", "HOLLYWOOD HILLS"]
	},
	{
		"v": 400,
		"cat": "True Stories",
		"q": "The Friends theme song was performed by ___",
		"a": "The Rembrandts",
		"fakes": ["Hootie & the Blowfish", "Matchbox Twenty"]
	},
	{
		"v": 600,
		"cat": "True Stories",
		"q": "Ronald McDonald was first played on TV by ___",
		"a": "Willard Scott",
		"fakes": ["Bob Barker", "Johnny Carson"]
	},
	{
		"v": 600,
		"cat": "True Stories",
		"q": "Pringles inventor Fredric Baur ___",
		"a": "had some of his ashes buried in a Pringles can",
		"fakes": ["named his son Pringle", "ate a can every day for 50 years"]
	},
	{
		"v": 600,
		"cat": "True Stories",
		"q": "In its first year (1886), Coca-Cola sold about ___ a day",
		"a": "9 drinks",
		"fakes": ["900 bottles", "90 glasses"]
	},
	{
		"v": 400,
		"cat": "First Things",
		"q": "The first thing ever sold on eBay (1995) was ___",
		"a": "a broken laser pointer",
		"fakes": ["a Pez dispenser", "a used Beanie Baby"]
	},
	{
		"v": 200,
		"cat": "First Things",
		"q": "The first video ever uploaded to YouTube showed ___",
		"a": "a guy at the zoo with elephants",
		"fakes": ["a cat playing piano", "a skateboarding dog"]
	},
	{
		"v": 200,
		"cat": "First Things",
		"q": "The first music video ever played on MTV was ___",
		"a": "Video Killed the Radio Star",
		"fakes": ["Thriller", "Money for Nothing"]
	},
	{
		"v": 400,
		"cat": "First Things",
		"q": "The famous 1999 emoji set was made for ___",
		"a": "a Japanese phone company",
		"fakes": ["the first iPhone", "AOL Instant Messenger"]
	},
	{
		"v": 200,
		"cat": "First Things",
		"q": "Tetris was created in 1984 in ___",
		"a": "the Soviet Union",
		"fakes": ["Japan", "Finland"]
	},
	{
		"v": 400,
		"cat": "First Things",
		"q": "The first text message ever (1992) said ___",
		"a": "Merry Christmas",
		"fakes": ["Hello World", "Can you hear me now?"]
	},
	{
		"v": 400,
		"cat": "First Things",
		"q": "The world's first webcam (1991) watched ___",
		"a": "a coffee pot",
		"fakes": ["a fish tank", "a parking lot"]
	},
	{
		"v": 400,
		"cat": "First Things",
		"q": "The first computer \"bug\" (1947) was ___",
		"a": "a real moth stuck in a relay",
		"fakes": ["a cockroach in a keyboard", "a spider in a monitor"]
	},
	{
		"v": 400,
		"cat": "First Things",
		"q": "Apple's very first logo showed ___",
		"a": "Isaac Newton under an apple tree",
		"fakes": ["a rainbow apple", "Adam and Eve"]
	},
	{
		"v": 400,
		"cat": "First Things",
		"q": "The original iPhone (2007) had no ___",
		"a": "App Store",
		"fakes": ["touch keyboard", "headphone jack"]
	},
	{
		"v": 400,
		"cat": "First Things",
		"q": "Mr. Potato Head was the first toy ever ___",
		"a": "advertised on TV",
		"fakes": ["sold at McDonald's", "sold in a vending machine"]
	},
	{
		"v": 400,
		"cat": "Accidental Inventions",
		"q": "Play-Doh was first sold as ___",
		"a": "wallpaper cleaner",
		"fakes": ["modeling clay for dentists", "bread dough"]
	},
	{
		"v": 400,
		"cat": "Accidental Inventions",
		"q": "Bubble Wrap was first meant to be ___",
		"a": "textured wallpaper",
		"fakes": ["pool insulation", "spacesuit padding"]
	},
	{
		"v": 600,
		"cat": "Accidental Inventions",
		"q": "The Slinky was invented by a naval engineer working on ___",
		"a": "springs to steady ship instruments",
		"fakes": ["a better mattress spring", "a toy for his son"]
	},
	{
		"v": 400,
		"cat": "Accidental Inventions",
		"q": "Kleenex was first sold as ___",
		"a": "a makeup remover",
		"fakes": ["a coffee filter", "a camera lens wipe"]
	},
	{
		"v": 600,
		"cat": "Accidental Inventions",
		"q": "Listerine was once sold as ___",
		"a": "a floor cleaner",
		"fakes": ["a paint thinner", "a car wax"]
	},
	{
		"v": 200,
		"cat": "Accidental Inventions",
		"q": "Velcro was inspired by ___",
		"a": "burrs stuck to a dog's fur",
		"fakes": ["gecko feet", "octopus suckers"]
	},
	{
		"v": 600,
		"cat": "Accidental Inventions",
		"q": "Super Glue was discovered while trying to make ___",
		"a": "clear plastic gun sights",
		"fakes": ["stronger chewing gum", "waterproof bandages"]
	},
	{
		"v": 200,
		"cat": "Accidental Inventions",
		"q": "The microwave was invented after a radar engineer's ___ melted",
		"a": "chocolate bar",
		"fakes": ["ice cream cone", "lipstick"]
	},
	{
		"v": 400,
		"cat": "Accidental Inventions",
		"q": "Post-it Notes came from a failed attempt to make ___",
		"a": "a super-strong glue",
		"fakes": ["a waterproof bookmark", "a new kind of tape"]
	},
	{
		"v": 400,
		"cat": "Accidental Inventions",
		"q": "By the famous legend, potato chips were invented to ___",
		"a": "annoy a customer who said his fries were too thick",
		"fakes": ["use up burnt potatoes", "feed Civil War soldiers"]
	},
	{
		"v": 400,
		"cat": "Accidental Inventions",
		"q": "The Ferris wheel was built to rival ___",
		"a": "the Eiffel Tower",
		"fakes": ["the Brooklyn Bridge", "the Statue of Liberty"]
	},
	{
		"v": 400,
		"cat": "Accidental Inventions",
		"q": "Twinkies were originally filled with ___ cream",
		"a": "banana",
		"fakes": ["strawberry", "marshmallow"]
	},
	{
		"v": 400,
		"cat": "Accidental Inventions",
		"q": "PEZ was first sold as ___",
		"a": "mints to help adults quit smoking",
		"fakes": ["vitamins for kids", "cough drops"]
	},
	{
		"v": 400,
		"cat": "Accidental Inventions",
		"q": "The Rubik's Cube was invented to ___",
		"a": "teach students about 3D shapes",
		"fakes": ["test astronauts' memory", "entertain hospital patients"]
	},
	{
		"v": 600,
		"cat": "Accidental Inventions",
		"q": "Monopoly's ancestor, The Landlord's Game, was made to ___",
		"a": "show how landlords and monopolies hurt people",
		"fakes": ["teach kids to count money", "advertise Atlantic City hotels"]
	},
	{
		"v": 600,
		"cat": "Accidental Inventions",
		"q": "Corn Flakes were first served as ___",
		"a": "bland health food at a sanitarium",
		"fakes": ["cheap cattle feed", "a soldier's ration"]
	},
	{
		"v": 600,
		"cat": "Food Facts",
		"q": "Doritos were invented at ___",
		"a": "Disneyland",
		"fakes": ["a Texas gas station", "a Taco Bell test kitchen"]
	},
	{
		"v": 600,
		"cat": "Food Facts",
		"q": "Dippin' Dots was invented by a ___",
		"a": "microbiologist",
		"fakes": ["NASA engineer", "dairy farmer"]
	},
	{
		"v": 400,
		"cat": "Food Facts",
		"q": "Fortune cookies as we know them were popularized in ___",
		"a": "California",
		"fakes": ["Hong Kong", "Shanghai"]
	},
	{
		"v": 400,
		"cat": "Food Facts",
		"q": "German chocolate cake is named after ___",
		"a": "a man named Sam German",
		"fakes": ["the German army", "a Berlin bakery"]
	},
	{
		"v": 400,
		"cat": "Food Facts",
		"q": "The Caesar salad was invented in ___",
		"a": "Tijuana, Mexico",
		"fakes": ["Rome, Italy", "Las Vegas"]
	},
	{
		"v": 600,
		"cat": "Food Facts",
		"q": "Jolly Rancher candy started in ___",
		"a": "Golden, Colorado",
		"fakes": ["Austin, Texas", "Bozeman, Montana"]
	},
	{
		"v": 600,
		"cat": "Company Starts",
		"q": "Nokia started in 1865 as a ___",
		"a": "paper mill",
		"fakes": ["fishing net maker", "telegraph office"]
	},
	{
		"v": 600,
		"cat": "Company Starts",
		"q": "Samsung started in 1938 selling ___",
		"a": "dried fish and noodles",
		"fakes": ["rice wine", "bicycle parts"]
	}
];
// src/games/bluff/rules.ts
var ROUND_OPTIONS$3 = [5, 8];
var LEVELS$1 = [
	"all",
	"easier",
	"harder"
];
var promptOf = (s) => PROMPTS[s.deck[s.idx]];
var isDouble$1 = (s) => s.idx === s.total - 1;
var valueOf = (s) => promptOf(s).v * (isDouble$1(s) ? 2 : 1);
/** Which round and phase a move was made for, so a late one is refused. */
var atOf$3 = (s) => `${s.idx}:${s.phase}`;
var inLevel = (level, v) => level === "all" || (level === "easier" ? v <= 400 : v >= 400);
function createState$13(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Bluff Master needs 2–4 players");
	const total = ROUND_OPTIONS$3.includes(options.rounds) ? options.rounds : 5;
	const level = LEVELS$1.includes(options.level) ? options.level : "all";
	const ids = PROMPTS.flatMap((p, i) => inLevel(level, p.v) ? [i] : []);
	const seats = Array.from({ length: players }, () => 0);
	return {
		players,
		level,
		deck: shuffle$2(ids, rng).slice(0, total),
		total,
		idx: 0,
		phase: "write",
		fakes: seats.map(() => null),
		knew: seats.map(() => false),
		choices: [],
		owners: [],
		votes: seats.map(() => null),
		order: [],
		scores: seats.map(() => 0),
		last: null,
		result: { kind: "playing" }
	};
}
/** The real answer, or its part before a comma or bracket, typed close enough. */
function isTruth(text, answer) {
	const g = norm(text);
	if (!g) return false;
	const forms = [answer, answer.split(/[,(]/)[0]].map(norm).filter(Boolean);
	const digits = (t) => t.match(/\d+/g)?.join(" ") ?? "";
	return forms.some((f) => digits(g) === digits(f) && closeEnough(g, f));
}
var seatsOf = (s) => Array.from({ length: s.players }, (_, i) => i);
var voters = (s) => seatsOf(s).filter((i) => !s.knew[i]);
var waiting$2 = (s) => (s.phase === "write" ? seatsOf(s) : voters(s)).filter((i) => !s.order.includes(i));
/** A seat's own choice, which it may not vote for. */
var ownChoice = (s, seat) => s.owners.findIndex((o) => o.includes(seat));
function startVote(s, rng, events) {
	const p = promptOf(s);
	const houseCount = p.v === 200 ? 1 : 2;
	const entries = [{
		text: p.a,
		owner: -1
	}, ...p.fakes.slice(0, houseCount).map((t) => ({
		text: t,
		owner: -2
	}))];
	s.fakes.forEach((f, i) => {
		if (f && !s.knew[i]) entries.push({
			text: f,
			owner: i
		});
	});
	const merged = [];
	for (const e of entries) {
		const same = merged.find((m) => norm(m.text) === norm(e.text));
		if (same) same.owners.push(e.owner);
		else merged.push({
			text: e.text,
			owners: [e.owner]
		});
	}
	const order = shuffle$2(merged, rng);
	events.push({ kind: "voting" });
	const next = {
		...s,
		phase: "vote",
		choices: order.map((m) => m.text),
		owners: order.map((m) => m.owners),
		order: []
	};
	return voters(next).length === 0 ? reveal$1(next, events) : next;
}
function reveal$1(s, events) {
	const v = valueOf(s);
	const half = v / 2;
	const gains = s.scores.map(() => 0);
	seatsOf(s).forEach((i) => {
		if (s.knew[i]) gains[i] = gains[i] + v;
		const pick = s.votes[i];
		if (pick === null || pick === void 0) return;
		const owners = s.owners[pick] ?? [];
		if (owners.includes(-1)) gains[i] = gains[i] + v;
		if (owners.includes(-2)) gains[i] = gains[i] - half;
		for (const o of owners) if (o >= 0 && o !== i) gains[o] = gains[o] + half;
	});
	const scores = s.scores.map((n, i) => n + gains[i]);
	const last = {
		prompt: s.deck[s.idx],
		choices: s.choices,
		owners: s.owners,
		votes: [...s.votes],
		knew: [...s.knew],
		gains,
		double: isDouble$1(s)
	};
	events.push({ kind: "reveal" });
	const base = {
		...s,
		scores,
		last,
		phase: "write",
		fakes: s.fakes.map(() => null),
		knew: s.knew.map(() => false),
		choices: [],
		owners: [],
		votes: s.votes.map(() => null),
		order: []
	};
	if (s.idx + 1 >= s.total) {
		const best = Math.max(...scores);
		const winners = seatsOf(s).filter((i) => scores[i] === best);
		events.push({
			kind: "win",
			winners
		});
		return {
			...base,
			result: {
				kind: "won",
				winners
			}
		};
	}
	return {
		...base,
		idx: s.idx + 1
	};
}
function canMove$5(s, seat) {
	return s.result.kind === "playing" && waiting$2(s).includes(seat);
}
function legalMoves$12(s, seat) {
	if (!canMove$5(s, seat)) return [];
	if (s.phase === "write") return borrowed(s).slice(0, 3).map((text) => ({
		kind: "fake",
		text
	}));
	const own = ownChoice(s, seat);
	return s.choices.flatMap((_, i) => i === own ? [] : [{
		kind: "vote",
		pick: i
	}]);
}
function applyMove$15(state, seat, move, rng) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (move?.at !== void 0 && move.at !== atOf$3(state)) throw new Error("Too late, the round moved on.");
	if (!canMove$5(state, seat)) throw new Error("You already locked in.");
	const events = [{
		kind: "locked",
		seat
	}];
	if (state.phase === "write") {
		if (move?.kind !== "fake" || typeof move.text !== "string") throw new Error("Write a fake answer.");
		const text = move.text.replace(/\s+/g, " ").trim().slice(0, 60);
		if (!norm(text)) throw new Error("Write a fake answer.");
		const knew = isTruth(text, promptOf(state).a);
		const s = {
			...state,
			fakes: state.fakes.map((f, i) => i === seat ? text : f),
			knew: state.knew.map((k, i) => i === seat ? knew : k),
			order: [...state.order, seat]
		};
		return {
			state: waiting$2(s).length === 0 ? startVote(s, rng, events) : s,
			events
		};
	}
	if (move?.kind !== "vote" || !Number.isInteger(move.pick) || move.pick < 0 || move.pick >= state.choices.length) throw new Error("Pick an answer.");
	if (move.pick === ownChoice(state, seat)) throw new Error("You can’t vote for your own fake.");
	const s = {
		...state,
		votes: state.votes.map((p, i) => i === seat ? move.pick : p),
		order: [...state.order, seat]
	};
	return {
		state: waiting$2(s).length === 0 ? reveal$1(s, events) : s,
		events
	};
}
/** Time is up: writing ends with the fakes that are in; voting ends with the votes that are in. */
function onTimeout$12(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	return {
		state: state.phase === "write" ? startVote(state, cryptoRng(), events) : reveal$1(state, events),
		events
	};
}
/** Real answers to other facts in the same category: believable fakes. */
function borrowed(s) {
	const p = promptOf(s);
	const pool = PROMPTS.filter((q) => q !== p && !isTruth(q.a, p.a));
	const same = pool.filter((q) => q.cat === p.cat);
	return (same.length ? same : pool).map((q) => q.a.slice(0, 60));
}
/** The computer borrows a real answer from another fact as its fake, and sometimes spots the truth. */
function chooseMove$13(s, seat, level, rng) {
	if (s.phase === "write") {
		const pool = borrowed(s);
		return {
			kind: "fake",
			text: pool[randomInt(rng, pool.length)],
			at: atOf$3(s)
		};
	}
	const moves = legalMoves$12(s, seat);
	const truth = moves.find((m) => s.owners[m.pick]?.includes(-1));
	const odds = level === "simple" ? .35 : .6;
	return {
		...truth && rng() < odds ? truth : moves[randomInt(rng, moves.length)],
		at: atOf$3(s)
	};
}
var bluffRules = {
	id: "bluff",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$13(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? waiting$2(s)[0] ?? null : null,
	canMove: canMove$5,
	turnKey: (s) => atOf$3(s),
	legalMoves: legalMoves$12,
	applyMove: applyMove$15,
	onTimeout: (s) => onTimeout$12(s),
	status: (s) => s.result,
	chooseMove: chooseMove$13
};
/** Hide other players' fakes, who wrote what, and votes until the reveal. */
function redactBluff(s, seat, over) {
	if (over) return s;
	return {
		...s,
		fakes: s.fakes.map((f, i) => i === seat ? f : null),
		owners: s.owners.map((o) => o.filter((x) => x === seat)),
		votes: s.votes.map((v, i) => i === seat ? v : null)
	};
}
// src/games/hiddenlink/puzzles.ts
var PUZZLES = [
	{
		"v": 200,
		"groups": [
			{
				"link": "Spice Girls nicknames",
				"items": [
					"Scary",
					"Sporty",
					"Posh"
				]
			},
			{
				"link": "Seven Dwarfs",
				"items": [
					"Grumpy",
					"Sleepy",
					"Bashful"
				]
			},
			{
				"link": "Destiny's Child members",
				"items": [
					"Beyoncé",
					"Kelly",
					"Michelle"
				]
			}
		],
		"herring": "Grumpy sounds like a Spice Girl nickname, but there are only five Spice names and none is Grumpy."
	},
	{
		"v": 200,
		"groups": [
			{
				"link": "Nintendo consoles",
				"items": [
					"GameCube",
					"Wii",
					"Virtual Boy"
				]
			},
			{
				"link": "Apple 'i' products",
				"items": [
					"iPod",
					"iMac",
					"iPhone"
				]
			},
			{
				"link": "2000s cell phones",
				"items": [
					"Razr",
					"Sidekick",
					"Chocolate"
				]
			}
		],
		"herring": "Chocolate looks like candy. It was the LG Chocolate phone."
	},
	{
		"v": 200,
		"groups": [
			{
				"link": "Sitcom hangouts",
				"items": [
					"Central Perk",
					"Monk's",
					"The Peach Pit"
				]
			},
			{
				"link": "Sitcom neighbors",
				"items": [
					"Urkel",
					"Kramer",
					"Wilson"
				]
			},
			{
				"link": "Sitcom butlers",
				"items": [
					"Geoffrey",
					"Niles",
					"Mr. Belvedere"
				]
			}
		],
		"herring": "Monk's is Seinfeld's diner, not a person. Wilson is Tim Taylor's fence neighbor."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "Game ___",
				"items": [
					"Boy",
					"Cube",
					"Gear"
				]
			},
			{
				"link": "Air ___",
				"items": [
					"Jordan",
					"Max",
					"Force"
				]
			},
			{
				"link": "Super ___",
				"items": [
					"Soaker",
					"Nintendo",
					"Bowl"
				]
			}
		],
		"herring": "Boy and Bowl look alike. Game Gear was Sega's handheld."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "Rappers' real first names",
				"items": [
					"Shawn",
					"Marshall",
					"Curtis"
				]
			},
			{
				"link": "Friends actresses' first names",
				"items": [
					"Jennifer",
					"Courteney",
					"Lisa"
				]
			},
			{
				"link": "Spice Girls' real first names",
				"items": [
					"Victoria",
					"Geri",
					"Emma"
				]
			}
		],
		"herring": "Lisa could be Left Eye (Lisa Lopes), but the rappers already have three: Jay-Z, Eminem, 50 Cent."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "Famous Steves",
				"items": [
					"Jobs",
					"Urkel",
					"Irwin"
				]
			},
			{
				"link": "Famous Bills",
				"items": [
					"Gates",
					"Murray",
					"Nye"
				]
			},
			{
				"link": "Famous Michaels",
				"items": [
					"Jordan",
					"Jackson",
					"Scott"
				]
			}
		],
		"herring": "Michael Scott is from The Office. Jobs and Gates both sound like tech."
	},
	{
		"v": 200,
		"groups": [
			{
				"link": "Cereal mascots",
				"items": [
					"Tony the Tiger",
					"Toucan Sam",
					"Lucky"
				]
			},
			{
				"link": "Chips",
				"items": [
					"Doritos",
					"Funyuns",
					"Bugles"
				]
			},
			{
				"link": "Cookies",
				"items": [
					"Oreo",
					"Chips Ahoy!",
					"Nutter Butter"
				]
			}
		],
		"herring": "Chips Ahoy! says chips but it's a cookie."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "'90s Chicago Bulls",
				"items": [
					"Pippen",
					"Rodman",
					"Kukoc"
				]
			},
			{
				"link": "'90s New York Knicks",
				"items": [
					"Ewing",
					"Starks",
					"Oakley"
				]
			},
			{
				"link": "2000s Lakers champions",
				"items": [
					"Shaq",
					"Fisher",
					"Horry"
				]
			}
		],
		"herring": "Rodman won titles in Detroit too, and Horry also won with Houston. Only one split works."
	},
	{
		"v": 200,
		"groups": [
			{
				"link": "Cartoon dogs",
				"items": [
					"Scooby",
					"Brian",
					"Courage"
				]
			},
			{
				"link": "Cartoon cats",
				"items": [
					"Garfield",
					"Sylvester",
					"Tom"
				]
			},
			{
				"link": "Cartoon mice",
				"items": [
					"Jerry",
					"Pinky",
					"Speedy"
				]
			}
		],
		"herring": "Tom and Jerry go together but split up. Pinky is a mouse from Pinky and the Brain."
	},
	{
		"v": 600,
		"groups": [
			{
				"link": "Pokémon Gen 1 games",
				"items": [
					"Red",
					"Blue",
					"Yellow"
				]
			},
			{
				"link": "Pokémon Gen 2 games",
				"items": [
					"Gold",
					"Silver",
					"Crystal"
				]
			},
			{
				"link": "Mario ___ games",
				"items": [
					"Kart",
					"Party",
					"Sunshine"
				]
			}
		],
		"herring": "All six colors look like one group. Gen 1 came out in America in 1998 and 1999, Gen 2 in 2000 and 2001."
	},
	{
		"v": 200,
		"groups": [
			{
				"link": "Disney sidekicks",
				"items": [
					"Abu",
					"Flounder",
					"Meeko"
				]
			},
			{
				"link": "Disney villains",
				"items": [
					"Jafar",
					"Ursula",
					"Scar"
				]
			},
			{
				"link": "Disney princes",
				"items": [
					"Eric",
					"Phillip",
					"Naveen"
				]
			}
		],
		"herring": "Abu and Jafar are both from Aladdin."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "'90s R&B male groups",
				"items": [
					"Jodeci",
					"Dru Hill",
					"H-Town"
				]
			},
			{
				"link": "'90s R&B girl groups",
				"items": [
					"SWV",
					"Xscape",
					"En Vogue"
				]
			},
			{
				"link": "Pop boy bands",
				"items": [
					"NSYNC",
					"98 Degrees",
					"O-Town"
				]
			}
		],
		"herring": "H-Town and O-Town. H-Town sang 'Knockin' Da Boots'."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "Nike sneakers",
				"items": [
					"Foamposite",
					"Huarache",
					"Cortez"
				]
			},
			{
				"link": "Adidas sneakers",
				"items": [
					"Superstar",
					"Stan Smith",
					"Samba"
				]
			},
			{
				"link": "Reebok sneakers",
				"items": [
					"Pump",
					"Question",
					"Shaq Attaq"
				]
			}
		],
		"herring": "Shaq Attaq was Reebok, and the Question was Iverson's Reebok."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "Avengers' last names",
				"items": [
					"Stark",
					"Banner",
					"Romanoff"
				]
			},
			{
				"link": "X-Men's names",
				"items": [
					"Logan",
					"Summers",
					"Grey"
				]
			},
			{
				"link": "DC heroes' last names",
				"items": [
					"Wayne",
					"Kent",
					"Prince"
				]
			}
		],
		"herring": "Prince sounds like the singer. It's Diana Prince, Wonder Woman."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "TGIF shows",
				"items": [
					"Full House",
					"Family Matters",
					"Boy Meets World"
				]
			},
			{
				"link": "'90s Nickelodeon shows",
				"items": [
					"Rugrats",
					"Doug",
					"Clarissa Explains It All"
				]
			},
			{
				"link": "Toonami anime",
				"items": [
					"Dragon Ball Z",
					"Sailor Moon",
					"Gundam Wing"
				]
			}
		],
		"herring": "Doug later moved to Disney, but it started on Nickelodeon."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "Pop ___",
				"items": [
					"Tarts",
					"Rocks",
					"Secret"
				]
			},
			{
				"link": "___ Pop",
				"items": [
					"Ring",
					"Push",
					"Blow"
				]
			},
			{
				"link": "Fruit ___",
				"items": [
					"Gushers",
					"Roll-Ups",
					"by the Foot"
				]
			}
		],
		"herring": "Pop Secret is microwave popcorn. All three ___ Pop candies are lollipops."
	},
	{
		"v": 200,
		"groups": [
			{
				"link": "Electronic pets",
				"items": [
					"Tamagotchi",
					"Furby",
					"Giga Pet"
				]
			},
			{
				"link": "Board games",
				"items": [
					"Mouse Trap",
					"Operation",
					"Hungry Hungry Hippos"
				]
			},
			{
				"link": "Outdoor toys",
				"items": [
					"Skip-It",
					"Moon Shoes",
					"Pogo Ball"
				]
			}
		],
		"herring": "Mouse Trap and Hungry Hungry Hippos sound like animals."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "Hip-hop fashion brands",
				"items": [
					"FUBU",
					"Karl Kani",
					"Cross Colours"
				]
			},
			{
				"link": "Surf and skate brands",
				"items": [
					"Billabong",
					"Quiksilver",
					"Vans"
				]
			},
			{
				"link": "Mall preppy brands",
				"items": [
					"Abercrombie",
					"Gap",
					"Aéropostale"
				]
			}
		],
		"herring": "Karl Kani is a person's name and a brand."
	},
	{
		"v": 600,
		"groups": [
			{
				"link": "Band name numbers",
				"items": [
					"182",
					"20",
					"41"
				]
			},
			{
				"link": "Windows versions",
				"items": [
					"95",
					"XP",
					"Vista"
				]
			},
			{
				"link": "Console numbers and names",
				"items": [
					"64",
					"360",
					"One"
				]
			}
		],
		"herring": "One looks like a number but it's the Xbox One. Blink-182, Matchbox 20, Sum 41. Nintendo 64, Xbox 360, Xbox One."
	},
	{
		"v": 200,
		"groups": [
			{
				"link": "Toyota models",
				"items": [
					"Camry",
					"Corolla",
					"Prius"
				]
			},
			{
				"link": "Honda models",
				"items": [
					"Civic",
					"Accord",
					"Odyssey"
				]
			},
			{
				"link": "Ford models",
				"items": [
					"Mustang",
					"Explorer",
					"Focus"
				]
			}
		],
		"herring": "Odyssey sounds like a video game console (Magnavox) but it's Honda's minivan."
	},
	{
		"v": 600,
		"groups": [
			{
				"link": "Will Smith roles",
				"items": [
					"Agent J",
					"Mike Lowrey",
					"Captain Hiller"
				]
			},
			{
				"link": "Eddie Murphy roles",
				"items": [
					"Axel Foley",
					"Prince Akeem",
					"Sherman Klump"
				]
			},
			{
				"link": "Tom Hanks roles",
				"items": [
					"Forrest Gump",
					"Woody",
					"Captain Miller"
				]
			}
		],
		"herring": "Captain Hiller (Independence Day) and Captain Miller (Saving Private Ryan)."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "Big ___ rappers",
				"items": [
					"Pun",
					"Boi",
					"Daddy Kane"
				]
			},
			{
				"link": "Lil ___ rappers",
				"items": [
					"Kim",
					"Wayne",
					"Jon"
				]
			},
			{
				"link": "Young ___ rappers",
				"items": [
					"Jeezy",
					"Buck",
					"MC"
				]
			}
		],
		"herring": "Big Daddy Kane. Lil Jon. Young MC did 'Bust a Move'."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "Famous Jennifers",
				"items": [
					"Aniston",
					"Lopez",
					"Hudson"
				]
			},
			{
				"link": "Famous Jessicas",
				"items": [
					"Simpson",
					"Alba",
					"Biel"
				]
			},
			{
				"link": "Famous Justins",
				"items": [
					"Timberlake",
					"Bieber",
					"Guarini"
				]
			}
		],
		"herring": "Jessica Biel married Justin Timberlake. Justin Guarini was the American Idol runner-up."
	},
	{
		"v": 200,
		"groups": [
			{
				"link": "Wendy's",
				"items": [
					"Frosty",
					"Baconator",
					"Dave's Single"
				]
			},
			{
				"link": "Taco Bell",
				"items": [
					"Chalupa",
					"Crunchwrap",
					"Gordita"
				]
			},
			{
				"link": "Burger King",
				"items": [
					"Whopper",
					"Croissan'wich",
					"Chicken Fries"
				]
			}
		],
		"herring": "Frosty sounds like a McDonald's McFlurry."
	},
	{
		"v": 200,
		"groups": [
			{
				"link": "Toy Story characters",
				"items": [
					"Hamm",
					"Rex",
					"Slinky"
				]
			},
			{
				"link": "Shrek characters",
				"items": [
					"Donkey",
					"Fiona",
					"Lord Farquaad"
				]
			},
			{
				"link": "Finding Nemo characters",
				"items": [
					"Dory",
					"Bruce",
					"Crush"
				]
			}
		],
		"herring": "Hamm and Donkey are both animals from different movies."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "Jackson siblings",
				"items": [
					"Janet",
					"Tito",
					"Jermaine"
				]
			},
			{
				"link": "Kardashian sisters",
				"items": [
					"Kourtney",
					"Khloé",
					"Kim"
				]
			},
			{
				"link": "Baldwin brothers",
				"items": [
					"Alec",
					"Stephen",
					"Billy"
				]
			}
		],
		"herring": "Three famous families. Kim isn't Lil' Kim here."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "Jamaican dishes",
				"items": [
					"Ackee",
					"Callaloo",
					"Bammy"
				]
			},
			{
				"link": "Dancehall and reggae stars",
				"items": [
					"Shaggy",
					"Beenie Man",
					"Sean Paul"
				]
			},
			{
				"link": "Jamaican parishes",
				"items": [
					"St. Ann",
					"Trelawny",
					"Portland"
				]
			}
		],
		"herring": "Shaggy sounds like Scooby-Doo. Portland sounds like Oregon."
	},
	{
		"v": 200,
		"groups": [
			{
				"link": "Sonic characters",
				"items": [
					"Tails",
					"Knuckles",
					"Amy"
				]
			},
			{
				"link": "Mario characters",
				"items": [
					"Luigi",
					"Toad",
					"Yoshi"
				]
			},
			{
				"link": "Pokémon trainers",
				"items": [
					"Ash",
					"Misty",
					"Brock"
				]
			}
		],
		"herring": "Toad and Yoshi are both animals in Mario."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "'___ Day' movies",
				"items": [
					"Groundhog",
					"Independence",
					"Training"
				]
			},
			{
				"link": "'___ Club' movies",
				"items": [
					"Fight",
					"Breakfast",
					"Joy Luck"
				]
			},
			{
				"link": "'Wedding ___' movies",
				"items": [
					"Crashers",
					"Singer",
					"Planner"
				]
			}
		],
		"herring": "Breakfast sounds like it belongs with a day. The Wedding Singer, The Wedding Planner, Wedding Crashers."
	},
	{
		"v": 200,
		"groups": [
			{
				"link": "Apple apps",
				"items": [
					"iTunes",
					"Safari",
					"GarageBand"
				]
			},
			{
				"link": "Microsoft apps",
				"items": [
					"Excel",
					"Outlook",
					"Paint"
				]
			},
			{
				"link": "Google apps",
				"items": [
					"Gmail",
					"Maps",
					"Chrome"
				]
			}
		],
		"herring": "Safari and Chrome are both web browsers, from different companies."
	},
	{
		"v": 600,
		"groups": [
			{
				"link": "Freddie Prinze Jr. movies",
				"items": [
					"She's All That",
					"Scooby-Doo",
					"I Know What You Did Last Summer"
				]
			},
			{
				"link": "Julia Stiles movies",
				"items": [
					"10 Things I Hate About You",
					"Save the Last Dance",
					"Mona Lisa Smile"
				]
			},
			{
				"link": "Heath Ledger movies",
				"items": [
					"A Knight's Tale",
					"The Patriot",
					"Brokeback Mountain"
				]
			}
		],
		"herring": "10 Things I Hate About You starred Heath Ledger AND Julia Stiles. Heath already has three."
	},
	{
		"v": 200,
		"groups": [
			{
				"link": "Teletubbies",
				"items": [
					"Tinky Winky",
					"Dipsy",
					"Po"
				]
			},
			{
				"link": "Rugrats",
				"items": [
					"Tommy",
					"Chuckie",
					"Angelica"
				]
			},
			{
				"link": "Hey Arnold! kids",
				"items": [
					"Helga",
					"Gerald",
					"Phoebe"
				]
			}
		],
		"herring": "Phoebe sounds like Friends. Here she's Helga's best friend on Hey Arnold!"
	},
	{
		"v": 600,
		"groups": [
			{
				"link": "Second half of Nickelodeon duos",
				"items": [
					"Kel",
					"Stimpy",
					"Josh"
				]
			},
			{
				"link": "Second half of Disney duos",
				"items": [
					"Pumbaa",
					"Dale",
					"Stitch"
				]
			},
			{
				"link": "Second half of hip-hop duos",
				"items": [
					"Play",
					"Rakim",
					"Pepa"
				]
			}
		],
		"herring": "Kenan & Kel, Ren & Stimpy, Drake & Josh. Timon & Pumbaa, Chip 'n' Dale, Lilo & Stitch. Kid 'n Play, Eric B. & Rakim, Salt-N-Pepa."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "NBA nicknames",
				"items": [
					"The Answer",
					"The Mailman",
					"The Glove"
				]
			},
			{
				"link": "Wrestler nicknames",
				"items": [
					"The Rock",
					"The Undertaker",
					"The Heartbreak Kid"
				]
			},
			{
				"link": "Rapper nicknames",
				"items": [
					"The Notorious B.I.G.",
					"The Fresh Prince",
					"The Game"
				]
			}
		],
		"herring": "The Game sounds like sports. The Answer was Allen Iverson."
	},
	{
		"v": 200,
		"groups": [
			{
				"link": "'90s sodas",
				"items": [
					"Surge",
					"Crystal Pepsi",
					"Josta"
				]
			},
			{
				"link": "Juice drinks",
				"items": [
					"Capri Sun",
					"SunnyD",
					"Hi-C"
				]
			},
			{
				"link": "Cereals",
				"items": [
					"Trix",
					"Cookie Crisp",
					"Cap'n Crunch"
				]
			}
		],
		"herring": "Crystal Pepsi was clear. Josta was Pepsi's guarana soda."
	},
	{
		"v": 200,
		"groups": [
			{
				"link": "Full House characters",
				"items": [
					"Uncle Jesse",
					"Kimmy",
					"Stephanie"
				]
			},
			{
				"link": "Family Matters characters",
				"items": [
					"Laura",
					"Eddie",
					"Carl"
				]
			},
			{
				"link": "Fresh Prince characters",
				"items": [
					"Hilary",
					"Carlton",
					"Ashley"
				]
			}
		],
		"herring": "Ashley sounds like an Olsen twin from Full House, but Ashley Banks is Fresh Prince."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "Sega consoles",
				"items": [
					"Genesis",
					"Saturn",
					"Dreamcast"
				]
			},
			{
				"link": "Atari consoles",
				"items": [
					"Jaguar",
					"Lynx",
					"2600"
				]
			},
			{
				"link": "Nintendo handhelds",
				"items": [
					"Game Boy Color",
					"DS",
					"Game Boy Advance"
				]
			}
		],
		"herring": "Saturn and Jaguar sound like cars."
	},
	{
		"v": 600,
		"groups": [
			{
				"link": "Hugo Weaving roles",
				"items": [
					"Agent Smith",
					"Elrond",
					"Red Skull"
				]
			},
			{
				"link": "Alan Rickman roles",
				"items": [
					"Hans Gruber",
					"Snape",
					"Sheriff of Nottingham"
				]
			},
			{
				"link": "Samuel L. Jackson roles",
				"items": [
					"Jules",
					"Mace Windu",
					"Nick Fury"
				]
			}
		],
		"herring": "Red Skull and Nick Fury are both Marvel, but different actors."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "Things in a '90s pager message",
				"items": [
					"143",
					"911",
					"411"
				]
			},
			{
				"link": "Area codes",
				"items": [
					"212",
					"305",
					"876"
				]
			},
			{
				"link": "Famous jersey numbers",
				"items": [
					"23",
					"24",
					"99"
				]
			}
		],
		"herring": "143 means I love you. 876 is Jamaica. 23 Jordan, 24 Kobe, 99 Gretzky."
	},
	{
		"v": 600,
		"groups": [
			{
				"link": "Words before 'Box'",
				"items": [
					"Juke",
					"Lunch",
					"Boom"
				]
			},
			{
				"link": "Words before 'Ball'",
				"items": [
					"Pogo",
					"Dodge",
					"Moth"
				]
			},
			{
				"link": "Words before 'Pad'",
				"items": [
					"Launch",
					"Mouse",
					"Lily"
				]
			}
		],
		"herring": "Boom sounds like a ball. Mothball and lily pad."
	}
];
// src/games/hiddenlink/rules.ts
var PUZZLE_COUNTS = [4, 6];
var boardOf = (s) => s.boards[s.idx];
var puzzleOf = (s) => PUZZLES[boardOf(s).p];
var isSudden$1 = (s) => s.idx >= s.total;
var atOf$2 = (s) => `${s.idx}:${s.phase}:${s.solved.length}`;
/** The group not yet found. */
var lastGroup = (s) => [
	0,
	1,
	2
].find((g) => !s.solved.some((f) => f.g === g));
function makeBoard(p, rng) {
	const others = shuffle$2(PUZZLES.flatMap((q, i) => i === p ? [] : q.groups.map((g) => g.link)), rng);
	return {
		p,
		order: shuffle$2([
			0,
			1,
			2,
			3,
			4,
			5,
			6,
			7,
			8
		], rng),
		decoys: others.slice(0, 2)
	};
}
function createState$12(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Hidden Link needs 2–4 players");
	const total = PUZZLE_COUNTS.includes(options.puzzles) ? options.puzzles : 6;
	const ids = shuffle$2(PUZZLES.map((_, i) => i), rng);
	const boards = [...ids.slice(0, total).sort((a, b) => PUZZLES[a].v - PUZZLES[b].v), ...ids.slice(total)].map((p) => makeBoard(p, rng));
	const seats = Array.from({ length: players }, (_, i) => i);
	return {
		players,
		boards,
		total,
		idx: 0,
		inPlay: seats,
		phase: "groups",
		solved: [],
		locked: [],
		turn: 0,
		options: [],
		scores: seats.map(() => 0),
		last: null,
		result: { kind: "playing" }
	};
}
var eligible = (s) => s.inPlay.filter((i) => !s.locked.includes(i));
/** The next player after `from` who may still play. */
function nextTurn(s, from) {
	const el = eligible(s);
	if (!el.length) return s.turn;
	return [...s.inPlay.filter((i) => i > from), ...s.inPlay.filter((i) => i <= from)].find((i) => el.includes(i)) ?? el[0];
}
function leaders$2(scores, among) {
	const best = Math.max(...among.map((i) => scores[i]));
	return among.filter((i) => scores[i] === best);
}
function finish$4(s, linker, events) {
	const last = {
		board: boardOf(s),
		solved: s.solved,
		linker,
		sudden: isSudden$1(s)
	};
	events.push({
		kind: "done",
		seat: linker ?? void 0
	});
	const idx = s.idx + 1;
	const base = {
		...s,
		last,
		idx,
		phase: "groups",
		solved: [],
		locked: [],
		options: []
	};
	if (idx >= s.total) {
		const pool = idx > s.total ? s.inPlay : s.inPlay.map((_, i) => i);
		const top = leaders$2(s.scores, pool);
		if (top.length === 1 || idx >= s.boards.length) {
			events.push({
				kind: "win",
				winners: top
			});
			return {
				...base,
				idx: s.idx,
				result: {
					kind: "won",
					winners: top
				}
			};
		}
		if (idx === s.total) events.push({
			kind: "sudden",
			seats: top
		});
		return {
			...base,
			inPlay: top,
			turn: top[0]
		};
	}
	return {
		...base,
		turn: idx % s.players
	};
}
function canMove$4(s, seat) {
	return s.result.kind === "playing" && eligible(s).includes(seat);
}
function legalMoves$11(s, seat) {
	if (!canMove$4(s, seat)) return [];
	const at = atOf$2(s);
	if (s.phase === "link") return s.options.map((pick) => ({
		kind: "link",
		pick,
		at
	}));
	const open = [
		0,
		1,
		2
	].filter((g) => !s.solved.some((f) => f.g === g));
	return [{
		kind: "pass",
		at
	}, ...open.map((g) => ({
		kind: "group",
		tiles: [
			g * 3,
			g * 3 + 1,
			g * 3 + 2
		],
		at
	}))];
}
function applyMove$14(state, seat, move, rng) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!canMove$4(state, seat)) throw new Error("You sit this one out.");
	if (move?.at !== void 0 && move.at !== atOf$2(state)) throw new Error("Too late: the board has changed.");
	const events = [];
	const v = puzzleOf(state).v;
	const score = (n) => state.scores.map((x, i) => i === seat ? x + n : x);
	if (move?.kind === "pass") {
		events.push({
			kind: "pass",
			seat
		});
		return {
			state: {
				...state,
				turn: nextTurn(state, seat)
			},
			events
		};
	}
	if (state.phase === "link") {
		if (move?.kind !== "link" || !state.options.includes(move.pick)) throw new Error("Pick a link.");
		if (move.pick === puzzleOf(state).groups[lastGroup(state)].link) {
			const s = {
				...state,
				scores: score(v / 2),
				solved: [...state.solved, {
					g: lastGroup(state),
					seat
				}]
			};
			events.push({
				kind: "linked",
				seat
			});
			return {
				state: finish$4(s, seat, events),
				events
			};
		}
		const s = {
			...state,
			locked: [...state.locked, seat]
		};
		events.push({
			kind: "miss",
			seat
		});
		return {
			state: eligible(s).length ? {
				...s,
				turn: nextTurn(s, seat)
			} : finish$4(s, null, events),
			events
		};
	}
	const tiles = move?.kind === "group" ? move.tiles : null;
	if (!Array.isArray(tiles) || tiles.length !== 3 || new Set(tiles).size !== 3 || tiles.some((t) => !Number.isInteger(t) || t < 0 || t > 8 || state.solved.some((f) => f.g === Math.floor(t / 3)))) throw new Error("Pick three tiles that are still open.");
	const g = Math.floor(tiles[0] / 3);
	if (tiles.every((t) => Math.floor(t / 3) === g)) {
		const solved = [...state.solved, {
			g,
			seat
		}];
		events.push({
			kind: "found",
			seat,
			g
		});
		let s = {
			...state,
			scores: score(v),
			solved,
			locked: []
		};
		if (solved.length === 2) {
			const real = puzzleOf(s).groups[lastGroup(s)].link;
			s = {
				...s,
				phase: "link",
				options: shuffle$2([real, ...boardOf(s).decoys], rng)
			};
			events.push({ kind: "link" });
		}
		return {
			state: {
				...s,
				turn: nextTurn(s, seat)
			},
			events
		};
	}
	let s = {
		...state,
		scores: score(-v / 2),
		locked: [...state.locked, seat]
	};
	events.push({
		kind: "miss",
		seat
	});
	if (!eligible(s).length) s = {
		...s,
		locked: []
	};
	return {
		state: {
			...s,
			turn: nextTurn(s, seat)
		},
		events
	};
}
/** Time is up: groups still standing score nothing. */
function onTimeout$11(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	return {
		state: finish$4(state, null, events),
		events
	};
}
/** The computer spots a group some of the time. */
function chooseMove$12(s, _seat, level, rng) {
	const sharp = level === "simple" ? .3 : .55;
	const at = atOf$2(s);
	if (s.phase === "link") {
		const real = puzzleOf(s).groups[lastGroup(s)].link;
		const wrong = s.options.filter((o) => o !== real);
		return {
			kind: "link",
			pick: rng() < sharp + .2 ? real : wrong[Math.floor(rng() * wrong.length)],
			at
		};
	}
	const open = [
		0,
		1,
		2
	].filter((g) => !s.solved.some((f) => f.g === g));
	const roll = rng();
	if (roll < sharp) {
		const g = open[Math.floor(rng() * open.length)];
		return {
			kind: "group",
			tiles: [
				g * 3,
				g * 3 + 1,
				g * 3 + 2
			],
			at
		};
	}
	if (roll < sharp + .25) return {
		kind: "group",
		tiles: shuffle$2(open.flatMap((g) => [
			g * 3,
			g * 3 + 1,
			g * 3 + 2
		]), rng).slice(0, 3),
		at
	};
	return {
		kind: "pass",
		at
	};
}
var hiddenLinkRules = {
	id: "hiddenlink",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$12(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind !== "playing" ? null : eligible(s).includes(s.turn) ? s.turn : eligible(s)[0] ?? null,
	canMove: canMove$4,
	turnKey: (s) => `${s.idx}:${s.phase}`,
	legalMoves: legalMoves$11,
	applyMove: applyMove$14,
	onTimeout: (s) => onTimeout$11(s),
	status: (s) => s.result,
	chooseMove: chooseMove$12
};
// src/games/bidprove/lists.ts
var LISTS = [
	{
		"cat": "TV",
		"topic": "Name the six main characters on Friends",
		"answers": [
			"Rachel",
			"Monica",
			"Phoebe",
			"Joey",
			"Chandler",
			"Ross"
		],
		"note": ""
	},
	{
		"cat": "TV",
		"topic": "Name characters on The Fresh Prince of Bel-Air",
		"answers": [
			"Will",
			"Carlton",
			"Hilary",
			"Ashley",
			"Uncle Phil",
			"Aunt Vivian",
			"Geoffrey",
			"Nicky",
			"Jazz",
			"Lisa",
			"Jackie",
			"Vy Smith (Will's mom)",
			"Hattie (Grandma)"
		],
		"note": ""
	},
	{
		"cat": "TV",
		"topic": "Name characters on Martin",
		"answers": [
			"Martin Payne",
			"Gina",
			"Pam",
			"Tommy",
			"Cole",
			"Sheneneh",
			"Jerome",
			"Otis",
			"Edna (Mama Payne)",
			"Bruh-Man",
			"Dragonfly Jones",
			"Roscoe",
			"Mr. Waller",
			"Stan",
			"Laura (Gina's mom)"
		],
		"note": "Martin Lawrence played several of these himself."
	},
	{
		"cat": "TV",
		"topic": "Name the main characters on Living Single",
		"answers": [
			"Khadijah",
			"Synclaire",
			"Regine",
			"Maxine",
			"Overton",
			"Kyle",
			"Russell",
			"Ivan"
		],
		"note": "The first six are the core cast."
	},
	{
		"cat": "TV",
		"topic": "Name characters on Family Matters",
		"answers": [
			"Carl Winslow",
			"Harriette",
			"Eddie",
			"Laura",
			"Judy",
			"Steve Urkel",
			"Rachel",
			"Richie",
			"Estelle (Mother Winslow)",
			"Waldo",
			"3J",
			"Myra",
			"Stefan Urquelle",
			"Maxine",
			"Lt. Murtaugh"
		],
		"note": ""
	},
	{
		"cat": "TV",
		"topic": "Name characters on Saved by the Bell",
		"answers": [
			"Zack Morris",
			"Kelly Kapowski",
			"A.C. Slater",
			"Lisa Turtle",
			"Jessie Spano",
			"Screech",
			"Mr. Belding",
			"Tori",
			"Max",
			"Stacey Carosi"
		],
		"note": ""
	},
	{
		"cat": "TV",
		"topic": "Name characters on Seinfeld",
		"answers": [
			"Jerry",
			"George",
			"Elaine",
			"Kramer",
			"Newman",
			"Frank Costanza",
			"Estelle Costanza",
			"Uncle Leo",
			"J. Peterman",
			"Puddy",
			"The Soup Nazi",
			"Susan",
			"Mr. Pitt",
			"George Steinbrenner",
			"Jackie Chiles",
			"Morty Seinfeld",
			"Helen Seinfeld"
		],
		"note": ""
	},
	{
		"cat": "TV",
		"topic": "Name shows that aired on ABC's TGIF lineup",
		"answers": [
			"Full House",
			"Family Matters",
			"Perfect Strangers",
			"Step by Step",
			"Boy Meets World",
			"Sabrina the Teenage Witch",
			"Hangin' with Mr. Cooper",
			"Dinosaurs",
			"Just the Ten of Us",
			"Sister, Sister",
			"Two of a Kind",
			"Teen Angel",
			"You Wish",
			"Clueless",
			"Going Places",
			"Getting By",
			"Meego",
			"Odd Man Out"
		],
		"note": ""
	},
	{
		"cat": "TV",
		"topic": "Name original Nicktoons from the 1990s",
		"answers": [
			"Doug",
			"Rugrats",
			"The Ren & Stimpy Show",
			"Rocko's Modern Life",
			"Aaahh!!! Real Monsters",
			"Hey Arnold!",
			"The Angry Beavers",
			"CatDog",
			"The Wild Thornberrys",
			"Oh Yeah! Cartoons",
			"SpongeBob SquarePants",
			"Rocket Power"
		],
		"note": ""
	},
	{
		"cat": "TV",
		"topic": "Name Cartoon Network \"Cartoon Cartoons\" shows",
		"answers": [
			"Dexter's Laboratory",
			"Johnny Bravo",
			"Cow and Chicken",
			"I Am Weasel",
			"The Powerpuff Girls",
			"Ed, Edd n Eddy",
			"Courage the Cowardly Dog",
			"Mike, Lu & Og",
			"Sheep in the Big City",
			"Time Squad",
			"Codename: Kids Next Door",
			"Grim & Evil",
			"Megas XLR",
			"Camp Lazlo",
			"The Grim Adventures of Billy & Mandy"
		],
		"note": "Samurai Jack and Space Ghost Coast to Coast are fair Cartoon Network originals too."
	},
	{
		"cat": "TV",
		"topic": "Name Nickelodeon game shows",
		"answers": [
			"Double Dare",
			"Family Double Dare",
			"Legends of the Hidden Temple",
			"GUTS",
			"Global GUTS",
			"Figure It Out",
			"Nick Arcade",
			"Get the Picture",
			"Finders Keepers",
			"Wild & Crazy Kids",
			"Think Fast",
			"Make the Grade",
			"Nickelodeon Arena",
			"Slime Time Live",
			"Scaredy Camp"
		],
		"note": ""
	},
	{
		"cat": "TV",
		"topic": "Name Rugrats characters",
		"answers": [
			"Tommy",
			"Chuckie",
			"Phil",
			"Lil",
			"Angelica",
			"Susie",
			"Dil",
			"Kimi",
			"Stu",
			"Didi",
			"Grandpa Lou",
			"Spike",
			"Reptar",
			"Chas",
			"Betty",
			"Drew",
			"Charlotte",
			"Howard"
		],
		"note": "Reptar counts. He is a character in the show."
	},
	{
		"cat": "TV",
		"topic": "Name SpongeBob SquarePants characters",
		"answers": [
			"SpongeBob",
			"Patrick",
			"Squidward",
			"Mr. Krabs",
			"Sandy",
			"Plankton",
			"Karen",
			"Gary",
			"Pearl",
			"Mrs. Puff",
			"Larry the Lobster",
			"Mermaid Man",
			"Barnacle Boy",
			"The Flying Dutchman",
			"Squilliam",
			"Patchy the Pirate",
			"Potty",
			"King Neptune",
			"DoodleBob",
			"Bubble Bass"
		],
		"note": ""
	},
	{
		"cat": "TV",
		"topic": "Name Mighty Morphin Power Rangers characters",
		"answers": [
			"Jason",
			"Zack",
			"Billy",
			"Trini",
			"Kimberly",
			"Tommy",
			"Rocky",
			"Adam",
			"Aisha",
			"Zordon",
			"Alpha 5",
			"Rita Repulsa",
			"Lord Zedd",
			"Goldar",
			"Bulk",
			"Skull",
			"Finster",
			"Squatt",
			"Baboo"
		],
		"note": ""
	},
	{
		"cat": "TV",
		"topic": "Name characters from the 1990s X-Men cartoon",
		"answers": [
			"Cyclops",
			"Wolverine",
			"Rogue",
			"Storm",
			"Beast",
			"Gambit",
			"Jubilee",
			"Jean Grey",
			"Professor X",
			"Morph",
			"Bishop",
			"Magneto",
			"Sabretooth",
			"Mystique",
			"Apocalypse",
			"Mr. Sinister",
			"Juggernaut",
			"Cable",
			"Sentinels"
		],
		"note": "The first nine are the main team."
	},
	{
		"cat": "TV",
		"topic": "Name characters on The Simpsons",
		"answers": [
			"Homer",
			"Marge",
			"Bart",
			"Lisa",
			"Maggie",
			"Grandpa Abe",
			"Mr. Burns",
			"Smithers",
			"Ned Flanders",
			"Moe",
			"Barney",
			"Apu",
			"Krusty",
			"Sideshow Bob",
			"Milhouse",
			"Nelson",
			"Ralph Wiggum",
			"Chief Wiggum",
			"Principal Skinner",
			"Mrs. Krabappel",
			"Lenny",
			"Carl",
			"Otto",
			"Comic Book Guy",
			"Patty",
			"Selma",
			"Dr. Hibbert",
			"Groundskeeper Willie",
			"Mayor Quimby",
			"Troy McClure"
		],
		"note": ""
	},
	{
		"cat": "TV",
		"topic": "Name Looney Tunes characters",
		"answers": [
			"Bugs Bunny",
			"Daffy Duck",
			"Porky Pig",
			"Elmer Fudd",
			"Tweety",
			"Sylvester",
			"Yosemite Sam",
			"Foghorn Leghorn",
			"Pepé Le Pew",
			"Marvin the Martian",
			"Wile E. Coyote",
			"Road Runner",
			"Speedy Gonzales",
			"Tasmanian Devil",
			"Granny",
			"Lola Bunny",
			"Gossamer",
			"Michigan J. Frog",
			"Henery Hawk",
			"Barnyard Dawg",
			"Pete Puma",
			"Sam Sheepdog"
		],
		"note": ""
	},
	{
		"cat": "TV",
		"topic": "Name Teenage Mutant Ninja Turtles characters, heroes or villains",
		"answers": [
			"Leonardo",
			"Donatello",
			"Raphael",
			"Michelangelo",
			"Splinter",
			"April O'Neil",
			"Casey Jones",
			"Shredder",
			"Krang",
			"Bebop",
			"Rocksteady",
			"Baxter Stockman",
			"Irma",
			"Vernon",
			"Foot Clan",
			"Leatherhead"
		],
		"note": ""
	},
	{
		"cat": "TV",
		"topic": "Name Disney Channel Original Movies",
		"answers": [
			"Zenon: Girl of the 21st Century",
			"Halloweentown",
			"Halloweentown II",
			"Smart House",
			"Johnny Tsunami",
			"Motocrossed",
			"Brink!",
			"The Thirteenth Year",
			"Life-Size",
			"Luck of the Irish",
			"Cadet Kelly",
			"Gotta Kick It Up!",
			"The Cheetah Girls",
			"Twitches",
			"High School Musical",
			"Jump In!",
			"Camp Rock",
			"Get a Clue",
			"Read It and Weep",
			"Stuck in the Suburbs",
			"Double Teamed",
			"Tru Confessions",
			"Pixel Perfect",
			"Go Figure",
			"Under Wraps",
			"Phantom of the Megaplex",
			"Can of Worms",
			"Quints",
			"Genius",
			"Horse Sense",
			"Up, Up and Away",
			"The Other Me",
			"Model Behavior",
			"Rip Girls",
			"Princess Protection Program",
			"Starstruck",
			"Lemonade Mouth"
		],
		"note": ""
	},
	{
		"cat": "TV",
		"topic": "Name Kardashian or Jenner family members",
		"answers": [
			"Kim",
			"Kourtney",
			"Khloé",
			"Kris",
			"Kendall",
			"Kylie",
			"Rob",
			"Caitlyn",
			"Robert Kardashian Sr.",
			"North",
			"Mason",
			"Penelope",
			"Reign",
			"True",
			"Stormi",
			"Saint",
			"Chicago",
			"Psalm",
			"Dream"
		],
		"note": ""
	},
	{
		"cat": "Music",
		"topic": "Name the members of New Edition",
		"answers": [
			"Ricky Bell",
			"Michael Bivins",
			"Bobby Brown",
			"Ronnie DeVoe",
			"Ralph Tresvant",
			"Johnny Gill"
		],
		"note": ""
	},
	{
		"cat": "Music",
		"topic": "Name the Spice Girls (nicknames or real names)",
		"answers": [
			"Scary Spice (Mel B)",
			"Sporty Spice (Mel C)",
			"Baby Spice (Emma Bunton)",
			"Ginger Spice (Geri Halliwell)",
			"Posh Spice (Victoria Beckham)"
		],
		"note": "Accept the nickname or the real name. Each person counts once."
	},
	{
		"cat": "Music",
		"topic": "Name the Backstreet Boys and NSYNC members",
		"answers": [
			"AJ McLean",
			"Howie Dorough",
			"Nick Carter",
			"Kevin Richardson",
			"Brian Littrell",
			"Justin Timberlake",
			"JC Chasez",
			"Chris Kirkpatrick",
			"Joey Fatone",
			"Lance Bass"
		],
		"note": ""
	},
	{
		"cat": "Music",
		"topic": "Name anyone who was ever in Destiny's Child",
		"answers": [
			"Beyoncé",
			"Kelly Rowland",
			"Michelle Williams",
			"LeToya Luckett",
			"LaTavia Roberson",
			"Farrah Franklin"
		],
		"note": ""
	},
	{
		"cat": "Music",
		"topic": "Name the members of the Wu-Tang Clan",
		"answers": [
			"RZA",
			"GZA",
			"Method Man",
			"Raekwon",
			"Ghostface Killah",
			"Inspectah Deck",
			"U-God",
			"Masta Killa",
			"Ol' Dirty Bastard",
			"Cappadonna"
		],
		"note": "Cappadonna became an official member later."
	},
	{
		"cat": "Music",
		"topic": "Name the members of the Jackson 5",
		"answers": [
			"Jackie",
			"Tito",
			"Jermaine",
			"Marlon",
			"Michael",
			"Randy"
		],
		"note": "Randy replaced Jermaine in the Jacksons era. Accept him."
	},
	{
		"cat": "Music",
		"topic": "Name Michael Jackson's No. 1 hits on the Billboard Hot 100",
		"answers": [
			"Ben",
			"Don't Stop 'Til You Get Enough",
			"Rock with You",
			"Billie Jean",
			"Beat It",
			"Say Say Say",
			"I Just Can't Stop Loving You",
			"Bad",
			"The Way You Make Me Feel",
			"Man in the Mirror",
			"Dirty Diana",
			"Black or White",
			"You Are Not Alone"
		],
		"note": "That is all 13 of his solo-credited No. 1s."
	},
	{
		"cat": "Music",
		"topic": "Name members of Boyz II Men or Jodeci",
		"answers": [
			"Nathan Morris",
			"Wanya Morris",
			"Shawn Stockman",
			"Michael McCary",
			"K-Ci",
			"JoJo",
			"DeVante Swing",
			"Mr. Dalvin"
		],
		"note": ""
	},
	{
		"cat": "Music",
		"topic": "Name hip-hop duos",
		"answers": [
			"OutKast",
			"Mobb Deep",
			"Kris Kross",
			"Eric B. & Rakim",
			"DJ Jazzy Jeff & the Fresh Prince",
			"Gang Starr",
			"Black Star",
			"Clipse",
			"EPMD",
			"Pete Rock & CL Smooth",
			"UGK",
			"Method Man & Redman",
			"Kid 'n Play",
			"Tag Team",
			"Ying Yang Twins",
			"Big Tymers",
			"Capone-N-Noreaga",
			"Nice & Smooth",
			"Das EFX",
			"Eightball & MJG",
			"Camp Lo",
			"Rae Sremmurd",
			"Run the Jewels",
			"Rob Base & DJ E-Z Rock"
		],
		"note": ""
	},
	{
		"cat": "Music",
		"topic": "Name 1990s R&B groups",
		"answers": [
			"Boyz II Men",
			"Jodeci",
			"Dru Hill",
			"Jagged Edge",
			"112",
			"Blackstreet",
			"SWV",
			"En Vogue",
			"Xscape",
			"TLC",
			"Destiny's Child",
			"Total",
			"702",
			"Allure",
			"Silk",
			"H-Town",
			"Shai",
			"Az Yet",
			"Next",
			"Mint Condition",
			"Color Me Badd",
			"Tony! Toni! Toné!",
			"Hi-Five",
			"Immature",
			"Changing Faces",
			"Brownstone",
			"Zhané",
			"Jade",
			"Intro",
			"K-Ci & JoJo",
			"Ideal",
			"Profyle",
			"Troop",
			"Guy",
			"Bell Biv DeVoe"
		],
		"note": ""
	},
	{
		"cat": "Music",
		"topic": "Name artists signed to Bad Boy Records",
		"answers": [
			"The Notorious B.I.G.",
			"Puff Daddy",
			"Mase",
			"Faith Evans",
			"112",
			"Total",
			"Craig Mack",
			"The LOX",
			"Carl Thomas",
			"Black Rob",
			"Shyne",
			"G. Dep",
			"Loon",
			"Mario Winans",
			"Danity Kane",
			"Day26",
			"Cassie",
			"Yung Joc",
			"Machine Gun Kelly",
			"French Montana"
		],
		"note": ""
	},
	{
		"cat": "Music",
		"topic": "Name artists who recorded for Death Row Records",
		"answers": [
			"Dr. Dre",
			"Snoop Doggy Dogg",
			"2Pac",
			"Tha Dogg Pound",
			"Kurupt",
			"Daz Dillinger",
			"Nate Dogg",
			"The Lady of Rage",
			"Danny Boy",
			"Michel'le",
			"Jewell",
			"MC Hammer",
			"The Outlawz"
		],
		"note": "Warren G was never signed to Death Row."
	},
	{
		"cat": "Music",
		"topic": "Name Whitney Houston songs",
		"answers": [
			"I Wanna Dance with Somebody",
			"How Will I Know",
			"Greatest Love of All",
			"Saving All My Love for You",
			"I Will Always Love You",
			"I'm Every Woman",
			"I Have Nothing",
			"Run to You",
			"Exhale (Shoop Shoop)",
			"My Love Is Your Love",
			"It's Not Right but It's Okay",
			"Heartbreak Hotel",
			"I'm Your Baby Tonight",
			"All the Man That I Need",
			"So Emotional",
			"Where Do Broken Hearts Go",
			"Didn't We Almost Have It All",
			"One Moment in Time",
			"Queen of the Night",
			"Step by Step",
			"Count on Me",
			"I Look to You",
			"You Give Good Love"
		],
		"note": ""
	},
	{
		"cat": "Music",
		"topic": "Name Missy Elliott songs",
		"answers": [
			"The Rain (Supa Dupa Fly)",
			"Get Ur Freak On",
			"Work It",
			"One Minute Man",
			"Lose Control",
			"Gossip Folks",
			"Hot Boyz",
			"Pass That Dutch",
			"Sock It 2 Me",
			"Beep Me 911",
			"We Run This",
			"I'm Really Hot",
			"Ching-a-Ling",
			"4 My People",
			"Take Away",
			"Throw It Up"
		],
		"note": ""
	},
	{
		"cat": "Movies",
		"topic": "Name Pixar movies released through 2010",
		"answers": [
			"Toy Story",
			"A Bug's Life",
			"Toy Story 2",
			"Monsters, Inc.",
			"Finding Nemo",
			"The Incredibles",
			"Cars",
			"Ratatouille",
			"WALL-E",
			"Up",
			"Toy Story 3"
		],
		"note": "All 11 Pixar features from 1995 to 2010."
	},
	{
		"cat": "Movies",
		"topic": "Name Disney animated films from 1989 to 1999",
		"answers": [
			"The Little Mermaid",
			"The Rescuers Down Under",
			"Beauty and the Beast",
			"Aladdin",
			"The Lion King",
			"Pocahontas",
			"The Hunchback of Notre Dame",
			"Hercules",
			"Mulan",
			"Tarzan"
		],
		"note": "The Disney Renaissance. The Nightmare Before Christmas and Toy Story were not Walt Disney Animation films."
	},
	{
		"cat": "Movies",
		"topic": "Name Marvel Cinematic Universe movies, from Iron Man through Endgame",
		"answers": [
			"Iron Man",
			"The Incredible Hulk",
			"Iron Man 2",
			"Thor",
			"Captain America: The First Avenger",
			"The Avengers",
			"Iron Man 3",
			"Thor: The Dark World",
			"Captain America: The Winter Soldier",
			"Guardians of the Galaxy",
			"Avengers: Age of Ultron",
			"Ant-Man",
			"Captain America: Civil War",
			"Doctor Strange",
			"Guardians of the Galaxy Vol. 2",
			"Spider-Man: Homecoming",
			"Thor: Ragnarok",
			"Black Panther",
			"Avengers: Infinity War",
			"Ant-Man and the Wasp",
			"Captain Marvel",
			"Avengers: Endgame"
		],
		"note": "All 22 films of the Infinity Saga."
	},
	{
		"cat": "Movies",
		"topic": "Name Will Smith movies",
		"answers": [
			"Bad Boys",
			"Independence Day",
			"Men in Black",
			"Enemy of the State",
			"Wild Wild West",
			"The Legend of Bagger Vance",
			"Ali",
			"Men in Black II",
			"Bad Boys II",
			"I, Robot",
			"Shark Tale",
			"Hitch",
			"The Pursuit of Happyness",
			"I Am Legend",
			"Hancock",
			"Seven Pounds",
			"Men in Black 3",
			"After Earth",
			"Focus",
			"Concussion",
			"Suicide Squad",
			"Collateral Beauty",
			"Bright",
			"Aladdin",
			"Gemini Man",
			"Bad Boys for Life",
			"King Richard",
			"Emancipation",
			"Six Degrees of Separation",
			"Made in America",
			"Where the Day Takes You",
			"Spies in Disguise",
			"Bad Boys: Ride or Die"
		],
		"note": ""
	},
	{
		"cat": "Movies",
		"topic": "Name Denzel Washington movies",
		"answers": [
			"Glory",
			"Malcolm X",
			"Philadelphia",
			"The Pelican Brief",
			"Crimson Tide",
			"Devil in a Blue Dress",
			"Courage Under Fire",
			"The Preacher's Wife",
			"He Got Game",
			"The Siege",
			"The Bone Collector",
			"The Hurricane",
			"Remember the Titans",
			"Training Day",
			"John Q",
			"Antwone Fisher",
			"Out of Time",
			"Man on Fire",
			"The Manchurian Candidate",
			"Inside Man",
			"Déjà Vu",
			"American Gangster",
			"The Great Debaters",
			"The Taking of Pelham 123",
			"The Book of Eli",
			"Unstoppable",
			"Safe House",
			"Flight",
			"2 Guns",
			"The Equalizer",
			"The Magnificent Seven",
			"Fences",
			"Roman J. Israel, Esq.",
			"The Equalizer 2",
			"The Little Things",
			"The Tragedy of Macbeth",
			"The Equalizer 3",
			"Gladiator II",
			"Mo' Better Blues",
			"Mississippi Masala",
			"Ricochet",
			"Cry Freedom",
			"Fallen",
			"Virtuosity",
			"Much Ado About Nothing"
		],
		"note": ""
	},
	{
		"cat": "Movies",
		"topic": "Name Tyler Perry movies with Madea",
		"answers": [
			"Diary of a Mad Black Woman",
			"Madea's Family Reunion",
			"Meet the Browns",
			"Madea Goes to Jail",
			"I Can Do Bad All by Myself",
			"Madea's Big Happy Family",
			"Madea's Witness Protection",
			"A Madea Christmas",
			"Boo! A Madea Halloween",
			"Boo 2! A Madea Halloween",
			"A Madea Family Funeral",
			"A Madea Homecoming",
			"Madea's Destination Wedding"
		],
		"note": ""
	},
	{
		"cat": "Movies",
		"topic": "Name Fast & Furious movies",
		"answers": [
			"The Fast and the Furious",
			"2 Fast 2 Furious",
			"Tokyo Drift",
			"Fast & Furious",
			"Fast Five",
			"Fast & Furious 6",
			"Furious 7",
			"The Fate of the Furious",
			"Hobbs & Shaw",
			"F9",
			"Fast X"
		],
		"note": ""
	},
	{
		"cat": "Movies",
		"topic": "Name actors who have played James Bond",
		"answers": [
			"Sean Connery",
			"George Lazenby",
			"Roger Moore",
			"Timothy Dalton",
			"Pierce Brosnan",
			"Daniel Craig",
			"David Niven",
			"Barry Nelson"
		],
		"note": "Niven (1967 spoof) and Nelson (1954 TV) are the deep cuts."
	},
	{
		"cat": "Movies",
		"topic": "Name actors who played Batman in live action",
		"answers": [
			"Adam West",
			"Michael Keaton",
			"Val Kilmer",
			"George Clooney",
			"Christian Bale",
			"Ben Affleck",
			"Robert Pattinson",
			"Lewis Wilson",
			"Robert Lowery"
		],
		"note": ""
	},
	{
		"cat": "Movies",
		"topic": "Name actors who played Superman or Spider-Man",
		"answers": [
			"Christopher Reeve",
			"Brandon Routh",
			"Henry Cavill",
			"George Reeves",
			"Kirk Alyn",
			"Dean Cain",
			"Tom Welling",
			"Tyler Hoechlin",
			"David Corenswet",
			"Tobey Maguire",
			"Andrew Garfield",
			"Tom Holland",
			"Nicholas Hammond"
		],
		"note": ""
	},
	{
		"cat": "Movies",
		"topic": "Name Best Picture winners for films released 1990–1999",
		"answers": [
			"Dances with Wolves",
			"The Silence of the Lambs",
			"Unforgiven",
			"Schindler's List",
			"Forrest Gump",
			"Braveheart",
			"The English Patient",
			"Titanic",
			"Shakespeare in Love",
			"American Beauty"
		],
		"note": "One per year, 1990 to 1999."
	},
	{
		"cat": "Movies",
		"topic": "Name Eddie Murphy movies",
		"answers": [
			"48 Hrs.",
			"Trading Places",
			"Beverly Hills Cop",
			"Beverly Hills Cop II",
			"Beverly Hills Cop III",
			"The Golden Child",
			"Coming to America",
			"Harlem Nights",
			"Another 48 Hrs.",
			"Boomerang",
			"The Distinguished Gentleman",
			"The Nutty Professor",
			"Metro",
			"Doctor Dolittle",
			"Mulan",
			"Life",
			"Bowfinger",
			"Nutty Professor II: The Klumps",
			"Shrek",
			"Dr. Dolittle 2",
			"Showtime",
			"I Spy",
			"Daddy Day Care",
			"The Haunted Mansion",
			"Dreamgirls",
			"Norbit",
			"Tower Heist",
			"Dolemite Is My Name",
			"Coming 2 America",
			"Vampire in Brooklyn",
			"Holy Man",
			"The Adventures of Pluto Nash",
			"Meet Dave",
			"Imagine That",
			"A Thousand Words",
			"You People",
			"Candy Cane Lane"
		],
		"note": ""
	},
	{
		"cat": "Sports",
		"topic": "Name members of the 1992 Olympic Dream Team",
		"answers": [
			"Michael Jordan",
			"Magic Johnson",
			"Larry Bird",
			"Scottie Pippen",
			"Charles Barkley",
			"Karl Malone",
			"John Stockton",
			"Patrick Ewing",
			"David Robinson",
			"Chris Mullin",
			"Clyde Drexler",
			"Christian Laettner"
		],
		"note": "All 12."
	},
	{
		"cat": "Sports",
		"topic": "Name players on the 1990s Chicago Bulls title teams",
		"answers": [
			"Michael Jordan",
			"Scottie Pippen",
			"Dennis Rodman",
			"Horace Grant",
			"Toni Kukoč",
			"Ron Harper",
			"Steve Kerr",
			"John Paxson",
			"B.J. Armstrong",
			"Bill Cartwright",
			"Luc Longley",
			"Bill Wennington",
			"Scott Williams",
			"Stacey King",
			"Will Perdue",
			"Jud Buechler",
			"Randy Brown",
			"Jason Caffey",
			"Dickey Simpkins",
			"Craig Hodges",
			"Cliff Levingston",
			"Scott Burrell",
			"Joe Kleine",
			"Robert Parish",
			"Rusty LaRue",
			"Dennis Hopson"
		],
		"note": "Phil Jackson coached; he does not count as a player."
	},
	{
		"cat": "Sports",
		"topic": "Name the 32 current NFL teams",
		"answers": [
			"Arizona Cardinals",
			"Atlanta Falcons",
			"Baltimore Ravens",
			"Buffalo Bills",
			"Carolina Panthers",
			"Chicago Bears",
			"Cincinnati Bengals",
			"Cleveland Browns",
			"Dallas Cowboys",
			"Denver Broncos",
			"Detroit Lions",
			"Green Bay Packers",
			"Houston Texans",
			"Indianapolis Colts",
			"Jacksonville Jaguars",
			"Kansas City Chiefs",
			"Las Vegas Raiders",
			"Los Angeles Chargers",
			"Los Angeles Rams",
			"Miami Dolphins",
			"Minnesota Vikings",
			"New England Patriots",
			"New Orleans Saints",
			"New York Giants",
			"New York Jets",
			"Philadelphia Eagles",
			"Pittsburgh Steelers",
			"San Francisco 49ers",
			"Seattle Seahawks",
			"Tampa Bay Buccaneers",
			"Tennessee Titans",
			"Washington Commanders"
		],
		"note": "Nickname alone is fine."
	},
	{
		"cat": "Games",
		"topic": "Name Super Mario characters",
		"answers": [
			"Mario",
			"Luigi",
			"Princess Peach",
			"Bowser",
			"Toad",
			"Yoshi",
			"Wario",
			"Waluigi",
			"Donkey Kong",
			"Daisy",
			"Koopa Troopa",
			"Goomba",
			"Boo",
			"Shy Guy",
			"Birdo",
			"Diddy Kong",
			"Kamek",
			"Lakitu",
			"Bowser Jr.",
			"Toadette",
			"Rosalina",
			"Dry Bones",
			"Chain Chomp",
			"Piranha Plant",
			"King Boo",
			"Bullet Bill",
			"Hammer Bro",
			"Blooper",
			"Cheep Cheep",
			"Thwomp",
			"Toadsworth"
		],
		"note": ""
	},
	{
		"cat": "Games",
		"topic": "Name Nintendo game consoles and handhelds",
		"answers": [
			"NES",
			"Super Nintendo",
			"Nintendo 64",
			"GameCube",
			"Wii",
			"Wii U",
			"Switch",
			"Game Boy",
			"Game Boy Pocket",
			"Game Boy Color",
			"Game Boy Advance",
			"Game Boy Advance SP",
			"Game Boy Micro",
			"Virtual Boy",
			"Nintendo DS",
			"DS Lite",
			"DSi",
			"3DS",
			"2DS",
			"Game & Watch",
			"Famicom",
			"Switch Lite",
			"Switch 2"
		],
		"note": ""
	},
	{
		"cat": "Games",
		"topic": "Name Sega game consoles",
		"answers": [
			"SG-1000",
			"Master System",
			"Genesis",
			"Mega Drive",
			"Game Gear",
			"Sega CD",
			"32X",
			"Saturn",
			"Dreamcast",
			"Nomad",
			"Pico"
		],
		"note": "Genesis and Mega Drive are the same machine. Count them once."
	},
	{
		"cat": "Games",
		"topic": "Name Street Fighter II characters",
		"answers": [
			"Ryu",
			"Ken",
			"Chun-Li",
			"Guile",
			"Blanka",
			"E. Honda",
			"Zangief",
			"Dhalsim",
			"M. Bison",
			"Balrog",
			"Vega",
			"Sagat",
			"Cammy",
			"T. Hawk",
			"Fei Long",
			"Dee Jay",
			"Akuma"
		],
		"note": ""
	},
	{
		"cat": "Games",
		"topic": "Name Mortal Kombat characters (first two games)",
		"answers": [
			"Liu Kang",
			"Johnny Cage",
			"Sonya Blade",
			"Raiden",
			"Scorpion",
			"Sub-Zero",
			"Kano",
			"Goro",
			"Shang Tsung",
			"Reptile",
			"Kitana",
			"Mileena",
			"Jax",
			"Kung Lao",
			"Baraka",
			"Shao Kahn",
			"Kintaro",
			"Noob Saibot",
			"Smoke",
			"Jade"
		],
		"note": ""
	},
	{
		"cat": "Games",
		"topic": "Name Mario Kart items",
		"answers": [
			"Banana",
			"Green Shell",
			"Red Shell",
			"Spiny Shell (Blue Shell)",
			"Mushroom",
			"Triple Mushroom",
			"Golden Mushroom",
			"Star",
			"Lightning",
			"Bob-omb",
			"Bullet Bill",
			"Boo",
			"Fake Item Box",
			"Blooper",
			"POW Block",
			"Feather",
			"Coin",
			"Super Horn",
			"Fire Flower",
			"Mega Mushroom",
			"Thunder Cloud",
			"Piranha Plant",
			"Boomerang Flower",
			"Super Leaf",
			"Lucky Seven"
		],
		"note": ""
	},
	{
		"cat": "Games",
		"topic": "Name Pokémon types",
		"answers": [
			"Normal",
			"Fire",
			"Water",
			"Grass",
			"Electric",
			"Ice",
			"Fighting",
			"Poison",
			"Ground",
			"Flying",
			"Psychic",
			"Bug",
			"Rock",
			"Ghost",
			"Dragon",
			"Dark",
			"Steel",
			"Fairy"
		],
		"note": "18 types today."
	},
	{
		"cat": "Games",
		"topic": "Name first-generation Pokémon starters and their evolutions, plus Pikachu and Raichu",
		"answers": [
			"Bulbasaur",
			"Ivysaur",
			"Venusaur",
			"Charmander",
			"Charmeleon",
			"Charizard",
			"Squirtle",
			"Wartortle",
			"Blastoise",
			"Pikachu",
			"Raichu"
		],
		"note": ""
	},
	{
		"cat": "Games",
		"topic": "Name Monopoly tokens, past or present",
		"answers": [
			"Thimble",
			"Top hat",
			"Iron",
			"Boot",
			"Battleship",
			"Cannon",
			"Race car",
			"Scottie dog",
			"Wheelbarrow",
			"Horse and rider",
			"Cat",
			"Money bag",
			"T-Rex",
			"Rubber duck",
			"Penguin"
		],
		"note": ""
	},
	{
		"cat": "Toys",
		"topic": "Name cereal mascots",
		"answers": [
			"Tony the Tiger",
			"Toucan Sam",
			"Trix Rabbit",
			"Lucky the Leprechaun",
			"Cap'n Crunch",
			"Snap, Crackle and Pop",
			"Sonny the Cuckoo Bird",
			"Count Chocula",
			"Franken Berry",
			"Boo Berry",
			"Buzz the Honey Nut Cheerios Bee",
			"Dig'em Frog",
			"Sugar Bear",
			"Chip the Dog",
			"Wendell the Baker",
			"Cornelius the Corn Flakes Rooster",
			"Fred and Barney"
		],
		"note": "Snap, Crackle and Pop count as three if named separately."
	},
	{
		"cat": "Toys",
		"topic": "Name fast-food mascots",
		"answers": [
			"Ronald McDonald",
			"Grimace",
			"Hamburglar",
			"Birdie",
			"Mayor McCheese",
			"Officer Big Mac",
			"The Fry Kids",
			"The Burger King",
			"Wendy",
			"Jack (Jack in the Box)",
			"Colonel Sanders",
			"The Taco Bell Chihuahua",
			"Little Caesar",
			"Big Boy",
			"Captain Crook",
			"Speedee"
		],
		"note": ""
	},
	{
		"cat": "Toys",
		"topic": "Name Girl Scout cookies, past or present",
		"answers": [
			"Thin Mints",
			"Samoas (Caramel deLites)",
			"Tagalongs (Peanut Butter Patties)",
			"Do-si-dos (Peanut Butter Sandwich)",
			"Trefoils (Shortbread)",
			"Lemonades",
			"Savannah Smiles",
			"Toffee-tastic",
			"Girl Scout S'mores",
			"Adventurefuls",
			"Thanks-A-Lot",
			"Lemon-Ups",
			"Toast-Yay!",
			"Exploremores",
			"Daisy Go Rounds",
			"Cartwheels"
		],
		"note": "Bakery names count as the same cookie."
	},
	{
		"cat": "Family",
		"topic": "Name Jamaican dishes",
		"answers": [
			"Ackee and saltfish",
			"Jerk chicken",
			"Jerk pork",
			"Curry goat",
			"Curry chicken",
			"Oxtail",
			"Rice and peas",
			"Festival",
			"Bammy",
			"Callaloo",
			"Escovitch fish",
			"Beef patty",
			"Brown stew chicken",
			"Rundown",
			"Mannish water",
			"Cow foot",
			"Fried dumpling",
			"Hard dough bread",
			"Bulla",
			"Gizzada",
			"Toto",
			"Sweet potato pudding",
			"Fried plantain",
			"Steamed cabbage",
			"Stamp and go (saltfish fritters)",
			"Pepper pot soup",
			"Red pea soup",
			"Chicken foot soup",
			"Coco bread",
			"Stew peas",
			"Blue draws (tie-a-leaf)",
			"Grater cake",
			"Coconut drops",
			"Peanut punch",
			"Sorrel",
			"Fish tea",
			"Saltfish fritters",
			"Steamed fish"
		],
		"note": ""
	},
	{
		"cat": "Family",
		"topic": "Name the Seven Dwarfs",
		"answers": [
			"Doc",
			"Grumpy",
			"Happy",
			"Sleepy",
			"Bashful",
			"Sneezy",
			"Dopey"
		],
		"note": ""
	},
	{
		"cat": "Family",
		"topic": "Name the Weasley family members in Harry Potter",
		"answers": [
			"Arthur",
			"Molly",
			"Bill",
			"Charlie",
			"Percy",
			"Fred",
			"George",
			"Ron",
			"Ginny"
		],
		"note": ""
	},
	{
		"cat": "Family",
		"topic": "Name the seven Harry Potter books",
		"answers": [
			"Sorcerer's Stone",
			"Chamber of Secrets",
			"Prisoner of Azkaban",
			"Goblet of Fire",
			"Order of the Phoenix",
			"Half-Blood Prince",
			"Deathly Hallows"
		],
		"note": ""
	},
	{
		"cat": "Family",
		"topic": "Name U.S. states that start with M",
		"answers": [
			"Maine",
			"Maryland",
			"Massachusetts",
			"Michigan",
			"Minnesota",
			"Mississippi",
			"Missouri",
			"Montana"
		],
		"note": ""
	},
	{
		"cat": "Family",
		"topic": "Name Japanese car brands",
		"answers": [
			"Toyota",
			"Honda",
			"Nissan",
			"Mazda",
			"Subaru",
			"Mitsubishi",
			"Suzuki",
			"Lexus",
			"Acura",
			"Infiniti",
			"Isuzu",
			"Daihatsu",
			"Datsun",
			"Scion"
		],
		"note": ""
	},
	{
		"cat": "Family",
		"topic": "Name the planets in our solar system",
		"answers": [
			"Mercury",
			"Venus",
			"Earth",
			"Mars",
			"Jupiter",
			"Saturn",
			"Uranus",
			"Neptune"
		],
		"note": "Pluto does not count anymore."
	},
	{
		"cat": "Family",
		"topic": "Name Apple iPod models",
		"answers": [
			"iPod Classic",
			"iPod Mini",
			"iPod Nano",
			"iPod Shuffle",
			"iPod Touch",
			"iPod Photo",
			"iPod U2 Special Edition"
		],
		"note": ""
	},
	{
		"cat": "Family",
		"topic": "Name social media apps or sites from 2000 to 2012",
		"answers": [
			"Friendster",
			"MySpace",
			"Facebook",
			"Twitter",
			"LinkedIn",
			"Hi5",
			"Bebo",
			"Orkut",
			"Xanga",
			"LiveJournal",
			"Tumblr",
			"Instagram",
			"Pinterest",
			"Snapchat",
			"Vine",
			"Google+",
			"Foursquare",
			"Flickr",
			"YouTube",
			"Reddit",
			"Digg",
			"Black Planet",
			"MiGente",
			"Tagged",
			"Ning"
		],
		"note": "Black Planet launched in 1999; accept it."
	}
];
// src/games/bidprove/rules.ts
var ROUND_OPTIONS$2 = [5, 8];
/** Categories whose answers are people or characters: a first or last name alone counts. */
var NAME_CATS = /* @__PURE__ */ new Set([
	"TV",
	"Music",
	"Sports",
	"Games"
]);
var listOf = (s) => LISTS[s.deck[s.round]];
var maxBid = (l) => Math.min(20, l.answers.length);
/** The forms of an answer we accept: the whole thing, the part before or inside brackets, and for names a first or last name. */
function forms(l, answer) {
	const out = [answer, answer.split("(")[0]];
	const inside = answer.match(/\(([^)]+)\)/);
	if (inside) out.push(inside[1]);
	if (NAME_CATS.has(l.cat)) {
		const words = norm(answer.split("(")[0]).split(" ");
		if (words.length >= 2 && words.length <= 3) {
			if (words[0].length >= 3 && !/^(mr|mrs|dr|lt|uncle|aunt|the|king|grandpa|mama|big)$/.test(words[0])) out.push(words[0]);
			if (words[words.length - 1].length >= 4) out.push(words[words.length - 1]);
		}
	}
	return [...new Set(out.map(norm).filter(Boolean))];
}
/** Which answer a guess names, or -1. Answers already found do not count again. */
function matchAnswer(l, text, found) {
	const g = norm(text);
	if (!g) return -1;
	for (const strict of [true, false]) for (let i = 0; i < l.answers.length; i++) {
		if (found.includes(i)) continue;
		if (forms(l, l.answers[i]).some((f) => strict ? f === g || f.replace(/ /g, "") === g.replace(/ /g, "") : closeEnough(g, f))) return i;
	}
	return -1;
}
function createState$11(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Bid & Prove needs 2–4 players");
	const rounds = ROUND_OPTIONS$2.includes(options.rounds) ? options.rounds : 5;
	const seats = Array.from({ length: players }, (_, i) => i);
	return {
		players,
		deck: shuffle$2(LISTS.map((_, i) => i), rng).slice(0, rounds),
		rounds,
		round: 0,
		phase: "bid",
		bids: seats.map(() => null),
		order: [],
		holder: null,
		bid: 0,
		found: [],
		misses: [],
		scores: seats.map(() => 0),
		last: null,
		result: { kind: "playing" }
	};
}
var allSeats = (s) => s.scores.map((_, i) => i);
var waitingBids = (s) => allSeats(s).filter((i) => !s.order.includes(i));
/** Everyone has bid (or time ran out): the highest bid proves it. */
function startProve(s, events) {
	const l = listOf(s);
	const bidders = s.order.length ? s.order : [s.round % s.players];
	const bids = s.bids.map((b, i) => b === null && !s.order.length && i === bidders[0] ? 2 : b);
	let holder = bidders[0];
	for (const i of bidders) if ((bids[i] ?? 0) > (bids[holder] ?? 0)) holder = i;
	const bid = Math.min(maxBid(l), bids[holder] ?? 2);
	events.push({
		kind: "prove",
		seat: holder,
		bid
	});
	return {
		...s,
		bids,
		phase: "prove",
		holder,
		bid
	};
}
function settle$2(s, ok, events) {
	const holder = s.holder;
	const gains = s.scores.map(() => 0);
	if (ok) gains[holder] = s.bid * 100;
	else {
		const rivals = allSeats(s).filter((i) => i !== holder);
		const each = Math.round(s.bid * 50 / rivals.length / 10) * 10;
		for (const i of rivals) gains[i] = each;
	}
	const scores = s.scores.map((n, i) => n + gains[i]);
	const last = {
		list: s.deck[s.round],
		holder,
		bid: s.bid,
		found: s.found,
		ok,
		gains,
		bids: s.bids
	};
	events.push({
		kind: "settled",
		seat: holder,
		ok
	});
	const round = s.round + 1;
	const base = {
		...s,
		scores,
		last,
		round,
		phase: "bid",
		bids: s.bids.map(() => null),
		order: [],
		holder: null,
		bid: 0,
		found: [],
		misses: []
	};
	if (round >= s.rounds) {
		const best = Math.max(...scores);
		const winners = allSeats(s).filter((i) => scores[i] === best);
		events.push({
			kind: "win",
			winners
		});
		return {
			...base,
			round: s.round,
			result: {
				kind: "won",
				winners
			}
		};
	}
	return base;
}
function canMove$3(s, seat) {
	if (s.result.kind !== "playing") return false;
	return s.phase === "bid" ? waitingBids(s).includes(seat) : s.holder === seat;
}
function legalMoves$10(s, seat) {
	if (!canMove$3(s, seat)) return [];
	if (s.phase === "prove") return [{ kind: "stop" }];
	return Array.from({ length: maxBid(listOf(s)) - 2 + 1 }, (_, i) => ({
		kind: "bid",
		n: 2 + i
	}));
}
function applyMove$13(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!canMove$3(state, seat)) throw new Error(state.phase === "bid" ? "You already bid." : "Only the high bidder names answers.");
	const events = [];
	if (state.phase === "bid") {
		const n = move?.kind === "bid" ? move.n : NaN;
		if (!Number.isInteger(n) || n < 2 || n > maxBid(listOf(state))) throw new Error("Pick a bid.");
		const s = {
			...state,
			bids: state.bids.map((b, i) => i === seat ? n : b),
			order: [...state.order, seat]
		};
		events.push({
			kind: "locked",
			seat
		});
		return {
			state: waitingBids(s).length === 0 ? startProve(s, events) : s,
			events
		};
	}
	if (move?.kind === "stop") return {
		state: settle$2(state, false, events),
		events
	};
	if (move?.kind !== "name" || typeof move.text !== "string" || !move.text.trim()) throw new Error("Type an answer.");
	if (move.round !== void 0 && move.round !== state.round) throw new Error("Too late: that round is over.");
	const text = move.text.trim().slice(0, 60);
	const i = matchAnswer(listOf(state), text, state.found);
	if (i < 0) {
		events.push({
			kind: "miss",
			seat,
			text
		});
		return {
			state: {
				...state,
				misses: [...state.misses, text].slice(-6)
			},
			events
		};
	}
	const s = {
		...state,
		found: [...state.found, i]
	};
	events.push({
		kind: "hit",
		seat,
		answer: listOf(state).answers[i]
	});
	return {
		state: s.found.length >= s.bid ? settle$2(s, true, events) : s,
		events
	};
}
/** Bidding time is up: bid as it stands. Proving time is up: fell short. */
function onTimeout$10(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	return {
		state: state.phase === "bid" ? startProve(state, events) : settle$2(state, false, events),
		events
	};
}
/** The computer bids what it thinks it knows, then names answers it knows. */
function chooseMove$11(s, _seat, level, rng) {
	const l = listOf(s);
	const know = level === "simple" ? .35 : .6;
	if (s.phase === "bid") {
		const guess = Math.round(l.answers.length * know * (.6 + rng() * .6));
		return {
			kind: "bid",
			n: Math.max(2, Math.min(maxBid(l), guess))
		};
	}
	const left = l.answers.map((_, i) => i).filter((i) => !s.found.includes(i));
	if (!left.length || rng() > know + .25) return { kind: "stop" };
	return {
		kind: "name",
		text: l.answers[left[Math.floor(rng() * left.length)]],
		round: s.round
	};
}
var bidProveRules = {
	id: "bidprove",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$11(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind !== "playing" ? null : s.phase === "bid" ? waitingBids(s)[0] ?? null : s.holder,
	canMove: canMove$3,
	turnKey: (s) => `${s.round}:${s.phase}`,
	legalMoves: legalMoves$10,
	applyMove: (s, seat, move) => applyMove$13(s, seat, move),
	onTimeout: (s) => onTimeout$10(s),
	status: (s) => s.result,
	chooseMove: chooseMove$11
};
/** Hide other players' bids until everyone has bid. */
function redactBidProve(s, seat, over) {
	if (over || s.phase !== "bid") return s;
	return {
		...s,
		bids: s.bids.map((b, i) => i === seat ? b : null)
	};
}
// src/games/riddles/riddles.ts
var RIDDLES = [
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"I have cities, but no houses.",
			"I have mountains, but no trees.",
			"I have water, but no fish."
		],
		"a": "A map",
		"alt": []
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"The more of me you take,",
			"the more you leave behind.",
			"Every step proves it."
		],
		"a": "Footsteps",
		"alt": ["steps"]
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"I'm always in front of you",
			"but can never be seen.",
			"Tomorrow I'll still be here."
		],
		"a": "The future",
		"alt": []
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"I can be cracked, made, told and played.",
			"Some people never get me.",
			"A good one makes you laugh."
		],
		"a": "A joke",
		"alt": []
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"I'm tall when I'm young",
			"and short when I'm old.",
			"Light me and I start shrinking."
		],
		"a": "A candle",
		"alt": []
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"I have a neck but no head,",
			"two arms but no hands.",
			"Hang me up when you're done."
		],
		"a": "A shirt",
		"alt": ["t-shirt"]
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"I go up and down",
			"but never move.",
			"You climb me every day."
		],
		"a": "Stairs",
		"alt": ["staircase"]
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"The more you dry with me,",
			"the wetter I get.",
			"I hang in the bathroom."
		],
		"a": "A towel",
		"alt": []
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"Forward I am heavy,",
			"backward I am not.",
			"I am a word."
		],
		"a": "Ton",
		"alt": []
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"I have one eye",
			"but cannot see.",
			"Thread goes through me."
		],
		"a": "A needle",
		"alt": []
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"I get bigger",
			"the more you take away from me.",
			"Dig and see."
		],
		"a": "A hole",
		"alt": []
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"You break me",
			"without ever touching me.",
			"Saying my name does it."
		],
		"a": "Silence",
		"alt": []
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"I'm full of holes",
			"but I still hold water.",
			"Squeeze me in the kitchen."
		],
		"a": "A sponge",
		"alt": []
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"I have hands",
			"but cannot clap.",
			"I tell you when to go home."
		],
		"a": "A clock",
		"alt": ["watch"]
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"I fly without wings",
			"and cry without eyes.",
			"Wherever I go, darkness follows."
		],
		"a": "A cloud",
		"alt": ["storm cloud"]
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"I run but never walk,",
			"have a mouth but never talk,",
			"have a bed but never sleep."
		],
		"a": "A river",
		"alt": []
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"You buy me to eat",
			"but never eat me.",
			"I hold your dinner."
		],
		"a": "A plate",
		"alt": ["plate", "bowl"]
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"I have a thumb and four fingers",
			"but I'm not alive.",
			"I keep you warm in winter."
		],
		"a": "A glove",
		"alt": []
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"I go around the world",
			"while staying in a corner.",
			"You lick me first."
		],
		"a": "A stamp",
		"alt": ["postage stamp"]
	},
	{
		"v": 200,
		"cat": "What Am I",
		"lines": [
			"What can you catch",
			"but never throw?",
			"You get it in winter."
		],
		"a": "A cold",
		"alt": []
	},
	{
		"v": 200,
		"cat": "Brain Twister",
		"lines": [
			"A rooster lays an egg",
			"on the very top of a slanted barn roof.",
			"Which side does it roll down?"
		],
		"a": "Neither: roosters don't lay eggs",
		"alt": [
			"neither",
			"roosters don't lay eggs",
			"roosters dont lay eggs"
		]
	},
	{
		"v": 200,
		"cat": "Brain Twister",
		"lines": [
			"How many months",
			"have 28 days?",
			"Think about every month."
		],
		"a": "All 12",
		"alt": [
			"twelve",
			"all of them",
			"12",
			"all",
			"every month"
		]
	},
	{
		"v": 200,
		"cat": "Brain Twister",
		"lines": [
			"A man pushes his car to a hotel",
			"and tells the owner he's bankrupt.",
			"Why?"
		],
		"a": "He's playing Monopoly",
		"alt": ["monopoly"]
	},
	{
		"v": 200,
		"cat": "Brain Twister",
		"lines": [
			"What has to be broken",
			"before you can use it?",
			"Breakfast needs it."
		],
		"a": "An egg",
		"alt": []
	},
	{
		"v": 200,
		"cat": "Brain Twister",
		"lines": [
			"Mary's father has five daughters:",
			"Nana, Nene, Nini, Nono.",
			"What is the fifth daughter's name?"
		],
		"a": "Mary",
		"alt": []
	},
	{
		"v": 200,
		"cat": "Brain Twister",
		"lines": [
			"If you have me, you want to share me.",
			"If you share me, you don't have me.",
			"Keep me."
		],
		"a": "A secret",
		"alt": []
	},
	{
		"v": 200,
		"cat": "Brain Twister",
		"lines": [
			"What word is spelled wrong",
			"in every single dictionary?",
			"Look closely at the question."
		],
		"a": "Wrong",
		"alt": []
	},
	{
		"v": 200,
		"cat": "Brain Twister",
		"lines": [
			"A plane crashes exactly on the US-Canada border.",
			"Where do they bury the survivors?",
			"Read it again."
		],
		"a": "You don't bury survivors",
		"alt": [
			"nowhere",
			"survivors",
			"dont bury survivors"
		]
	},
	{
		"v": 200,
		"cat": "Who Am I",
		"lines": [
			"I live in a pineapple",
			"under the sea.",
			"My best friend is a starfish."
		],
		"a": "SpongeBob SquarePants",
		"alt": ["spongebob"]
	},
	{
		"v": 200,
		"cat": "Who Am I",
		"lines": [
			"I'm a plumber",
			"but I spend more time saving a princess.",
			"My brother wears green."
		],
		"a": "Mario",
		"alt": ["super mario"]
	},
	{
		"v": 200,
		"cat": "Who Am I",
		"lines": [
			"I was the original Fresh Prince,",
			"then I fought aliens in Independence Day.",
			"I played the Genie in the new Aladdin."
		],
		"a": "Will Smith",
		"alt": []
	},
	{
		"v": 200,
		"cat": "Who Am I",
		"lines": [
			"I'm yellow, I'm a dad,",
			"I work at a nuclear plant,",
			"and I say \"D'oh!\""
		],
		"a": "Homer Simpson",
		"alt": ["homer"]
	},
	{
		"v": 200,
		"cat": "Who Am I",
		"lines": [
			"I'm a hedgehog",
			"who runs really fast.",
			"I collect gold rings."
		],
		"a": "Sonic",
		"alt": ["sonic the hedgehog"]
	},
	{
		"v": 200,
		"cat": "Who Am I",
		"lines": [
			"I'm a blocky world",
			"where you mine and craft.",
			"Watch out for Creepers."
		],
		"a": "Minecraft",
		"alt": []
	},
	{
		"v": 200,
		"cat": "Who Am I",
		"lines": [
			"I'm a battle royale",
			"where you build walls in seconds.",
			"The bus drops you off."
		],
		"a": "Fortnite",
		"alt": []
	},
	{
		"v": 200,
		"cat": "Who Am I",
		"lines": [
			"I'm 8 years old, I swear a lot,",
			"I live in a quiet mountain town,",
			"and I'm big-boned, not fat."
		],
		"a": "Eric Cartman",
		"alt": ["cartman"]
	},
	{
		"v": 200,
		"cat": "Wordplay",
		"lines": [
			"What starts with T, ends with T,",
			"and has T in it?",
			"You pour from it."
		],
		"a": "A teapot",
		"alt": ["teapot"]
	},
	{
		"v": 200,
		"cat": "Wordplay",
		"lines": [
			"What has 13 hearts",
			"but no other organs?",
			"Shuffle me."
		],
		"a": "A deck of cards",
		"alt": ["deck of cards", "cards"]
	},
	{
		"v": 200,
		"cat": "Wordplay",
		"lines": [
			"What word becomes shorter",
			"when you add two letters to it?",
			"Read it literally."
		],
		"a": "Short",
		"alt": []
	},
	{
		"v": 200,
		"cat": "Wordplay",
		"lines": [
			"What starts with E, ends with E,",
			"but usually contains only one letter?",
			"It's in your mailbox."
		],
		"a": "An envelope",
		"alt": ["envelope"]
	},
	{
		"v": 200,
		"cat": "Pop Culture",
		"lines": [
			"I'm a toy you had to feed and clean",
			"or I'd die on your keychain.",
			"Kids took me to school in '97."
		],
		"a": "Tamagotchi",
		"alt": []
	},
	{
		"v": 200,
		"cat": "Pop Culture",
		"lines": [
			"I'm a phone that flips open,",
			"super thin and metal.",
			"Every celebrity had one in 2005."
		],
		"a": "Motorola Razr",
		"alt": ["razr"]
	},
	{
		"v": 200,
		"cat": "Pop Culture",
		"lines": [
			"I'm a small bird",
			"that was the logo of a social app",
			"until a billionaire renamed it X."
		],
		"a": "Twitter",
		"alt": []
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"I have keys but no locks,",
			"space but no room.",
			"You can enter, but you can't go inside."
		],
		"a": "A keyboard",
		"alt": ["computer keyboard"]
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"I am taken from a mine",
			"and shut up in a wooden case,",
			"from which I am never released, yet I am used by almost everybody."
		],
		"a": "Pencil lead",
		"alt": ["graphite", "pencil"]
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"I have bark but no bite,",
			"rings but no phone,",
			"and I get taller every year."
		],
		"a": "A tree",
		"alt": []
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"Feed me and I live,",
			"give me a drink and I die.",
			"I spread when you're careless."
		],
		"a": "Fire",
		"alt": []
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"I'm light as a feather,",
			"yet the strongest person can't hold me",
			"for more than a few minutes."
		],
		"a": "Breath",
		"alt": ["your breath"]
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"I'm made of water,",
			"but put me in water and I disappear.",
			"I clink in your drink."
		],
		"a": "An ice cube",
		"alt": ["ice"]
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"Two in a corner, one in a room,",
			"zero in a house,",
			"but one in a shelter."
		],
		"a": "The letter R",
		"alt": ["r"]
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"I have a head and a tail",
			"that will never meet.",
			"Having too many of me is always a treat."
		],
		"a": "A coin",
		"alt": ["coins"]
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"What has many teeth",
			"but can't bite?",
			"You drag me through your hair."
		],
		"a": "A comb",
		"alt": []
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"The person who makes me sells me.",
			"The person who buys me never uses me.",
			"The person who uses me never knows."
		],
		"a": "A coffin",
		"alt": ["casket"]
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"I can be long or short,",
			"grown or bought,",
			"painted or left bare. I'm at the end of your fingers."
		],
		"a": "Fingernails",
		"alt": ["nails"]
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"Thirty white horses",
			"on a red hill:",
			"first they champ, then they stamp, then they stand still."
		],
		"a": "Teeth",
		"alt": []
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"I have branches",
			"but no fruit, trunk or leaves.",
			"Your money is safe with me."
		],
		"a": "A bank",
		"alt": []
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"What comes once in a minute,",
			"twice in a moment,",
			"but never in a thousand years?"
		],
		"a": "The letter M",
		"alt": ["m"]
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"I'm found in socks, scarves and mittens,",
			"and often in the paws of playful kittens.",
			"Knit me."
		],
		"a": "Yarn",
		"alt": ["wool"]
	},
	{
		"v": 400,
		"cat": "What Am I",
		"lines": [
			"I turn once, what is out will not get in.",
			"I turn again, what is in will not get out.",
			"You carry me on a ring."
		],
		"a": "A key",
		"alt": []
	},
	{
		"v": 400,
		"cat": "Brain Twister",
		"lines": [
			"A father and son are in a crash. The father dies.",
			"The surgeon says, \"I can't operate. That boy is my son.\"",
			"Who is the surgeon?"
		],
		"a": "His mother",
		"alt": [
			"the mom",
			"the boy's mother",
			"mother",
			"mom",
			"his mom"
		]
	},
	{
		"v": 400,
		"cat": "Brain Twister",
		"lines": [
			"A man lives on the 10th floor.",
			"Every day he takes the elevator down to the lobby,",
			"but going home he rides to 7 and walks the rest, unless it's raining."
		],
		"a": "He's too short to reach button 10; he uses his umbrella on rainy days",
		"alt": [
			"too short",
			"short",
			"umbrella"
		]
	},
	{
		"v": 400,
		"cat": "Brain Twister",
		"lines": [
			"I have a bottom at the top",
			"and you have two of me.",
			"You stand on me all day."
		],
		"a": "Your legs",
		"alt": ["legs"]
	},
	{
		"v": 400,
		"cat": "Brain Twister",
		"lines": [
			"Two fathers and two sons go fishing.",
			"They each catch one fish,",
			"yet only three fish come home. How?"
		],
		"a": "Grandfather, father and son: three people",
		"alt": [
			"three people",
			"grandfather",
			"3 people"
		]
	},
	{
		"v": 400,
		"cat": "Brain Twister",
		"lines": [
			"A woman shoots her husband,",
			"holds him under water for five minutes, then hangs him.",
			"An hour later they go to dinner together."
		],
		"a": "She's a photographer",
		"alt": [
			"photographer",
			"she took his photo",
			"photo"
		]
	},
	{
		"v": 400,
		"cat": "Brain Twister",
		"lines": [
			"If two's company and three's a crowd,",
			"what are four and five?",
			"Do the math."
		],
		"a": "Nine",
		"alt": ["9"]
	},
	{
		"v": 400,
		"cat": "Brain Twister",
		"lines": [
			"A girl was 10 on her last birthday",
			"and will be 12 on her next birthday.",
			"How is that possible?"
		],
		"a": "Today is her 11th birthday",
		"alt": ["it's her birthday today", "birthday"]
	},
	{
		"v": 400,
		"cat": "Brain Twister",
		"lines": [
			"The day before yesterday I was 21,",
			"and next year I'll be 24.",
			"When is my birthday?"
		],
		"a": "December 31 (said on January 1)",
		"alt": [
			"december 31",
			"dec 31",
			"december 31st"
		]
	},
	{
		"v": 400,
		"cat": "Brain Twister",
		"lines": [
			"What has a ring",
			"but no finger?",
			"It used to hang on the kitchen wall."
		],
		"a": "A telephone",
		"alt": ["phone"]
	},
	{
		"v": 400,
		"cat": "Brain Twister",
		"lines": [
			"I'm the beginning of eternity,",
			"the end of time and space,",
			"the beginning of every end."
		],
		"a": "The letter E",
		"alt": ["e"]
	},
	{
		"v": 400,
		"cat": "Brain Twister",
		"lines": [
			"What room can no one",
			"ever enter?",
			"It grows in the woods."
		],
		"a": "A mushroom",
		"alt": ["mushroom"]
	},
	{
		"v": 400,
		"cat": "Wordplay",
		"lines": [
			"What 4-letter word",
			"reads the same forward and backward,",
			"and the same in capitals upside down? It's lunchtime."
		],
		"a": "NOON",
		"alt": ["noon"]
	},
	{
		"v": 400,
		"cat": "Wordplay",
		"lines": [
			"Remove my skin and I won't cry,",
			"but you will.",
			"I'm in every burger joint."
		],
		"a": "An onion",
		"alt": ["onion"]
	},
	{
		"v": 400,
		"cat": "Wordplay",
		"lines": [
			"Take one letter from me",
			"and I become even.",
			"I am odd."
		],
		"a": "Seven",
		"alt": ["7"]
	},
	{
		"v": 400,
		"cat": "Wordplay",
		"lines": [
			"What do you call a bear",
			"with no teeth?",
			"Say it out loud."
		],
		"a": "A gummy bear",
		"alt": ["gummy bear"]
	},
	{
		"v": 400,
		"cat": "Wordplay",
		"lines": [
			"I'm a word of 3 letters.",
			"Add 2 and fewer there will be.",
			"What am I?"
		],
		"a": "Few",
		"alt": []
	},
	{
		"v": 400,
		"cat": "Wordplay",
		"lines": [
			"What 8-letter word",
			"still has a word left",
			"after you remove one letter at a time, all the way down to one letter?"
		],
		"a": "Starting",
		"alt": ["starting"]
	},
	{
		"v": 400,
		"cat": "Who Am I",
		"lines": [
			"I'm a green ogre",
			"who loves my swamp.",
			"A talking donkey won't leave me alone."
		],
		"a": "Shrek",
		"alt": []
	},
	{
		"v": 400,
		"cat": "Who Am I",
		"lines": [
			"I'm a beet farmer from Pennsylvania,",
			"I keep nunchucks in my desk at a paper company,",
			"and I'm Assistant TO the Regional Manager."
		],
		"a": "Dwight Schrute",
		"alt": ["dwight"]
	},
	{
		"v": 400,
		"cat": "Who Am I",
		"lines": [
			"I was a child star on Disney,",
			"I swung on a wrecking ball,",
			"and Miley is my real first name."
		],
		"a": "Miley Cyrus",
		"alt": ["hannah montana"]
	},
	{
		"v": 400,
		"cat": "Who Am I",
		"lines": [
			"I'm pink and round,",
			"I float by puffing up,",
			"and I swallow enemies to steal their powers."
		],
		"a": "Kirby",
		"alt": []
	},
	{
		"v": 400,
		"cat": "Who Am I",
		"lines": [
			"I'm a talking cartoon dog",
			"who solves mysteries in a van",
			"and will do anything for a snack."
		],
		"a": "Scooby-Doo",
		"alt": ["scooby"]
	},
	{
		"v": 400,
		"cat": "Who Am I",
		"lines": [
			"I sing about bad blood and exes,",
			"I re-recorded my old albums,",
			"and my Eras Tour broke every record."
		],
		"a": "Taylor Swift",
		"alt": []
	},
	{
		"v": 400,
		"cat": "Who Am I",
		"lines": [
			"I'm the boy who lived,",
			"I sleep in a cupboard under the stairs,",
			"and I have a lightning bolt scar."
		],
		"a": "Harry Potter",
		"alt": []
	},
	{
		"v": 400,
		"cat": "Pop Culture",
		"lines": [
			"I'm a pager-era chat app",
			"with a yellow running man.",
			"Your away message said everything."
		],
		"a": "AIM",
		"alt": ["aol instant messenger"]
	},
	{
		"v": 400,
		"cat": "Pop Culture",
		"lines": [
			"I'm a mall store",
			"where you built your own teddy",
			"and gave it a heart."
		],
		"a": "Build-A-Bear Workshop",
		"alt": ["build a bear"]
	},
	{
		"v": 400,
		"cat": "Pop Culture",
		"lines": [
			"I'm a toy that talked back,",
			"blinked my big eyes,",
			"and parents swore I woke up on my own."
		],
		"a": "Furby",
		"alt": []
	},
	{
		"v": 400,
		"cat": "Pop Culture",
		"lines": [
			"I'm a word game where you guess five letters,",
			"green means right, yellow means close,",
			"and everyone posted their squares in 2022."
		],
		"a": "Wordle",
		"alt": []
	},
	{
		"v": 400,
		"cat": "Pop Culture",
		"lines": [
			"I'm a video app",
			"that was called Musical.ly",
			"before a big company bought me."
		],
		"a": "TikTok",
		"alt": []
	},
	{
		"v": 600,
		"cat": "What Am I",
		"lines": [
			"What is greater than God,",
			"more evil than the devil?",
			"The poor have it, the rich need it, and if you eat it, you die."
		],
		"a": "Nothing",
		"alt": []
	},
	{
		"v": 600,
		"cat": "What Am I",
		"lines": [
			"I have no voice",
			"yet I speak to you.",
			"I tell of all things in the world that people do."
		],
		"a": "A book",
		"alt": []
	},
	{
		"v": 600,
		"cat": "What Am I",
		"lines": [
			"I have a heart that never beats,",
			"leaves I never shed,",
			"and you peel me petal by petal to eat me."
		],
		"a": "An artichoke",
		"alt": ["artichoke"]
	},
	{
		"v": 600,
		"cat": "What Am I",
		"lines": [
			"I'm black when you buy me,",
			"red when you use me,",
			"and gray when you throw me away."
		],
		"a": "Charcoal",
		"alt": ["coal"]
	},
	{
		"v": 600,
		"cat": "What Am I",
		"lines": [
			"What has roots that nobody sees,",
			"is taller than trees,",
			"up, up it goes, and yet never grows?"
		],
		"a": "A mountain",
		"alt": []
	},
	{
		"v": 600,
		"cat": "What Am I",
		"lines": [
			"Voiceless it cries,",
			"wingless it flutters,",
			"toothless bites, mouthless mutters."
		],
		"a": "The wind",
		"alt": ["wind"]
	},
	{
		"v": 600,
		"cat": "What Am I",
		"lines": [
			"It cannot be seen, cannot be felt,",
			"cannot be heard, cannot be smelt.",
			"It lies behind stars and under hills, and empty holes it fills."
		],
		"a": "Darkness",
		"alt": ["dark", "the dark"]
	},
	{
		"v": 600,
		"cat": "What Am I",
		"lines": [
			"This thing all things devours:",
			"birds, beasts, trees, flowers.",
			"Gnaws iron, bites steel, grinds hard stones to meal."
		],
		"a": "Time",
		"alt": []
	},
	{
		"v": 600,
		"cat": "What Am I",
		"lines": [
			"What can fill a room",
			"but takes up no space?",
			"Flip a switch."
		],
		"a": "Light",
		"alt": []
	},
	{
		"v": 600,
		"cat": "What Am I",
		"lines": [
			"I'm owned by you,",
			"yet your friends use me",
			"far more than you do."
		],
		"a": "Your name",
		"alt": ["name"]
	},
	{
		"v": 600,
		"cat": "What Am I",
		"lines": [
			"What English word has",
			"three consecutive double letters?",
			"Keepers of books do this."
		],
		"a": "Bookkeeper",
		"alt": ["bookkeeping"]
	},
	{
		"v": 600,
		"cat": "Brain Twister",
		"lines": [
			"A man walks into a bar and asks for a glass of water.",
			"The bartender pulls out a gun and points it at him.",
			"The man says \"thank you\" and leaves."
		],
		"a": "He had hiccups; the scare cured them",
		"alt": ["hiccups", "hiccup"]
	},
	{
		"v": 600,
		"cat": "Brain Twister",
		"lines": [
			"Romeo and Juliet lie dead on the floor",
			"surrounded by water and broken glass.",
			"The cat sits nearby looking guilty."
		],
		"a": "They're goldfish; the cat knocked over the bowl",
		"alt": ["goldfish", "fish"]
	},
	{
		"v": 600,
		"cat": "Brain Twister",
		"lines": [
			"A cowboy rides into town on Friday,",
			"stays three nights,",
			"and rides out on Friday."
		],
		"a": "His horse is named Friday",
		"alt": [
			"horse named friday",
			"horse",
			"friday"
		]
	},
	{
		"v": 600,
		"cat": "Brain Twister",
		"lines": [
			"A woman has 7 children.",
			"Half of them are boys.",
			"How is that possible?"
		],
		"a": "All of them are boys; half are boys and so is the other half",
		"alt": [
			"they're all boys",
			"all boys",
			"all of them are boys"
		]
	},
	{
		"v": 600,
		"cat": "Brain Twister",
		"lines": [
			"You see a boat full of people.",
			"It hasn't sunk,",
			"but when you look again there isn't a single person on it."
		],
		"a": "They're all married: no single people",
		"alt": ["all married", "married"]
	},
	{
		"v": 600,
		"cat": "Brain Twister",
		"lines": [
			"A truck driver goes down a one-way street the wrong way,",
			"passes at least ten cops,",
			"and is never stopped. Why?"
		],
		"a": "He was walking",
		"alt": [
			"he's walking",
			"on foot",
			"walking"
		]
	},
	{
		"v": 600,
		"cat": "Brain Twister",
		"lines": [
			"Which is heavier:",
			"a ton of feathers",
			"or a ton of bricks?"
		],
		"a": "Same weight: a ton is a ton",
		"alt": [
			"neither",
			"same",
			"same weight"
		]
	},
	{
		"v": 600,
		"cat": "Brain Twister",
		"lines": [
			"What comes down",
			"but never goes up?",
			"Look outside in a storm."
		],
		"a": "Rain",
		"alt": []
	},
	{
		"v": 600,
		"cat": "Brain Twister",
		"lines": [
			"A man was outside in the rain with no umbrella and no hat.",
			"His clothes got soaked,",
			"but not a single hair on his head got wet."
		],
		"a": "He's bald",
		"alt": ["bald"]
	},
	{
		"v": 600,
		"cat": "Brain Twister",
		"lines": [
			"What number do you get",
			"when you multiply all the numbers",
			"on a telephone keypad?"
		],
		"a": "Zero",
		"alt": ["0"]
	},
	{
		"v": 600,
		"cat": "Brain Twister",
		"lines": [
			"If an electric train is heading north",
			"at 100 mph with the wind blowing west,",
			"which way does the smoke blow?"
		],
		"a": "Electric trains have no smoke",
		"alt": [
			"no smoke",
			"none",
			"electric"
		]
	},
	{
		"v": 600,
		"cat": "Wordplay",
		"lines": [
			"What word contains all 26 letters?",
			"Spell it out loud.",
			"It's two words if you're picky."
		],
		"a": "Alphabet",
		"alt": ["the alphabet"]
	},
	{
		"v": 600,
		"cat": "Wordplay",
		"lines": [
			"What 7-letter word",
			"has hundreds of letters in it?",
			"It's on your corner."
		],
		"a": "Mailbox",
		"alt": ["mailbox", "post office"]
	},
	{
		"v": 600,
		"cat": "Wordplay",
		"lines": [
			"What starts with \"P\", ends with \"E\"",
			"and has thousands of letters?",
			"It has an office."
		],
		"a": "Post office",
		"alt": ["post office"]
	},
	{
		"v": 600,
		"cat": "Wordplay",
		"lines": [
			"Which word in the dictionary",
			"is spelled incorrectly?",
			"It's right there."
		],
		"a": "Incorrectly",
		"alt": []
	},
	{
		"v": 600,
		"cat": "Wordplay",
		"lines": [
			"What is the next letter in this sequence?",
			"J, F, M, A, M, J, J, A, S, O, N",
			"..."
		],
		"a": "D (December)",
		"alt": ["d"]
	},
	{
		"v": 600,
		"cat": "Wordplay",
		"lines": [
			"What are the next two letters?",
			"O, T, T, F, F, S, S, E, N",
			"..."
		],
		"a": "T (ten), E (eleven)",
		"alt": [
			"t",
			"te",
			"t e",
			"t and e"
		]
	},
	{
		"v": 600,
		"cat": "Who Am I",
		"lines": [
			"I was a 6-time NBA champion with the Bulls,",
			"I came back from baseball,",
			"and I played basketball with Looney Tunes."
		],
		"a": "Michael Jordan",
		"alt": ["jordan", "mj"]
	},
	{
		"v": 600,
		"cat": "Who Am I",
		"lines": [
			"I founded a company named after a fruit,",
			"I wore a black turtleneck to every launch,",
			"and I said \"one more thing.\""
		],
		"a": "Steve Jobs",
		"alt": ["jobs"]
	},
	{
		"v": 600,
		"cat": "Who Am I",
		"lines": [
			"I'm a sitcom about nothing,",
			"my main character is a stand-up comic,",
			"and Kramer bursts through my door."
		],
		"a": "Seinfeld",
		"alt": []
	},
	{
		"v": 600,
		"cat": "Who Am I",
		"lines": [
			"I'm a rapper from Compton",
			"with a Pulitzer Prize,",
			"and I wrote \"Not Like Us.\""
		],
		"a": "Kendrick Lamar",
		"alt": ["kendrick"]
	},
	{
		"v": 600,
		"cat": "Who Am I",
		"lines": [
			"I'm a YouTuber who gives away millions,",
			"I put people in a real Squid Game,",
			"and I sell Feastables chocolate."
		],
		"a": "MrBeast",
		"alt": ["mr beast", "jimmy donaldson"]
	},
	{
		"v": 600,
		"cat": "Who Am I",
		"lines": [
			"I'm a skibidi head",
			"popping out of a toilet",
			"and Gen Alpha can't stop watching me."
		],
		"a": "Skibidi Toilet",
		"alt": ["skibidi"]
	},
	{
		"v": 600,
		"cat": "Who Am I",
		"lines": [
			"I'm the main character in \"Bluey\"",
			"but I'm not Bluey.",
			"I'm her little sister."
		],
		"a": "Bingo",
		"alt": []
	},
	{
		"v": 600,
		"cat": "Pop Culture",
		"lines": [
			"I'm the year \"Gangnam Style\" broke YouTube's view counter,",
			"the Mayan calendar \"ended,\"",
			"and the Avengers first assembled."
		],
		"a": "2012",
		"alt": []
	},
	{
		"v": 600,
		"cat": "Pop Culture",
		"lines": [
			"I'm a phrase that means you're on someone's side",
			"or flirting smoothly,",
			"and Gen Z made me the word of the year in 2023."
		],
		"a": "Rizz",
		"alt": []
	},
	{
		"v": 600,
		"cat": "Pop Culture",
		"lines": [
			"I'm a viral dance created by a 14-year-old in 2019,",
			"set to K Camp's \"Lottery,\"",
			"and Charli D'Amelio made me famous."
		],
		"a": "The Renegade",
		"alt": ["renegade"]
	},
	{
		"v": 600,
		"cat": "Pop Culture",
		"lines": [
			"Before streaming,",
			"I was the blue-and-yellow store",
			"where you paid late fees on Friday night."
		],
		"a": "Blockbuster",
		"alt": ["blockbuster video"]
	},
	{
		"v": 600,
		"cat": "Pop Culture",
		"lines": [
			"I'm an orange cartoon cat",
			"who hates Mondays",
			"and loves lasagna."
		],
		"a": "Garfield",
		"alt": []
	},
	{
		"v": 400,
		"cat": "Wordplay",
		"lines": [
			"You can gain me or lose me",
			"without touching a thing.",
			"Do something cringe and you're minus a thousand of me."
		],
		"a": "Aura",
		"alt": ["aura points"]
	},
	{
		"v": 400,
		"cat": "Wordplay",
		"lines": [
			"I'm the backstory,",
			"the whole history of a thing.",
			"\"You don't know the school ___?\""
		],
		"a": "Lore",
		"alt": []
	},
	{
		"v": 400,
		"cat": "Wordplay",
		"lines": [
			"I'm a video-game extra",
			"who repeats the same lines.",
			"Call someone this and you're saying they're robotic."
		],
		"a": "NPC",
		"alt": ["non-player character"]
	},
	{
		"v": 400,
		"cat": "Wordplay",
		"lines": [
			"I'm short for a word that means",
			"believing something that will never happen.",
			"\"She thinks the celebrity will reply: ___.\""
		],
		"a": "Delulu",
		"alt": ["delusional"]
	},
	{
		"v": 200,
		"cat": "Wordplay",
		"lines": [
			"I'm two numbers",
			"that mean absolutely nothing.",
			"Say me and every kid in the room yells me back."
		],
		"a": "6-7",
		"alt": ["six seven", "67"]
	},
	{
		"v": 600,
		"cat": "Wordplay",
		"lines": [
			"I'm what happens to your brain",
			"after too many silly videos.",
			"Oxford named me Word of the Year in 2024."
		],
		"a": "Brain rot",
		"alt": ["brainrot"]
	},
	{
		"v": 200,
		"cat": "Wordplay",
		"lines": [
			"I mean \"I'm not lying.\"",
			"Put me after something true.",
			"I'm missing my hat."
		],
		"a": "No cap",
		"alt": []
	},
	{
		"v": 400,
		"cat": "Wordplay",
		"lines": [
			"I'm what you are",
			"when you didn't study for the test.",
			"You can also be me in the kitchen."
		],
		"a": "Cooked",
		"alt": []
	}
];
// src/games/riddles/rules.ts
var RIDDLE_COUNTS = [8, 12];
var LEVELS = [
	"climb",
	"200",
	"400",
	"600"
];
var LINE_MULT = [
	2,
	1.5,
	1
];
var atOf$1 = (s) => `${s.idx}:${s.line}`;
var riddleOf = (s) => RIDDLES[s.deck[s.idx]];
var isSudden = (s) => s.idx >= s.total;
var isSphinx = (s) => s.idx === s.total - 1;
/** The riddle's base value, doubled for the Sphinx riddle. */
var baseOf = (s) => riddleOf(s).v * (isSphinx(s) ? 2 : 1);
/** Answers we accept: the answer (and its short form before ":" or ";"), plus the alternates. */
function accepted(r) {
	const short = r.a.split(/[:;(]/)[0];
	return [...new Set([
		r.a,
		short,
		...r.alt
	].map(norm).filter(Boolean))];
}
/** Forgiving check: exact, a small typo on longer answers, or a key phrase inside the guess. */
function isRight(r, text) {
	const g = norm(text);
	if (!g) return false;
	return accepted(r).some((a) => {
		if (g === a || g.replace(/ /g, "") === a.replace(/ /g, "")) return true;
		if (a.length >= 5 && editDistance$1(g, a) <= (a.length >= 9 ? 2 : 1)) return true;
		return a.length >= 4 && g.split(" ").length <= a.split(" ").length + 4 && ` ${g} `.includes(` ${a} `);
	});
}
function buildDeck$1(total, level, rng) {
	const ids = RIDDLES.map((_, i) => i);
	const pick = (v) => shuffle$2(ids.filter((i) => RIDDLES[i].v === v), rng);
	let match;
	if (level === "climb") {
		const third = Math.round(total / 3);
		match = [
			...pick(200).slice(0, third),
			...pick(400).slice(0, total - 2 * third),
			...pick(600).slice(0, third)
		];
	} else match = pick(Number(level)).slice(0, total);
	const spare = shuffle$2(ids.filter((i) => !match.includes(i)), rng);
	return [...match, ...spare];
}
function createState$10(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Riddle Me This needs 2–4 players");
	const total = RIDDLE_COUNTS.includes(options.riddles) ? options.riddles : 8;
	const level = LEVELS.includes(options.level) ? options.level : "climb";
	const seats = Array.from({ length: players }, (_, i) => i);
	return {
		players,
		deck: buildDeck$1(total, level, rng),
		total,
		idx: 0,
		line: 0,
		inPlay: seats,
		out: [],
		passed: [],
		misses: [],
		scores: seats.map(() => 0),
		last: null,
		result: { kind: "playing" }
	};
}
/** Seats still to act on this line. */
var waiting$1 = (s) => s.inPlay.filter((i) => !s.out.includes(i) && !s.passed.includes(i));
function leaders$1(scores, among) {
	const best = Math.max(...among.map((i) => scores[i]));
	return among.filter((i) => scores[i] === best);
}
/** The riddle is over: solved by `winner`, or nobody got it. Move on, or end the match. */
function finish$3(s, winner, gain, events) {
	const r = riddleOf(s);
	const scores = s.scores.map((n, i) => i === winner ? n + gain : n);
	const last = {
		riddle: s.deck[s.idx],
		winner,
		gain,
		line: s.line,
		misses: s.misses,
		penalty: baseOf(s) / 2,
		sudden: isSudden(s),
		sphinx: isSphinx(s)
	};
	events.push({
		kind: "solved",
		seat: winner ?? void 0,
		answer: r.a
	});
	const idx = s.idx + 1;
	const base = {
		...s,
		scores,
		last,
		idx,
		line: 0,
		out: [],
		passed: [],
		misses: []
	};
	if (idx >= s.total) {
		const top = leaders$1(scores, idx > s.total ? s.inPlay : s.inPlay.map((_, i) => i));
		if (top.length === 1 || idx >= s.deck.length) {
			events.push({
				kind: "win",
				winners: top
			});
			return {
				...base,
				idx: s.idx,
				result: {
					kind: "won",
					winners: top
				}
			};
		}
		if (idx === s.total) events.push({
			kind: "sudden",
			seats: top
		});
		return {
			...base,
			inPlay: top
		};
	}
	return base;
}
/** Everyone has acted on this line: show the next one, or end the riddle after line 3. */
function advance(s, events) {
	const anyoneLeft = s.inPlay.some((i) => !s.out.includes(i));
	if (s.line >= 2 || !anyoneLeft) return finish$3(s, null, 0, events);
	events.push({
		kind: "line",
		line: s.line + 1
	});
	return {
		...s,
		line: s.line + 1,
		passed: []
	};
}
function canMove$2(s, seat) {
	return s.result.kind === "playing" && waiting$1(s).includes(seat);
}
function legalMoves$9(s, seat) {
	return canMove$2(s, seat) ? [{
		kind: "pass",
		at: atOf$1(s)
	}, {
		kind: "answer",
		text: riddleOf(s).a,
		at: atOf$1(s)
	}] : [];
}
function applyMove$12(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!canMove$2(state, seat)) throw new Error(state.out.includes(seat) ? "You are out for this riddle." : "Wait for the next line.");
	if (move?.at !== void 0 && move.at !== atOf$1(state)) {
		if (move.kind === "pass" || move.at.split(":")[0] !== String(state.idx)) throw new Error("Too late: that one has moved on.");
	}
	const events = [];
	if (move?.kind === "pass") {
		const s = {
			...state,
			passed: [...state.passed, seat]
		};
		events.push({
			kind: "pass",
			seat
		});
		return {
			state: waiting$1(s).length === 0 ? advance(s, events) : s,
			events
		};
	}
	if (move?.kind !== "answer" || typeof move.text !== "string" || !move.text.trim()) throw new Error("Type an answer.");
	const text = move.text.trim().slice(0, 80);
	const base = baseOf(state);
	if (isRight(riddleOf(state), text)) return {
		state: finish$3(state, seat, base * LINE_MULT[state.line], events),
		events
	};
	const s = {
		...state,
		scores: state.scores.map((n, i) => i === seat ? n - base / 2 : n),
		out: [...state.out, seat],
		misses: [...state.misses, {
			seat,
			guess: text
		}]
	};
	events.push({
		kind: "miss",
		seat,
		guess: text
	});
	return {
		state: waiting$1(s).length === 0 ? advance(s, events) : s,
		events
	};
}
/** Time is up on this line: the next line shows (or the riddle ends after line 3). */
function onTimeout$9(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	return {
		state: advance(state, events),
		events
	};
}
/** The computer works it out sometimes, more often as more lines show. */
function chooseMove$10(s, _seat, level, rng) {
	const odds = level === "simple" ? [
		.08,
		.2,
		.35
	] : [
		.2,
		.4,
		.6
	];
	return rng() < odds[s.line] ? {
		kind: "answer",
		text: riddleOf(s).a,
		at: atOf$1(s)
	} : {
		kind: "pass",
		at: atOf$1(s)
	};
}
var riddleRules = {
	id: "riddles",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$10(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? waiting$1(s)[0] ?? null : null,
	canMove: canMove$2,
	turnKey: atOf$1,
	legalMoves: legalMoves$9,
	applyMove: (s, seat, move) => applyMove$12(s, seat, move),
	onTimeout: (s) => onTimeout$9(s),
	status: (s) => s.result,
	chooseMove: chooseMove$10
};
// src/games/clockclash/picturePacks.ts
/** Generated from the picture library by the Clock Clash picture script. Do not edit by hand. */
/** [label, ask, [[answer, kind], ...]]; card n of pack p is /pics/p/n.webp */
var PICTURE_PACKS = {
	"p-animals": [
		"Animals",
		"Name the animal",
		[
			["Aardvark", "Animals"],
			["African elephant", "Animals"],
			["Albatross", "Animals"],
			["Alligator", "Animals"],
			["Alpaca", "Animals"],
			["American mink", "Animals"],
			["Anaconda", "Animals"],
			["Armadillo", "Animals"],
			["Axolotl", "Animals"],
			["Aye-aye", "Animals"],
			["Baboon", "Animals"],
			["Bactrian camel", "Animals"],
			["Bald eagle", "Animals"],
			["Ball python", "Animals"],
			["Beaver", "Animals"],
			["Beluga whale", "Animals"],
			["Bighorn sheep", "Animals"],
			["Bison", "Animals"],
			["Blue-ringed octopus", "Animals"],
			["Brown bear", "Animals"],
			["Bullfrog", "Animals"],
			["Bumblebee", "Animals"],
			["Camel", "Animals"],
			["Canada goose", "Animals"],
			["Capybara", "Animals"],
			["Caribou", "Animals"],
			["Chameleon", "Animals"],
			["Cheetah", "Animals"],
			["Chimpanzee", "Animals"],
			["Chinchilla", "Animals"],
			["Clownfish", "Animals"],
			["Cockatoo", "Animals"],
			["Cougar", "Animals"],
			["Coyote", "Animals"],
			["Crane", "Animals"],
			["Crocodile", "Animals"],
			["Cuttlefish", "Animals"],
			["Dingo", "Animals"],
			["Dragonfly", "Animals"],
			["Dung beetle", "Animals"],
			["Electric eel", "Animals"],
			["Elk", "Animals"],
			["Emperor penguin", "Animals"],
			["Emu", "Animals"],
			["Fennec fox", "Animals"],
			["Fire salamander", "Animals"],
			["Firefly", "Animals"],
			["Flamingo", "Animals"],
			["Flying squirrel", "Animals"],
			["Frilled lizard", "Animals"],
			["Gazelle", "Animals"],
			["Gecko", "Animals"],
			["Giant anteater", "Animals"],
			["Giant panda", "Animals"],
			["Gila monster", "Animals"],
			["Giraffe", "Animals"],
			["Gorilla", "Animals"],
			["Grasshopper", "Animals"],
			["Great horned owl", "Animals"],
			["Great white shark", "Animals"],
			["Guinea pig", "Animals"],
			["Hammerhead shark", "Animals"],
			["Hamster", "Animals"],
			["Harbor seal", "Animals"],
			["Hedgehog", "Animals"],
			["Hippopotamus", "Animals"],
			["Horseshoe crab", "Animals"],
			["Humpback whale", "Animals"],
			["Hyena", "Animals"],
			["Iguana", "Animals"],
			["Impala", "Animals"],
			["Jaguar", "Animals"],
			["Jellyfish", "Animals"],
			["Kangaroo", "Animals"],
			["King cobra", "Animals"],
			["Kiwi", "Animals"],
			["Koala", "Animals"],
			["Komodo dragon", "Animals"],
			["Ladybug", "Animals"],
			["Leatherback sea turtle", "Animals"],
			["Leopard", "Animals"],
			["Lion", "Animals"],
			["Lionfish", "Animals"],
			["Llama", "Animals"],
			["Lobster", "Animals"],
			["Manatee", "Animals"],
			["Mandarin duck", "Animals"],
			["Manta ray", "Animals"],
			["Meerkat", "Animals"],
			["Monarch butterfly", "Animals"],
			["Moose", "Animals"],
			["Moray eel", "Animals"],
			["Mountain goat", "Animals"],
			["Muskox", "Animals"],
			["Nautilus", "Animals"],
			["Ocelot", "Animals"],
			["Octopus", "Animals"],
			["Okapi", "Animals"],
			["Orangutan", "Animals"],
			["Orca", "Animals"],
			["Pallas's cat", "Animals"],
			["Peacock", "Animals"],
			["Pelican", "Animals"],
			["Peregrine falcon", "Animals"],
			["Piranha", "Animals"],
			["Platypus", "Animals"],
			["Polar bear", "Animals"],
			["Porcupine", "Animals"],
			["Praying mantis", "Animals"],
			["Proboscis monkey", "Animals"],
			["Puffin", "Animals"],
			["Quokka", "Animals"],
			["Raccoon", "Animals"],
			["Rattlesnake", "Animals"],
			["Red fox", "Animals"],
			["Red panda", "Animals"],
			["Rhinoceros", "Animals"],
			["Ring-tailed lemur", "Animals"],
			["Roadrunner", "Animals"],
			["Scorpion", "Animals"],
			["Sea otter", "Animals"],
			["Sea turtle", "Animals"],
			["Seahorse", "Animals"],
			["Secretarybird", "Animals"],
			["Serval", "Animals"],
			["Shoebill", "Animals"],
			["Skunk", "Animals"],
			["Sloth", "Animals"],
			["Snow leopard", "Animals"],
			["Squid", "Animals"],
			["Stag beetle", "Animals"],
			["Stick insect", "Animals"],
			["Swan", "Animals"],
			["Tarantula", "Animals"],
			["Tarsier", "Animals"],
			["Tasmanian devil", "Animals"],
			["Tiger", "Animals"],
			["Tree frog", "Animals"],
			["Walrus", "Animals"],
			["Warthog", "Animals"],
			["Whale shark", "Animals"],
			["Wild boar", "Animals"],
			["Wildebeest", "Animals"],
			["Wolf", "Animals"],
			["Wombat", "Animals"],
			["Woodpecker", "Animals"],
			["Zebra", "Animals"]
		]
	],
	"p-flags": [
		"Flags & Symbols",
		"What does it stand for?",
		[
			["Afghanistan", "Flags of the World"],
			["Albania", "Flags of the World"],
			["Algeria", "Flags of the World"],
			["Andorra", "Flags of the World"],
			["Angola", "Flags of the World"],
			["Antigua and Barbuda", "Flags of the World"],
			["Argentina", "Flags of the World"],
			["Armenia", "Flags of the World"],
			["Australia", "Flags of the World"],
			["Austria", "Flags of the World"],
			["Azerbaijan", "Flags of the World"],
			["Bahamas", "Flags of the World"],
			["Bahrain", "Flags of the World"],
			["Bangladesh", "Flags of the World"],
			["Barbados", "Flags of the World"],
			["Belarus", "Flags of the World"],
			["Belgium", "Flags of the World"],
			["Belize", "Flags of the World"],
			["Benin", "Flags of the World"],
			["Bhutan", "Flags of the World"],
			["Bolivia", "Flags of the World"],
			["Bosnia and Herzegovina", "Flags of the World"],
			["Botswana", "Flags of the World"],
			["Brazil", "Flags of the World"],
			["Brunei", "Flags of the World"],
			["Bulgaria", "Flags of the World"],
			["Burkina Faso", "Flags of the World"],
			["Burundi", "Flags of the World"],
			["Cambodia", "Flags of the World"],
			["Cameroon", "Flags of the World"],
			["Canada", "Flags of the World"],
			["Cape Verde", "Flags of the World"],
			["Central African Republic", "Flags of the World"],
			["Chad", "Flags of the World"],
			["Chile", "Flags of the World"],
			["China", "Flags of the World"],
			["Colombia", "Flags of the World"],
			["Comoros", "Flags of the World"],
			["Costa Rica", "Flags of the World"],
			["Côte d'Ivoire (Ivory Coast)", "Flags of the World"],
			["Croatia", "Flags of the World"],
			["Cuba", "Flags of the World"],
			["Cyprus", "Flags of the World"],
			["Czechia", "Flags of the World"],
			["Denmark", "Flags of the World"],
			["Djibouti", "Flags of the World"],
			["Dominica", "Flags of the World"],
			["Dominican Republic", "Flags of the World"],
			["DR Congo", "Flags of the World"],
			["Ecuador", "Flags of the World"],
			["Egypt", "Flags of the World"],
			["El Salvador", "Flags of the World"],
			["Equatorial Guinea", "Flags of the World"],
			["Eritrea", "Flags of the World"],
			["Estonia", "Flags of the World"],
			["Eswatini (Swaziland)", "Flags of the World"],
			["Ethiopia", "Flags of the World"],
			["Fiji", "Flags of the World"],
			["Finland", "Flags of the World"],
			["France", "Flags of the World"],
			["Gabon", "Flags of the World"],
			["Gambia", "Flags of the World"],
			["Georgia", "Flags of the World"],
			["Germany", "Flags of the World"],
			["Ghana", "Flags of the World"],
			["Greece", "Flags of the World"],
			["Grenada", "Flags of the World"],
			["Guatemala", "Flags of the World"],
			["Guinea-Bissau", "Flags of the World"],
			["Guinea", "Flags of the World"],
			["Guyana", "Flags of the World"],
			["Haiti", "Flags of the World"],
			["Honduras", "Flags of the World"],
			["Hungary", "Flags of the World"],
			["Iceland", "Flags of the World"],
			["India", "Flags of the World"],
			["Indonesia", "Flags of the World"],
			["Iran", "Flags of the World"],
			["Iraq", "Flags of the World"],
			["Ireland", "Flags of the World"],
			["Israel", "Flags of the World"],
			["Italy", "Flags of the World"],
			["Jamaica", "Flags of the World"],
			["Japan", "Flags of the World"],
			["Jordan", "Flags of the World"],
			["Kazakhstan", "Flags of the World"],
			["Kenya", "Flags of the World"],
			["Kiribati", "Flags of the World"],
			["Kosovo", "Flags of the World"],
			["Kuwait", "Flags of the World"],
			["Kyrgyzstan", "Flags of the World"],
			["Laos", "Flags of the World"],
			["Latvia", "Flags of the World"],
			["Lebanon", "Flags of the World"],
			["Lesotho", "Flags of the World"],
			["Liberia", "Flags of the World"],
			["Libya", "Flags of the World"],
			["Liechtenstein", "Flags of the World"],
			["Lithuania", "Flags of the World"],
			["Luxembourg", "Flags of the World"],
			["Madagascar", "Flags of the World"],
			["Malawi", "Flags of the World"],
			["Malaysia", "Flags of the World"],
			["Maldives", "Flags of the World"],
			["Mali", "Flags of the World"],
			["Malta", "Flags of the World"],
			["Marshall Islands", "Flags of the World"],
			["Mauritania", "Flags of the World"],
			["Mauritius", "Flags of the World"],
			["Mexico", "Flags of the World"],
			["Micronesia", "Flags of the World"],
			["Moldova", "Flags of the World"],
			["Monaco", "Flags of the World"],
			["Mongolia", "Flags of the World"],
			["Montenegro", "Flags of the World"],
			["Morocco", "Flags of the World"],
			["Mozambique", "Flags of the World"],
			["Myanmar", "Flags of the World"],
			["Namibia", "Flags of the World"],
			["Nauru", "Flags of the World"],
			["Nepal", "Flags of the World"],
			["Netherlands", "Flags of the World"],
			["New Zealand", "Flags of the World"],
			["Nicaragua", "Flags of the World"],
			["Niger", "Flags of the World"],
			["Nigeria", "Flags of the World"],
			["North Korea", "Flags of the World"],
			["North Macedonia", "Flags of the World"],
			["Norway", "Flags of the World"],
			["Oman", "Flags of the World"],
			["Pakistan", "Flags of the World"],
			["Palau", "Flags of the World"],
			["Palestine", "Flags of the World"],
			["Panama", "Flags of the World"],
			["Papua New Guinea", "Flags of the World"],
			["Paraguay", "Flags of the World"],
			["Peru", "Flags of the World"],
			["Philippines", "Flags of the World"],
			["Poland", "Flags of the World"],
			["Portugal", "Flags of the World"],
			["Qatar", "Flags of the World"],
			["Republic of the Congo", "Flags of the World"],
			["Romania", "Flags of the World"],
			["Russia", "Flags of the World"],
			["Rwanda", "Flags of the World"],
			["Saint Barthélemy", "Flags of the World"],
			["Saint Kitts and Nevis", "Flags of the World"],
			["Saint Lucia", "Flags of the World"],
			["Saint Vincent and the Grenadines", "Flags of the World"],
			["Samoa", "Flags of the World"],
			["San Marino", "Flags of the World"],
			["São Tomé and Príncipe", "Flags of the World"],
			["Saudi Arabia", "Flags of the World"],
			["Senegal", "Flags of the World"],
			["Serbia", "Flags of the World"],
			["Seychelles", "Flags of the World"],
			["Sierra Leone", "Flags of the World"],
			["Singapore", "Flags of the World"],
			["Slovakia", "Flags of the World"],
			["Slovenia", "Flags of the World"],
			["Solomon Islands", "Flags of the World"],
			["Somalia", "Flags of the World"],
			["South Africa", "Flags of the World"],
			["South Korea", "Flags of the World"],
			["South Sudan", "Flags of the World"],
			["Spain", "Flags of the World"],
			["Sri Lanka", "Flags of the World"],
			["Sudan", "Flags of the World"],
			["Suriname", "Flags of the World"],
			["Sweden", "Flags of the World"],
			["Switzerland", "Flags of the World"],
			["Syria", "Flags of the World"],
			["Taiwan", "Flags of the World"],
			["Tajikistan", "Flags of the World"],
			["Tanzania", "Flags of the World"],
			["Thailand", "Flags of the World"],
			["Timor-Leste", "Flags of the World"],
			["Togo", "Flags of the World"],
			["Tonga", "Flags of the World"],
			["Trinidad and Tobago", "Flags of the World"],
			["Tunisia", "Flags of the World"],
			["Turkey", "Flags of the World"],
			["Turkmenistan", "Flags of the World"],
			["Tuvalu", "Flags of the World"],
			["Uganda", "Flags of the World"],
			["Ukraine", "Flags of the World"],
			["United Arab Emirates", "Flags of the World"],
			["United Kingdom", "Flags of the World"],
			["United States", "Flags of the World"],
			["Uruguay", "Flags of the World"],
			["Uzbekistan", "Flags of the World"],
			["Vanuatu", "Flags of the World"],
			["Vatican City (Holy See)", "Flags of the World"],
			["Venezuela", "Flags of the World"],
			["Vietnam", "Flags of the World"],
			["Yemen", "Flags of the World"],
			["Zambia", "Flags of the World"],
			["Zimbabwe", "Flags of the World"],
			["Allah calligraphy", "Religious Symbols"],
			["Alpha and Omega", "Religious Symbols"],
			["Ankh", "Religious Symbols"],
			["Bagua", "Religious Symbols"],
			["Buddha footprint", "Religious Symbols"],
			["Celtic cross", "Religious Symbols"],
			["Chai", "Religious Symbols"],
			["Chi Rho", "Religious Symbols"],
			["Christian cross", "Religious Symbols"],
			["Cross of Saint Peter", "Religious Symbols"],
			["Crucifix", "Religious Symbols"],
			["Dharmachakra", "Religious Symbols"],
			["Druze star", "Religious Symbols"],
			["Eastern Orthodox cross", "Religious Symbols"],
			["Endless knot", "Religious Symbols"],
			["Ensō", "Religious Symbols"],
			["Eye of Horus", "Religious Symbols"],
			["Faravahar", "Religious Symbols"],
			["Flaming chalice", "Religious Symbols"],
			["Gye Nyame", "Religious Symbols"],
			["Hamsa", "Religious Symbols"],
			["Hanukkah menorah", "Religious Symbols"],
			["Ichthys", "Religious Symbols"],
			["Ik Onkar", "Religious Symbols"],
			["Jain Ahimsa hand", "Religious Symbols"],
			["Jerusalem cross", "Religious Symbols"],
			["Kaaba", "Religious Symbols"],
			["Kara", "Religious Symbols"],
			["Khanda", "Religious Symbols"],
			["Kippah", "Religious Symbols"],
			["Lingam", "Religious Symbols"],
			["Lotus", "Religious Symbols"],
			["Menorah", "Religious Symbols"],
			["Mezuzah", "Religious Symbols"],
			["Minaret", "Religious Symbols"],
			["Mitsudomoe", "Religious Symbols"],
			["Nine-pointed star", "Religious Symbols"],
			["Nishan Sahib", "Religious Symbols"],
			["Om", "Religious Symbols"],
			["Patriarchal cross", "Religious Symbols"],
			["Pentacle", "Religious Symbols"],
			["Ringstone symbol", "Religious Symbols"],
			["Rudraksha", "Religious Symbols"],
			["Shankha", "Religious Symbols"],
			["Shide", "Religious Symbols"],
			["Shimenawa", "Religious Symbols"],
			["Shofar", "Religious Symbols"],
			["Star and crescent", "Religious Symbols"],
			["Star of David", "Religious Symbols"],
			["Stupa", "Religious Symbols"],
			["Tallit", "Religious Symbols"],
			["Tefillin", "Religious Symbols"],
			["Torii gate", "Religious Symbols"],
			["Yin and Yang", "Religious Symbols"]
		]
	],
	"p-landmarks": [
		"American Landmarks",
		"Name the place",
		[
			["Alcatraz Island", "Iconic American Landmarks"],
			["Antelope Canyon", "Iconic American Landmarks"],
			["AT&T Stadium", "Iconic American Landmarks"],
			["Badlands National Park", "Iconic American Landmarks"],
			["Betsy Ross House", "Iconic American Landmarks"],
			["Biltmore Estate", "Iconic American Landmarks"],
			["Boston Common", "Iconic American Landmarks"],
			["Bourbon Street", "Iconic American Landmarks"],
			["Brooklyn Bridge", "Iconic American Landmarks"],
			["Bryce Canyon National Park", "Iconic American Landmarks"],
			["Bunker Hill Monument", "Iconic American Landmarks"],
			["Carlsbad Caverns National Park", "Iconic American Landmarks"],
			["Castillo de San Marcos", "Iconic American Landmarks"],
			["Central Park", "Iconic American Landmarks"],
			["Cincinnati Union Terminal", "Iconic American Landmarks"],
			["Cinderella Castle", "Iconic American Landmarks"],
			["Colonial Williamsburg", "Iconic American Landmarks"],
			["Country Music Hall of Fame and Museum", "Iconic American Landmarks"],
			["Crater Lake", "Iconic American Landmarks"],
			["Crystal Bridges Museum of American Art", "Iconic American Landmarks"],
			["Dealey Plaza", "Iconic American Landmarks"],
			["Death Valley", "Iconic American Landmarks"],
			["Delicate Arch", "Iconic American Landmarks"],
			["Devils Tower", "Iconic American Landmarks"],
			["El Capitan", "Iconic American Landmarks"],
			["Empire State Building", "Iconic American Landmarks"],
			["Epcot", "Iconic American Landmarks"],
			["Everglades National Park", "Iconic American Landmarks"],
			["Faneuil Hall", "Iconic American Landmarks"],
			["Fenway Park", "Iconic American Landmarks"],
			["Flatiron Building", "Iconic American Landmarks"],
			["Ford's Theatre", "Iconic American Landmarks"],
			["Fort McHenry", "Iconic American Landmarks"],
			["Fremont Street Experience", "Iconic American Landmarks"],
			["French Quarter", "Iconic American Landmarks"],
			["Gateway Arch", "Iconic American Landmarks"],
			["Golden Gate Bridge", "Iconic American Landmarks"],
			["Graceland", "Iconic American Landmarks"],
			["Grand Canyon", "Iconic American Landmarks"],
			["Grand Central Terminal", "Iconic American Landmarks"],
			["Great Salt Lake", "Iconic American Landmarks"],
			["Great Sand Dunes National Park", "Iconic American Landmarks"],
			["Great Smoky Mountains", "Iconic American Landmarks"],
			["Griffith Observatory", "Iconic American Landmarks"],
			["Haleakala", "Iconic American Landmarks"],
			["Half Dome", "Iconic American Landmarks"],
			["Hoover Dam", "Iconic American Landmarks"],
			["Independence Hall", "Iconic American Landmarks"],
			["Indianapolis Motor Speedway", "Iconic American Landmarks"],
			["Iwo Jima Memorial", "Iconic American Landmarks"],
			["Jackson Square (New Orleans)", "Iconic American Landmarks"],
			["Jefferson Memorial", "Iconic American Landmarks"],
			["Joshua Tree National Park", "Iconic American Landmarks"],
			["Kilauea", "Iconic American Landmarks"],
			["Korean War Veterans Memorial", "Iconic American Landmarks"],
			["Lake Michigan", "Iconic American Landmarks"],
			["Lake Powell", "Iconic American Landmarks"],
			["Lake Tahoe", "Iconic American Landmarks"],
			["Las Vegas Strip", "Iconic American Landmarks"],
			["Liberty Bell", "Iconic American Landmarks"],
			["Library of Congress", "Iconic American Landmarks"],
			["Lincoln Memorial", "Iconic American Landmarks"],
			["Little Rock Central High School", "Iconic American Landmarks"],
			["Lombard Street (San Francisco)", "Iconic American Landmarks"],
			["Luxor Las Vegas", "Iconic American Landmarks"],
			["Madison Square Garden", "Iconic American Landmarks"],
			["Mammoth Cave National Park", "Iconic American Landmarks"],
			["Mark Twain House", "Iconic American Landmarks"],
			["Martin Luther King Jr. Memorial", "Iconic American Landmarks"],
			["Mayflower II", "Iconic American Landmarks"],
			["Mesa Verde National Park", "Iconic American Landmarks"],
			["Metropolitan Museum of Art", "Iconic American Landmarks"],
			["Minnehaha Falls", "Iconic American Landmarks"],
			["Monticello", "Iconic American Landmarks"],
			["Monument Valley", "Iconic American Landmarks"],
			["Motown Museum", "Iconic American Landmarks"],
			["Mount Denali", "Iconic American Landmarks"],
			["Mount Hood", "Iconic American Landmarks"],
			["Mount Rainier", "Iconic American Landmarks"],
			["Mount Rushmore", "Iconic American Landmarks"],
			["Mount St. Helens", "Iconic American Landmarks"],
			["Mount Vernon", "Iconic American Landmarks"],
			["National Mall", "Iconic American Landmarks"],
			["National September 11 Memorial & Museum", "Iconic American Landmarks"],
			["Navy Pier", "Iconic American Landmarks"],
			["New York Public Library Main Branch", "Iconic American Landmarks"],
			["Niagara Falls", "Iconic American Landmarks"],
			["Ocean Drive (South Beach)", "Iconic American Landmarks"],
			["Old Faithful", "Iconic American Landmarks"],
			["Old North Church", "Iconic American Landmarks"],
			["Painted Ladies", "Iconic American Landmarks"],
			["Palace of Fine Arts", "Iconic American Landmarks"],
			["Pearl Harbor", "Iconic American Landmarks"],
			["Philadelphia Museum of Art", "Iconic American Landmarks"],
			["Pikes Peak", "Iconic American Landmarks"],
			["Plymouth Rock", "Iconic American Landmarks"],
			["Radio City Music Hall", "Iconic American Landmarks"],
			["Rock and Roll Hall of Fame", "Iconic American Landmarks"],
			["Rocky Mountain National Park", "Iconic American Landmarks"],
			["Rocky Steps", "Iconic American Landmarks"],
			["San Antonio River Walk", "Iconic American Landmarks"],
			["Santa Monica Pier", "Iconic American Landmarks"],
			["Seven Mile Bridge", "Iconic American Landmarks"],
			["Smithsonian Institution Building", "Iconic American Landmarks"],
			["Space Needle", "Iconic American Landmarks"],
			["St. Augustine Lighthouse", "Iconic American Landmarks"],
			["St. Louis Cathedral (New Orleans)", "Iconic American Landmarks"],
			["Statue of Liberty", "Iconic American Landmarks"],
			["The Alamo", "Iconic American Landmarks"],
			["The High Line", "Iconic American Landmarks"],
			["Times Square", "Iconic American Landmarks"],
			["Tomb of the Unknown Soldier (Arlington)", "Iconic American Landmarks"],
			["United States Capitol", "Iconic American Landmarks"],
			["United States Supreme Court Building", "Iconic American Landmarks"],
			["USS Arizona Memorial", "Iconic American Landmarks"],
			["Vicksburg National Military Park", "Iconic American Landmarks"],
			["Vietnam Veterans Memorial", "Iconic American Landmarks"],
			["Vizcaya Museum and Gardens", "Iconic American Landmarks"],
			["Waikiki", "Iconic American Landmarks"],
			["Walt Disney Concert Hall", "Iconic American Landmarks"],
			["Washington Monument", "Iconic American Landmarks"],
			["Washington National Cathedral", "Iconic American Landmarks"],
			["White House", "Iconic American Landmarks"],
			["White Sands National Park", "Iconic American Landmarks"],
			["Willis Tower", "Iconic American Landmarks"],
			["World War II Memorial", "Iconic American Landmarks"],
			["Wrigley Field", "Iconic American Landmarks"],
			["Yellowstone National Park", "Iconic American Landmarks"],
			["Yosemite Valley", "Iconic American Landmarks"],
			["Zion National Park", "Iconic American Landmarks"]
		]
	],
	"p-food": [
		"Food & Sweets",
		"Name the food",
		[
			["Affogato", "Desserts"],
			["Alfajor", "Desserts"],
			["Ambrosia", "Desserts"],
			["Angel food cake", "Desserts"],
			["Anzac biscuit", "Desserts"],
			["Apple crumble", "Desserts"],
			["Apple pie", "Desserts"],
			["Baklava", "Desserts"],
			["Banana split", "Desserts"],
			["Banoffee pie", "Desserts"],
			["Beignet", "Desserts"],
			["Bibingka", "Desserts"],
			["Black Forest gateau", "Desserts"],
			["Boston cream pie", "Desserts"],
			["Bread and butter pudding", "Desserts"],
			["Bread pudding", "Desserts"],
			["Brigadeiro", "Desserts"],
			["Bulla cake", "Desserts"],
			["Bundt cake", "Desserts"],
			["Cake pop", "Desserts"],
			["Canelé", "Desserts"],
			["Cannoli", "Desserts"],
			["Carrot cake", "Desserts"],
			["Cheesecake", "Desserts"],
			["Chimney cake", "Desserts"],
			["Chocolate brownie", "Desserts"],
			["Chocolate chip cookie", "Desserts"],
			["Chocolate lava cake", "Desserts"],
			["Chocolate mousse", "Desserts"],
			["Chocolate truffle", "Desserts"],
			["Chocotorta", "Desserts"],
			["Churro", "Desserts"],
			["Crème brûlée", "Desserts"],
			["Crêpe Suzette", "Desserts"],
			["Cupcake", "Desserts"],
			["Dango", "Desserts"],
			["Dobos torte", "Desserts"],
			["Dorayaki", "Desserts"],
			["Doughnut", "Desserts"],
			["Dukunu", "Desserts"],
			["Éclair", "Desserts"],
			["Egg tart", "Desserts"],
			["Eton mess", "Desserts"],
			["Flan", "Desserts"],
			["Fruit salad", "Desserts"],
			["Fruitcake", "Desserts"],
			["Fudge", "Desserts"],
			["Funnel cake", "Desserts"],
			["Gizzada", "Desserts"],
			["Gulab jamun", "Desserts"],
			["Halo-halo", "Desserts"],
			["Ice cream sundae", "Desserts"],
			["Ice pop", "Desserts"],
			["Jalebi", "Desserts"],
			["Jamaican sweet potato pudding", "Desserts"],
			["Jell-O", "Desserts"],
			["Key lime pie", "Desserts"],
			["Kheer", "Desserts"],
			["Knafeh", "Desserts"],
			["Kouign-amann", "Desserts"],
			["Kugelhopf", "Desserts"],
			["Kulfi", "Desserts"],
			["Lamington", "Desserts"],
			["Lemon meringue pie", "Desserts"],
			["Linzer torte", "Desserts"],
			["Macaron", "Desserts"],
			["Madeleine", "Desserts"],
			["Mango sticky rice", "Desserts"],
			["Marshmallow", "Desserts"],
			["Mille-feuille", "Desserts"],
			["Mochi ice cream", "Desserts"],
			["Mooncake", "Desserts"],
			["Panettone", "Desserts"],
			["Panna cotta", "Desserts"],
			["Pastel de nata", "Desserts"],
			["Pavlova", "Desserts"],
			["Peach cobbler", "Desserts"],
			["Peanut brittle", "Desserts"],
			["Pecan pie", "Desserts"],
			["Pineapple upside-down cake", "Desserts"],
			["Pound cake", "Desserts"],
			["Profiterole", "Desserts"],
			["Pumpkin pie", "Desserts"],
			["Ras malai", "Desserts"],
			["Red velvet cake", "Desserts"],
			["Rice pudding", "Desserts"],
			["Rum cake", "Desserts"],
			["S'more", "Desserts"],
			["Sachertorte", "Desserts"],
			["Semifreddo", "Desserts"],
			["Sesame ball", "Desserts"],
			["Sorbet", "Desserts"],
			["Sticky toffee pudding", "Desserts"],
			["Swiss roll", "Desserts"],
			["Taiyaki", "Desserts"],
			["Tamarind balls", "Desserts"],
			["Tangyuan", "Desserts"],
			["Tiramisu", "Desserts"],
			["Toffee", "Desserts"],
			["Tres leches cake", "Desserts"],
			["Trifle", "Desserts"],
			["Ube halaya", "Desserts"],
			["Whoopie pie", "Desserts"],
			["Cherry pie", "Pies"],
			["Blueberry pie", "Pies"],
			["Sweet potato pie", "Pies"],
			["Coconut cream pie", "Pies"],
			["Banana cream pie", "Pies"],
			["Chocolate cream pie", "Pies"],
			["Peach pie", "Pies"],
			["Strawberry rhubarb pie", "Pies"],
			["Blackberry pie", "Pies"],
			["Shoofly pie", "Pies"],
			["Chess pie", "Pies"],
			["Buttermilk pie", "Pies"],
			["Derby pie", "Pies"],
			["Mississippi mud pie", "Pies"],
			["Custard pie", "Pies"],
			["Mincemeat pie", "Pies"],
			["Peanut butter pie", "Pies"],
			["Sour cherry pie", "Pies"],
			["Grasshopper pie", "Pies"],
			["100 Grand", "Candy"],
			["Airheads", "Candy"],
			["Bazooka", "Candy"],
			["Big League Chew", "Candy"],
			["Bottle Caps", "Candy"],
			["Butterfinger", "Candy"],
			["Candy Buttons", "Candy"],
			["Chupa Chups", "Candy"],
			["Cookies 'n' Creme", "Candy"],
			["Dunkaroos", "Candy"],
			["Everlasting Gobstopper", "Candy"],
			["Fruit by the Foot", "Candy"],
			["Fruit Roll-Ups", "Candy"],
			["Fruit Stripe", "Candy"],
			["Fun Dip", "Candy"],
			["Gushers", "Candy"],
			["Hershey's Kisses", "Candy"],
			["Jolly Rancher", "Candy"],
			["Kinder Surprise", "Candy"],
			["Laffy Taffy", "Candy"],
			["Lemonheads", "Candy"],
			["Life Savers", "Candy"],
			["M&M's", "Candy"],
			["Mike and Ike", "Candy"],
			["Nik-L-Nip", "Candy"],
			["Now and Later", "Candy"],
			["Pez", "Candy"],
			["Pixy Stix", "Candy"],
			["Pop Rocks", "Candy"],
			["Razzles", "Candy"],
			["Reese's Peanut Butter Cups", "Candy"],
			["Ring Pop", "Candy"],
			["Runts", "Candy"],
			["Snickers", "Candy"],
			["Sour Patch Kids", "Candy"],
			["Starburst", "Candy"],
			["Swedish Fish", "Candy"],
			["Tootsie Pop", "Candy"],
			["Twix", "Candy"],
			["Skittles", "Candy"],
			["Candy necklace", "Candy"],
			["Blow Pop", "Candy"],
			["Candy cigarettes", "Candy"],
			["Kit Kat", "Candy"],
			["Ackee and saltfish", "Jamaican Food"],
			["Ackee", "Jamaican Food"],
			["Bammy", "Jamaican Food"],
			["Banana fritters", "Jamaican Food"],
			["Boiled dumplings", "Jamaican Food"],
			["Brown stew chicken", "Jamaican Food"],
			["Brown stew fish", "Jamaican Food"],
			["Bun and cheese", "Jamaican Food"],
			["Callaloo and saltfish", "Jamaican Food"],
			["Callaloo", "Jamaican Food"],
			["Carrot juice", "Jamaican Food"],
			["Chicken foot soup", "Jamaican Food"],
			["Chicken soup", "Jamaican Food"],
			["Chocho", "Jamaican Food"],
			["Coco bread", "Jamaican Food"],
			["Coconut drops", "Jamaican Food"],
			["Conch soup", "Jamaican Food"],
			["Corned beef and cabbage", "Jamaican Food"],
			["Cornmeal porridge", "Jamaican Food"],
			["Cornmeal pudding", "Jamaican Food"],
			["Curry chicken", "Jamaican Food"],
			["Curry conch", "Jamaican Food"],
			["Curry goat", "Jamaican Food"],
			["Curry lobster", "Jamaican Food"],
			["Curry shrimp", "Jamaican Food"],
			["Escovitch fish", "Jamaican Food"],
			["Festival", "Jamaican Food"],
			["Fish tea", "Jamaican Food"],
			["Fried chicken", "Jamaican Food"],
			["Fried dumplings", "Jamaican Food"],
			["Fried fish", "Jamaican Food"],
			["Fried plantain", "Jamaican Food"],
			["Ginger beer", "Jamaican Food"],
			["Grape-nut ice cream", "Jamaican Food"],
			["Grater cake", "Jamaican Food"],
			["Green banana", "Jamaican Food"],
			["Guava", "Jamaican Food"],
			["Hard dough bread", "Jamaican Food"],
			["Irish moss drink", "Jamaican Food"],
			["Jackfruit", "Jamaican Food"],
			["Jamaican beef patty", "Jamaican Food"],
			["Jamaican black cake", "Jamaican Food"],
			["Jamaican Blue Mountain Coffee", "Jamaican Food"],
			["Jerk chicken", "Jamaican Food"],
			["Jerk pork", "Jamaican Food"],
			["Mango", "Jamaican Food"],
			["Mannish water", "Jamaican Food"],
			["Mauby", "Jamaican Food"],
			["Naseberry", "Jamaican Food"],
			["Oxtail stew", "Jamaican Food"],
			["Peanut drops", "Jamaican Food"],
			["Peanut porridge", "Jamaican Food"],
			["Pepper shrimp", "Jamaican Food"],
			["Pepper steak", "Jamaican Food"],
			["Pumpkin soup", "Jamaican Food"],
			["Red peas soup", "Jamaican Food"],
			["Rice and peas", "Jamaican Food"],
			["Roasted breadfruit", "Jamaican Food"],
			["Rock cake", "Jamaican Food"],
			["Rum raisin ice cream", "Jamaican Food"],
			["Run down", "Jamaican Food"],
			["Salt mackerel", "Jamaican Food"],
			["Saltfish fritters", "Jamaican Food"],
			["Scallion", "Jamaican Food"],
			["Scotch bonnet", "Jamaican Food"],
			["Sorrel", "Jamaican Food"],
			["Soursop punch", "Jamaican Food"],
			["Soursop", "Jamaican Food"],
			["Spice bun", "Jamaican Food"],
			["Stamp and go", "Jamaican Food"],
			["Star apple", "Jamaican Food"],
			["Steamed cabbage", "Jamaican Food"],
			["Steamed fish", "Jamaican Food"],
			["Stew peas", "Jamaican Food"],
			["Sweet potato pudding", "Jamaican Food"],
			["Thyme", "Jamaican Food"],
			["Ting", "Jamaican Food"],
			["Toto", "Jamaican Food"],
			["Yam", "Jamaican Food"],
			["Oxtail with butter beans", "Jamaican Food"],
			["Beef patty", "Jamaican Food"],
			["Mackerel rundown", "Jamaican Food"],
			["Pepper pot soup", "Jamaican Food"],
			["Red pea soup", "Jamaican Food"],
			["Gungo peas soup", "Jamaican Food"],
			["Cow foot soup", "Jamaican Food"],
			["Roast breadfruit", "Jamaican Food"],
			["Peppered shrimp", "Jamaican Food"],
			["Blue drawers", "Jamaican Food"],
			["Jamaican patty", "Jamaican Food"],
			["Fried dumpling", "Jamaican Food"],
			["Ital stew", "Jamaican Food"],
			["Blue draws", "Jamaican Food"],
			["Sunny side up", "Eggs"],
			["Poached", "Eggs"],
			["Hard boiled", "Eggs"],
			["Soft boiled", "Eggs"],
			["Scrambled", "Eggs"],
			["Omelette", "Eggs"],
			["Eggs Benedict", "Eggs"],
			["Frittata", "Eggs"],
			["Shirred eggs", "Eggs"],
			["Eggs in purgatory", "Eggs"],
			["Baked omelette", "Eggs"],
			["Baked eggs", "Eggs"],
			["Steamed eggs", "Eggs"],
			["Deviled eggs", "Eggs"],
			["Pickled eggs", "Eggs"]
		]
	],
	"p-logos": [
		"Logos",
		"Name the brand",
		[
			["Adobe", "Company Logos"],
			["Air Canada", "Company Logos"],
			["Airbnb", "Company Logos"],
			["Amazon", "Company Logos"],
			["AMD", "Company Logos"],
			["Apple", "Company Logos"],
			["ASUS", "Company Logos"],
			["AT&T", "Company Logos"],
			["Bank of America", "Company Logos"],
			["Best Buy", "Company Logos"],
			["Booking.com", "Company Logos"],
			["BP", "Company Logos"],
			["British Airways", "Company Logos"],
			["Canva", "Company Logos"],
			["Capital One", "Company Logos"],
			["Cash App", "Company Logos"],
			["Chase", "Company Logos"],
			["Chevrolet", "Company Logos"],
			["Chick-fil-A", "Company Logos"],
			["Claude", "Company Logos"],
			["Coca-Cola", "Company Logos"],
			["Coinbase", "Company Logos"],
			["Delta Air Lines", "Company Logos"],
			["Discord", "Company Logos"],
			["Discover", "Company Logos"],
			["Domino's", "Company Logos"],
			["DoorDash", "Company Logos"],
			["Dove", "Company Logos"],
			["Dropbox", "Company Logos"],
			["ESPN", "Company Logos"],
			["Etsy", "Company Logos"],
			["Expedia", "Company Logos"],
			["ExxonMobil", "Company Logos"],
			["Facebook", "Company Logos"],
			["Fidelity", "Company Logos"],
			["Figma", "Company Logos"],
			["Gatorade", "Company Logos"],
			["Gemini", "Company Logos"],
			["General Mills", "Company Logos"],
			["Gillette", "Company Logos"],
			["GitHub", "Company Logos"],
			["Google", "Company Logos"],
			["Gucci", "Company Logos"],
			["Holiday Inn", "Company Logos"],
			["HP", "Company Logos"],
			["Huggies", "Company Logos"],
			["Hyatt", "Company Logos"],
			["Hyundai", "Company Logos"],
			["Instacart", "Company Logos"],
			["Instagram", "Company Logos"],
			["JetBlue", "Company Logos"],
			["Jollibee", "Company Logos"],
			["Kellogg's", "Company Logos"],
			["Lenovo", "Company Logos"],
			["Lexus", "Company Logos"],
			["LG", "Company Logos"],
			["LinkedIn", "Company Logos"],
			["Lowe's", "Company Logos"],
			["Lufthansa", "Company Logos"],
			["Marriott", "Company Logos"],
			["Mastercard", "Company Logos"],
			["McDonald's", "Company Logos"],
			["Meta", "Company Logos"],
			["MGM Resorts", "Company Logos"],
			["Microsoft", "Company Logos"],
			["Mobil", "Company Logos"],
			["Monster Energy", "Company Logos"],
			["Mr. Clean", "Company Logos"],
			["Netflix", "Company Logos"],
			["Nike", "Company Logos"],
			["Notion", "Company Logos"],
			["NVIDIA", "Company Logos"],
			["OpenAI / ChatGPT", "Company Logos"],
			["Pampers", "Company Logos"],
			["Panasonic", "Company Logos"],
			["Paramount Plus", "Company Logos"],
			["PayPal", "Company Logos"],
			["Peacock", "Company Logos"],
			["Pinterest", "Company Logos"],
			["PNC", "Company Logos"],
			["Pringles", "Company Logos"],
			["Razer", "Company Logos"],
			["Red Bull", "Company Logos"],
			["Reddit", "Company Logos"],
			["Riot Games", "Company Logos"],
			["Robinhood", "Company Logos"],
			["Roblox", "Company Logos"],
			["Rockstar Games", "Company Logos"],
			["Samsung", "Company Logos"],
			["Shell", "Company Logos"],
			["Slack", "Company Logos"],
			["Snapchat", "Company Logos"],
			["Sony", "Company Logos"],
			["Southwest Airlines", "Company Logos"],
			["Spectrum", "Company Logos"],
			["Spotify", "Company Logos"],
			["Staples", "Company Logos"],
			["Starbucks", "Company Logos"],
			["Steam", "Company Logos"],
			["T-Mobile", "Company Logos"],
			["Taco Bell", "Company Logos"],
			["Target", "Company Logos"],
			["Telegram", "Company Logos"],
			["Tesla", "Company Logos"],
			["Threads", "Company Logos"],
			["TikTok", "Company Logos"],
			["Tripadvisor", "Company Logos"],
			["Truist", "Company Logos"],
			["Twitch", "Company Logos"],
			["United Airlines", "Company Logos"],
			["UPS", "Company Logos"],
			["USPS", "Company Logos"],
			["Venmo", "Company Logos"],
			["Verizon", "Company Logos"],
			["Visa", "Company Logos"],
			["Volkswagen", "Company Logos"],
			["Walgreens", "Company Logos"],
			["Walmart", "Company Logos"],
			["WhatsApp", "Company Logos"],
			["X", "Company Logos"],
			["Xbox", "Company Logos"],
			["Xfinity", "Company Logos"],
			["YouTube", "Company Logos"],
			["Zelle", "Company Logos"],
			["Zoom", "Company Logos"],
			["Warner Bros.", "Company Logos"],
			["Adidas", "Company Logos"],
			["Barclays", "Company Logos"],
			["Mitsubishi", "Company Logos"],
			["Ericsson", "Company Logos"],
			["Wikipedia", "Company Logos"],
			["HSBC", "Company Logos"],
			["Puma", "Company Logos"],
			["Pepsi", "Company Logos"],
			["Atari", "Company Logos"],
			["PlayStation", "Company Logos"],
			["Dolby", "Company Logos"],
			["CBS", "Company Logos"],
			["Unilever", "Company Logos"],
			["Kodak", "Company Logos"],
			["Beats", "Company Logos"],
			["Quiksilver", "Company Logos"],
			["Rolex", "Company Logos"],
			["Fruit of the Loom", "Company Logos"],
			["Motorola", "Company Logos"],
			["Linux", "Company Logos"],
			["NBC", "Company Logos"],
			["Chanel", "Company Logos"],
			["Wendy's", "Company Logos"],
			["Pizza Hut", "Company Logos"],
			["Baskin-Robbins", "Company Logos"],
			["Chipotle", "Company Logos"],
			["In-N-Out Burger", "Company Logos"],
			["Quaker Oats", "Company Logos"],
			["Carrefour", "Company Logos"],
			["Burger King", "Company Logos"],
			["KFC", "Company Logos"],
			["Quiznos", "Company Logos"],
			["Dunkin'", "Company Logos"],
			["Krispy Kreme", "Company Logos"],
			["Panera Bread", "Company Logos"],
			["Red Lobster", "Company Logos"],
			["Little Caesars", "Company Logos"],
			["Doritos", "Company Logos"],
			["Applebee's", "Restaurant Logos"],
			["Arby's", "Restaurant Logos"],
			["Auntie Anne's", "Restaurant Logos"],
			["Bonefish Grill", "Restaurant Logos"],
			["Buffalo Wild Wings", "Restaurant Logos"],
			["Caribou Coffee", "Restaurant Logos"],
			["Chili's", "Restaurant Logos"],
			["Cinnabon", "Restaurant Logos"],
			["Cold Stone Creamery", "Restaurant Logos"],
			["Crumbl", "Restaurant Logos"],
			["Dairy Queen", "Restaurant Logos"],
			["Din Tai Fung", "Restaurant Logos"],
			["Dutch Bros", "Restaurant Logos"],
			["El Pollo Loco", "Restaurant Logos"],
			["Fazoli's", "Restaurant Logos"],
			["Firehouse Subs", "Restaurant Logos"],
			["Golden Krust", "Restaurant Logos"],
			["Hardee's", "Restaurant Logos"],
			["IHOP", "Restaurant Logos"],
			["Jack in the Box", "Restaurant Logos"],
			["Jamba", "Restaurant Logos"],
			["Jimmy John's", "Restaurant Logos"],
			["LongHorn Steakhouse", "Restaurant Logos"],
			["Nando's", "Restaurant Logos"],
			["Olive Garden", "Restaurant Logos"],
			["Outback Steakhouse", "Restaurant Logos"],
			["P.F. Chang's", "Restaurant Logos"],
			["Panda Express", "Restaurant Logos"],
			["Paris Baguette", "Restaurant Logos"],
			["Peet's Coffee", "Restaurant Logos"],
			["Pepper Lunch", "Restaurant Logos"],
			["Pita Pit", "Restaurant Logos"],
			["Popeyes", "Restaurant Logos"],
			["Potbelly", "Restaurant Logos"],
			["Pret A Manger", "Restaurant Logos"],
			["Qdoba", "Restaurant Logos"],
			["Red Robin", "Restaurant Logos"],
			["Shake Shack", "Restaurant Logos"],
			["Smoothie King", "Restaurant Logos"],
			["Subway", "Restaurant Logos"],
			["Sweetgreen", "Restaurant Logos"],
			["Texas Roadhouse", "Restaurant Logos"],
			["TGI Fridays", "Restaurant Logos"],
			["Tim Hortons", "Restaurant Logos"],
			["Tropical Smoothie Cafe", "Restaurant Logos"],
			["Waffle House", "Restaurant Logos"],
			["Whataburger", "Restaurant Logos"],
			["White Castle", "Restaurant Logos"],
			["Yoshinoya", "Restaurant Logos"],
			["Zaxby's", "Restaurant Logos"],
			["Abercrombie & Fitch", "Clothing Brands & Logos"],
			["American Eagle", "Clothing Brands & Logos"],
			["Arc'teryx", "Clothing Brands & Logos"],
			["Armani", "Clothing Brands & Logos"],
			["ASICS", "Clothing Brands & Logos"],
			["Balenciaga", "Clothing Brands & Logos"],
			["Banana Republic", "Clothing Brands & Logos"],
			["BAPE", "Clothing Brands & Logos"],
			["Billabong", "Clothing Brands & Logos"],
			["Birkenstock", "Clothing Brands & Logos"],
			["Brooks", "Clothing Brands & Logos"],
			["Burberry", "Clothing Brands & Logos"],
			["Calvin Klein", "Clothing Brands & Logos"],
			["Carhartt", "Clothing Brands & Logos"],
			["Champion", "Clothing Brands & Logos"],
			["Coach", "Clothing Brands & Logos"],
			["Columbia", "Clothing Brands & Logos"],
			["Converse", "Clothing Brands & Logos"],
			["Crocs", "Clothing Brands & Logos"],
			["Dickies", "Clothing Brands & Logos"],
			["Fila", "Clothing Brands & Logos"],
			["Guess", "Clothing Brands & Logos"],
			["Gymshark", "Clothing Brands & Logos"],
			["Hermès", "Clothing Brands & Logos"],
			["Hoka", "Clothing Brands & Logos"],
			["Hollister", "Clothing Brands & Logos"],
			["Hurley", "Clothing Brands & Logos"],
			["Kappa", "Clothing Brands & Logos"],
			["Kate Spade", "Clothing Brands & Logos"],
			["Lacoste", "Clothing Brands & Logos"],
			["Le Coq Sportif", "Clothing Brands & Logos"],
			["Louis Vuitton", "Clothing Brands & Logos"],
			["Lululemon", "Clothing Brands & Logos"],
			["MCM", "Clothing Brands & Logos"],
			["Michael Kors", "Clothing Brands & Logos"],
			["Mitchell & Ness", "Clothing Brands & Logos"],
			["New Balance", "Clothing Brands & Logos"],
			["New Era", "Clothing Brands & Logos"],
			["Off-White", "Clothing Brands & Logos"],
			["On", "Clothing Brands & Logos"],
			["Patagonia", "Clothing Brands & Logos"],
			["Polo Ralph Lauren", "Clothing Brands & Logos"],
			["Prada", "Clothing Brands & Logos"],
			["Reebok", "Clothing Brands & Logos"],
			["Rip Curl", "Clothing Brands & Logos"],
			["Roxy", "Clothing Brands & Logos"],
			["Saint Laurent", "Clothing Brands & Logos"],
			["Salomon", "Clothing Brands & Logos"],
			["Saucony", "Clothing Brands & Logos"],
			["Skechers", "Clothing Brands & Logos"],
			["Stüssy", "Clothing Brands & Logos"],
			["The North Face", "Clothing Brands & Logos"],
			["Timberland", "Clothing Brands & Logos"],
			["Tommy Hilfiger", "Clothing Brands & Logos"],
			["Tory Burch", "Clothing Brands & Logos"],
			["Umbro", "Clothing Brands & Logos"],
			["Under Armour", "Clothing Brands & Logos"],
			["Valentino", "Clothing Brands & Logos"],
			["Versace", "Clothing Brands & Logos"],
			["Volcom", "Clothing Brands & Logos"],
			["Wrangler", "Clothing Brands & Logos"],
			["Acura", "Automobile Logos"],
			["Audi", "Automobile Logos"],
			["Bentley", "Automobile Logos"],
			["BMW", "Automobile Logos"],
			["Buick", "Automobile Logos"],
			["Cadillac", "Automobile Logos"],
			["Citroen", "Automobile Logos"],
			["Daihatsu", "Automobile Logos"],
			["De Tomaso", "Automobile Logos"],
			["Geely", "Automobile Logos"],
			["Genesis", "Automobile Logos"],
			["Great Wall", "Automobile Logos"],
			["Honda", "Automobile Logos"],
			["Infiniti", "Automobile Logos"],
			["Jaguar", "Automobile Logos"],
			["Koenigsegg", "Automobile Logos"],
			["Lincoln", "Automobile Logos"],
			["Mahindra", "Automobile Logos"],
			["Maserati", "Automobile Logos"],
			["Maybach", "Automobile Logos"],
			["Mazda", "Automobile Logos"],
			["Mercedes Benz", "Automobile Logos"],
			["Mercury", "Automobile Logos"],
			["MG", "Automobile Logos"],
			["Nio", "Automobile Logos"],
			["Oldsmobile", "Automobile Logos"],
			["Opel", "Automobile Logos"],
			["Peugeot", "Automobile Logos"],
			["Polestar", "Automobile Logos"],
			["Pontiac", "Automobile Logos"],
			["Proton", "Automobile Logos"],
			["Ram", "Automobile Logos"],
			["Renault", "Automobile Logos"],
			["Rivian", "Automobile Logos"],
			["Saturn", "Automobile Logos"],
			["Seat", "Automobile Logos"],
			["Skoda", "Automobile Logos"],
			["Smart", "Automobile Logos"],
			["Subaru", "Automobile Logos"],
			["Suzuki", "Automobile Logos"],
			["Tata", "Automobile Logos"],
			["Toyota", "Automobile Logos"],
			["Vauxhall", "Automobile Logos"],
			["Alabama Crimson Tide", "Basketball Team Logos"],
			["Arizona Wildcats", "Basketball Team Logos"],
			["Atlanta Dream", "Basketball Team Logos"],
			["Atlanta Hawks", "Basketball Team Logos"],
			["Auburn Tigers", "Basketball Team Logos"],
			["Brooklyn Nets", "Basketball Team Logos"],
			["Chicago Bulls", "Basketball Team Logos"],
			["Chicago Sky", "Basketball Team Logos"],
			["Clemson Tigers", "Basketball Team Logos"],
			["Cleveland Cavaliers", "Basketball Team Logos"],
			["Dallas Mavericks", "Basketball Team Logos"],
			["Dallas Wings", "Basketball Team Logos"],
			["Denver Nuggets", "Basketball Team Logos"],
			["Duke Blue Devils", "Basketball Team Logos"],
			["Florida Gators", "Basketball Team Logos"],
			["Golden State Valkyries", "Basketball Team Logos"],
			["Golden State Warriors", "Basketball Team Logos"],
			["Gonzaga Bulldogs", "Basketball Team Logos"],
			["Houston Cougars", "Basketball Team Logos"],
			["Houston Rockets", "Basketball Team Logos"],
			["Illinois Fighting Illini", "Basketball Team Logos"],
			["Indiana Fever", "Basketball Team Logos"],
			["Indiana Hoosiers", "Basketball Team Logos"],
			["Indiana Pacers", "Basketball Team Logos"],
			["Kansas Jayhawks", "Basketball Team Logos"],
			["Kentucky Wildcats", "Basketball Team Logos"],
			["LA Clippers", "Basketball Team Logos"],
			["Los Angeles Sparks", "Basketball Team Logos"],
			["Louisville Cardinals", "Basketball Team Logos"],
			["LSU Tigers", "Basketball Team Logos"],
			["Memphis Grizzlies", "Basketball Team Logos"],
			["Miami Heat", "Basketball Team Logos"],
			["Michigan State Spartans", "Basketball Team Logos"],
			["Michigan Wolverines", "Basketball Team Logos"],
			["Milwaukee Bucks", "Basketball Team Logos"],
			["Minnesota Lynx", "Basketball Team Logos"],
			["Minnesota Timberwolves", "Basketball Team Logos"],
			["New Orleans Pelicans", "Basketball Team Logos"],
			["New York Liberty", "Basketball Team Logos"],
			["North Carolina Tar Heels", "Basketball Team Logos"],
			["Notre Dame Fighting Irish", "Basketball Team Logos"],
			["Oklahoma City Thunder", "Basketball Team Logos"],
			["Oregon Ducks", "Basketball Team Logos"],
			["Orlando Magic", "Basketball Team Logos"],
			["Philadelphia 76ers", "Basketball Team Logos"],
			["Phoenix Mercury", "Basketball Team Logos"],
			["Phoenix Suns", "Basketball Team Logos"],
			["Portland Fire", "Basketball Team Logos"],
			["Portland Trail Blazers", "Basketball Team Logos"],
			["Purdue Boilermakers", "Basketball Team Logos"],
			["San Antonio Spurs", "Basketball Team Logos"],
			["Seattle Storm", "Basketball Team Logos"],
			["Stanford Cardinal", "Basketball Team Logos"],
			["Syracuse Orange", "Basketball Team Logos"],
			["Tennessee Volunteers", "Basketball Team Logos"],
			["Texas Longhorns", "Basketball Team Logos"],
			["Toronto Raptors", "Basketball Team Logos"],
			["Toronto Tempo", "Basketball Team Logos"],
			["UCLA Bruins", "Basketball Team Logos"],
			["USC Trojans", "Basketball Team Logos"],
			["Utah Jazz", "Basketball Team Logos"],
			["Villanova Wildcats", "Basketball Team Logos"],
			["Washington Wizards", "Basketball Team Logos"],
			["A24", "Movie Studio Logos"],
			["Amblin Entertainment", "Movie Studio Logos"],
			["Annapurna Pictures", "Movie Studio Logos"],
			["Apple Original Films", "Movie Studio Logos"],
			["Bad Robot", "Movie Studio Logos"],
			["Castle Rock Entertainment", "Movie Studio Logos"],
			["Columbia Pictures", "Movie Studio Logos"],
			["Criterion Collection", "Movie Studio Logos"],
			["DC Studios", "Movie Studio Logos"],
			["DreamWorks Animation", "Movie Studio Logos"],
			["Gaumont Film Company", "Movie Studio Logos"],
			["Hollywood Pictures", "Movie Studio Logos"],
			["Hyde Park Entertainment", "Movie Studio Logos"],
			["IFC Films", "Movie Studio Logos"],
			["Janus Films", "Movie Studio Logos"],
			["Jerry Bruckheimer Films", "Movie Studio Logos"],
			["Legendary Entertainment", "Movie Studio Logos"],
			["Lionsgate", "Movie Studio Logos"],
			["Lucasfilm", "Movie Studio Logos"],
			["Mandalay Pictures", "Movie Studio Logos"],
			["Marvel Studios", "Movie Studio Logos"],
			["Metro-Goldwyn-Mayer", "Movie Studio Logos"],
			["New Line Cinema", "Movie Studio Logos"],
			["Paramount Pictures", "Movie Studio Logos"],
			["Participant (company)", "Movie Studio Logos"],
			["Pixar", "Movie Studio Logos"],
			["Regency Enterprises", "Movie Studio Logos"],
			["Republic Pictures", "Movie Studio Logos"],
			["RKO Pictures", "Movie Studio Logos"],
			["Scott Free Productions", "Movie Studio Logos"],
			["Screen Gems", "Movie Studio Logos"],
			["Searchlight Pictures", "Movie Studio Logos"],
			["Studio Ghibli", "Movie Studio Logos"],
			["The Weinstein Company", "Movie Studio Logos"],
			["Touchstone Pictures", "Movie Studio Logos"],
			["TriStar Pictures", "Movie Studio Logos"],
			["United Artists", "Movie Studio Logos"],
			["Universal Pictures", "Movie Studio Logos"],
			["Walden Media", "Movie Studio Logos"],
			["Walt Disney Animation Studios", "Movie Studio Logos"],
			["Walt Disney Pictures", "Movie Studio Logos"],
			["Warner Bros. Pictures", "Movie Studio Logos"]
		]
	],
	"p-toons": [
		"Cartoons & Video Games",
		"Who is it?",
		[
			["Aang", "Cartoons"],
			["Aladdin", "Cartoons"],
			["Amethyst", "Cartoons"],
			["Amity Blight", "Cartoons"],
			["Angelica Pickles", "Cartoons"],
			["Anne Boonchuy", "Cartoons"],
			["Ariel", "Cartoons"],
			["Arthur", "Cartoons"],
			["Bart Simpson", "Cartoons"],
			["Belle", "Cartoons"],
			["Ben Tennyson", "Cartoons"],
			["Bob Belcher", "Cartoons"],
			["Bugs Bunny", "Cartoons"],
			["Carl Fredricksen", "Cartoons"],
			["Charlie Brown", "Cartoons"],
			["Chief Wiggum", "Cartoons"],
			["Curious George", "Cartoons"],
			["Daisy Duck", "Cartoons"],
			["Daphne Blake", "Cartoons"],
			["Daria", "Cartoons"],
			["Dipper Pines", "Cartoons"],
			["Donald Duck", "Cartoons"],
			["Donkey", "Cartoons"],
			["Dory", "Cartoons"],
			["Dr. Heinz Doofenshmirtz", "Cartoons"],
			["Edna Mode", "Cartoons"],
			["Eeyore", "Cartoons"],
			["Elmer Fudd", "Cartoons"],
			["Eric Cartman", "Cartoons"],
			["Finn the Human", "Cartoons"],
			["Foghorn Leghorn", "Cartoons"],
			["Fred", "Cartoons"],
			["Garfield", "Cartoons"],
			["Garnet", "Cartoons"],
			["Genie", "Cartoons"],
			["Goofy", "Cartoons"],
			["Gru", "Cartoons"],
			["Grunkle Stan", "Cartoons"],
			["Hank Hill", "Cartoons"],
			["Homer Simpson", "Cartoons"],
			["Ice King", "Cartoons"],
			["Jake the Dog", "Cartoons"],
			["Jerry Mouse", "Cartoons"],
			["Jimmy Neutron", "Cartoons"],
			["Kim Possible", "Cartoons"],
			["Krusty the Clown", "Cartoons"],
			["Lightning McQueen", "Cartoons"],
			["Lincoln Loud", "Cartoons"],
			["Lisa Simpson", "Cartoons"],
			["Luna Loud", "Cartoons"],
			["Luz Noceda", "Cartoons"],
			["Mabel Pines", "Cartoons"],
			["Maggie Simpson", "Cartoons"],
			["Marge Simpson", "Cartoons"],
			["Mater", "Cartoons"],
			["Mickey Mouse", "Cartoons"],
			["Mike Wazowski", "Cartoons"],
			["Miles \"Tails\" Prower", "Cartoons"],
			["Milhouse Van Houten", "Cartoons"],
			["Minnie Mouse", "Cartoons"],
			["Moana", "Cartoons"],
			["Mr. Burns", "Cartoons"],
			["Mr. Incredible", "Cartoons"],
			["Mr. Krabs", "Cartoons"],
			["Mrs. Puff", "Cartoons"],
			["Ned Flanders", "Cartoons"],
			["Olaf", "Cartoons"],
			["Patrick Star", "Cartoons"],
			["Pearl Krabs", "Cartoons"],
			["Pearl", "Cartoons"],
			["Peppa Pig", "Cartoons"],
			["Perry the Platypus", "Cartoons"],
			["Phineas Flynn", "Cartoons"],
			["Pikachu", "Cartoons"],
			["Pluto", "Cartoons"],
			["Po", "Cartoons"],
			["Porky Pig", "Cartoons"],
			["Princess Fiona", "Cartoons"],
			["Puss in Boots", "Cartoons"],
			["Rapunzel", "Cartoons"],
			["Rick Sanchez", "Cartoons"],
			["Sandy Cheeks", "Cartoons"],
			["Scooby-Doo", "Cartoons"],
			["Scrooge McDuck", "Cartoons"],
			["Shaggy Rogers", "Cartoons"],
			["Shrek", "Cartoons"],
			["Simba", "Cartoons"],
			["Snoopy", "Cartoons"],
			["Sonic the Hedgehog", "Cartoons"],
			["SpongeBob SquarePants", "Cartoons"],
			["Squidward Tentacles", "Cartoons"],
			["Steven Universe", "Cartoons"],
			["Stewie Griffin", "Cartoons"],
			["Stitch", "Cartoons"],
			["Sylvester the Cat", "Cartoons"],
			["Taz", "Cartoons"],
			["Tiana", "Cartoons"],
			["Tom Cat", "Cartoons"],
			["Tommy Pickles", "Cartoons"],
			["Tweety", "Cartoons"],
			["WALL-E", "Cartoons"],
			["Yosemite Sam", "Cartoons"],
			["Zuko", "Cartoons"],
			["Teddy", "Bob's Burgers"],
			["Jimmy Pesto", "Bob's Burgers"],
			["Mort", "Bob's Burgers"],
			["Mr. Fischoeder", "Bob's Burgers"],
			["Edith and Harold", "Bob's Burgers"],
			["Trev", "Bob's Burgers"],
			["Reggie", "Bob's Burgers"],
			["Jimmy Jr.", "Bob's Burgers"],
			["Zeke", "Bob's Burgers"],
			["Jocelyn", "Bob's Burgers"],
			["Tammy", "Bob's Burgers"],
			["Andy and Ollie", "Bob's Burgers"],
			["Rudy", "Bob's Burgers"],
			["Darryl", "Bob's Burgers"],
			["Courtney", "Bob's Burgers"],
			["Logan", "Bob's Burgers"],
			["Millie", "Bob's Burgers"],
			["Henry", "Bob's Burgers"],
			["Sasha", "Bob's Burgers"],
			["Mr. Frond", "Bob's Burgers"],
			["Ms. LaBonz", "Bob's Burgers"],
			["Mr. Branca", "Bob's Burgers"],
			["Mr. Ambrose", "Bob's Burgers"],
			["Gayle", "Bob's Burgers"],
			["Ms. Schnur", "Bob's Burgers"],
			["Ms. Selbo", "Bob's Burgers"],
			["Mr. Grant", "Bob's Burgers"],
			["Ms. Merkin", "Bob's Burgers"],
			["Al and Gloria", "Bob's Burgers"],
			["Hugo", "Bob's Burgers"],
			["Mike the Mailman", "Bob's Burgers"],
			["Gretchen", "Bob's Burgers"],
			["Ron", "Bob's Burgers"],
			["Officer Bosco", "Bob's Burgers"],
			["Felix", "Bob's Burgers"],
			["Boyz 4 Now", "Bob's Burgers"],
			["Dr. Yap", "Bob's Burgers"],
			["Mickey", "Bob's Burgers"],
			["Randy", "Bob's Burgers"],
			["Yuli", "Bob's Burgers"],
			["Gus", "Bob's Burgers"],
			["Critter", "Bob's Burgers"],
			["Nat", "Bob's Burgers"],
			["Elmo", "Sesame Street"],
			["Big Bird", "Sesame Street"],
			["Cookie Monster", "Sesame Street"],
			["Abby Cadabby", "Sesame Street"],
			["Oscar the Grouch", "Sesame Street"],
			["Grover", "Sesame Street"],
			["Ernie", "Sesame Street"],
			["Bert", "Sesame Street"],
			["Rosita", "Sesame Street"],
			["Zoe", "Sesame Street"],
			["Telly Monster", "Sesame Street"],
			["Baby Bear", "Sesame Street"],
			["Count von Count", "Sesame Street"],
			["Prairie Dawn", "Sesame Street"],
			["Gonger", "Sesame Street"],
			["Snuffy", "Sesame Street"],
			["Julia", "Sesame Street"],
			["Tango", "Sesame Street"],
			["Gabrielle", "Sesame Street"],
			["Tamir", "Sesame Street"],
			["Ji-Young", "Sesame Street"],
			["Herry Monster", "Sesame Street"],
			["Slimey the Worm", "Sesame Street"],
			["Two-Headed Monster", "Sesame Street"],
			["Barkley", "Sesame Street"],
			["Goldilocks", "Sesame Street"],
			["Murray", "Sesame Street"],
			["Kermit the Frog", "Sesame Street"],
			["Frazzle", "Sesame Street"],
			["Roosevelt Franklin", "Sesame Street"],
			["Little Bird", "Sesame Street"],
			["Sherlock Hemlock", "Sesame Street"],
			["Lefty the Salesman", "Sesame Street"],
			["Cartman catchphrase", "South Park"],
			["Stan catchphrase", "South Park"],
			["Kyle catchphrase", "South Park"],
			["Kenny catchphrase", "South Park"],
			["Timmy catchphrase", "South Park"],
			["Jimmy catchphrase", "South Park"],
			["Wendy catchphrase", "South Park"],
			["Tweek catchphrase", "South Park"],
			["Butters catchphrase", "South Park"],
			["Among Us", "Video Games"],
			["Angry Birds", "Video Games"],
			["Animal Crossing", "Video Games"],
			["Banjo-Kazooie", "Video Games"],
			["Brain Age", "Video Games"],
			["Candy Crush Saga", "Video Games"],
			["Crash Bandicoot", "Video Games"],
			["Donkey Kong Country", "Video Games"],
			["Doom", "Video Games"],
			["Earthworm Jim", "Video Games"],
			["FarmVille", "Video Games"],
			["Final Fantasy VII", "Video Games"],
			["Flappy Bird", "Video Games"],
			["Fortnite", "Video Games"],
			["Fruit Ninja", "Video Games"],
			["GoldenEye 007", "Video Games"],
			["Guitar Hero", "Video Games"],
			["Halo: Combat Evolved", "Video Games"],
			["Kirby", "Video Games"],
			["Mario Kart", "Video Games"],
			["Mario Party", "Video Games"],
			["Minecraft", "Video Games"],
			["Mortal Kombat", "Video Games"],
			["Pokémon Red and Blue", "Video Games"],
			["Portal", "Video Games"],
			["Ratchet & Clank", "Video Games"],
			["Red Dead Redemption", "Video Games"],
			["RollerCoaster Tycoon", "Video Games"],
			["Spyro the Dragon", "Video Games"],
			["Star Fox 64", "Video Games"],
			["Street Fighter II", "Video Games"],
			["Super Mario 64", "Video Games"],
			["Super Mario Galaxy", "Video Games"],
			["Super Smash Bros.", "Video Games"],
			["The Elder Scrolls V: Skyrim", "Video Games"],
			["The Legend of Zelda: Breath of the Wild", "Video Games"],
			["The Sims", "Video Games"],
			["Tomb Raider", "Video Games"],
			["Tony Hawk's Pro Skater", "Video Games"],
			["Uncharted", "Video Games"],
			["The Legend of Zelda: Ocarina of Time", "Video Games"],
			["Grand Theft Auto", "Video Games"],
			["Dance Dance Revolution", "Video Games"],
			["Resident Evil", "Video Games"],
			["Wii Sports", "Video Games"],
			["Metal Gear Solid", "Video Games"],
			["Pokémon Go", "Video Games"],
			["Overwatch", "Video Games"]
		]
	],
	"p-heroes": [
		"Heroes & Villains",
		"Who is it?",
		[
			["Ant-Man", "Marvel Superheroes"],
			["Banshee", "Marvel Superheroes"],
			["Beast", "Marvel Superheroes"],
			["Beta Ray Bill", "Marvel Superheroes"],
			["Bishop", "Marvel Superheroes"],
			["Black Bolt", "Marvel Superheroes"],
			["Black Cat", "Marvel Superheroes"],
			["Black Knight", "Marvel Superheroes"],
			["Black Panther", "Marvel Superheroes"],
			["Black Widow", "Marvel Superheroes"],
			["Blade", "Marvel Superheroes"],
			["Cable", "Marvel Superheroes"],
			["Cannonball", "Marvel Superheroes"],
			["Captain America", "Marvel Superheroes"],
			["Captain Britain", "Marvel Superheroes"],
			["Captain Marvel", "Marvel Superheroes"],
			["Cloak", "Marvel Superheroes"],
			["Colossus", "Marvel Superheroes"],
			["Cyclops", "Marvel Superheroes"],
			["Dagger", "Marvel Superheroes"],
			["Daredevil", "Marvel Superheroes"],
			["Darkhawk", "Marvel Superheroes"],
			["Dazzler", "Marvel Superheroes"],
			["Deadpool", "Marvel Superheroes"],
			["Deathlok", "Marvel Superheroes"],
			["Doctor Strange", "Marvel Superheroes"],
			["Domino", "Marvel Superheroes"],
			["Drax the Destroyer", "Marvel Superheroes"],
			["Elektra", "Marvel Superheroes"],
			["Emma Frost", "Marvel Superheroes"],
			["Falcon", "Marvel Superheroes"],
			["Firestar", "Marvel Superheroes"],
			["Forge", "Marvel Superheroes"],
			["Gambit", "Marvel Superheroes"],
			["Gamora", "Marvel Superheroes"],
			["Ghost Rider", "Marvel Superheroes"],
			["Groot", "Marvel Superheroes"],
			["Havok", "Marvel Superheroes"],
			["Hawkeye", "Marvel Superheroes"],
			["Hellcat", "Marvel Superheroes"],
			["Hercules", "Marvel Superheroes"],
			["Hope Summers", "Marvel Superheroes"],
			["Hulk", "Marvel Superheroes"],
			["Human Torch", "Marvel Superheroes"],
			["Iceman", "Marvel Superheroes"],
			["Invisible Woman", "Marvel Superheroes"],
			["Iron Fist", "Marvel Superheroes"],
			["Iron Man", "Marvel Superheroes"],
			["Jean Grey", "Marvel Superheroes"],
			["Jubilee", "Marvel Superheroes"],
			["Kate Bishop", "Marvel Superheroes"],
			["Kitty Pryde", "Marvel Superheroes"],
			["Luke Cage", "Marvel Superheroes"],
			["Mantis", "Marvel Superheroes"],
			["Medusa", "Marvel Superheroes"],
			["Miles Morales", "Marvel Superheroes"],
			["Mister Fantastic", "Marvel Superheroes"],
			["Mockingbird", "Marvel Superheroes"],
			["Monica Rambeau", "Marvel Superheroes"],
			["Moon Knight", "Marvel Superheroes"],
			["Ms. Marvel", "Marvel Superheroes"],
			["Multiple Man", "Marvel Superheroes"],
			["Namor", "Marvel Superheroes"],
			["Nebula", "Marvel Superheroes"],
			["Negasonic Teenage Warhead", "Marvel Superheroes"],
			["Nick Fury", "Marvel Superheroes"],
			["Nightcrawler", "Marvel Superheroes"],
			["Northstar", "Marvel Superheroes"],
			["Nova", "Marvel Superheroes"],
			["Polaris", "Marvel Superheroes"],
			["Professor X", "Marvel Superheroes"],
			["Psylocke", "Marvel Superheroes"],
			["Punisher", "Marvel Superheroes"],
			["Quicksilver", "Marvel Superheroes"],
			["Rocket Raccoon", "Marvel Superheroes"],
			["Rogue", "Marvel Superheroes"],
			["Scarlet Spider", "Marvel Superheroes"],
			["Scarlet Witch", "Marvel Superheroes"],
			["Sentry", "Marvel Superheroes"],
			["Shang-Chi", "Marvel Superheroes"],
			["She-Hulk", "Marvel Superheroes"],
			["Shuri", "Marvel Superheroes"],
			["Sif", "Marvel Superheroes"],
			["Silk", "Marvel Superheroes"],
			["Silver Surfer", "Marvel Superheroes"],
			["Spider-Gwen", "Marvel Superheroes"],
			["Spider-Man", "Marvel Superheroes"],
			["Spider-Woman", "Marvel Superheroes"],
			["Star-Lord", "Marvel Superheroes"],
			["Storm", "Marvel Superheroes"],
			["Sunspot", "Marvel Superheroes"],
			["The Thing", "Marvel Superheroes"],
			["Thor", "Marvel Superheroes"],
			["Tigra", "Marvel Superheroes"],
			["Vision", "Marvel Superheroes"],
			["War Machine", "Marvel Superheroes"],
			["Wasp", "Marvel Superheroes"],
			["Winter Soldier", "Marvel Superheroes"],
			["Wolfsbane", "Marvel Superheroes"],
			["Wolverine", "Marvel Superheroes"],
			["Wonder Man", "Marvel Superheroes"],
			["X-23", "Marvel Superheroes"],
			["Yelena Belova", "Marvel Superheroes"],
			["Abomination", "Marvel Characters"],
			["Absorbing Man", "Marvel Characters"],
			["Annihilus", "Marvel Characters"],
			["Apocalypse", "Marvel Characters"],
			["Azazel", "Marvel Characters"],
			["Bullseye", "Marvel Characters"],
			["Carnage", "Marvel Characters"],
			["Doctor Doom", "Marvel Characters"],
			["Dormammu", "Marvel Characters"],
			["Electro", "Marvel Characters"],
			["Galactus", "Marvel Characters"],
			["Green Goblin", "Marvel Characters"],
			["Hela", "Marvel Characters"],
			["Iron Monger", "Marvel Characters"],
			["Juggernaut", "Marvel Characters"],
			["Kingpin", "Marvel Characters"],
			["Leader", "Marvel Characters"],
			["Lizard", "Marvel Characters"],
			["Loki", "Marvel Characters"],
			["Magneto", "Marvel Characters"],
			["Mephisto", "Marvel Characters"],
			["Mister Sinister", "Marvel Characters"],
			["MODOK", "Marvel Characters"],
			["Mysterio", "Marvel Characters"],
			["Mystique", "Marvel Characters"],
			["Odin", "Marvel Characters"],
			["Pyro", "Marvel Characters"],
			["Red Hulk", "Marvel Characters"],
			["Red Skull", "Marvel Characters"],
			["Rhino", "Marvel Characters"],
			["Sabretooth", "Marvel Characters"],
			["Sandman", "Marvel Characters"],
			["Shadowcat", "Marvel Characters"],
			["Shocker", "Marvel Characters"],
			["Taskmaster", "Marvel Characters"],
			["Thanos", "Marvel Characters"],
			["Thing", "Marvel Characters"],
			["Ultron", "Marvel Characters"],
			["Vulture", "Marvel Characters"],
			["Archangel", "Marvel Characters"],
			["Venom", "Marvel Characters"],
			["Kraven the Hunter", "Marvel Characters"],
			["Doctor Octopus", "Marvel Characters"],
			["Sentinel", "Marvel Characters"],
			["Weapon X", "Marvel Characters"],
			["Agent Smith", "Famous Villains"],
			["Bellatrix Lestrange", "Famous Villains"],
			["Biff Tannen", "Famous Villains"],
			["Boba Fett", "Famous Villains"],
			["Chucky", "Famous Villains"],
			["Clubber Lang", "Famous Villains"],
			["Cruella de Vil", "Famous Villains"],
			["Darth Maul", "Famous Villains"],
			["Darth Vader", "Famous Villains"],
			["Davy Jones", "Famous Villains"],
			["Dolores Umbridge", "Famous Villains"],
			["Dr. Evil", "Famous Villains"],
			["Draco Malfoy", "Famous Villains"],
			["Emperor Palpatine", "Famous Villains"],
			["Evil Queen", "Famous Villains"],
			["Freddy Krueger", "Famous Villains"],
			["Gaston", "Famous Villains"],
			["Grand Moff Tarkin", "Famous Villains"],
			["Hannibal Lecter", "Famous Villains"],
			["Hector Barbossa", "Famous Villains"],
			["Ivan Drago", "Famous Villains"],
			["Jabba the Hutt", "Famous Villains"],
			["Jafar", "Famous Villains"],
			["Jason Voorhees", "Famous Villains"],
			["Jigsaw", "Famous Villains"],
			["Joker", "Famous Villains"],
			["Kylo Ren", "Famous Villains"],
			["Lady Tremaine", "Famous Villains"],
			["Leatherface", "Famous Villains"],
			["Lucius Malfoy", "Famous Villains"],
			["Maleficent", "Famous Villains"],
			["Michael Corleone", "Famous Villains"],
			["Michael Myers", "Famous Villains"],
			["Miranda Priestly", "Famous Villains"],
			["Mother Gothel", "Famous Villains"],
			["Norman Bates", "Famous Villains"],
			["Patrick Bateman", "Famous Villains"],
			["Pennywise", "Famous Villains"],
			["Regina George", "Famous Villains"],
			["Scar", "Famous Villains"],
			["The Grinch", "Famous Villains"],
			["Tony Montana", "Famous Villains"],
			["Ursula", "Famous Villains"],
			["Wicked Witch of the West", "Famous Villains"]
		]
	],
	"p-faces": [
		"Famous Faces",
		"Who is it?",
		[
			["Abraham Lincoln", "Famous Historical Figures"],
			["Alan Turing", "Famous Historical Figures"],
			["Albert Einstein", "Famous Historical Figures"],
			["Alexander the Great", "Famous Historical Figures"],
			["Amelia Earhart", "Famous Historical Figures"],
			["Aristotle", "Famous Historical Figures"],
			["Audrey Hepburn", "Famous Historical Figures"],
			["Babe Ruth", "Famous Historical Figures"],
			["Barack Obama", "Famous Historical Figures"],
			["Benjamin Franklin", "Famous Historical Figures"],
			["Bob Marley", "Famous Historical Figures"],
			["Booker T. Washington", "Famous Historical Figures"],
			["Buzz Aldrin", "Famous Historical Figures"],
			["Carl Sagan", "Famous Historical Figures"],
			["Catherine the Great", "Famous Historical Figures"],
			["Charles Darwin", "Famous Historical Figures"],
			["Charles Dickens", "Famous Historical Figures"],
			["Charlie Chaplin", "Famous Historical Figures"],
			["Che Guevara", "Famous Historical Figures"],
			["Cleopatra", "Famous Historical Figures"],
			["Confucius", "Famous Historical Figures"],
			["Dalai Lama", "Famous Historical Figures"],
			["Desmond Tutu", "Famous Historical Figures"],
			["Eleanor Roosevelt", "Famous Historical Figures"],
			["Elizabeth I", "Famous Historical Figures"],
			["Elvis Presley", "Famous Historical Figures"],
			["Emmeline Pankhurst", "Famous Historical Figures"],
			["Fidel Castro", "Famous Historical Figures"],
			["Florence Nightingale", "Famous Historical Figures"],
			["Franklin D. Roosevelt", "Famous Historical Figures"],
			["Frederick Douglass", "Famous Historical Figures"],
			["Frida Kahlo", "Famous Historical Figures"],
			["Galileo Galilei", "Famous Historical Figures"],
			["Genghis Khan", "Famous Historical Figures"],
			["George Washington", "Famous Historical Figures"],
			["Geronimo", "Famous Historical Figures"],
			["Hannibal", "Famous Historical Figures"],
			["Harriet Tubman", "Famous Historical Figures"],
			["Hatshepsut", "Famous Historical Figures"],
			["Helen Keller", "Famous Historical Figures"],
			["Henry VIII", "Famous Historical Figures"],
			["Homer", "Famous Historical Figures"],
			["Ida B. Wells", "Famous Historical Figures"],
			["Isaac Newton", "Famous Historical Figures"],
			["Jackie Robinson", "Famous Historical Figures"],
			["Jane Austen", "Famous Historical Figures"],
			["Jane Goodall", "Famous Historical Figures"],
			["Jesse Owens", "Famous Historical Figures"],
			["Joan of Arc", "Famous Historical Figures"],
			["Johann Sebastian Bach", "Famous Historical Figures"],
			["John Adams", "Famous Historical Figures"],
			["John F. Kennedy", "Famous Historical Figures"],
			["Julius Caesar", "Famous Historical Figures"],
			["Katherine Johnson", "Famous Historical Figures"],
			["Leonardo da Vinci", "Famous Historical Figures"],
			["Louis Armstrong", "Famous Historical Figures"],
			["Louis XIV", "Famous Historical Figures"],
			["Ludwig van Beethoven", "Famous Historical Figures"],
			["Mahatma Gandhi", "Famous Historical Figures"],
			["Malcolm X", "Famous Historical Figures"],
			["Marcus Garvey", "Famous Historical Figures"],
			["Marie Curie", "Famous Historical Figures"],
			["Marilyn Monroe", "Famous Historical Figures"],
			["Mark Twain", "Famous Historical Figures"],
			["Martin Luther King Jr.", "Famous Historical Figures"],
			["Mary, Queen of Scots", "Famous Historical Figures"],
			["Maya Angelou", "Famous Historical Figures"],
			["Michelangelo", "Famous Historical Figures"],
			["Mother Teresa", "Famous Historical Figures"],
			["Muhammad Ali", "Famous Historical Figures"],
			["Napoleon", "Famous Historical Figures"],
			["Neil Armstrong", "Famous Historical Figures"],
			["Nelson Mandela", "Famous Historical Figures"],
			["Nikola Tesla", "Famous Historical Figures"],
			["Pablo Picasso", "Famous Historical Figures"],
			["Peter the Great", "Famous Historical Figures"],
			["Plato", "Famous Historical Figures"],
			["Pope John Paul II", "Famous Historical Figures"],
			["Queen Elizabeth II", "Famous Historical Figures"],
			["Queen Victoria", "Famous Historical Figures"],
			["Rachel Carson", "Famous Historical Figures"],
			["Rembrandt", "Famous Historical Figures"],
			["Richard Nixon", "Famous Historical Figures"],
			["Ronald Reagan", "Famous Historical Figures"],
			["Rosa Parks", "Famous Historical Figures"],
			["Sacagawea", "Famous Historical Figures"],
			["Salvador Dalí", "Famous Historical Figures"],
			["Simón Bolívar", "Famous Historical Figures"],
			["Sitting Bull", "Famous Historical Figures"],
			["Socrates", "Famous Historical Figures"],
			["Sojourner Truth", "Famous Historical Figures"],
			["Stephen Hawking", "Famous Historical Figures"],
			["Susan B. Anthony", "Famous Historical Figures"],
			["Theodore Roosevelt", "Famous Historical Figures"],
			["Thomas Edison", "Famous Historical Figures"],
			["Thomas Jefferson", "Famous Historical Figures"],
			["Toussaint Louverture", "Famous Historical Figures"],
			["Tutankhamun", "Famous Historical Figures"],
			["Ulysses S. Grant", "Famous Historical Figures"],
			["Vincent van Gogh", "Famous Historical Figures"],
			["W. E. B. Du Bois", "Famous Historical Figures"],
			["William Shakespeare", "Famous Historical Figures"],
			["Winston Churchill", "Famous Historical Figures"],
			["Wolfgang Amadeus Mozart", "Famous Historical Figures"],
			["Yuri Gagarin", "Famous Historical Figures"],
			["Adolf Hitler", "Famous Leaders & Dictators"],
			["Andrés Manuel López Obrador", "Famous Leaders & Dictators"],
			["Andrew Jackson", "Famous Leaders & Dictators"],
			["Angela Merkel", "Famous Leaders & Dictators"],
			["Augusto Pinochet", "Famous Leaders & Dictators"],
			["Benazir Bhutto", "Famous Leaders & Dictators"],
			["Benito Mussolini", "Famous Leaders & Dictators"],
			["Bill Clinton", "Famous Leaders & Dictators"],
			["Boris Johnson", "Famous Leaders & Dictators"],
			["Boris Yeltsin", "Famous Leaders & Dictators"],
			["Brian Mulroney", "Famous Leaders & Dictators"],
			["Charles de Gaulle", "Famous Leaders & Dictators"],
			["Charles III", "Famous Leaders & Dictators"],
			["Claudia Sheinbaum", "Famous Leaders & Dictators"],
			["David Cameron", "Famous Leaders & Dictators"],
			["Deng Xiaoping", "Famous Leaders & Dictators"],
			["Dilma Rousseff", "Famous Leaders & Dictators"],
			["Dmitry Medvedev", "Famous Leaders & Dictators"],
			["Donald Trump", "Famous Leaders & Dictators"],
			["Dwight D. Eisenhower", "Famous Leaders & Dictators"],
			["Elizabeth II", "Famous Leaders & Dictators"],
			["Emmanuel Macron", "Famous Leaders & Dictators"],
			["Enrique Peña Nieto", "Famous Leaders & Dictators"],
			["Eva Perón", "Famous Leaders & Dictators"],
			["François Hollande", "Famous Leaders & Dictators"],
			["François Mitterrand", "Famous Leaders & Dictators"],
			["Fulgencio Batista", "Famous Leaders & Dictators"],
			["George H. W. Bush", "Famous Leaders & Dictators"],
			["George W. Bush", "Famous Leaders & Dictators"],
			["Gerald Ford", "Famous Leaders & Dictators"],
			["Harry S. Truman", "Famous Leaders & Dictators"],
			["Helmut Kohl", "Famous Leaders & Dictators"],
			["Hu Jintao", "Famous Leaders & Dictators"],
			["Hugo Chávez", "Famous Leaders & Dictators"],
			["Imran Khan", "Famous Leaders & Dictators"],
			["Indira Gandhi", "Famous Leaders & Dictators"],
			["Jacques Chirac", "Famous Leaders & Dictators"],
			["Jair Bolsonaro", "Famous Leaders & Dictators"],
			["James Madison", "Famous Leaders & Dictators"],
			["James Monroe", "Famous Leaders & Dictators"],
			["Javier Milei", "Famous Leaders & Dictators"],
			["Jawaharlal Nehru", "Famous Leaders & Dictators"],
			["Jiang Zemin", "Famous Leaders & Dictators"],
			["Jimmy Carter", "Famous Leaders & Dictators"],
			["Joe Biden", "Famous Leaders & Dictators"],
			["John Quincy Adams", "Famous Leaders & Dictators"],
			["Joseph Stalin", "Famous Leaders & Dictators"],
			["Juan Perón", "Famous Leaders & Dictators"],
			["Justin Trudeau", "Famous Leaders & Dictators"],
			["Keir Starmer", "Famous Leaders & Dictators"],
			["Kim Jong Il", "Famous Leaders & Dictators"],
			["Leon Trotsky", "Famous Leaders & Dictators"],
			["Leonid Brezhnev", "Famous Leaders & Dictators"],
			["Luiz Inácio Lula da Silva", "Famous Leaders & Dictators"],
			["Lyndon B. Johnson", "Famous Leaders & Dictators"],
			["Mao Zedong", "Famous Leaders & Dictators"],
			["Margaret Thatcher", "Famous Leaders & Dictators"],
			["Mikhail Gorbachev", "Famous Leaders & Dictators"],
			["Muhammad Ali Jinnah", "Famous Leaders & Dictators"],
			["Napoleon III", "Famous Leaders & Dictators"],
			["Narendra Modi", "Famous Leaders & Dictators"],
			["Nicolás Maduro", "Famous Leaders & Dictators"],
			["Nicolas Sarkozy", "Famous Leaders & Dictators"],
			["Nikita Khrushchev", "Famous Leaders & Dictators"],
			["Olaf Scholz", "Famous Leaders & Dictators"],
			["Otto von Bismarck", "Famous Leaders & Dictators"],
			["Pierre Trudeau", "Famous Leaders & Dictators"],
			["Rajiv Gandhi", "Famous Leaders & Dictators"],
			["Raúl Castro", "Famous Leaders & Dictators"],
			["Rishi Sunak", "Famous Leaders & Dictators"],
			["Salvador Allende", "Famous Leaders & Dictators"],
			["Stephen Harper", "Famous Leaders & Dictators"],
			["Theresa May", "Famous Leaders & Dictators"],
			["Tony Blair", "Famous Leaders & Dictators"],
			["Vladimir Lenin", "Famous Leaders & Dictators"],
			["Vladimir Putin", "Famous Leaders & Dictators"],
			["Volodymyr Zelenskyy", "Famous Leaders & Dictators"],
			["Woodrow Wilson", "Famous Leaders & Dictators"],
			["Xi Jinping", "Famous Leaders & Dictators"],
			["Zulfikar Ali Bhutto", "Famous Leaders & Dictators"],
			["Kylie Jenner", "Gen Z Celebrities"],
			["Jungkook", "Gen Z Celebrities"],
			["Camila Cabello", "Gen Z Celebrities"],
			["Bella Thorne", "Gen Z Celebrities"],
			["Simone Biles", "Gen Z Celebrities"],
			["Shawn Mendes", "Gen Z Celebrities"],
			["Jaden Smith", "Gen Z Celebrities"],
			["Kylian Mbappé", "Gen Z Celebrities"],
			["Jack Harlow", "Gen Z Celebrities"],
			["James Charles", "Gen Z Celebrities"],
			["Lil Nas X", "Gen Z Celebrities"],
			["Dream", "Gen Z Celebrities"],
			["Madison Beer", "Gen Z Celebrities"],
			["Ice Spice", "Gen Z Celebrities"],
			["Lil Pump", "Gen Z Celebrities"],
			["Halle Bailey", "Gen Z Celebrities"],
			["Willow Smith", "Gen Z Celebrities"],
			["Billie Eilish", "Gen Z Celebrities"],
			["Jenna Ortega", "Gen Z Celebrities"],
			["Finn Wolfhard", "Gen Z Celebrities"],
			["Skai Jackson", "Gen Z Celebrities"],
			["Gaten Matarazzo", "Gen Z Celebrities"],
			["JoJo Siwa", "Gen Z Celebrities"],
			["Olivia Rodrigo", "Gen Z Celebrities"],
			["Millie Bobby Brown", "Gen Z Celebrities"],
			["Noah Schnapp", "Gen Z Celebrities"],
			["TommyInnit", "Gen Z Celebrities"],
			["IShowSpeed", "Gen Z Celebrities"],
			["MrBeast", "Creators"],
			["Steven Bartlett", "Creators"],
			["Dhar Mann", "Creators"],
			["Dixie D'Amelio", "Creators"],
			["Jake Paul", "Creators"],
			["Brent Rivera", "Creators"],
			["Rhett & Link", "Creators"],
			["Dani Austin", "Creators"],
			["Alex Cooper", "Creators"],
			["Logan Paul", "Creators"],
			["Charli D'Amelio", "Creators"],
			["Nick DiGiovanni", "Creators"],
			["Matt Rife", "Creators"],
			["Marques Brownlee", "Creators"],
			["Mark Rober", "Creators"],
			["Emma Chamberlain", "Creators"],
			["Druski", "Creators"],
			["Stokes Twins", "Creators"],
			["Khaby Lame", "Creators"],
			["Ms. Rachel", "Creators"]
		]
	],
	"p-style": [
		"Hair & Style",
		"Name it",
		[
			["Cornrow Bun", "Hairstyles"],
			["Jumbo Feed-In Braids", "Hairstyles"],
			["Curly Puff", "Hairstyles"],
			["Faux Locs Bun", "Hairstyles"],
			["Box Braid Ponytail", "Hairstyles"],
			["Boho Goddess Braids", "Hairstyles"],
			["Stitch Braids", "Hairstyles"],
			["Twist Out Puff", "Hairstyles"],
			["Braided Top Knot", "Hairstyles"],
			["Passion Twists", "Hairstyles"],
			["Bantu Knots", "Hairstyles"],
			["Half-Up Half-Down", "Hairstyles"],
			["Double Buns", "Hairstyles"],
			["Sleek Ponytail", "Hairstyles"],
			["Braided Crown", "Hairstyles"],
			["Knotless Braids Bob", "Hairstyles"],
			["Pineapple Puff", "Hairstyles"],
			["Two-Strand Twists", "Hairstyles"],
			["Flat Twist Updo", "Hairstyles"],
			["Headband Tuck", "Hairstyles"],
			["Braid-Out", "Hairstyles"],
			["Twist-Out", "Hairstyles"],
			["Bantu Knot-Out", "Hairstyles"],
			["Flat Twist Crown", "Hairstyles"],
			["Low Puff", "Hairstyles"],
			["Space Buns", "Hairstyles"],
			["Rope Twist Half Up", "Hairstyles"],
			["Frohawk", "Hairstyles"],
			["Cornrow Updo", "Hairstyles"],
			["Two-Strand Twist Updo", "Hairstyles"],
			["Wash and Go", "Hairstyles"],
			["Perm Rod Set", "Hairstyles"],
			["Flexi Rod Set", "Hairstyles"],
			["Braided Headband", "Hairstyles"],
			["Chunky Twist Bob", "Hairstyles"],
			["Senegalese Twists", "Hairstyles"],
			["Marley Twists", "Hairstyles"],
			["Havana Twists", "Hairstyles"],
			["Spring Twists", "Hairstyles"],
			["Flat Twists", "Hairstyles"],
			["Mini Twists", "Hairstyles"],
			["Finger Coils", "Hairstyles"],
			["Comb Coils", "Hairstyles"],
			["Crimped Hair", "Hairstyles"],
			["Pin Curls", "Hairstyles"],
			["Afro Puffs", "Hairstyles"],
			["High Puff", "Hairstyles"],
			["Micro Locs", "Hairstyles"],
			["Silk Press", "Hairstyles"],
			["Chignon", "Hairstyles"],
			["French Twist", "Hairstyles"],
			["Gibson Tuck", "Hairstyles"],
			["Beehive", "Hairstyles"],
			["Victory Rolls", "Hairstyles"],
			["Teeny Weeny Afro", "Hairstyles"],
			["Bob Cut", "Hairstyles"],
			["Pixie Cut", "Hairstyles"],
			["Layered Hair", "Hairstyles"],
			["Ponytail", "Hairstyles"],
			["High Ponytail", "Hairstyles"],
			["Low Ponytail", "Hairstyles"],
			["Bun", "Hairstyles"],
			["Top Knot", "Hairstyles"],
			["French Braid", "Hairstyles"],
			["Dutch Braid", "Hairstyles"],
			["Fishtail Braid", "Hairstyles"],
			["Cornrows", "Hairstyles"],
			["Box Braids", "Hairstyles"],
			["Twists", "Hairstyles"],
			["Dreadlocks", "Hairstyles"],
			["Afro", "Hairstyles"],
			["Locs", "Hairstyles"],
			["Wavy Hair", "Hairstyles"],
			["Curly Hair", "Hairstyles"],
			["Straight Hair", "Hairstyles"],
			["Sleek Straight", "Hairstyles"],
			["Messy Space Buns", "Hairstyles"],
			["Blunt Bob", "Hairstyles"],
			["Elegant Updo", "Hairstyles"],
			["Curly Mohawk", "Hairstyles"],
			["Waterfall Braid", "Hairstyles"],
			["High Sleek Ponytail", "Hairstyles"],
			["Ribbon Ponytail", "Hairstyles"],
			["Voluminous Curls", "Hairstyles"],
			["Pixie with Bow", "Hairstyles"],
			["Relaxed Top Knot", "Hairstyles"],
			["Shag Cut", "Hairstyles"],
			["Bangs", "Hairstyles"],
			["Long Hair", "Hairstyles"],
			["Short Hair", "Hairstyles"],
			["High Bun", "Hairstyles"],
			["Low Bun", "Hairstyles"],
			["Braids", "Hairstyles"],
			["Messy Bun", "Hairstyles"],
			["Undercut", "Hairstyles"],
			["Fade", "Mens Hairstyles"],
			["Short Afro", "Mens Hairstyles"],
			["High Top Fade", "Mens Hairstyles"],
			["Short Sponge", "Mens Hairstyles"],
			["Burst Fade", "Mens Hairstyles"],
			["Drop Fade", "Mens Hairstyles"],
			["Temp Fade", "Mens Hairstyles"],
			["Braided Top", "Mens Hairstyles"],
			["Blowout", "Mens Hairstyles"],
			["Flat Top", "Mens Hairstyles"],
			["Afro Taper", "Mens Hairstyles"],
			["Twists and Fade", "Mens Hairstyles"],
			["Long Dreads", "Mens Hairstyles"],
			["Twist Braids", "Mens Hairstyles"],
			["South of France", "Mens Hairstyles"],
			["Long Twists", "Mens Hairstyles"],
			["Twist Fade", "Mens Hairstyles"],
			["Curly Top", "Mens Hairstyles"],
			["360 Waves", "Mens Hairstyles"],
			["Textured Crop", "Mens Hairstyles"],
			["High Top", "Mens Hairstyles"],
			["Sponge Curls", "Mens Hairstyles"],
			["Line Up", "Mens Hairstyles"],
			["Buzz Cut", "Mens Hairstyles"],
			["Beard Connect", "Mens Hairstyles"],
			["Dreads", "Mens Hairstyles"],
			["Mini Afro", "Mens Hairstyles"],
			["Low Afro", "Mens Hairstyles"],
			["Curly Fringe", "Mens Hairstyles"],
			["Tapered Coils", "Mens Hairstyles"],
			["Perm Curls", "Mens Hairstyles"],
			["Design Line", "Mens Hairstyles"],
			["Dyed Tips", "Mens Hairstyles"],
			["Natural Curls", "Mens Hairstyles"],
			["Paddle Brush", "Hair Tools"],
			["Wide-Tooth Comb", "Hair Tools"],
			["Fine-Tooth Comb", "Hair Tools"],
			["Round Brush", "Hair Tools"],
			["Hair Dryer", "Hair Tools"],
			["Flat Iron", "Hair Tools"],
			["Curling Iron", "Hair Tools"],
			["Hot Air Brush", "Hair Tools"],
			["Hair Scissors", "Hair Tools"],
			["Thinning Shears", "Hair Tools"],
			["Hair Clips", "Hair Tools"],
			["Hair Ties", "Hair Tools"],
			["Bobby Pins", "Hair Tools"],
			["Claw Clip", "Hair Tools"],
			["Heat Protectant", "Hair Tools"],
			["Hair Serum", "Hair Tools"],
			["Rat-Tail Comb", "Hair Tools"],
			["Detangling Comb", "Hair Tools"],
			["Teasing Comb", "Hair Tools"],
			["Pocket Comb", "Hair Tools"],
			["Shower Comb", "Hair Tools"],
			["Carbon Comb", "Hair Tools"],
			["Detangling Brush", "Hair Tools"],
			["Vented Brush", "Hair Tools"],
			["Afro Pick", "Hair Tools"],
			["Edge Brush", "Hair Tools"],
			["Scalp Massager", "Hair Tools"],
			["Duckbill Clips", "Hair Tools"],
			["Sectioning Clips", "Hair Tools"],
			["No-Crease Clips", "Hair Tools"],
			["Silk Scrunchies", "Hair Tools"],
			["Spray Bottle", "Hair Tools"],
			["Applicator Bottle", "Hair Tools"],
			["Microfiber Hair Towel", "Hair Tools"],
			["Satin Bonnet", "Hair Tools"],
			["Satin Shower Cap", "Hair Tools"],
			["Hair Rollers", "Hair Tools"],
			["Velcro Rollers", "Hair Tools"],
			["Heat-Resistant Gloves", "Hair Tools"],
			["Hair Cutting Comb", "Hair Tools"],
			["Hair Styling Comb", "Hair Tools"],
			["Curling Wand", "Hair Tools"],
			["Hair Waver", "Hair Tools"],
			["Heatless Curlers", "Hair Tools"],
			["Mielle Rosemary Mint Shampoo", "Hair Products"],
			["Aphogee Shampoo for Damaged Hair", "Hair Products"],
			["Aunt Jackie's Purify Me Co-Wash", "Hair Products"],
			["Camille Rose Moroccan Pear Custard", "Hair Products"],
			["As I Am Detangling Conditioner", "Hair Products"],
			["Creme of Nature Knot Away Leave-In", "Hair Products"],
			["As I Am JBCO Leave-In", "Hair Products"],
			["Camille Rose Almond Jai Twisting Butter", "Hair Products"],
			["Aunt Jackie's Don't Shrink Gel", "Hair Products"],
			["AllDay Locks Braid Gel", "Hair Products"],
			["Camille Rose", "Black Hair Products"],
			["Eden BodyWorks", "Black Hair Products"],
			["Jane Carter Solution", "Black Hair Products"],
			["Curls", "Black Hair Products"],
			["Kinky-Curly", "Black Hair Products"],
			["Mielle Organics", "Black Hair Products"],
			["The Mane Choice", "Black Hair Products"],
			["Oyin Handmade", "Black Hair Products"],
			["Design Essentials", "Black Hair Products"],
			["Tropic Isle Living", "Black Hair Products"],
			["Clarify", "Hair Routine"],
			["Condition", "Hair Routine"],
			["Deep Condition", "Hair Routine"],
			["Leave-In", "Hair Routine"],
			["Moisturize", "Hair Routine"],
			["Seal", "Hair Routine"],
			["Style", "Hair Routine"],
			["Protect", "Hair Routine"],
			["Makeup brush", "Makeup Tools"],
			["Powder brush", "Makeup Tools"],
			["Blush brush", "Makeup Tools"],
			["Fan brush", "Makeup Tools"],
			["Eyeshadow brush", "Makeup Tools"],
			["Eyeliner brush", "Makeup Tools"],
			["Lip brush", "Makeup Tools"],
			["Spoolie brush", "Makeup Tools"],
			["Blending sponge", "Makeup Tools"],
			["Powder puff", "Makeup Tools"],
			["Eyelash curler", "Makeup Tools"],
			["Tweezers", "Makeup Tools"],
			["Eyebrow scissors", "Makeup Tools"],
			["Hand mirror", "Makeup Tools"],
			["Compact mirror", "Makeup Tools"],
			["Brush holder", "Makeup Tools"],
			["Makeup bag", "Makeup Tools"],
			["Cosmetic case", "Makeup Tools"],
			["Mixing palette", "Makeup Tools"],
			["Spatula", "Makeup Tools"],
			["Brush cleaner mat", "Makeup Tools"],
			["Cotton pads", "Makeup Tools"],
			["Cotton swabs", "Makeup Tools"],
			["Pencil sharpener", "Makeup Tools"],
			["Organizer tray", "Makeup Tools"],
			["Adidas", "Fashion"],
			["Air Force 1", "Fashion"],
			["Backwards clothes", "Fashion"],
			["Bandana", "Fashion"],
			["Body glitter", "Fashion"],
			["Bucket hat", "Fashion"],
			["Butterfly clips", "Fashion"],
			["Canadian tuxedo", "Fashion"],
			["Cargo shorts", "Fashion"],
			["Crocs", "Fashion"],
			["Crop top", "Fashion"],
			["Curtains", "Fashion"],
			["DC Shoes", "Fashion"],
			["Fanny pack", "Fashion"],
			["Flannel shirt", "Fashion"],
			["Frosted tips", "Fashion"],
			["Gauchos", "Fashion"],
			["Hammer pants", "Fashion"],
			["Heelys", "Fashion"],
			["Hypercolor", "Fashion"],
			["Jelly shoes", "Fashion"],
			["JNCO jeans", "Fashion"],
			["Low-rise jeans", "Fashion"],
			["Mood ring", "Fashion"],
			["Nike Shox", "Fashion"],
			["Overalls", "Fashion"],
			["Pashmina", "Fashion"],
			["Reebok Pump", "Fashion"],
			["Scrunchie", "Fashion"],
			["Sean John", "Fashion"],
			["Shutter shades", "Fashion"],
			["Silly Bandz", "Fashion"],
			["Slap bracelet", "Fashion"],
			["Slip dress", "Fashion"],
			["Tear-away pants", "Fashion"],
			["The Rachel", "Fashion"],
			["Timberland boots", "Fashion"],
			["UGG boots", "Fashion"],
			["WWJD bracelet", "Fashion"],
			["Dr. Martens", "Fashion"],
			["Platform sneakers", "Fashion"],
			["Starter jacket", "Fashion"]
		]
	],
	"p-stuff": [
		"Everyday Things",
		"Name it",
		[
			["Air Hogs", "Toys"],
			["Barney", "Toys"],
			["Beanie Babies", "Toys"],
			["Beyblade", "Toys"],
			["Bop It", "Toys"],
			["Buzz Lightyear", "Toys"],
			["Furby", "Toys"],
			["Giga Pets", "Toys"],
			["Groovy Girls", "Toys"],
			["Hacky sack", "Toys"],
			["Hoppity Hop", "Toys"],
			["K'NEX", "Toys"],
			["Koosh ball", "Toys"],
			["LEGO Star Wars", "Toys"],
			["Mall Madness", "Toys"],
			["Micro Machines", "Toys"],
			["Mr. Bucket", "Toys"],
			["Nerf", "Toys"],
			["Play-Doh Fun Factory", "Toys"],
			["Pogs", "Toys"],
			["Pokémon Pikachu", "Toys"],
			["Poo-Chi", "Toys"],
			["Razor scooter", "Toys"],
			["Rollerblades", "Toys"],
			["Rubik's Cube", "Toys"],
			["Skip-It", "Toys"],
			["Spice Girls dolls", "Toys"],
			["Street Sharks", "Toys"],
			["Super Scope", "Toys"],
			["Super Soaker", "Toys"],
			["Tamagotchi", "Toys"],
			["Tech Deck", "Toys"],
			["Teletubbies", "Toys"],
			["Tickle Me Elmo", "Toys"],
			["Treasure Trolls", "Toys"],
			["Woody doll", "Toys"],
			["Yomega", "Toys"],
			["Crazy Bones", "Toys"],
			["Digimon", "Toys"],
			["Battleship", "Childhood Games"],
			["Bobbing for apples", "Childhood Games"],
			["Bouncy castle", "Childhood Games"],
			["Capture the flag", "Childhood Games"],
			["Cat's cradle", "Childhood Games"],
			["Charades", "Childhood Games"],
			["Connect Four", "Childhood Games"],
			["Cornhole", "Childhood Games"],
			["Dodgeball", "Childhood Games"],
			["Don't Break the Ice", "Childhood Games"],
			["Double Dutch", "Childhood Games"],
			["Duck Duck Goose", "Childhood Games"],
			["Egg-and-spoon race", "Childhood Games"],
			["Etch A Sketch", "Childhood Games"],
			["Flag football", "Childhood Games"],
			["Four square", "Childhood Games"],
			["Freeze tag", "Childhood Games"],
			["Frisbee", "Childhood Games"],
			["Guess Who?", "Childhood Games"],
			["Hangman", "Childhood Games"],
			["Heads Up, Seven Up", "Childhood Games"],
			["Hide and seek", "Childhood Games"],
			["Hopscotch", "Childhood Games"],
			["Horseshoes", "Childhood Games"],
			["Hula hoop", "Childhood Games"],
			["Hungry Hungry Hippos", "Childhood Games"],
			["Jacks", "Childhood Games"],
			["Jenga", "Childhood Games"],
			["Jump rope", "Childhood Games"],
			["KerPlunk", "Childhood Games"],
			["Kickball", "Childhood Games"],
			["Kite flying", "Childhood Games"],
			["Laser tag", "Childhood Games"],
			["Lite-Brite", "Childhood Games"],
			["Marbles", "Childhood Games"],
			["Marco Polo", "Childhood Games"],
			["Musical chairs", "Childhood Games"],
			["Pick-up sticks", "Childhood Games"],
			["Pictionary", "Childhood Games"],
			["Pin the tail on the donkey", "Childhood Games"],
			["Piñata", "Childhood Games"],
			["Play-Doh", "Childhood Games"],
			["Red light, green light", "Childhood Games"],
			["Red rover", "Childhood Games"],
			["Rock paper scissors", "Childhood Games"],
			["Sack race", "Childhood Games"],
			["Simon Says", "Childhood Games"],
			["Slinky", "Childhood Games"],
			["Spinning top", "Childhood Games"],
			["Stickball", "Childhood Games"],
			["Tag", "Childhood Games"],
			["Telephone", "Childhood Games"],
			["Tetherball", "Childhood Games"],
			["Three-legged race", "Childhood Games"],
			["Thumb wrestling", "Childhood Games"],
			["Tic-tac-toe", "Childhood Games"],
			["Tug of war", "Childhood Games"],
			["Twister", "Childhood Games"],
			["Water balloon toss", "Childhood Games"],
			["Wheelbarrow race", "Childhood Games"],
			["Wiffle ball", "Childhood Games"],
			["Yo-yo", "Childhood Games"],
			["AIBO", "Gadgets"],
			["AirPods", "Gadgets"],
			["Amazon Echo", "Gadgets"],
			["Apple Newton", "Gadgets"],
			["Apple Watch", "Gadgets"],
			["Beats", "Gadgets"],
			["BlackBerry", "Gadgets"],
			["Bluetooth headset", "Gadgets"],
			["Chromecast", "Gadgets"],
			["Discman", "Gadgets"],
			["Dreamcast", "Gadgets"],
			["Fitbit", "Gadgets"],
			["Flip Video", "Gadgets"],
			["Game Boy Advance", "Gadgets"],
			["Game Boy Color", "Gadgets"],
			["Google Glass", "Gadgets"],
			["GoPro", "Gadgets"],
			["GPS navigator", "Gadgets"],
			["iMac G3", "Gadgets"],
			["iPad", "Gadgets"],
			["iPhone (original)", "Gadgets"],
			["iPod (Classic)", "Gadgets"],
			["iPod Mini", "Gadgets"],
			["iPod Nano", "Gadgets"],
			["iPod Shuffle", "Gadgets"],
			["Kindle", "Gadgets"],
			["Kinect", "Gadgets"],
			["MacBook Air", "Gadgets"],
			["MiniDisc", "Gadgets"],
			["Motorola Razr", "Gadgets"],
			["Nest Thermostat", "Gadgets"],
			["Netbook", "Gadgets"],
			["Nintendo 64", "Gadgets"],
			["Nintendo DS", "Gadgets"],
			["Nintendo Switch", "Gadgets"],
			["Nokia 3310", "Gadgets"],
			["Nokia 8110", "Gadgets"],
			["Oculus Rift", "Gadgets"],
			["Pager", "Gadgets"],
			["PalmPilot", "Gadgets"],
			["PlayStation 2", "Gadgets"],
			["PlayStation Portable", "Gadgets"],
			["Rio PMP300", "Gadgets"],
			["Roomba", "Gadgets"],
			["Sega Genesis", "Gadgets"],
			["Segway", "Gadgets"],
			["Self-balancing scooter", "Gadgets"],
			["Spectacles", "Gadgets"],
			["T-Mobile Sidekick", "Gadgets"],
			["Talkboy", "Gadgets"],
			["USB flash drive", "Gadgets"],
			["Virtual Boy", "Gadgets"],
			["Wii Balance Board", "Gadgets"],
			["Wii", "Gadgets"],
			["Xbox (original)", "Gadgets"],
			["Zip drive", "Gadgets"],
			["Zune", "Gadgets"],
			["TiVo", "Gadgets"],
			["PlayStation", "Gadgets"],
			["Dial-up modem", "Gadgets"],
			["Galaxy Note 7", "Gadgets"],
			["Abacus", "Baby Products"],
			["Baby bonnet", "Baby Products"],
			["Baby bottle handles", "Baby Products"],
			["Baby bottle", "Baby Products"],
			["Baby feeding spoons", "Baby Products"],
			["Baby food containers", "Baby Products"],
			["Baby food freezer tray", "Baby Products"],
			["Baby gate", "Baby Products"],
			["Baby monitor", "Baby Products"],
			["Baby wrap carrier", "Baby Products"],
			["Balance bike", "Baby Products"],
			["Ball pit", "Baby Products"],
			["Bassinet", "Baby Products"],
			["Bath mitt", "Baby Products"],
			["Bath puzzle", "Baby Products"],
			["Bath rinse cup", "Baby Products"],
			["Bathtub spout cover", "Baby Products"],
			["Booster seat", "Baby Products"],
			["Booties", "Baby Products"],
			["Bottle brush", "Baby Products"],
			["Bottle drying rack", "Baby Products"],
			["Burp cloth", "Baby Products"],
			["Catch-pocket bib", "Baby Products"],
			["Cloth diaper", "Baby Products"],
			["Cradle cap brush", "Baby Products"],
			["Crib sheet", "Baby Products"],
			["Diaper bag", "Baby Products"],
			["Diaper caddy", "Baby Products"],
			["Diaper cream applicator", "Baby Products"],
			["Diaper", "Baby Products"],
			["Finger puppets", "Baby Products"],
			["Finger toothbrush", "Baby Products"],
			["Fresh food feeder", "Baby Products"],
			["High chair", "Baby Products"],
			["Hooded towel", "Baby Products"],
			["Ice pop mold", "Baby Products"],
			["Knit beanie", "Baby Products"],
			["Knotted sleep gown", "Baby Products"],
			["Lacing beads", "Baby Products"],
			["Linking rings", "Baby Products"],
			["Nursing cover", "Baby Products"],
			["Pacifier case", "Baby Products"],
			["Pacifier clip", "Baby Products"],
			["Pacifier", "Baby Products"],
			["Playpen", "Baby Products"],
			["Potty chair", "Baby Products"],
			["Reusable puree pouch", "Baby Products"],
			["Rocking chair", "Baby Products"],
			["Rocking horse", "Baby Products"],
			["Security blanket", "Baby Products"],
			["Shape sorter", "Baby Products"],
			["Sippy cup", "Baby Products"],
			["Sleep sack", "Baby Products"],
			["Sleeved bib", "Baby Products"],
			["Spill-resistant snack cup", "Baby Products"],
			["Stacking cups", "Baby Products"],
			["Stacking rings", "Baby Products"],
			["Straw training cup", "Baby Products"],
			["Stroller", "Baby Products"],
			["Suction bowl", "Baby Products"],
			["Suction plate", "Baby Products"],
			["Suction spinner toy", "Baby Products"],
			["Swaddle blanket", "Baby Products"],
			["Teddy bear", "Baby Products"],
			["Teething mitten", "Baby Products"],
			["Toy block", "Baby Products"],
			["Toy boats", "Baby Products"],
			["Toy wagon", "Baby Products"],
			["Water wheel bath toy", "Baby Products"],
			["Wet bag", "Baby Products"],
			["Wooden puzzle", "Baby Products"],
			["Zipper pajamas", "Baby Products"],
			["Apple I", "Apple"],
			["Macintosh", "Apple"],
			["PowerBook", "Apple"],
			["Siri", "Apple"],
			["Face ID", "Apple"],
			["HomePod", "Apple"],
			["AirTag", "Apple"],
			["Vision Pro", "Apple"],
			["AT&T", "Apple"],
			["iPhone 5c", "Apple"],
			["iPhone X", "Apple"],
			["iPhone XR", "Apple"],
			["iPhone 11 Pro", "Apple"],
			["Stanley tumbler", "Gen Alpha"],
			["Skibidi Toilet", "Gen Alpha"],
			["VR headset", "Gen Alpha"],
			["Minecraft Steve", "Gen Alpha"],
			["Energy drink", "Gen Alpha"],
			["Wireless headphones", "Gen Alpha"],
			["Chunky sneakers", "Gen Alpha"],
			["Plush toy", "Gen Alpha"],
			["Box character", "Gen Alpha"],
			["Doge", "Gen Alpha"],
			["Chips", "Gen Alpha"],
			["The Dab", "Gen Alpha"],
			["Smartwatch", "Gen Alpha"],
			["Meme emojis", "Gen Alpha"],
			["Toothpick", "Everyday Objects"],
			["Paper clip", "Everyday Objects"],
			["Rubber band", "Everyday Objects"],
			["Safety pin", "Everyday Objects"],
			["Push pin", "Everyday Objects"],
			["Binder clip", "Everyday Objects"],
			["Tweezers", "Everyday Objects"],
			["Nail clipper", "Everyday Objects"],
			["Bobby pin", "Everyday Objects"],
			["Shoelace", "Everyday Objects"],
			["Zipper", "Everyday Objects"],
			["Straw", "Everyday Objects"],
			["Matchstick", "Everyday Objects"],
			["Cotton ball", "Everyday Objects"],
			["Fabric scissors", "Sewing Tools"],
			["Paper scissors", "Sewing Tools"],
			["Thread snips", "Sewing Tools"],
			["Seam ripper", "Sewing Tools"],
			["Rotary cutter", "Sewing Tools"],
			["Cutting mat", "Sewing Tools"],
			["Measuring tape", "Sewing Tools"],
			["Clear ruler", "Sewing Tools"],
			["French curve", "Sewing Tools"],
			["L-square", "Sewing Tools"],
			["Tailor's chalk", "Sewing Tools"],
			["Marking pens", "Sewing Tools"],
			["Straight pins", "Sewing Tools"],
			["Safety pins", "Sewing Tools"],
			["Pin cushion", "Sewing Tools"],
			["Fabric clips", "Sewing Tools"],
			["Hem clips", "Sewing Tools"],
			["Sewing machine", "Sewing Tools"],
			["Hand needles", "Sewing Tools"],
			["Thread", "Sewing Tools"],
			["Bobbins", "Sewing Tools"],
			["Thimble", "Sewing Tools"],
			["Needle threader", "Sewing Tools"],
			["Iron", "Sewing Tools"],
			["Tailor's ham", "Sewing Tools"],
			["Pressing cloth", "Sewing Tools"],
			["Spray bottle", "Sewing Tools"],
			["Lint roller", "Sewing Tools"],
			["Buttons", "Sewing Tools"],
			["Zippers", "Sewing Tools"],
			["Velcro", "Sewing Tools"],
			["Elastic", "Sewing Tools"],
			["Beads", "Sewing Tools"],
			["Needle", "Sewing Tools"],
			["Hand sewing needle", "Sewing Tools"],
			["Embroidery needle", "Sewing Tools"],
			["Quilting needle", "Sewing Tools"],
			["Cotton thread", "Sewing Tools"],
			["Polyester thread", "Sewing Tools"],
			["Scissors", "Sewing Tools"],
			["Pins", "Sewing Tools"],
			["Seam gauge", "Sewing Tools"],
			["Fabric ruler", "Sewing Tools"],
			["Fabric chalk", "Sewing Tools"],
			["Awl", "Sewing Tools"],
			["Bias tape maker", "Sewing Tools"],
			["Yarn", "Knitting & Crochet"],
			["Knitting needle", "Knitting & Crochet"],
			["Crochet hooks", "Knitting & Crochet"],
			["Tapestry needles", "Knitting & Crochet"],
			["Double-pointed needles", "Knitting & Crochet"],
			["Blocking mat", "Knitting & Crochet"],
			["Ribbing", "Knitting & Crochet"],
			["Lace", "Knitting & Crochet"],
			["Drop stitch", "Knitting & Crochet"],
			["Skein", "Knitting & Crochet"],
			["Stitch markers", "Knitting & Crochet"],
			["Stockinette stitch", "Knitting & Crochet"],
			["Garter stitch", "Knitting & Crochet"],
			["Cable knit", "Knitting & Crochet"],
			["Crochet hook", "Knitting & Crochet"],
			["Knitting needles", "Knitting & Crochet"],
			["Ball of yarn", "Knitting & Crochet"],
			["Stitch marker", "Knitting & Crochet"],
			["Row counter", "Knitting & Crochet"],
			["Yarn needle", "Knitting & Crochet"],
			["Tape measure", "Knitting & Crochet"],
			["Blocking pins", "Knitting & Crochet"],
			["Stitch holder", "Knitting & Crochet"],
			["Yarn winder", "Knitting & Crochet"],
			["Project bag", "Knitting & Crochet"],
			["Gauge swatch", "Knitting & Crochet"],
			["Thumb", "Body Parts"],
			["Palm", "Body Parts"],
			["Knuckle", "Body Parts"],
			["Toe", "Body Parts"],
			["Ankle", "Body Parts"],
			["Chin", "Body Parts"],
			["Nostril", "Body Parts"],
			["Forehead", "Body Parts"],
			["Temple", "Body Parts"],
			["Dimple", "Body Parts"],
			["Jaw", "Body Parts"],
			["Thigh", "Body Parts"],
			["Nape", "Body Parts"],
			["Armpit", "Body Parts"],
			["Calf", "Body Parts"],
			["Head", "Body Parts"],
			["Hair", "Body Parts"],
			["Eyes", "Body Parts"],
			["Ears", "Body Parts"],
			["Nose", "Body Parts"],
			["Mouth", "Body Parts"],
			["Neck", "Body Parts"],
			["Shoulder", "Body Parts"],
			["Arm", "Body Parts"],
			["Elbow", "Body Parts"],
			["Hand", "Body Parts"],
			["Fingers", "Body Parts"],
			["Chest", "Body Parts"],
			["Legs", "Body Parts"],
			["Knee", "Body Parts"],
			["Feet", "Body Parts"],
			["Brain", "Organs"],
			["Lungs", "Organs"],
			["Liver", "Organs"],
			["Kidney", "Organs"],
			["Intestines", "Organs"],
			["Bladder", "Organs"],
			["Heart", "Organs"],
			["Stomach", "Organs"],
			["Pancreas", "Organs"],
			["Uterus", "Organs"]
		]
	],
	"p-puzzles": [
		"Picture Puzzles",
		"Solve the picture",
		[
			["Drake", "Rebus"],
			["Billie Eilish", "Rebus"],
			["Cardi B", "Rebus"],
			["Post Malone", "Rebus"],
			["Taylor Swift", "Rebus"],
			["Snoop Dogg", "Rebus"],
			["Bruno Mars", "Rebus"],
			["Chris Rock", "Rebus"],
			["Will Smith", "Rebus"],
			["Jay-Z", "Rebus"],
			["Beyoncé", "Rebus"],
			["Ice Cube", "Rebus"],
			["Justin Bieber", "Rebus"],
			["Ice-T", "Rebus"],
			["Druski", "Rebus"],
			["Lil Wayne", "Rebus"],
			["Nicki Minaj", "Rebus"],
			["21 Savage", "Rebus"],
			["Metro Boomin", "Rebus"],
			["Eminem", "Rebus"],
			["50 Cent", "Rebus"],
			["Ice Spice", "Rebus"],
			["Lil Baby", "Rebus"],
			["Future", "Rebus"],
			["Lil Yachty", "Rebus"],
			["Playboi Carti", "Rebus"],
			["Kendrick Lamar", "Rebus"],
			["Touch grass", "Rebus"],
			["Spill the tea", "Rebus"],
			["Rent free", "Rebus"],
			["Slay", "Rebus"],
			["Rizz", "Rebus"],
			["Brainrot", "Rebus"],
			["Let him cook", "Rebus"],
			["No cap", "Rebus"],
			["GOAT", "Rebus"],
			["I understand", "Word Pictures"],
			["Mind over matter", "Word Pictures"],
			["Reading between the lines", "Word Pictures"],
			["Head over heels", "Word Pictures"],
			["Once upon a time", "Word Pictures"],
			["Tricycle", "Word Pictures"],
			["Travel overseas", "Word Pictures"],
			["Crossroads", "Word Pictures"],
			["About face", "Word Pictures"],
			["Split level", "Word Pictures"],
			["Coffee break", "Word Pictures"],
			["Scrambled eggs", "Word Pictures"],
			["One in a million", "Word Pictures"],
			["Made in China", "Word Pictures"],
			["He's beside himself", "Word Pictures"],
			["Robin Hood", "Word Pictures"],
			["Get it together", "Word Pictures"],
			["History repeats itself", "Word Pictures"],
			["Paradise", "Word Pictures"],
			["Paradox", "Word Pictures"],
			["Big deal", "Word Pictures"],
			["Walk in the park", "Word Pictures"],
			["Just between you and me", "Word Pictures"],
			["You're under arrest", "Word Pictures"],
			["Six feet underground", "Word Pictures"],
			["Man overboard", "Word Pictures"],
			["Misunderstood", "Word Pictures"],
			["Feeling under the weather", "Word Pictures"],
			["Long underwear", "Word Pictures"],
			["Three degrees below zero", "Word Pictures"],
			["Hole in one", "Word Pictures"],
			["Downtown", "Word Pictures"],
			["Square meal", "Word Pictures"],
			["Mixed feelings", "Word Pictures"],
			["Little League", "Word Pictures"]
		]
	]
};
// src/games/clockclash/packs.ts
var WORD_IDS = [
	"phrase",
	"acronyms",
	"symbols",
	"times",
	"roman",
	"games",
	"names"
];
var PICTURE_IDS = Object.keys(PICTURE_PACKS);
var PACK_IDS = [...WORD_IDS, ...PICTURE_IDS];
var rows = (list, hint) => list.map(([q, a, alt = [], h]) => ({
	q,
	a,
	alt,
	hint: h || hint
}));
var PHRASE = [
	["A blessing in _____", "disguise"],
	["The ball is in your _____", "court"],
	["Hit the nail on the _____", "head"],
	["A picture is worth a thousand _____", "words"],
	["When it rains, it _____", "pours"],
	["Break the _____", "ice"],
	["Let the cat out of the _____", "bag"],
	["Don't count your chickens before they _____", "hatch"],
	["The early bird catches the _____", "worm"],
	["Actions speak louder than _____", "words"],
	["Better late than _____", "never"],
	["Don't judge a book by its _____", "cover"],
	["Every cloud has a silver _____", "lining"],
	["Once in a blue _____", "moon"],
	["An apple a day keeps the doctor _____", "away"],
	["Kill two birds with one _____", "stone"],
	["Birds of a feather flock _____", "together"],
	["The grass is always greener on the other _____", "side"],
	["It takes two to _____", "tango"],
	["No pain, no _____", "gain"],
	["Practice makes _____", "perfect"],
	["Time flies when you're having _____", "fun"],
	["A watched pot never _____", "boils"],
	["Keep your friends close and your enemies _____", "closer"],
	["Don't put all your eggs in one _____", "basket"],
	["Don't cry over spilled _____", "milk"],
	["There's no place like _____", "home"],
	["Two wrongs don't make a _____", "right"],
	["What goes around comes _____", "around"],
	["The squeaky wheel gets the _____", "grease"],
	["You can lead a horse to water, but you can't make it _____", "drink"],
	["All that glitters is not _____", "gold"],
	["Slow and steady wins the _____", "race"],
	["Bite the _____", "bullet"],
	["Beat around the _____", "bush"],
	["Spill the _____", "beans"],
	["Under the _____", "weather"],
	["Piece of _____", "cake"],
	["Cost an arm and a _____", "leg"],
	["Pull someone's _____", "leg"],
	[
		"On cloud _____",
		"nine",
		["9"]
	],
	["Out of the _____", "blue"],
	["Cold _____", "shoulder"],
	["Burn the midnight _____", "oil"],
	["Through thick and _____", "thin"],
	["Go the extra _____", "mile"],
	["Get cold _____", "feet"],
	["Put your best foot _____", "forward"],
	["Back to the drawing _____", "board"],
	["The last _____", "straw"],
	["Put a sock in _____", "it"],
	["Face the _____", "music"],
	["Speak of the _____", "devil"],
	["When pigs _____", "fly"],
	["Raining cats and _____", "dogs"],
	["Get your ducks in a _____", "row"],
	["Hold your _____", "horses"],
	["Take it with a grain of _____", "salt"],
	["Cut to the _____", "chase"],
	["In the blink of an _____", "eye"],
	["Don't bite the hand that _____ you", "feeds"],
	["Keep your eyes on the _____", "prize"],
	["Read between the _____", "lines"],
	["At the drop of a _____", "hat"],
	["On the tip of my _____", "tongue"],
	["Put your money where your mouth _____", "is"],
	["The elephant in the _____", "room"],
	["A fish out of _____", "water"],
	["Like a bull in a china _____", "shop"],
	["Go out on a _____", "limb"],
	["By the skin of your _____", "teeth"],
	["Take the bull by the _____", "horns"],
	["Pull yourself up by your _____", "bootstraps"],
	["Make a mountain out of a _____", "molehill"],
	["Don't rock the _____", "boat"],
	["Cross that bridge when we come to _____", "it"],
	["Too many cooks spoil the _____", "broth"],
	["The pen is mightier than the _____", "sword"],
	["There's a method to the _____", "madness"],
	["Rome wasn't built in a _____", "day"],
	["Where there's smoke, there's _____", "fire"],
	["A penny saved is a penny _____", "earned"],
	["Absence makes the heart grow _____", "fonder"],
	["Haste makes _____", "waste"],
	["Honesty is the best _____", "policy"],
	["Necessity is the mother of _____", "invention"],
	["Don't look a gift horse in the _____", "mouth"],
	["You can't make an omelet without breaking _____", "eggs"],
	["Beauty is in the eye of the _____", "beholder"],
	["Look before you _____", "leap"],
	["Hope for the best, prepare for the _____", "worst"],
	["If it ain't broke, don't _____ it", "fix"],
	["Let sleeping dogs _____", "lie"],
	["Blood is thicker than _____", "water"],
	["Good things come to those who _____", "wait"],
	["If the shoe fits, _____ it", "wear"],
	["You reap what you _____", "sow"],
	["Nothing ventured, nothing _____", "gained"],
	["The proof is in the _____", "pudding"],
	[
		"Fortune favors the _____",
		"bold",
		["brave"]
	],
	["Money doesn't grow on _____", "trees"],
	["Knowledge is _____", "power"],
	["Keep your chin _____", "up"],
	["Break a _____", "leg"],
	["Caught red-_____", "handed"],
	["Barking up the wrong _____", "tree"],
	["That's the way the cookie _____", "crumbles"],
	["Don't throw the baby out with the _____", "bathwater"],
	["The devil is in the _____", "details"],
	["The best of both _____", "worlds"],
	["Ignorance is _____", "bliss"],
	["Let bygones be _____", "bygones"],
	["Time heals all _____", "wounds"],
	["Out of sight, out of _____", "mind"],
	["Easy come, easy _____", "go"],
	["Live and let _____", "live"],
	["All good things must come to an _____", "end"],
	["Great minds think _____", "alike"]
];
var ACRONYMS = [
	[
		"NYPD",
		"New York City Police Department",
		["New York Police Department"]
	],
	[
		"FDNY",
		"Fire Department of the City of New York",
		["New York City Fire Department"]
	],
	["EPA", "Environmental Protection Agency"],
	["DOE", "Department of Energy"],
	["DOJ", "Department of Justice"],
	["DOD", "Department of Defense"],
	["DHS", "Department of Homeland Security"],
	["SEC", "Securities and Exchange Commission"],
	["FTC", "Federal Trade Commission"],
	["FCC", "Federal Communications Commission"],
	["DEA", "Drug Enforcement Administration"],
	["ICE", "Immigration and Customs Enforcement"],
	["CBP", "Customs and Border Protection"],
	["VA", "Veterans Affairs"],
	["SSA", "Social Security Administration"],
	["HUD", "Housing and Urban Development"],
	["OSHA", "Occupational Safety and Health Administration"],
	["OPEC", "Organization of the Petroleum Exporting Countries"],
	["IMF", "International Monetary Fund"],
	["WTO", "World Trade Organization"],
	["UN", "United Nations"],
	["EU", "European Union"],
	["AU", "African Union"],
	["CARICOM", "Caribbean Community"],
	["NAACP", "National Association for the Advancement of Colored People"],
	["ACLU", "American Civil Liberties Union"],
	["YMCA", "Young Men's Christian Association"],
	["AARP", "American Association of Retired Persons"],
	["PETA", "People for the Ethical Treatment of Animals"],
	["ASPCA", "American Society for the Prevention of Cruelty to Animals"],
	["AAA", "American Automobile Association"],
	["MLK", "Martin Luther King"],
	[
		"JFK",
		"John Fitzgerald Kennedy",
		["John F Kennedy"]
	],
	[
		"FDR",
		"Franklin Delano Roosevelt",
		["Franklin D Roosevelt"]
	],
	["LAX", "Los Angeles International Airport"],
	["MTA", "Metropolitan Transportation Authority"],
	["PATH", "Port Authority Trans-Hudson"],
	["LIRR", "Long Island Rail Road"],
	["NJ", "New Jersey"],
	["NYC", "New York City"],
	["USA", "United States of America"],
	["UK", "United Kingdom"],
	["UAE", "United Arab Emirates"],
	["PTO", "Paid Time Off"],
	["PTA", "Parent Teacher Association"],
	["PPE", "Personal Protective Equipment"],
	["P&L", "Profit and Loss"],
	["S&P", "Standard and Poor's"],
	["EBITDA", "Earnings Before Interest, Taxes, Depreciation and Amortization"],
	["COGS", "Cost of Goods Sold"],
	["AR", "Accounts Receivable"],
	["AP", "Accounts Payable"],
	["CPA", "Certified Public Accountant"],
	["CFP", "Certified Financial Planner"],
	["ACH", "Automated Clearing House"],
	["EFT", "Electronic Funds Transfer"],
	["HELOC", "Home Equity Line of Credit"],
	["LTV", "Loan to Value"],
	["ARM", "Adjustable Rate Mortgage"],
	["DTI", "Debt to Income"],
	["M&A", "Mergers and Acquisitions"],
	["CRM", "Customer Relationship Management"],
	["B2B", "Business to Business"],
	["B2C", "Business to Consumer"],
	["POS", "Point of Sale"],
	["SKU", "Stock Keeping Unit"],
	["UPC", "Universal Product Code"],
	["BOGO", "Buy One Get One"],
	["MSRP", "Manufacturer's Suggested Retail Price"],
	["R&D", "Research and Development"],
	["SOP", "Standard Operating Procedure"],
	["NDA", "Non Disclosure Agreement"],
	["QA", "Quality Assurance"],
	["QC", "Quality Control"],
	["IT", "Information Technology"],
	["OS", "Operating System"],
	["GUI", "Graphical User Interface"],
	["UX", "User Experience"],
	["UI", "User Interface"],
	["CSS", "Cascading Style Sheets"],
	["SQL", "Structured Query Language"],
	["XML", "Extensible Markup Language"],
	["JSON", "JavaScript Object Notation"],
	["DNS", "Domain Name System"],
	["IP", "Internet Protocol"],
	["ISP", "Internet Service Provider"],
	["LAN", "Local Area Network"],
	["WAN", "Wide Area Network"],
	["NFC", "Near Field Communication"],
	["RFID", "Radio Frequency Identification"],
	["MFA", "Multi-Factor Authentication"],
	["2FA", "Two-Factor Authentication"],
	["OTP", "One-Time Password"],
	["JPEG", "Joint Photographic Experts Group"],
	["TIFF", "Tagged Image File Format"],
	["SVG", "Scalable Vector Graphics"],
	["OCR", "Optical Character Recognition"],
	["SaaS", "Software as a Service"],
	["GPT", "Generative Pre-trained Transformer"],
	["LLM", "Large Language Model"],
	["ML", "Machine Learning"],
	["NLP", "Natural Language Processing"],
	["IoT", "Internet of Things"],
	["FPS", "Frames Per Second"],
	["RPG", "Role Playing Game"],
	["MMO", "Massively Multiplayer Online"],
	["NPC", "Non Player Character"],
	["AFK", "Away From Keyboard"],
	["GG", "Good Game"],
	["MVP", "Most Valuable Player"],
	["NBA", "National Basketball Association"],
	["PGA", "Professional Golfers' Association"],
	["NASCAR", "National Association for Stock Car Auto Racing"],
	["IOC", "International Olympic Committee"],
	["WWE", "World Wrestling Entertainment"],
	["WBC", "World Boxing Council"],
	["F1", "Formula One"],
	["VAR", "Video Assistant Referee"],
	["ENT", "Ear Nose and Throat"],
	["ER", "Emergency Room"],
	["RN", "Registered Nurse"],
	["CNA", "Certified Nursing Assistant"],
	["NP", "Nurse Practitioner"],
	[
		"MD",
		"Doctor of Medicine",
		["Medical Doctor"]
	],
	["OTC", "Over the Counter"],
	["Rx", "Prescription"],
	["BP", "Blood Pressure"],
	["BPM", "Beats Per Minute"],
	["EKG", "Electrocardiogram"],
	["EEG", "Electroencephalogram"],
	["CT", "Computed Tomography"],
	["BMI", "Body Mass Index"],
	["COPD", "Chronic Obstructive Pulmonary Disease"],
	["RSV", "Respiratory Syncytial Virus"],
	["ALS", "Amyotrophic Lateral Sclerosis"],
	["MS", "Multiple Sclerosis"],
	["OT", "Occupational Therapy"],
	["PT", "Physical Therapy"],
	["GI", "Gastrointestinal"],
	["GPA", "Grade Point Average"],
	["GED", "General Educational Development"],
	[
		"SAT",
		"Scholastic Assessment Test",
		["Scholastic Aptitude Test"]
	],
	["ACT", "American College Testing"],
	["STEM", "Science Technology Engineering and Mathematics"],
	["STEAM", "Science Technology Engineering Arts and Mathematics"],
	["IEP", "Individualized Education Program"],
	["ESL", "English as a Second Language"],
	["ELA", "English Language Arts"],
	["PE", "Physical Education"],
	["IB", "International Baccalaureate"],
	["BS", "Bachelor of Science"],
	["BA", "Bachelor of Arts"],
	["MBA", "Master of Business Administration"],
	["PhD", "Doctor of Philosophy"],
	["G.O.A.T.", "Greatest of All Time"],
	["RIP", "Rest in Peace"],
	["PS", "Postscript"],
	["PSA", "Public Service Announcement"],
	["OOTD", "Outfit of the Day"],
	["DM", "Direct Message"],
	[
		"AM",
		"Ante Meridiem",
		["Before noon"]
	],
	["DND", "Do Not Disturb"],
	["T&C", "Terms and Conditions"],
	["CC", "Carbon Copy"],
	["BCC", "Blind Carbon Copy"],
	["TL;DR", "Too Long Didn't Read"],
	["ROFL", "Rolling On the Floor Laughing"],
	["JK", "Just Kidding"],
	["OMW", "On My Way"],
	["HBU", "How About You"],
	["NBD", "No Big Deal"],
	["IMO", "In My Opinion"],
	["TIA", "Thanks In Advance"],
	["TBT", "Throwback Thursday"],
	["WFH", "Work From Home"],
	["OOO", "Out of Office"],
	["EOD", "End of Day"],
	["COB", "Close of Business"],
	["EST", "Eastern Standard Time"],
	["PST", "Pacific Standard Time"],
	["GMT", "Greenwich Mean Time"],
	["UTC", "Coordinated Universal Time"],
	["NASA", "National Aeronautics and Space Administration"],
	["FBI", "Federal Bureau of Investigation"],
	["CIA", "Central Intelligence Agency"],
	["NFL", "National Football League"],
	["MLB", "Major League Baseball"],
	["NHL", "National Hockey League"],
	["WNBA", "Women's National Basketball Association"],
	["UFC", "Ultimate Fighting Championship"],
	[
		"FIFA",
		"International Federation of Association Football",
		["Fédération Internationale de Football Association"]
	],
	["NCAA", "National Collegiate Athletic Association"],
	["UNESCO", "United Nations Educational, Scientific and Cultural Organization"],
	[
		"UNICEF",
		"United Nations International Children's Emergency Fund",
		["United Nations Children's Fund"]
	],
	["NATO", "North Atlantic Treaty Organization"],
	["WHO", "World Health Organization"],
	["CDC", "Centers for Disease Control and Prevention"],
	["FDA", "Food and Drug Administration"],
	["USDA", "United States Department of Agriculture"],
	["IRS", "Internal Revenue Service"],
	["DMV", "Department of Motor Vehicles"],
	["TSA", "Transportation Security Administration"],
	["FAA", "Federal Aviation Administration"],
	["USPS", "United States Postal Service"],
	["FEMA", "Federal Emergency Management Agency"],
	["NOAA", "National Oceanic and Atmospheric Administration"],
	["CPR", "Cardiopulmonary Resuscitation"],
	["MRI", "Magnetic Resonance Imaging"],
	["DNA", "Deoxyribonucleic Acid"],
	["RNA", "Ribonucleic Acid"],
	["ADHD", "Attention Deficit Hyperactivity Disorder"],
	["ICU", "Intensive Care Unit"],
	["CEO", "Chief Executive Officer"],
	["CFO", "Chief Financial Officer"],
	["COO", "Chief Operating Officer"],
	["CTO", "Chief Technology Officer"],
	["HR", "Human Resources"],
	["LLC", "Limited Liability Company"],
	["ROI", "Return on Investment"],
	["KPI", "Key Performance Indicator"],
	["GDP", "Gross Domestic Product"],
	["IPO", "Initial Public Offering"],
	[
		"ATM",
		"Automated Teller Machine",
		["Automatic Teller Machine"]
	],
	["PIN", "Personal Identification Number"],
	["APR", "Annual Percentage Rate"],
	["APY", "Annual Percentage Yield"],
	["FDIC", "Federal Deposit Insurance Corporation"],
	["SBA", "Small Business Administration"],
	["USB", "Universal Serial Bus"],
	["HDMI", "High-Definition Multimedia Interface"],
	["CPU", "Central Processing Unit"],
	["GPU", "Graphics Processing Unit"],
	["RAM", "Random Access Memory"],
	["ROM", "Read-Only Memory"],
	["SSD", "Solid-State Drive"],
	["HDD", "Hard Disk Drive"],
	["PDF", "Portable Document Format"],
	["PNG", "Portable Network Graphics"],
	["GIF", "Graphics Interchange Format"],
	["HTML", "Hypertext Markup Language"],
	["HTTP", "Hypertext Transfer Protocol"],
	["URL", "Uniform Resource Locator"],
	["GPS", "Global Positioning System"],
	["VPN", "Virtual Private Network"],
	["API", "Application Programming Interface"],
	["AI", "Artificial Intelligence"],
	["VR", "Virtual Reality"],
	["SMS", "Short Message Service"],
	["SIM", "Subscriber Identity Module"],
	["QR", "Quick Response"],
	["LED", "Light-Emitting Diode"],
	["LCD", "Liquid Crystal Display"],
	[
		"DVD",
		"Digital Versatile Disc",
		["Digital Video Disc"]
	],
	["CD", "Compact Disc"],
	["FAQ", "Frequently Asked Questions"],
	["ASAP", "As Soon As Possible"],
	["FYI", "For Your Information"],
	["DIY", "Do It Yourself"],
	[
		"RSVP",
		"Please respond",
		["Répondez s'il vous plaît"]
	],
	["ETA", "Estimated Time of Arrival"],
	["AKA", "Also Known As"],
	[
		"TBD",
		"To Be Determined",
		["To Be Decided"]
	],
	["TBA", "To Be Announced"],
	[
		"LOL",
		"Laugh Out Loud",
		["Laughing Out Loud"]
	],
	["BRB", "Be Right Back"],
	["BTW", "By The Way"],
	["IDK", "I Don't Know"],
	["TMI", "Too Much Information"],
	["SMH", "Shaking My Head"],
	["TBH", "To Be Honest"],
	["ICYMI", "In Case You Missed It"],
	["FOMO", "Fear Of Missing Out"],
	["YOLO", "You Only Live Once"],
	["TGIF", "Thank Goodness It's Friday"],
	["TTYL", "Talk To You Later"],
	["NVM", "Never Mind"],
	["IRL", "In Real Life"],
	["POV", "Point Of View"],
	["LMK", "Let Me Know"],
	["NGL", "Not Gonna Lie"],
	["BFF", "Best Friends Forever"],
	["VIP", "Very Important Person"],
	["TLC", "Tender Loving Care"],
	["OMG", "Oh My Gosh"],
	["PR", "Public Relations"],
	["TV", "Television"],
	["DJ", "Disc Jockey"],
	["UFO", "Unidentified Flying Object"]
];
var M = "Math";
var EL = "Chemical element";
var SYMBOLS = [
	[
		"+",
		"Plus",
		[],
		M
	],
	[
		"−",
		"Minus",
		[],
		M
	],
	[
		"×",
		"Multiplication",
		["Times"],
		M
	],
	[
		"÷",
		"Division",
		[],
		M
	],
	[
		"≠",
		"Not equal to",
		[],
		M
	],
	[
		"≈",
		"Approximately equal to",
		[],
		M
	],
	[
		"<",
		"Less than",
		[],
		M
	],
	[
		">",
		"Greater than",
		[],
		M
	],
	[
		"≤",
		"Less than or equal to",
		[],
		M
	],
	[
		"≥",
		"Greater than or equal to",
		[],
		M
	],
	[
		"±",
		"Plus or minus",
		[],
		M
	],
	[
		"%",
		"Percent",
		[],
		M
	],
	[
		"√",
		"Square root",
		[],
		M
	],
	[
		"∛",
		"Cube root",
		[],
		M
	],
	[
		"π",
		"Pi",
		[],
		M
	],
	[
		"∞",
		"Infinity",
		[],
		M
	],
	[
		"∑",
		"Summation",
		["Sigma", "Sum"],
		M
	],
	[
		"∫",
		"Integral",
		[],
		M
	],
	[
		"∂",
		"Partial derivative",
		[],
		M
	],
	[
		"∇",
		"Nabla",
		["Del"],
		M
	],
	[
		"Δ",
		"Delta",
		["Change"],
		M
	],
	[
		"∈",
		"Element of",
		["Member of"],
		M
	],
	[
		"∉",
		"Not an element of",
		[],
		M
	],
	[
		"⊂",
		"Subset of",
		[],
		M
	],
	[
		"⊃",
		"Superset of",
		[],
		M
	],
	[
		"∪",
		"Union",
		[],
		M
	],
	[
		"∩",
		"Intersection",
		[],
		M
	],
	[
		"∅",
		"Empty set",
		[],
		M
	],
	[
		"∀",
		"For all",
		[],
		M
	],
	[
		"∃",
		"There exists",
		[],
		M
	],
	[
		"¬",
		"Logical not",
		[],
		M
	],
	[
		"∧",
		"Logical and",
		[],
		M
	],
	[
		"∨",
		"Logical or",
		[],
		M
	],
	[
		"⇒",
		"Implies",
		[],
		M
	],
	[
		"⇔",
		"If and only if",
		[],
		M
	],
	[
		"∴",
		"Therefore",
		[],
		M
	],
	[
		"∵",
		"Because",
		[],
		M
	],
	[
		"⊥",
		"Perpendicular",
		[],
		M
	],
	[
		"∥",
		"Parallel",
		[],
		M
	],
	[
		"∠",
		"Angle",
		[],
		M
	],
	[
		"°",
		"Degree",
		[],
		M
	],
	[
		"ℕ",
		"Natural numbers",
		[],
		M
	],
	[
		"ℤ",
		"Integers",
		[],
		M
	],
	[
		"ℚ",
		"Rational numbers",
		[],
		M
	],
	[
		"ℝ",
		"Real numbers",
		[],
		M
	],
	[
		"ℂ",
		"Complex numbers",
		[],
		M
	],
	[
		"|x|",
		"Absolute value",
		[],
		M
	],
	[
		"n!",
		"Factorial",
		[],
		M
	],
	[
		"x²",
		"X squared",
		[],
		M
	],
	[
		"x³",
		"X cubed",
		[],
		M
	],
	[
		"log",
		"Logarithm",
		[],
		M
	],
	[
		"ln",
		"Natural logarithm",
		[],
		M
	],
	[
		"sin",
		"Sine",
		[],
		M
	],
	[
		"cos",
		"Cosine",
		[],
		M
	],
	[
		"tan",
		"Tangent",
		[],
		M
	],
	[
		"∝",
		"Proportional to",
		[],
		M
	],
	[
		"lim",
		"Limit",
		[],
		M
	],
	[
		"gcd",
		"Greatest common divisor",
		["Greatest common factor"],
		M
	],
	[
		"lcm",
		"Least common multiple",
		[],
		M
	],
	[
		"≅",
		"Congruent to",
		[],
		M
	],
	[
		"θ",
		"Theta",
		[],
		"Greek letter"
	],
	[
		"α",
		"Alpha",
		[],
		"Greek letter"
	],
	[
		"β",
		"Beta",
		[],
		"Greek letter"
	],
	[
		"γ",
		"Gamma",
		[],
		"Greek letter"
	],
	[
		"λ",
		"Lambda",
		[],
		"Greek letter"
	],
	[
		"μ",
		"Mu",
		[],
		"Greek letter"
	],
	[
		"σ",
		"Sigma",
		[],
		"Greek letter"
	],
	[
		"φ",
		"Phi",
		[],
		"Greek letter"
	],
	[
		"ω",
		"Omega",
		[],
		"Greek letter"
	],
	[
		"ε",
		"Epsilon",
		[],
		"Greek letter"
	],
	[
		"ρ",
		"Rho",
		[],
		"Greek letter"
	],
	[
		"τ",
		"Tau",
		[],
		"Greek letter"
	],
	[
		"H",
		"Hydrogen",
		[],
		EL
	],
	[
		"He",
		"Helium",
		[],
		EL
	],
	[
		"Li",
		"Lithium",
		[],
		EL
	],
	[
		"Be",
		"Beryllium",
		[],
		EL
	],
	[
		"B",
		"Boron",
		[],
		EL
	],
	[
		"C",
		"Carbon",
		[],
		EL
	],
	[
		"N",
		"Nitrogen",
		[],
		EL
	],
	[
		"O",
		"Oxygen",
		[],
		EL
	],
	[
		"F",
		"Fluorine",
		[],
		EL
	],
	[
		"Ne",
		"Neon",
		[],
		EL
	],
	[
		"Na",
		"Sodium",
		[],
		EL
	],
	[
		"Mg",
		"Magnesium",
		[],
		EL
	],
	[
		"Al",
		"Aluminum",
		[],
		EL
	],
	[
		"Si",
		"Silicon",
		[],
		EL
	],
	[
		"P",
		"Phosphorus",
		[],
		EL
	],
	[
		"S",
		"Sulfur",
		[],
		EL
	],
	[
		"Cl",
		"Chlorine",
		[],
		EL
	],
	[
		"Ar",
		"Argon",
		[],
		EL
	],
	[
		"K",
		"Potassium",
		[],
		EL
	],
	[
		"Ca",
		"Calcium",
		[],
		EL
	],
	[
		"Ti",
		"Titanium",
		[],
		EL
	],
	[
		"Cr",
		"Chromium",
		[],
		EL
	],
	[
		"Mn",
		"Manganese",
		[],
		EL
	],
	[
		"Fe",
		"Iron",
		[],
		EL
	],
	[
		"Co",
		"Cobalt",
		[],
		EL
	],
	[
		"Ni",
		"Nickel",
		[],
		EL
	],
	[
		"Cu",
		"Copper",
		[],
		EL
	],
	[
		"Zn",
		"Zinc",
		[],
		EL
	],
	[
		"As",
		"Arsenic",
		[],
		EL
	],
	[
		"Br",
		"Bromine",
		[],
		EL
	],
	[
		"Kr",
		"Krypton",
		[],
		EL
	],
	[
		"Ag",
		"Silver",
		[],
		EL
	],
	[
		"Sn",
		"Tin",
		[],
		EL
	],
	[
		"I",
		"Iodine",
		[],
		EL
	],
	[
		"Xe",
		"Xenon",
		[],
		EL
	],
	[
		"Ba",
		"Barium",
		[],
		EL
	],
	[
		"W",
		"Tungsten",
		[],
		EL
	],
	[
		"Pt",
		"Platinum",
		[],
		EL
	],
	[
		"Au",
		"Gold",
		[],
		EL
	],
	[
		"Hg",
		"Mercury",
		[],
		EL
	],
	[
		"Pb",
		"Lead",
		[],
		EL
	],
	[
		"Rn",
		"Radon",
		[],
		EL
	],
	[
		"Ra",
		"Radium",
		[],
		EL
	],
	[
		"U",
		"Uranium",
		[],
		EL
	],
	[
		"Pu",
		"Plutonium",
		[],
		EL
	],
	[
		"Sb",
		"Antimony",
		[],
		EL
	],
	[
		"Pd",
		"Palladium",
		[],
		EL
	],
	[
		"Bi",
		"Bismuth",
		[],
		EL
	],
	[
		"H₂O",
		"Water",
		[],
		"Chemical formula"
	],
	[
		"CO₂",
		"Carbon dioxide",
		[],
		"Chemical formula"
	],
	[
		"NaCl",
		"Table salt",
		["Sodium chloride"],
		"Chemical formula"
	],
	[
		"CH₄",
		"Methane",
		[],
		"Chemical formula"
	],
	[
		"NH₃",
		"Ammonia",
		[],
		"Chemical formula"
	],
	[
		"NaHCO₃",
		"Baking soda",
		["Sodium bicarbonate"],
		"Chemical formula"
	],
	[
		"C₆H₁₂O₆",
		"Glucose",
		[],
		"Chemical formula"
	],
	[
		"O₃",
		"Ozone",
		[],
		"Chemical formula"
	],
	[
		"CaCO₃",
		"Calcium carbonate",
		[],
		"Chemical formula"
	],
	[
		"km",
		"Kilometer",
		[],
		"Unit"
	],
	[
		"m",
		"Meter",
		[],
		"Unit"
	],
	[
		"cm",
		"Centimeter",
		[],
		"Unit"
	],
	[
		"mm",
		"Millimeter",
		[],
		"Unit"
	],
	[
		"kg",
		"Kilogram",
		[],
		"Unit"
	],
	[
		"g",
		"Gram",
		[],
		"Unit"
	],
	[
		"mg",
		"Milligram",
		[],
		"Unit"
	],
	[
		"L",
		"Liter",
		[],
		"Unit"
	],
	[
		"mL",
		"Milliliter",
		[],
		"Unit"
	],
	[
		"s",
		"Second",
		[],
		"Unit"
	],
	[
		"h",
		"Hour",
		[],
		"Unit"
	],
	[
		"Hz",
		"Hertz",
		[],
		"Unit"
	],
	[
		"GHz",
		"Gigahertz",
		[],
		"Unit"
	],
	[
		"N",
		"Newton",
		[],
		"Unit"
	],
	[
		"J",
		"Joule",
		[],
		"Unit"
	],
	[
		"W",
		"Watt",
		[],
		"Unit"
	],
	[
		"kW",
		"Kilowatt",
		[],
		"Unit"
	],
	[
		"V",
		"Volt",
		[],
		"Unit"
	],
	[
		"A",
		"Ampere",
		["Amp"],
		"Unit"
	],
	[
		"Ω",
		"Ohm",
		[],
		"Unit"
	],
	[
		"F",
		"Farad",
		[],
		"Unit"
	],
	[
		"T",
		"Tesla",
		[],
		"Unit"
	],
	[
		"Pa",
		"Pascal",
		[],
		"Unit"
	],
	[
		"K",
		"Kelvin",
		[],
		"Unit"
	],
	[
		"°C",
		"Degrees Celsius",
		[],
		"Unit"
	],
	[
		"°F",
		"Degrees Fahrenheit",
		[],
		"Unit"
	],
	[
		"mph",
		"Miles per hour",
		[],
		"Unit"
	],
	[
		"km/h",
		"Kilometers per hour",
		[],
		"Unit"
	],
	[
		"rpm",
		"Revolutions per minute",
		[],
		"Unit"
	],
	[
		"dB",
		"Decibel",
		[],
		"Unit"
	],
	[
		"mol",
		"Mole",
		[],
		"Unit"
	],
	[
		"in",
		"Inch",
		[],
		"Unit"
	],
	[
		"ft",
		"Foot",
		[],
		"Unit"
	],
	[
		"yd",
		"Yard",
		[],
		"Unit"
	],
	[
		"mi",
		"Mile",
		[],
		"Unit"
	],
	[
		"lb",
		"Pound",
		[],
		"Unit"
	],
	[
		"oz",
		"Ounce",
		[],
		"Unit"
	],
	[
		"gal",
		"Gallon",
		[],
		"Unit"
	],
	[
		"qt",
		"Quart",
		[],
		"Unit"
	],
	[
		"pt",
		"Pint",
		[],
		"Unit"
	],
	[
		"kcal",
		"Kilocalorie",
		[],
		"Unit"
	],
	[
		"kWh",
		"Kilowatt-hour",
		[],
		"Unit"
	],
	[
		"m²",
		"Square meter",
		[],
		"Unit"
	],
	[
		"m³",
		"Cubic meter",
		[],
		"Unit"
	],
	[
		"rad",
		"Radian",
		[],
		"Unit"
	],
	[
		"F = ma",
		"Newton's second law",
		[],
		"Physics equation"
	],
	[
		"E = mc²",
		"Mass–energy equivalence",
		[],
		"Physics equation"
	],
	[
		"V = IR",
		"Ohm's law",
		[],
		"Physics equation"
	],
	[
		"P = IV",
		"Electrical power",
		[],
		"Physics equation"
	],
	[
		"v = d/t",
		"Speed",
		[],
		"Physics equation"
	],
	[
		"ρ = m/V",
		"Density",
		[],
		"Physics equation"
	],
	[
		"KE = ½mv²",
		"Kinetic energy",
		[],
		"Physics equation"
	],
	[
		"PE = mgh",
		"Potential energy",
		[],
		"Physics equation"
	],
	[
		"F",
		"Force",
		[],
		"Physics quantity"
	],
	[
		"m",
		"Mass",
		[],
		"Physics quantity"
	],
	[
		"a",
		"Acceleration",
		[],
		"Physics quantity"
	],
	[
		"v",
		"Velocity",
		[],
		"Physics quantity"
	],
	[
		"t",
		"Time",
		[],
		"Physics quantity"
	],
	[
		"λ",
		"Wavelength",
		[],
		"Physics quantity"
	],
	[
		"f",
		"Frequency",
		[],
		"Physics quantity"
	],
	[
		"p",
		"Momentum",
		[],
		"Physics quantity"
	],
	[
		"E",
		"Energy",
		[],
		"Physics quantity"
	],
	[
		"Q",
		"Electric charge",
		[],
		"Physics quantity"
	],
	[
		"I",
		"Electric current",
		[],
		"Physics quantity"
	],
	[
		"R",
		"Resistance",
		[],
		"Physics quantity"
	],
	[
		"V",
		"Voltage",
		[],
		"Physics quantity"
	],
	[
		"c",
		"Speed of light",
		[],
		"Physics quantity"
	],
	[
		"♂",
		"Male",
		[],
		"Symbol"
	],
	[
		"♀",
		"Female",
		[],
		"Symbol"
	],
	[
		"☉",
		"Sun",
		[],
		"Astronomy"
	],
	[
		"☽",
		"Moon",
		[],
		"Astronomy"
	],
	[
		"⊕",
		"Earth",
		[],
		"Astronomy"
	],
	[
		"♃",
		"Jupiter",
		[],
		"Astronomy"
	],
	[
		"♄",
		"Saturn",
		[],
		"Astronomy"
	],
	[
		"♆",
		"Neptune",
		[],
		"Astronomy"
	]
];
var GAMES$1 = [
	["One person hides; everyone who finds them squeezes into the same hiding spot.", "Sardines"],
	["Ask permission to take steps toward the person at the finish line.", "Mother May I?"],
	["Copy the movements of the person at the front of the line.", "Follow the leader"],
	["Hold hands in a circle, sing, and fall down at the end.", "Ring Around the Rosie"],
	["Two players make an arch with their arms while others pass underneath and sing.", "London Bridge"],
	["Pass an object around quickly so you aren't holding it when the music stops.", "Hot potato"],
	["Pass a wrapped package while music plays; remove a layer when it stops.", "Pass the parcel"],
	["A blindfolded player tries to find and identify the others.", "Blind man's bluff"],
	["A seeker guards a metal container that hidden players try to knock away.", "Kick the can"],
	["Search for and collect items from a list.", "Scavenger hunt"],
	["Follow clues leading to a hidden prize.", "Treasure hunt"],
	["Say you see something beginning with a letter; the others guess it.", "I spy"],
	["Identify a hidden object by asking up to twenty yes-or-no questions.", "Twenty questions"],
	["A clapping pattern with a partner while reciting a baking rhyme.", "Pat-a-cake"],
	["Use tweezers to remove pieces from a patient without setting off a buzzer.", "Operation"],
	["Follow a winding colorful path past sweet-themed places using color cards.", "Candy Land"],
	[
		"Climb up ladders and slide down chutes on a numbered board.",
		"Chutes and Ladders",
		["Snakes and Ladders"]
	],
	["Buy properties, collect rent, and send other players to jail.", "Monopoly"],
	["Move four pawns from start to home and send opponents back using cards.", "Sorry!"],
	["Press a clear bubble to roll a die and move pieces around a track.", "Trouble"],
	["Spin a wheel through jobs, marriage, and retirement.", "The Game of Life"],
	[
		"Find who did it, where it happened, and with which object.",
		"Clue",
		["Cluedo"]
	],
	[
		"Jump diagonally over opposing pieces on a checkered board.",
		"Checkers",
		["Draughts"]
	],
	["Protect your king while moving rooks, bishops, knights, and pawns.", "Chess"],
	["Roll dice and move fifteen pieces around twenty-four triangular points.", "Backgammon"],
	["Match rectangular tiles by the number of dots at their ends.", "Dominoes"],
	["Match cards by color or number; say a special word when one card remains.", "Uno"],
	["Ask opponents for cards of a rank; draw from the pile if they have none.", "Go Fish"],
	["Match pairs and try not to be left holding the unmatched card.", "Old Maid"],
	["Match suit or rank; one particular rank is wild.", "Crazy Eights"],
	["Race to put your hand on a jack when it appears.", "Slapjack"],
	[
		"Turn over two face-down cards at a time to collect matching pairs.",
		"Memory",
		["Concentration"]
	],
	["Place letter tiles on a crossword-style board and score points for words.", "Scrabble"],
	["Shake letter dice into a grid and find connected words.", "Boggle"],
	["Move small stones around a board with rows of shallow cups.", "Mancala"],
	["Mark numbers as a caller draws them until you complete a pattern.", "Bingo"],
	["Roll five dice to make scoring combinations, including five of a kind.", "Yahtzee"],
	["Move marbles across a star-shaped board to the opposite point.", "Chinese checkers"],
	["Build a chain-reaction contraption to catch the other players’ mice.", "Mouse Trap"],
	["Fit shapes into matching holes before a timer pops them out.", "Perfection"],
	["Repeat longer and longer sequences of flashing colored buttons.", "Simon"],
	["Roll balls up a ramp into rings worth different points.", "Skee-ball"],
	["Slide a puck across a table on a cushion of air.", "Air hockey"],
	[
		"Spin rods holding little soccer players to kick a tiny ball.",
		"Foosball",
		["Table football"]
	],
	["Swing hand over hand across overhead bars on a playground.", "Monkey bars"],
	[
		"Two children sit at opposite ends of a board balanced on a pivot.",
		"Seesaw",
		["Teeter-totter"]
	],
	["Fold a sheet into wings and see how far it glides.", "Paper airplane"],
	["Hop through numbered squares drawn in chalk.", "Hopscotch"],
	["One player is \"it\" and chases the others until they touch someone.", "Tag"],
	["Freeze when the caller turns around; move when their back is turned.", "Red light, green light"]
];
var NAMES = [
	["The dark wizard whose name students are afraid to say.", "Lord Voldemort"],
	["The Dark Lord who forged the One Ring.", "Sauron"],
	["A white-robed wizard who betrays the fellowship in Middle-earth.", "Saruman"],
	["The blue-flamed ruler of the underworld in an animated Hercules film.", "Hades"],
	["A tiger who hunts Mowgli in The Jungle Book.", "Shere Khan"],
	["The pirate captain who seeks revenge against Peter Pan.", "Captain Hook"],
	["The grasshopper who bullies the ants in A Bug’s Life.", "Hopper"],
	["A former fan of Mr. Incredible turned villain.", "Syndrome"],
	["The royal adviser who turns an emperor into a llama.", "Yzma"],
	["The Shadow Man in The Princess and the Frog.", "Dr. Facilier"],
	["The Hun leader who invades China in Mulan.", "Shan Yu"],
	["The wealthy owner of Springfield’s nuclear power plant.", "Mr. Burns"],
	["A tiny restaurant owner who tries to steal a secret burger recipe.", "Plankton"],
	["The Koopa king who keeps kidnapping Princess Peach.", "Bowser"],
	["The mustached scientist who fights Sonic the Hedgehog.", "Dr. Eggman"],
	["Jessie and James belong to this Pokémon crime gang.", "Team Rocket"],
	["The wizard who hunts the Smurfs.", "Gargamel"],
	["The skull-faced enemy of He-Man.", "Skeletor"],
	["South Africa’s first Black president, imprisoned for 27 years before leading the country.", "Nelson Mandela"],
	["Grandson of Kim Il Sung and leader of North Korea.", "Kim Jong Un"],
	["Founder of North Korea and grandfather of Kim Jong Un.", "Kim Il Sung"],
	["Iraq’s president from 1979 until his overthrow in 2003.", "Saddam Hussein"],
	["Libyan ruler from 1969 until 2011.", "Muammar Gaddafi"],
	["Ugandan military ruler from 1971 to 1979.", "Idi Amin"],
	["Ethiopian emperor associated with the Rastafari movement.", "Haile Selassie"],
	["Zimbabwe’s longtime president who left office in 2017.", "Robert Mugabe"],
	["The first president of independent Kenya.", "Jomo Kenyatta"],
	["Jamaican Pan-African leader who founded the UNIA.", "Marcus Garvey"],
	["Jamaican prime minister and son of Norman Manley.", "Michael Manley"],
	["The first prime minister of independent Jamaica.", "Alexander Bustamante"],
	["National heroine of Jamaica and leader of the Windward Maroons.", "Queen Nanny"],
	["South American independence leader known as El Libertador.", "Simón Bolívar"],
	["British king during World War II and father of Elizabeth II.", "George VI"],
	["Last active ruler of the Ptolemaic Kingdom of Egypt.", "Cleopatra"],
	["Roman general assassinated on the Ides of March.", "Julius Caesar"],
	["First Roman emperor, previously known as Octavian.", "Augustus"],
	["Founder of the Mongol Empire.", "Genghis Khan"]
];
/** Wrong answers near the right number, all positive and different from it. */
function nearNumbers(n, steps) {
	const out = [];
	for (const d of steps) {
		const v = n + d;
		if (v > 0 && v !== n && !out.includes(v)) out.push(v);
	}
	return out.map(String);
}
function timesTables() {
	const cards = [];
	for (let a = 2; a <= 12; a++) for (let b = 2; b <= 12; b++) {
		const n = a * b;
		const near = [.../* @__PURE__ */ new Set([
			(a + 1) * b,
			(a - 1) * b,
			a * (b + 1),
			a * (b - 1),
			n + 10,
			n - 10,
			n + 2,
			n - 2
		])].filter((v) => v > 0 && v !== n);
		cards.push({
			q: `${a} × ${b}`,
			a: String(n),
			alt: [],
			wrong: near.map(String)
		});
	}
	return cards;
}
function toRoman(n) {
	const table = [
		[1e3, "M"],
		[900, "CM"],
		[500, "D"],
		[400, "CD"],
		[100, "C"],
		[90, "XC"],
		[50, "L"],
		[40, "XL"],
		[10, "X"],
		[9, "IX"],
		[5, "V"],
		[4, "IV"],
		[1, "I"]
	];
	let out = "";
	for (const [v, s] of table) while (n >= v) {
		out += s;
		n -= v;
	}
	return out;
}
function romanNumerals() {
	const cards = [];
	const steps = [
		1,
		-1,
		10,
		-10,
		5,
		-5,
		4,
		-4,
		9,
		-9
	];
	for (let n = 1; n <= 100; n++) {
		cards.push({
			q: toRoman(n),
			a: String(n),
			alt: [],
			hint: "Roman to number",
			wrong: nearNumbers(n, steps)
		});
		cards.push({
			q: String(n),
			a: toRoman(n),
			alt: [],
			hint: "Number to Roman",
			wrong: nearNumbers(n, steps).map((v) => toRoman(Number(v)))
		});
	}
	for (const year of [
		1492,
		1776,
		1865,
		1914,
		1945,
		1969,
		1999,
		2e3,
		2010,
		2024
	]) cards.push({
		q: toRoman(year),
		a: String(year),
		alt: [],
		hint: "Roman to number",
		wrong: nearNumbers(year, [
			1,
			-1,
			10,
			-10,
			100,
			-100,
			50,
			-50
		])
	});
	return cards;
}
function pictures(id) {
	const [label, ask, list] = PICTURE_PACKS[id];
	return {
		id,
		label,
		ask,
		cards: list.map(([a, hint], n) => ({
			q: "",
			a,
			alt: [],
			hint,
			img: `/pics/${id}/${n}.webp`
		}))
	};
}
var PACKS$1 = {
	...Object.fromEntries(PICTURE_IDS.map((id) => [id, pictures(id)])),
	phrase: {
		id: "phrase",
		label: "Finish the Phrase",
		ask: "Finish the saying",
		cards: rows(PHRASE)
	},
	acronyms: {
		id: "acronyms",
		label: "Acronyms",
		ask: "What does it stand for?",
		cards: rows(ACRONYMS)
	},
	symbols: {
		id: "symbols",
		label: "Symbols & Units",
		ask: "What does this symbol mean?",
		cards: rows(SYMBOLS)
	},
	times: {
		id: "times",
		label: "Times Tables",
		ask: "Quick, what is",
		cards: timesTables()
	},
	roman: {
		id: "roman",
		label: "Roman Numerals",
		ask: "Convert it",
		cards: romanNumerals()
	},
	games: {
		id: "games",
		label: "Playground & Board Games",
		ask: "Name the game",
		cards: rows(GAMES$1)
	},
	names: {
		id: "names",
		label: "Famous Names",
		ask: "Who is it?",
		cards: rows(NAMES)
	}
};
// src/games/clockclash/rules.ts
var ROUND_OPTIONS$1 = [3, 5];
var CLOCK_OPTIONS = [30, 60];
var PACK_CHOICES = [
	"mixed",
	"mixed-words",
	"mixed-pictures",
	...PACK_IDS
];
var WRONG_MS = 3e3;
var atOf = (s) => `${s.round}:${s.pos}`;
var packOf = (s) => PACKS$1[s.packs[s.round]];
var cardOf$1 = (s) => packOf(s).cards[s.deck[s.pos % s.deck.length]];
/** Four choices: the answer plus three wrong ones that are not also right. */
function choicesFor(card, pool, rng) {
	const right = new Set([card.a, ...card.alt].map(norm));
	const taken = new Set(right);
	const wrong = [];
	const add = (w) => {
		const k = norm(w);
		if (!k || taken.has(k) || wrong.length >= 3) return;
		taken.add(k);
		wrong.push(w);
	};
	for (const w of shuffle$2(card.wrong ?? [], rng)) add(w);
	const kin = pool.filter((c) => c !== card && c.hint === card.hint);
	for (const c of shuffle$2(kin, rng)) add(c.a);
	for (const c of shuffle$2(pool, rng)) add(c.a);
	const choices = shuffle$2([card.a, ...wrong], rng);
	return {
		choices,
		correct: choices.indexOf(card.a)
	};
}
function deal$2(s, rng) {
	const pack = packOf(s);
	const { choices, correct } = choicesFor(cardOf$1(s), pack.cards, rng);
	return {
		...s,
		choices,
		correct
	};
}
function startRound(s, round, rng) {
	const pack = PACKS$1[s.packs[round]];
	const seats = Array.from({ length: s.players }, (_, i) => i);
	return deal$2({
		...s,
		round,
		deck: shuffle$2(pack.cards.map((_, i) => i), rng),
		pos: 0,
		turn: round % s.players,
		clocks: seats.map(() => s.clockMs),
		alive: seats.map(() => true),
		roundRight: seats.map(() => 0)
	}, rng);
}
function createState$9(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Clock Clash needs 2–4 players");
	const total = ROUND_OPTIONS$1.includes(options.rounds ?? 0) ? options.rounds : 3;
	const clockMs = (CLOCK_OPTIONS.includes(options.clock ?? 0) ? options.clock : 30) * 1e3;
	const choice = PACK_CHOICES.includes(options.pack) ? options.pack : "mixed";
	const order = shuffle$2([...choice === "mixed" ? PACK_IDS : choice === "mixed-words" ? WORD_IDS : choice === "mixed-pictures" ? PICTURE_IDS : [choice]], rng);
	const packs = Array.from({ length: total }, (_, i) => order[i % order.length]);
	const seats = Array.from({ length: players }, (_, i) => i);
	return startRound({
		players,
		total,
		clockMs,
		packs,
		round: 0,
		deck: [],
		pos: 0,
		choices: [],
		correct: 0,
		turn: 0,
		clocks: [],
		alive: [],
		roundWins: seats.map(() => 0),
		right: seats.map(() => 0),
		roundRight: [],
		flash: null,
		last: null,
		result: { kind: "playing" }
	}, 0, rng);
}
function nextAlive(s, from) {
	for (let k = 1; k <= s.players; k++) {
		const i = (from + k) % s.players;
		if (s.alive[i]) return i;
	}
	return from;
}
/** One player left: they take the round. Start the next one, or end the match. */
function settle$1(s, rng, events) {
	const left = s.alive.flatMap((a, i) => a ? [i] : []);
	if (left.length > 1) return s;
	const winner = left[0];
	const roundWins = s.roundWins.map((n, i) => i === winner ? n + 1 : n);
	const last = {
		round: s.round,
		pack: s.packs[s.round],
		winner,
		right: s.roundRight
	};
	events.push({
		kind: "round",
		seat: winner,
		round: s.round
	});
	const done = {
		...s,
		roundWins,
		last
	};
	if (s.round + 1 < s.total) return startRound(done, s.round + 1, rng);
	const best = Math.max(...roundWins);
	let top = roundWins.flatMap((n, i) => n === best ? [i] : []);
	const most = Math.max(...top.map((i) => s.right[i]));
	top = top.filter((i) => s.right[i] === most);
	events.push({
		kind: "win",
		winners: top
	});
	return {
		...done,
		result: {
			kind: "won",
			winners: top
		}
	};
}
function knockOut(s, seat, rng, events) {
	events.push({
		kind: "out",
		seat
	});
	const out = {
		...s,
		clocks: s.clocks.map((c, i) => i === seat ? 0 : c),
		alive: s.alive.map((a, i) => i === seat ? false : a)
	};
	const settled = settle$1(out, rng, events);
	if (settled !== out) return settled;
	return deal$2({
		...out,
		pos: out.pos + 1,
		turn: nextAlive(out, seat)
	}, rng);
}
function legalMoves$8(s, seat) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	return s.choices.map((_, choice) => ({
		kind: "pick",
		choice,
		at: atOf(s)
	}));
}
function applyMove$11(state, seat, move, rng, ctx) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("Not your clock.");
	if (move?.kind !== "pick" || !Number.isInteger(move.choice) || move.choice < 0 || move.choice >= state.choices.length) throw new Error("Pick an answer.");
	if (move.at !== void 0 && move.at !== atOf(state)) throw new Error("Too late: that card has moved on.");
	const left = ctx?.remainingMs ?? state.clocks[seat] - (1500 + Math.floor(rng() * 3e3));
	const ok = move.choice === state.correct;
	const card = cardOf$1(state);
	const events = [{
		kind: ok ? "right" : "wrong",
		seat
	}];
	const flash = {
		seat,
		ok,
		q: card.q,
		answer: card.a
	};
	const bank = Math.max(0, left - (ok ? 0 : WRONG_MS));
	let s = {
		...state,
		flash,
		clocks: state.clocks.map((c, i) => i === seat ? bank : c)
	};
	if (ok) s = {
		...s,
		right: s.right.map((n, i) => i === seat ? n + 1 : n),
		roundRight: s.roundRight.map((n, i) => i === seat ? n + 1 : n)
	};
	if (bank <= 0) return {
		state: knockOut(s, seat, rng, events),
		events
	};
	return {
		state: deal$2({
			...s,
			pos: s.pos + 1,
			turn: ok ? nextAlive(s, seat) : seat
		}, rng),
		events
	};
}
/** The bank ran out mid-card. */
function onTimeout$8(state, seat) {
	if (state.result.kind !== "playing" || seat !== state.turn) return {
		state,
		events: []
	};
	const events = [];
	return {
		state: knockOut({
			...state,
			flash: null
		}, seat, cryptoRng(), events),
		events
	};
}
/** The computer knows most of them, and the challenging one more. */
function chooseMove$9(s, _seat, level, rng) {
	const odds = level === "simple" ? .6 : .82;
	if (rng() < odds) return {
		kind: "pick",
		choice: s.correct,
		at: atOf(s)
	};
	const wrong = s.choices.map((_, i) => i).filter((i) => i !== s.correct);
	return {
		kind: "pick",
		choice: wrong[Math.floor(rng() * wrong.length)] ?? s.correct,
		at: atOf(s)
	};
}
var clockRules = {
	id: "clockclash",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$9(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	turnKey: (s) => `${atOf(s)}:${s.turn}`,
	turnMs: (s) => s.clocks[s.turn] ?? 0,
	legalMoves: legalMoves$8,
	applyMove: applyMove$11,
	onTimeout: onTimeout$8,
	status: (s) => s.result,
	chooseMove: chooseMove$9
};
// src/games/factfib/cards.ts
var CARDS = [
	{
		cat: "TV",
		s: "Will Smith used his real first name on The Fresh Prince of Bel-Air.",
		t: true,
		why: "Fact. His character was Will Smith, just like him.",
		v: 200
	},
	{
		cat: "TV",
		s: "Aunt Viv on The Fresh Prince was played by the same actress for all six seasons.",
		t: false,
		why: "Fib. Janet Hubert played her for three seasons; Daphne Maxwell Reid took over for the last three.",
		v: 200
	},
	{
		cat: "TV",
		s: "Steve Urkel was a main character on Family Matters from the very first episode.",
		t: false,
		why: "Fib. Urkel first showed up midway through season one as a one-time guest.",
		v: 400
	},
	{
		cat: "TV",
		s: "On Martin, Martin Lawrence also played Sheneneh and Otis.",
		t: true,
		why: "Fact. He played Sheneneh, Otis, Jerome, Mama Payne and more.",
		v: 200
	},
	{
		cat: "TV",
		s: "Living Single was set in Chicago.",
		t: false,
		why: "Fib. It was set in Brooklyn.",
		v: 400
	},
	{
		cat: "TV",
		s: "The Friends coffee house was called Central Perk.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "TV",
		s: "Seinfeld's Kramer had the first name Cosmo.",
		t: true,
		why: "Fact. It was revealed in season six.",
		v: 400
	},
	{
		cat: "TV",
		s: "Moesha starred the singer Monica.",
		t: false,
		why: "Fib. It starred Brandy.",
		v: 200
	},
	{
		cat: "TV",
		s: "Sister, Sister starred real-life twins Tia and Tamera Mowry.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "TV",
		s: "In Living Color helped launch Jennifer Lopez, who was a Fly Girl dancer.",
		t: true,
		why: "Fact. She joined the Fly Girls in 1991.",
		v: 400
	},
	{
		cat: "TV",
		s: "Saved by the Bell was set at Bayside High.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "TV",
		s: "SpongeBob SquarePants lives in a pineapple under the sea.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "TV",
		s: "Patrick Star lives under a seashell.",
		t: false,
		why: "Fib. Patrick lives under a rock.",
		v: 200
	},
	{
		cat: "TV",
		s: "The Rugrats baby Tommy Pickles always carried a screwdriver in his diaper.",
		t: true,
		why: "Fact. It was his signature tool for breaking out of the playpen.",
		v: 400
	},
	{
		cat: "TV",
		s: "Doug Funnie's dog was named Porkchop.",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "TV",
		s: "Hey Arnold!'s Helga secretly loved Arnold.",
		t: true,
		why: "Fact. She kept a shrine to him in her closet.",
		v: 200
	},
	{
		cat: "TV",
		s: "The Powerpuff Girls were made of sugar, spice, everything nice, and Chemical Y.",
		t: false,
		why: "Fib. It was Chemical X.",
		v: 400
	},
	{
		cat: "TV",
		s: "Dexter's sister in Dexter's Laboratory was named Dee Dee.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "TV",
		s: "Mighty Morphin Power Rangers' Green Ranger, Tommy, later became the White Ranger.",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "TV",
		s: "The Simpsons first appeared as shorts on The Tracey Ullman Show.",
		t: true,
		why: "Fact, starting in 1987.",
		v: 400
	},
	{
		cat: "TV",
		s: "On The Cosby Show, Cliff Huxtable was a lawyer.",
		t: false,
		why: "Fib. Cliff was an obstetrician (a doctor). Clair was the lawyer.",
		v: 200
	},
	{
		cat: "TV",
		s: "A Different World was a spin-off of The Cosby Show.",
		t: true,
		why: "Fact. It followed Denise Huxtable to Hillman College.",
		v: 200
	},
	{
		cat: "TV",
		s: "Kenan & Kel's Kel was obsessed with grape soda.",
		t: false,
		why: "Fib. Kel loved orange soda. \"Who loves orange soda?\"",
		v: 200
	},
	{
		cat: "TV",
		s: "All That was a sketch show on Disney Channel.",
		t: false,
		why: "Fib. All That was on Nickelodeon.",
		v: 200
	},
	{
		cat: "TV",
		s: "Lizzie McGuire had an animated version of herself who spoke her thoughts.",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "TV",
		s: "That's So Raven starred Raven-Symoné as a psychic teen.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "TV",
		s: "The first winner of American Idol was Fantasia Barrino.",
		t: false,
		why: "Fib. Kelly Clarkson won season one. Fantasia won season three.",
		v: 200
	},
	{
		cat: "TV",
		s: "Chappelle's Show ran for five full seasons.",
		t: false,
		why: "Fib. It ran two full seasons, plus \"The Lost Episodes.\"",
		v: 400
	},
	{
		cat: "TV",
		s: "The Real World's first season was set in New York City.",
		t: true,
		why: "Fact, in 1992.",
		v: 600
	},
	{
		cat: "TV",
		s: "On Full House, the Olsen twins took turns playing Michelle.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "TV",
		s: "Boy Meets World's teacher Mr. Feeny's first name was George.",
		t: true,
		why: "Fact. George Feeny.",
		v: 600
	},
	{
		cat: "TV",
		s: "Arthur the aardvark's little sister is named D.W.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "TV",
		s: "Blossom starred Mayim Bialik, who later played Amy on The Big Bang Theory.",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "TV",
		s: "Steve Harvey hosted Family Feud before he hosted The Steve Harvey Show.",
		t: false,
		why: "Fib. The Steve Harvey Show sitcom (1996) came long before he hosted Family Feud (2010).",
		v: 400
	},
	{
		cat: "Movies",
		s: "Titanic was the first film to earn over $1 billion worldwide.",
		t: true,
		why: "Fact, in 1998.",
		v: 400
	},
	{
		cat: "Movies",
		s: "In Home Alone, Kevin's family flew to London for Christmas.",
		t: false,
		why: "Fib. They flew to Paris.",
		v: 200
	},
	{
		cat: "Movies",
		s: "Toy Story was the first fully computer-animated feature film.",
		t: true,
		why: "Fact, 1995.",
		v: 200
	},
	{
		cat: "Movies",
		s: "Tom Hanks voiced Buzz Lightyear.",
		t: false,
		why: "Fib. Tim Allen voiced Buzz. Tom Hanks voiced Woody.",
		v: 200
	},
	{
		cat: "Movies",
		s: "Will Smith turned down the role of Neo in The Matrix.",
		t: true,
		why: "Fact. He chose Wild Wild West instead.",
		v: 400
	},
	{
		cat: "Movies",
		s: "Friday was co-written by Ice Cube.",
		t: true,
		why: "Fact. He co-wrote it with DJ Pooh.",
		v: 400
	},
	{
		cat: "Movies",
		s: "In Coming to America, Prince Akeem is from the African nation of Zamunda.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Movies",
		s: "Eddie Murphy played only one character in Coming to America.",
		t: false,
		why: "Fib. He played four: Akeem, Clarence the barber, Saul and singer Randy Watson.",
		v: 200
	},
	{
		cat: "Movies",
		s: "In The Lion King, Simba's best friends are Timon, a warthog, and Pumbaa, a meerkat.",
		t: false,
		why: "Fib. It's the other way around: Timon is the meerkat, Pumbaa the warthog.",
		v: 400
	},
	{
		cat: "Movies",
		s: "Jurassic Park was directed by Steven Spielberg.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Movies",
		s: "Forrest Gump's famous line is \"Life is like a box of chocolates.\"",
		t: true,
		why: "Fact. \"My mama always said life was like a box of chocolates.\"",
		v: 200
	},
	{
		cat: "Movies",
		s: "Space Jam's villains were called the Toonstars.",
		t: false,
		why: "Fib. They were the Monstars.",
		v: 200
	},
	{
		cat: "Movies",
		s: "In Men in Black, Will Smith plays Agent K.",
		t: false,
		why: "Fib. Will Smith is Agent J. Tommy Lee Jones is Agent K.",
		v: 200
	},
	{
		cat: "Movies",
		s: "Love & Basketball starred Sanaa Lathan and Omar Epps.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Movies",
		s: "Set It Off starred Queen Latifah, Jada Pinkett, Vivica A. Fox and Kimberly Elise.",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "Movies",
		s: "Boyz n the Hood was directed by Spike Lee.",
		t: false,
		why: "Fib. It was directed by John Singleton.",
		v: 400
	},
	{
		cat: "Movies",
		s: "The first Bad Boys movie was directed by Michael Bay.",
		t: true,
		why: "Fact. It was his first feature film.",
		v: 600
	},
	{
		cat: "Movies",
		s: "In Clueless, Cher's best friend is named Dionne.",
		t: true,
		why: "Fact, named after a singer.",
		v: 400
	},
	{
		cat: "Movies",
		s: "Shrek was voiced by Mike Myers.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Movies",
		s: "Donkey in Shrek was voiced by Chris Rock.",
		t: false,
		why: "Fib. Eddie Murphy voiced Donkey.",
		v: 200
	},
	{
		cat: "Movies",
		s: "In Finding Nemo, Dory is voiced by Ellen DeGeneres.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Movies",
		s: "Mean Girls was written by Tina Fey.",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "Movies",
		s: "Barbershop is set on the South Side of Chicago.",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "Movies",
		s: "Heath Ledger won a posthumous Oscar for playing the Joker in The Dark Knight.",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "Movies",
		s: "Iron Man came out after The Avengers.",
		t: false,
		why: "Fib. Iron Man (2008) launched the MCU, four years before The Avengers.",
		v: 200
	},
	{
		cat: "Movies",
		s: "Black Panther was the first superhero film nominated for Best Picture.",
		t: true,
		why: "Fact, at the 2019 Oscars.",
		v: 600
	},
	{
		cat: "Movies",
		s: "In The Matrix, Neo takes the blue pill.",
		t: false,
		why: "Fib. He takes the red pill.",
		v: 200
	},
	{
		cat: "Movies",
		s: "House Party starred the duo Kid 'n Play.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Movies",
		s: "Independence Day's aliens were defeated by a computer virus.",
		t: true,
		why: "Fact. Jeff Goldblum uploaded it from a laptop.",
		v: 400
	},
	{
		cat: "Movies",
		s: "The Bodyguard soundtrack is one of the best-selling albums of all time.",
		t: true,
		why: "Fact. Over 45 million copies worldwide.",
		v: 400
	},
	{
		cat: "Movies",
		s: "Waiting to Exhale was based on a novel by Terry McMillan.",
		t: true,
		why: "Fact.",
		v: 600
	},
	{
		cat: "Movies",
		s: "In Aladdin, the Genie was voiced by Eddie Murphy.",
		t: false,
		why: "Fib. Robin Williams voiced the Genie.",
		v: 200
	},
	{
		cat: "Movies",
		s: "Tyler Perry's first Madea movie was Madea's Family Reunion.",
		t: false,
		why: "Fib. It was Diary of a Mad Black Woman (2005).",
		v: 400
	},
	{
		cat: "Music",
		s: "\"Ice Ice Baby\" samples Queen and David Bowie's \"Under Pressure.\"",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "Music",
		s: "MC Hammer's \"U Can't Touch This\" samples Rick James's \"Super Freak.\"",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "Music",
		s: "Boyz II Men were from Philadelphia.",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "Music",
		s: "Destiny's Child got its name from a passage in the Book of Isaiah.",
		t: true,
		why: "Fact. They took it from Isaiah.",
		v: 600
	},
	{
		cat: "Music",
		s: "Lauryn Hill won five Grammys in one night for The Miseducation of Lauryn Hill.",
		t: true,
		why: "Fact, a record for a woman at the time (1999).",
		v: 400
	},
	{
		cat: "Music",
		s: "Michael Jackson first moonwalked on TV during \"Thriller.\"",
		t: false,
		why: "Fib. He debuted it during \"Billie Jean\" on Motown 25 in 1983.",
		v: 400
	},
	{
		cat: "Music",
		s: "Whitney Houston's \"I Will Always Love You\" was originally written and recorded by Dolly Parton.",
		t: true,
		why: "Fact, in 1974.",
		v: 200
	},
	{
		cat: "Music",
		s: "Mariah Carey's \"All I Want for Christmas Is You\" first hit No. 1 on the Hot 100 in 1994.",
		t: false,
		why: "Fib. It first reached No. 1 in December 2019, 25 years later.",
		v: 600
	},
	{
		cat: "Music",
		s: "Snoop Dogg's debut album was Doggystyle.",
		t: true,
		why: "Fact, 1993.",
		v: 200
	},
	{
		cat: "Music",
		s: "Tupac and Biggie were both signed to Death Row Records.",
		t: false,
		why: "Fib. Tupac signed with Death Row; Biggie was on Bad Boy.",
		v: 200
	},
	{
		cat: "Music",
		s: "Jay-Z's debut album was Reasonable Doubt.",
		t: true,
		why: "Fact, 1996.",
		v: 400
	},
	{
		cat: "Music",
		s: "The Fugees were Lauryn Hill, Wyclef Jean and Pras.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Music",
		s: "Britney Spears and Justin Timberlake were both on The All-New Mickey Mouse Club.",
		t: true,
		why: "Fact. So were Christina Aguilera and Ryan Gosling.",
		v: 400
	},
	{
		cat: "Music",
		s: "Beyoncé's \"Crazy in Love\" features Kanye West.",
		t: false,
		why: "Fib. It features Jay-Z.",
		v: 200
	},
	{
		cat: "Music",
		s: "OutKast is from Houston.",
		t: false,
		why: "Fib. OutKast is from Atlanta.",
		v: 200
	},
	{
		cat: "Music",
		s: "Usher's album Confessions sold over a million copies in its first week.",
		t: true,
		why: "Fact, about 1.1 million in 2004.",
		v: 400
	},
	{
		cat: "Music",
		s: "Kanye West's first album was The College Dropout.",
		t: true,
		why: "Fact, 2004.",
		v: 200
	},
	{
		cat: "Music",
		s: "Rihanna is from Jamaica.",
		t: false,
		why: "Fib. Rihanna is from Barbados.",
		v: 200
	},
	{
		cat: "Music",
		s: "Sean Paul is from Jamaica.",
		t: true,
		why: "Fact, Kingston.",
		v: 200
	},
	{
		cat: "Music",
		s: "Bob Marley's band was called the Wailers.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Music",
		s: "Shaggy's \"It Wasn't Me\" features Rayvon.",
		t: false,
		why: "Fib. \"It Wasn't Me\" features Rikrok. Rayvon is on \"Angel.\"",
		v: 600
	},
	{
		cat: "Music",
		s: "Run-DMC was from Brooklyn.",
		t: false,
		why: "Fib. Run-DMC was from Hollis, Queens.",
		v: 400
	},
	{
		cat: "Music",
		s: "\"Rapper's Delight\" by the Sugarhill Gang came out in the 1980s.",
		t: false,
		why: "Fib. It came out in 1979.",
		v: 400
	},
	{
		cat: "Music",
		s: "Prince changed his name to an unpronounceable symbol in the 1990s.",
		t: true,
		why: "Fact, in 1993.",
		v: 200
	},
	{
		cat: "Music",
		s: "Milli Vanilli actually sang on their own hit records.",
		t: false,
		why: "Fib. Other singers did the vocals; they lip-synced.",
		v: 200
	},
	{
		cat: "Music",
		s: "Salt-N-Pepa's \"Push It\" was originally a B-side.",
		t: true,
		why: "Fact. It was the B-side to \"Tramp.\"",
		v: 600
	},
	{
		cat: "Tech",
		s: "The original Game Boy screen showed games in green and black.",
		t: true,
		why: "Fact, on a greenish screen.",
		v: 200
	},
	{
		cat: "Tech",
		s: "Super Mario 64 was a launch game for the Nintendo 64.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Tech",
		s: "Sonic the Hedgehog was created by Nintendo.",
		t: false,
		why: "Fib. Sonic is Sega's mascot.",
		v: 200
	},
	{
		cat: "Tech",
		s: "Pikachu is an Electric-type Pokémon.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Tech",
		s: "In Pokémon Red and Blue, the Pokédex had 251 Pokémon.",
		t: false,
		why: "Fib. Red and Blue had 151. Gold and Silver brought it to 251.",
		v: 400
	},
	{
		cat: "Tech",
		s: "The first iPod could hold about 1,000 songs.",
		t: true,
		why: "Fact. \"1,000 songs in your pocket.\"",
		v: 200
	},
	{
		cat: "Tech",
		s: "The first iPhone had a physical keyboard.",
		t: false,
		why: "Fib. It famously had no physical keyboard, only a touchscreen.",
		v: 200
	},
	{
		cat: "Tech",
		s: "Google's original name was BackRub.",
		t: true,
		why: "Fact.",
		v: 600
	},
	{
		cat: "Tech",
		s: "Facebook was first only for Harvard students.",
		t: true,
		why: "Fact, in 2004.",
		v: 200
	},
	{
		cat: "Tech",
		s: "MySpace's co-founder Tom was automatically everyone's first friend.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Tech",
		s: "The PlayStation 2 could play DVDs.",
		t: true,
		why: "Fact. It helped sell DVD players to many homes.",
		v: 200
	},
	{
		cat: "Tech",
		s: "The Tamagotchi was invented in the United States.",
		t: false,
		why: "Fib. It came from Bandai in Japan (1996).",
		v: 400
	},
	{
		cat: "Tech",
		s: "Napster was co-founded by Shawn Fanning.",
		t: true,
		why: "Fact, with Sean Parker.",
		v: 600
	},
	{
		cat: "Tech",
		s: "AOL's famous greeting was \"You've got mail!\"",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Tech",
		s: "The Nokia 3310 came with the game Pac-Man built in.",
		t: false,
		why: "Fib. It came with Snake II.",
		v: 200
	},
	{
		cat: "Tech",
		s: "Duck Hunt for the NES used a light gun called the Zapper.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Tech",
		s: "The Nintendo Virtual Boy showed games in full color.",
		t: false,
		why: "Fib. It showed only red and black.",
		v: 400
	},
	{
		cat: "Tech",
		s: "Tetris was created in the Soviet Union.",
		t: true,
		why: "Fact, by Alexey Pajitnov in 1984.",
		v: 400
	},
	{
		cat: "Tech",
		s: "The Sega Dreamcast had a built-in modem for online play.",
		t: true,
		why: "Fact.",
		v: 600
	},
	{
		cat: "Tech",
		s: "Windows 95 introduced the Start button.",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "Tech",
		s: "The BlackBerry was made by a Japanese company.",
		t: false,
		why: "Fib. BlackBerry was made by Research In Motion, a Canadian company.",
		v: 400
	},
	{
		cat: "Tech",
		s: "Y2K made most of the world's computers stop working on January 1, 2000.",
		t: false,
		why: "Fib. Very few major problems happened.",
		v: 200
	},
	{
		cat: "Sports",
		s: "Michael Jordan played minor-league baseball for the Chicago White Sox organization.",
		t: true,
		why: "Fact, the Birmingham Barons in 1994.",
		v: 200
	},
	{
		cat: "Sports",
		s: "The Chicago Bulls won six championships in the 1990s.",
		t: true,
		why: "Fact: 1991–93 and 1996–98.",
		v: 200
	},
	{
		cat: "Sports",
		s: "Michael Jordan wore No. 45 when he first came back in 1995.",
		t: true,
		why: "Fact. He switched back to 23 during the playoffs.",
		v: 400
	},
	{
		cat: "Sports",
		s: "Shaquille O'Neal was drafted by the Los Angeles Lakers.",
		t: false,
		why: "Fib. Shaq was drafted by the Orlando Magic in 1992.",
		v: 200
	},
	{
		cat: "Sports",
		s: "Kobe Bryant was drafted by the Charlotte Hornets.",
		t: true,
		why: "Fact. He was traded to the Lakers on draft night in 1996.",
		v: 400
	},
	{
		cat: "Sports",
		s: "LeBron James went straight from high school to the NBA.",
		t: true,
		why: "Fact, St. Vincent–St. Mary in Akron.",
		v: 200
	},
	{
		cat: "Sports",
		s: "Allen Iverson played college ball at Georgetown.",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "Sports",
		s: "Tiger Woods was 21 when he won his first Masters.",
		t: true,
		why: "Fact, in 1997.",
		v: 400
	},
	{
		cat: "Sports",
		s: "Serena Williams won her first Grand Slam before Venus did.",
		t: true,
		why: "Fact. Serena won the 1999 US Open; Venus won Wimbledon in 2000.",
		v: 600
	},
	{
		cat: "Sports",
		s: "The 1992 Dream Team lost one game at the Barcelona Olympics.",
		t: false,
		why: "Fib. They went undefeated, winning by about 44 points a game.",
		v: 400
	},
	{
		cat: "Sports",
		s: "Usain Bolt is from Jamaica.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Sports",
		s: "The Jamaican bobsled team competed at the 1988 Winter Olympics.",
		t: true,
		why: "Fact, in Calgary. It inspired Cool Runnings.",
		v: 200
	},
	{
		cat: "Sports",
		s: "Mike Tyson bit Evander Holyfield's ear in their first fight.",
		t: false,
		why: "Fib. It happened in their 1997 rematch.",
		v: 400
	},
	{
		cat: "Sports",
		s: "The Super Bowl Shuffle was recorded by the New York Giants.",
		t: false,
		why: "Fib. The 1985 Chicago Bears recorded it.",
		v: 200
	},
	{
		cat: "Sports",
		s: "Wayne Gretzky was nicknamed \"The Great One.\"",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Sports",
		s: "Michael Phelps won eight gold medals at the 2008 Beijing Olympics.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Food",
		s: "Dunkaroos came with a frosting dip.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Food",
		s: "Crystal Pepsi was a clear cola.",
		t: true,
		why: "Fact, 1992.",
		v: 200
	},
	{
		cat: "Food",
		s: "Gushers were made by Kellogg's.",
		t: false,
		why: "Fib. Gushers were made by Betty Crocker (General Mills).",
		v: 600
	},
	{
		cat: "Food",
		s: "Surge soda was made by Coca-Cola.",
		t: true,
		why: "Fact. It was Coke's answer to Mountain Dew.",
		v: 400
	},
	{
		cat: "Food",
		s: "Fruit by the Foot rolls were about three feet long.",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "Food",
		s: "Lunchables were introduced by Oscar Mayer.",
		t: true,
		why: "Fact, in 1988.",
		v: 400
	},
	{
		cat: "Food",
		s: "Hi-C Ecto Cooler was a Ghostbusters tie-in drink.",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "Food",
		s: "Jolly Ranchers were first made in Colorado.",
		t: true,
		why: "Fact, in Golden, Colorado.",
		v: 600
	},
	{
		cat: "Toys",
		s: "Furbies could \"learn\" English over time.",
		t: true,
		why: "Fact, at least they started speaking more English the longer you played.",
		v: 200
	},
	{
		cat: "Toys",
		s: "Beanie Babies were made by Mattel.",
		t: false,
		why: "Fib. Beanie Babies were made by Ty Inc.",
		v: 400
	},
	{
		cat: "Toys",
		s: "Tickle Me Elmo said \"That tickles!\" when squeezed.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Toys",
		s: "Pogs started as milk-bottle caps in Hawaii.",
		t: true,
		why: "Fact.",
		v: 600
	},
	{
		cat: "Toys",
		s: "The Super Soaker was invented by a NASA engineer.",
		t: true,
		why: "Fact, Lonnie Johnson.",
		v: 400
	},
	{
		cat: "Toys",
		s: "Polly Pocket started as a toy from Hasbro.",
		t: false,
		why: "Fib. Polly Pocket was created in the UK by Bluebird Toys; Mattel bought it later.",
		v: 600
	},
	{
		cat: "Toys",
		s: "Bop It told you to \"Bop it, twist it, pull it.\"",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Toys",
		s: "Slap bracelets were banned at some schools.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Toys",
		s: "Lite-Brite used colored pegs that glowed.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Style",
		s: "JNCO jeans were known for extremely skinny legs.",
		t: false,
		why: "Fib. JNCO jeans were known for extremely wide legs.",
		v: 200
	},
	{
		cat: "Style",
		s: "\"The Rachel\" haircut came from Friends.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "Style",
		s: "Air Jordan 1s were once \"banned\" by the NBA, and Nike used it in ads.",
		t: true,
		why: "Fact. Nike paid fines and ran the \"Banned\" ad.",
		v: 400
	},
	{
		cat: "Style",
		s: "Timberland boots were first made in Colorado.",
		t: false,
		why: "Fib. Timberland is a New Hampshire company.",
		v: 600
	},
	{
		cat: "Style",
		s: "Cross Colours was a Black-owned clothing brand of the early '90s.",
		t: true,
		why: "Fact, worn on The Fresh Prince and In Living Color.",
		v: 400
	},
	{
		cat: "Style",
		s: "FUBU stands for \"For Us, By Us.\"",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "World",
		s: "Nelson Mandela spent 27 years in prison.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "World",
		s: "The Berlin Wall fell in 1991.",
		t: false,
		why: "Fib. It fell in November 1989.",
		v: 200
	},
	{
		cat: "World",
		s: "Jamaica gained independence from Britain in 1962.",
		t: true,
		why: "Fact, August 6, 1962.",
		v: 200
	},
	{
		cat: "World",
		s: "Kingston is the capital of Jamaica.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "World",
		s: "Montego Bay is the capital of Jamaica.",
		t: false,
		why: "Fib. Kingston is the capital.",
		v: 200
	},
	{
		cat: "World",
		s: "The euro became a physical currency in 2002.",
		t: true,
		why: "Fact.",
		v: 400
	},
	{
		cat: "World",
		s: "Pluto was reclassified as a dwarf planet in 2006.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "World",
		s: "The Hubble Space Telescope's first pictures were blurry because of a mirror flaw.",
		t: true,
		why: "Fact. Astronauts fixed it in 1993.",
		v: 600
	},
	{
		cat: "World",
		s: "Hurricane Katrina hit in 2005.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "World",
		s: "New Jersey is called the Garden State.",
		t: true,
		why: "Fact.",
		v: 200
	},
	{
		cat: "World",
		s: "Paterson, New Jersey is home to the Great Falls.",
		t: true,
		why: "Fact, one of the largest waterfalls in the eastern US.",
		v: 400
	},
	{
		cat: "World",
		s: "Hackensack is the county seat of Bergen County, New Jersey.",
		t: true,
		why: "Fact.",
		v: 600
	},
	{
		cat: "World",
		s: "Hackensack is in Passaic County.",
		t: false,
		why: "Fib. Hackensack is in Bergen County. Paterson is in Passaic County.",
		v: 400
	}
];
// src/games/factfib/rules.ts
var CARD_OPTIONS = [10, 20];
var cardOf = (s) => CARDS[s.deck[s.idx]];
var sudden = (s) => s.idx >= s.total;
function buildDeck(n, rng) {
	const ids = CARDS.map((_, i) => i);
	const fibs = shuffle$2(ids.filter((i) => !CARDS[i].t), rng);
	const facts = shuffle$2(ids.filter((i) => CARDS[i].t), rng);
	const nFibs = Math.min(fibs.length, Math.round(n * (.4 + rng() * .2)));
	const match = shuffle$2([...fibs.slice(0, nFibs), ...facts.slice(0, n - nFibs)], rng);
	const spare = shuffle$2(ids.filter((i) => !match.includes(i)), rng);
	return [...match, ...spare];
}
function createState$8(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Fact or Fib needs 2–4 players");
	const total = CARD_OPTIONS.includes(options.cards) ? options.cards : 10;
	const seats = Array.from({ length: players }, (_, i) => i);
	return {
		players,
		deck: buildDeck(total, rng),
		total,
		idx: 0,
		inPlay: seats,
		picks: seats.map(() => null),
		order: [],
		scores: seats.map(() => 0),
		last: null,
		result: { kind: "playing" }
	};
}
var waiting = (s) => s.inPlay.filter((i) => !s.order.includes(i));
function leaders(scores, among) {
	const best = Math.max(...among.map((i) => scores[i]));
	return among.filter((i) => scores[i] === best);
}
function reveal(s, events) {
	const card = cardOf(s);
	const gains = s.scores.map(() => 0);
	for (const i of s.inPlay) {
		const p = s.picks[i];
		if (p !== null && p !== void 0) gains[i] = p === card.t ? card.v : -card.v / 2;
	}
	const fastest = s.order.find((i) => s.picks[i] === card.t) ?? null;
	if (fastest !== null) gains[fastest] += card.v / 2;
	const scores = s.scores.map((n, i) => n + gains[i]);
	const last = {
		card: s.deck[s.idx],
		picks: [...s.picks],
		gains,
		fastest,
		sudden: sudden(s)
	};
	events.push({
		kind: "reveal",
		fact: card.t,
		fastest: fastest ?? void 0
	});
	const idx = s.idx + 1;
	const base = {
		...s,
		scores,
		last,
		idx,
		picks: s.picks.map(() => null),
		order: []
	};
	if (idx >= s.total) {
		const top = leaders(scores, idx > s.total ? s.inPlay : s.inPlay.map((_, i) => i));
		if (top.length === 1 || idx >= s.deck.length) {
			events.push({
				kind: "win",
				winners: top
			});
			return {
				...base,
				idx: s.idx,
				result: {
					kind: "won",
					winners: top
				}
			};
		}
		if (idx === s.total) events.push({
			kind: "sudden",
			seats: top
		});
		return {
			...base,
			inPlay: top
		};
	}
	return base;
}
function legalMoves$7(s, seat) {
	return canMove$1(s, seat) ? [{
		kind: "call",
		fact: true
	}, {
		kind: "call",
		fact: false
	}] : [];
}
/** Everyone still to call this card may call at once. */
function canMove$1(s, seat) {
	return s.result.kind === "playing" && s.inPlay.includes(seat) && !s.order.includes(seat);
}
function applyMove$10(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!canMove$1(state, seat)) throw new Error("You already called this one.");
	if (move?.kind !== "call" || typeof move.fact !== "boolean") throw new Error("Call Fact or Fib.");
	const picks = state.picks.map((p, i) => i === seat ? move.fact : p);
	const s = {
		...state,
		picks,
		order: [...state.order, seat]
	};
	const events = [{
		kind: "locked",
		seat
	}];
	return {
		state: waiting(s).length === 0 ? reveal(s, events) : s,
		events
	};
}
/** Time is up for this card: anyone who has not called gets nothing, and it is revealed. */
function onTimeout$7(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	return {
		state: reveal(state, events),
		events
	};
}
/** The computer "knows" the answer some of the time. */
function chooseMove$8(s, _seat, level, rng) {
	return {
		kind: "call",
		fact: rng() < (level === "simple" ? .55 : .78) ? cardOf(s).t : !cardOf(s).t
	};
}
var factFibRules = {
	id: "factfib",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$8(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? waiting(s)[0] ?? null : null,
	canMove: canMove$1,
	turnKey: (s) => `${s.idx}`,
	legalMoves: legalMoves$7,
	applyMove: (s, seat, move) => applyMove$10(s, seat, move),
	onTimeout: (s) => onTimeout$7(s),
	status: (s) => s.result,
	chooseMove: chooseMove$8
};
/** Hide other players' calls until the reveal. */
function redactFactFib(s, seat, over) {
	if (over) return s;
	return {
		...s,
		picks: s.picks.map((p, i) => i === seat ? p : null)
	};
}
// src/games/hangman/words.ts
/** Hangman words: single words, A–Z only, family friendly. */
var WORD_CATEGORIES = {
	Animals: [
		"GIRAFFE",
		"ELEPHANT",
		"PENGUIN",
		"KANGAROO",
		"DOLPHIN",
		"OCTOPUS",
		"CHEETAH",
		"HAMSTER",
		"FLAMINGO",
		"TORTOISE",
		"GORILLA",
		"SQUIRREL",
		"PEACOCK",
		"RACCOON",
		"BUTTERFLY",
		"CROCODILE",
		"ZEBRA",
		"JAGUAR",
		"LOBSTER",
		"HEDGEHOG",
		"PARROT",
		"BUFFALO",
		"MONKEY",
		"RABBIT",
		"TURTLE",
		"WALRUS",
		"PANTHER",
		"JELLYFISH",
		"SCORPION",
		"MOOSE"
	],
	Food: [
		"PANCAKE",
		"SPAGHETTI",
		"BURRITO",
		"AVOCADO",
		"PINEAPPLE",
		"CUPCAKE",
		"PRETZEL",
		"LASAGNA",
		"MANGO",
		"POPCORN",
		"SANDWICH",
		"BROCCOLI",
		"WAFFLE",
		"NOODLES",
		"CHEESECAKE",
		"COCONUT",
		"OATMEAL",
		"DUMPLING",
		"TORTILLA",
		"BLUEBERRY",
		"CORNBREAD",
		"PLANTAIN",
		"MACARONI",
		"PUMPKIN",
		"BISCUIT",
		"MEATBALL",
		"LEMONADE",
		"CINNAMON",
		"PEPPERONI",
		"PATTY"
	],
	"Around the house": [
		"BLANKET",
		"TOASTER",
		"MICROWAVE",
		"PILLOW",
		"CURTAIN",
		"BATHTUB",
		"STAIRCASE",
		"BOOKSHELF",
		"DOORBELL",
		"TELEVISION",
		"REFRIGERATOR",
		"LAUNDRY",
		"MATTRESS",
		"CARPET",
		"CHIMNEY",
		"FLASHLIGHT",
		"CALENDAR",
		"TOOTHBRUSH",
		"VACUUM",
		"WINDOW",
		"KETTLE",
		"LAMPSHADE",
		"HAIRBRUSH",
		"MAILBOX",
		"GARAGE",
		"BASEMENT",
		"DRAWER",
		"SPATULA",
		"BLENDER",
		"REMOTE"
	],
	Sports: [
		"BASKETBALL",
		"FOOTBALL",
		"SOCCER",
		"BASEBALL",
		"TENNIS",
		"VOLLEYBALL",
		"SWIMMING",
		"BOXING",
		"CRICKET",
		"HOCKEY",
		"GYMNASTICS",
		"BOWLING",
		"SKATEBOARD",
		"MARATHON",
		"REFEREE",
		"TOUCHDOWN",
		"GOALKEEPER",
		"DUNK",
		"WRESTLING",
		"SURFING",
		"TRAMPOLINE",
		"BADMINTON",
		"ARCHERY",
		"SNOWBOARD",
		"CHAMPION",
		"STADIUM",
		"WHISTLE",
		"TROPHY",
		"SPRINT",
		"HURDLES"
	],
	Places: [
		"JAMAICA",
		"LIBRARY",
		"AIRPORT",
		"HOSPITAL",
		"MUSEUM",
		"BAKERY",
		"VOLCANO",
		"DESERT",
		"ISLAND",
		"JUNGLE",
		"CASTLE",
		"LIGHTHOUSE",
		"FACTORY",
		"PLAYGROUND",
		"AQUARIUM",
		"BARBERSHOP",
		"SUPERMARKET",
		"WATERFALL",
		"CANYON",
		"GALAXY",
		"RESTAURANT",
		"CLASSROOM",
		"STATION",
		"HARBOR",
		"MOUNTAIN",
		"BRIDGE",
		"CAMPSITE",
		"BEACH",
		"PYRAMID",
		"TEMPLE"
	],
	"Things that go": [
		"BICYCLE",
		"HELICOPTER",
		"SUBMARINE",
		"MOTORCYCLE",
		"AIRPLANE",
		"TRACTOR",
		"SCOOTER",
		"AMBULANCE",
		"ROCKET",
		"SAILBOAT",
		"TAXICAB",
		"TRUCK",
		"CANOE",
		"SKATES",
		"MINIVAN",
		"BULLDOZER",
		"FIRETRUCK",
		"JETSKI",
		"SNOWMOBILE",
		"BALLOON",
		"TRAIN",
		"WAGON",
		"KAYAK",
		"GLIDER",
		"SPACESHIP",
		"TROLLEY",
		"FERRY",
		"LIMOUSINE",
		"UNICYCLE",
		"SLED"
	]
};
Object.keys(WORD_CATEGORIES);
var ALL_WORDS = Object.values(WORD_CATEGORIES).flat();
var ROUND_OPTIONS = [3, 5];
var LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
function pickWord(used, rng) {
	const pool = Object.entries(WORD_CATEGORIES).flatMap(([category, words]) => words.filter((w) => !used.includes(w)).map((word) => ({
		category,
		word
	})));
	return pool[randomInt(rng, pool.length)];
}
var hiddenCount = (s) => [...s.word].filter((c) => !s.guessed.includes(c)).length;
/** The word as everyone sees it: called letters shown, the rest blank. */
var pattern = (s) => [...s.word].map((c) => s.guessed.includes(c) ? c : "_");
function createState$7(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Hangman needs 2–4 players");
	const rounds = ROUND_OPTIONS.includes(options.rounds) ? options.rounds : 3;
	const { category, word } = pickWord([], rng);
	return {
		players,
		rounds,
		round: 1,
		category,
		word,
		guessed: [],
		misses: 0,
		scores: Array(players).fill(0),
		turn: 0,
		used: [word],
		lastRound: null,
		result: { kind: "playing" }
	};
}
function endRound$2(s, solver, events, rng) {
	const lastRound = {
		word: s.word,
		solver,
		round: s.round
	};
	events.push({
		kind: "round",
		seat: solver ?? void 0,
		word: s.word
	});
	if (s.round >= s.rounds) {
		const best = Math.max(...s.scores);
		const winners = s.scores.flatMap((n, i) => n === best ? [i] : []);
		events.push({
			kind: "win",
			winners
		});
		return {
			...s,
			lastRound,
			guessed: [...LETTERS],
			result: {
				kind: "won",
				winners
			}
		};
	}
	const { category, word } = pickWord(s.used, rng);
	return {
		...s,
		lastRound,
		category,
		word,
		used: [...s.used, word],
		guessed: [],
		misses: 0,
		round: s.round + 1,
		turn: s.round % s.players
	};
}
function legalMoves$6(s, seat) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	return [...LETTERS].filter((l) => !s.guessed.includes(l)).map((letter) => ({
		kind: "letter",
		letter
	}));
}
var next = (s) => (s.turn + 1) % s.players;
function applyMove$9(state, seat, move, rng) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("not your turn");
	const events = [];
	if (move?.kind === "letter") {
		const letter = String(move.letter).toUpperCase();
		if (!LETTERS.includes(letter) || letter.length !== 1) throw new Error("Pick a letter A to Z.");
		if (state.guessed.includes(letter)) throw new Error("That letter was already called.");
		const hits = [...state.word].filter((c) => c === letter).length;
		const guessed = [...state.guessed, letter];
		events.push({
			kind: hits ? "hit" : "miss",
			seat,
			letter,
			count: hits
		});
		if (hits) {
			const scores = state.scores.map((n, i) => i === seat ? n + hits : n);
			const s = {
				...state,
				guessed,
				scores
			};
			if (hiddenCount(s) === 0) return {
				state: endRound$2({
					...s,
					scores: scores.map((n, i) => i === seat ? n + 3 : n)
				}, seat, events, rng),
				events
			};
			return {
				state: s,
				events
			};
		}
		const s = {
			...state,
			guessed,
			misses: state.misses + 1
		};
		return {
			state: s.misses >= 6 ? endRound$2(s, null, events, rng) : {
				...s,
				turn: next(s)
			},
			events
		};
	}
	if (move?.kind === "solve") {
		const guess = String(move.word ?? "").toUpperCase().replace(/[^A-Z]/g, "");
		if (!guess) throw new Error("Type the word to solve.");
		if (guess === state.word) {
			const bonus = 5 + hiddenCount(state);
			events.push({
				kind: "solved",
				seat,
				bonus
			});
			const scores = state.scores.map((n, i) => i === seat ? n + bonus : n);
			return {
				state: endRound$2({
					...state,
					scores
				}, seat, events, rng),
				events
			};
		}
		events.push({
			kind: "wrong",
			seat
		});
		const s = {
			...state,
			misses: state.misses + 1
		};
		return {
			state: s.misses >= 6 ? endRound$2(s, null, events, rng) : {
				...s,
				turn: next(s)
			},
			events
		};
	}
	throw new Error("Unknown move");
}
/** Time ran out: the turn passes, with no miss. */
function onTimeout$6(state, seat) {
	if (seat !== state.turn || state.result.kind !== "playing") return {
		state,
		events: []
	};
	return {
		state: {
			...state,
			turn: next(state)
		},
		events: []
	};
}
var FREQUENCY = "EAIONRTSLCUDPMHGBFYWKVXZJQ";
function candidates(s) {
	const shown = pattern(s);
	const missed = s.guessed.filter((l) => !shown.includes(l));
	return (WORD_CATEGORIES[s.category] ?? ALL_WORDS).filter((w) => w.length === shown.length && [...w].every((c, i) => shown[i] === "_" ? !s.guessed.includes(c) : c === shown[i]) && !missed.some((l) => w.includes(l)));
}
function chooseMove$7(s, seat, level, rng) {
	const open = legalMoves$6(s, seat).map((m) => m.letter);
	if (open.length === 0) throw new Error("no legal moves");
	if (level === "simple") {
		const common = FREQUENCY.split("").filter((l) => open.includes(l)).slice(0, 8);
		const from = rng() < .7 && common.length ? common : open;
		return {
			kind: "letter",
			letter: from[randomInt(rng, from.length)]
		};
	}
	const words = candidates(s);
	if (words.length === 1) return {
		kind: "solve",
		word: words[0]
	};
	if (words.length > 1) {
		const counts = open.map((l) => words.filter((w) => w.includes(l)).length);
		const best = Math.max(...counts);
		if (best > 0) {
			const top = open.filter((_, i) => counts[i] === best);
			return {
				kind: "letter",
				letter: top[randomInt(rng, top.length)]
			};
		}
	}
	return {
		kind: "letter",
		letter: FREQUENCY.split("").find((l) => open.includes(l)) ?? open[0]
	};
}
var hangmanRules = {
	id: "hangman",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$7(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: legalMoves$6,
	applyMove: applyMove$9,
	onTimeout: onTimeout$6,
	status: (s) => s.result,
	chooseMove: chooseMove$7
};
/** Everyone sees the word only as blanks and called letters until it is over. */
function redactHangman(s, over) {
	if (over || s.result.kind !== "playing") return s;
	return {
		...s,
		word: pattern(s).join(""),
		used: s.used.slice(0, -1)
	};
}
// src/games/bingo/rules.ts
var PATTERNS = [
	"line",
	"corners",
	"full"
];
var DAUBS = ["auto", "self"];
function makeCard(rng) {
	const columns = Array.from({ length: 5 }, (_, c) => shuffle$2(Array.from({ length: 15 }, (_, i) => c * 15 + i + 1), rng).slice(0, 5));
	const card = Array.from({ length: 25 }, (_, i) => columns[i % 5][Math.floor(i / 5)]);
	card[12] = 0;
	return card;
}
var SHAPES = {
	line: [
		...Array.from({ length: 5 }, (_, r) => [
			0,
			1,
			2,
			3,
			4
		].map((c) => r * 5 + c)),
		...Array.from({ length: 5 }, (_, c) => [
			0,
			1,
			2,
			3,
			4
		].map((r) => r * 5 + c)),
		[
			0,
			6,
			12,
			18,
			24
		],
		[
			4,
			8,
			12,
			16,
			20
		]
	],
	corners: [[
		0,
		4,
		20,
		24
	]],
	full: [Array.from({ length: 25 }, (_, i) => i)]
};
var isMarked = (called, n) => n === 0 || called.includes(n);
/** Fewest squares this card still needs for the pattern (0 = bingo). */
function needs(card, called, pattern) {
	return Math.min(...SHAPES[pattern].map((shape) => shape.filter((i) => !isMarked(called, card[i])).length));
}
function createState$6(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Bingo needs 2–4 players");
	const pattern = PATTERNS.includes(options.pattern) ? options.pattern : "line";
	const daub = DAUBS.includes(options.daub) ? options.daub : "auto";
	return {
		players,
		pattern,
		cards: Array.from({ length: players }, () => makeCard(rng)),
		called: [],
		turn: 0,
		daub,
		falseAt: Array.from({ length: players }, () => null),
		result: { kind: "playing" }
	};
}
/** May this seat call "Bingo!" right now? */
var canClaim = (s, seat) => s.daub === "self" && s.result.kind === "playing" && s.falseAt[seat] !== s.called.length;
/** The caller calls; when marking it yourself, anyone may call Bingo at any time. */
function canMove(s, seat) {
	return s.result.kind === "playing" && (seat === s.turn || s.daub === "self" && seat >= 0 && seat < s.players);
}
function legalMoves$5(s, seat) {
	if (s.result.kind !== "playing") return [];
	const moves = seat === s.turn && s.called.length < 75 ? [{ kind: "call" }] : [];
	if (canClaim(s, seat) && needs(s.cards[seat], s.called, s.pattern) === 0) moves.unshift({ kind: "bingo" });
	return moves;
}
function applyMove$8(s, seat, move, rng) {
	if (s.result.kind !== "playing") throw new Error("game over");
	if (move?.kind === "bingo") {
		if (!canClaim(s, seat)) throw new Error(s.daub === "self" ? "Wait for the next ball before calling Bingo again." : "Cards are checked for you.");
		if (needs(s.cards[seat], s.called, s.pattern) === 0) return {
			state: {
				...s,
				result: {
					kind: "won",
					winners: [seat]
				}
			},
			events: [{
				kind: "bingo",
				seat
			}, {
				kind: "win",
				winners: [seat]
			}]
		};
		return {
			state: {
				...s,
				falseAt: s.falseAt.map((f, i) => i === seat ? s.called.length : f)
			},
			events: [{
				kind: "false-bingo",
				seat
			}]
		};
	}
	if (seat !== s.turn) throw new Error("not your turn");
	if (move?.kind !== "call" || s.called.length >= 75) throw new Error("Tap Call to draw a ball.");
	if (move.at !== void 0 && move.at !== s.called.length) throw new Error("That ball was already called.");
	const left = Array.from({ length: 75 }, (_, i) => i + 1).filter((n) => !s.called.includes(n));
	const ball = left[randomInt(rng, left.length)];
	const called = [...s.called, ball];
	const events = [{
		kind: "call",
		seat,
		ball
	}];
	const winners = s.daub === "self" ? [] : s.cards.flatMap((card, i) => needs(card, called, s.pattern) === 0 ? [i] : []);
	if (winners.length) {
		events.push({
			kind: "win",
			winners
		});
		return {
			state: {
				...s,
				called,
				result: {
					kind: "won",
					winners
				}
			},
			events
		};
	}
	return {
		state: {
			...s,
			called,
			turn: (seat + 1) % s.players
		},
		events
	};
}
/** Time ran out: the ball is called for you, so the game never stalls. */
function onTimeout$5(s, seat) {
	if (seat !== s.turn || s.result.kind !== "playing") return {
		state: s,
		events: []
	};
	if (s.called.length >= 75) {
		const winners = s.cards.flatMap((card, i) => needs(card, s.called, s.pattern) === 0 ? [i] : []);
		return {
			state: {
				...s,
				result: {
					kind: "won",
					winners
				}
			},
			events: [{
				kind: "win",
				winners
			}]
		};
	}
	return applyMove$8(s, seat, { kind: "call" }, cryptoRng());
}
var bingoRules = {
	id: "bingo",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$6(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	canMove,
	turnKey: (s) => `${s.called.length}`,
	legalMoves: legalMoves$5,
	applyMove: applyMove$8,
	onTimeout: onTimeout$5,
	status: (s) => s.result,
	chooseMove: (s, seat) => canClaim(s, seat) && needs(s.cards[seat], s.called, s.pattern) === 0 ? { kind: "bingo" } : {
		kind: "call",
		at: s.called.length
	}
};
// src/games/dominoes/rules.ts
var TARGETS = [
	1,
	3,
	6
];
var pips = (t) => t.split("-").map(Number);
var total = (h) => h.reduce((n, t) => n + pips(t)[0] + pips(t)[1], 0);
var isDouble = (t) => pips(t)[0] === pips(t)[1];
function makeSet() {
	const out = [];
	for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) out.push(`${a}-${b}`);
	return out;
}
function ends(s) {
	return s.line.length ? [s.line[0].a, s.line[s.line.length - 1].b] : null;
}
function fits(s, tile) {
	const e = ends(s);
	if (!e) return ["R"];
	const [x, y] = pips(tile);
	const out = [];
	if (x === e[0] || y === e[0]) out.push("L");
	if (x === e[1] || y === e[1]) out.push("R");
	return e[0] === e[1] && out.length === 2 ? ["R"] : out;
}
var playable = (s, seat) => s.hands[seat].some((t) => fits(s, t).length > 0);
function sortTiles(h) {
	return [...h].sort((p, q) => pips(p)[0] - pips(q)[0] || pips(p)[1] - pips(q)[1]);
}
function deal$1(players, rng) {
	const set = shuffle$2(makeSet(), rng);
	return {
		hands: Array.from({ length: players }, (_, i) => sortTiles(set.slice(i * 7, i * 7 + 7))),
		boneyard: set.slice(players * 7)
	};
}
/** Who opens the first hand, and with which tile. */
function opener(hands) {
	let best = null;
	hands.forEach((h, seat) => h.forEach((tile) => {
		const [a, b] = pips(tile);
		const v = (a === b ? 100 : 0) + a + b;
		if (!best || v > best.v) best = {
			seat,
			tile,
			v
		};
	}));
	return best;
}
/**
* Settles the start of `seat`'s turn: draws from the boneyard until they can
* play, or passes. Ends the hand when it is blocked.
*/
function settle(s, seat, events, rng) {
	let state = s;
	for (let guard = 0; guard < 200; guard++) {
		if (state.mustOpen || playable(state, seat)) return {
			...state,
			turn: seat
		};
		if (state.boneyard.length > 0) {
			const hands = state.hands.map((h) => [...h]);
			hands[seat] = sortTiles([...hands[seat], state.boneyard[0]]);
			state = {
				...state,
				hands,
				boneyard: state.boneyard.slice(1)
			};
			events.push({
				kind: "draw",
				seat
			});
			continue;
		}
		events.push({
			kind: "pass",
			seat
		});
		const passes = state.passes + 1;
		if (passes >= state.players) return endHand({
			...state,
			passes
		}, null, events, rng);
		state = {
			...state,
			passes
		};
		seat = (seat + 1) % state.players;
	}
	return endHand(state, null, events, rng);
}
/** The seats on `seat`'s side: just them, or them and their partner. */
function teamOf(s, seat) {
	return s.partners ? [seat % 2, seat % 2 + 2] : [seat];
}
function endHand(s, domino, events, rng) {
	const counts = s.hands.map(total);
	let winner = domino;
	if (winner === null) {
		const low = Math.min(...counts);
		const lows = counts.flatMap((c, i) => c === low ? [i] : []);
		const side = teamOf(s, lows[0]);
		winner = lows.every((i) => side.includes(i)) ? lows[0] : null;
	}
	const team = winner === null ? [] : teamOf(s, winner);
	const wins = s.wins.map((w, i) => team.includes(i) ? w + 1 : w);
	const lastHand = {
		winner,
		blocked: domino === null,
		pips: counts,
		handNo: s.handNo
	};
	events.push({
		kind: "hand",
		seat: winner ?? void 0,
		blocked: domino === null
	});
	if (winner !== null && wins[winner] >= s.target) {
		events.push({
			kind: "win",
			winners: team
		});
		return {
			...s,
			wins,
			lastHand,
			result: {
				kind: "won",
				winners: team
			}
		};
	}
	const { hands, boneyard } = deal$1(s.players, rng);
	const lead = winner ?? s.turn;
	return settle({
		...s,
		hands,
		boneyard,
		line: [],
		wins,
		handNo: s.handNo + 1,
		passes: 0,
		mustOpen: null,
		lastHand,
		turn: lead
	}, lead, events, rng);
}
function createState$5(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Dominoes needs 2–4 players");
	const target = TARGETS.includes(options.target) ? options.target : 6;
	const partners = players === 4 && options.partners === true;
	const { hands, boneyard } = deal$1(players, rng);
	const open = opener(hands);
	return {
		players,
		target,
		partners,
		hands,
		boneyard,
		line: [],
		turn: open.seat,
		mustOpen: open.tile,
		wins: Array(players).fill(0),
		slams: Array(players).fill(2),
		handNo: 1,
		passes: 0,
		lastHand: null,
		result: { kind: "playing" }
	};
}
function legalMoves$4(s, seat) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	if (s.mustOpen) return s.hands[seat].includes(s.mustOpen) ? [{
		tile: s.mustOpen,
		end: "R"
	}] : [];
	return s.hands[seat].flatMap((tile) => fits(s, tile).map((end) => ({
		tile,
		end
	})));
}
function applyMove$7(state, seat, move, rng) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("not your turn");
	if (!legalMoves$4(state, seat).some((m) => m.tile === move?.tile && m.end === move.end)) throw new Error("That tile does not fit there.");
	const slam = move.slam === true;
	if (slam && !((state.slams?.[seat] ?? 0) > 0)) throw new Error("No slams left.");
	const [x, y] = pips(move.tile);
	const e = ends(state);
	let placed;
	if (!e) placed = {
		a: x,
		b: y,
		tile: move.tile
	};
	else if (move.end === "L") placed = y === e[0] ? {
		a: x,
		b: y,
		tile: move.tile
	} : {
		a: y,
		b: x,
		tile: move.tile
	};
	else placed = x === e[1] ? {
		a: x,
		b: y,
		tile: move.tile
	} : {
		a: y,
		b: x,
		tile: move.tile
	};
	const line = move.end === "L" ? [placed, ...state.line] : [...state.line, placed];
	const hands = state.hands.map((h, i) => i === seat ? h.filter((t) => t !== move.tile) : h);
	const events = [{
		kind: "play",
		seat,
		tile: move.tile,
		end: move.end,
		...slam ? { slam: true } : {}
	}];
	const slams = slam ? (state.slams ?? []).map((n, i) => i === seat ? n - 1 : n) : state.slams;
	const s = {
		...state,
		hands,
		line,
		slams,
		mustOpen: null,
		passes: 0
	};
	return {
		state: hands[seat].length === 0 ? endHand(s, seat, events, rng) : settle(s, (seat + 1) % state.players, events, rng),
		events
	};
}
/** Time ran out: the player passes. */
function onTimeout$4(state, seat) {
	if (seat !== state.turn || state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [{
		kind: "timeout",
		seat
	}, {
		kind: "pass",
		seat
	}];
	if (state.mustOpen) return applyMove$7(state, seat, {
		tile: state.mustOpen,
		end: "R"
	}, cryptoRng());
	const passes = state.passes + 1;
	const s = {
		...state,
		passes
	};
	const fixed = cryptoRng();
	return {
		state: passes >= state.players ? endHand(s, null, events, fixed) : settle(s, (seat + 1) % state.players, events, fixed),
		events
	};
}
function chooseMove$6(s, seat, level, rng) {
	const moves = legalMoves$4(s, seat);
	if (moves.length === 0) throw new Error("no legal moves");
	if (level === "simple") return moves[randomInt(rng, moves.length)];
	const hand = s.hands[seat];
	const holds = (n, except) => hand.filter((t) => t !== except && pips(t).includes(n)).length;
	const score = (m) => {
		const [x, y] = pips(m.tile);
		const e = ends(s);
		let open = y;
		if (e) open = m.end === "L" ? y === e[0] ? x : y : x === e[1] ? y : x;
		return x + y + (isDouble(m.tile) ? 4 : 0) + holds(open, m.tile) * 3;
	};
	const best = Math.max(...moves.map(score));
	const top = moves.filter((m) => score(m) === best);
	const pick = top[randomInt(rng, top.length)];
	return hand.length === 1 && (s.slams?.[seat] ?? 0) > 0 ? {
		...pick,
		slam: true
	} : pick;
}
var dominoRules = {
	id: "dominoes",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$5(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: legalMoves$4,
	applyMove: applyMove$7,
	onTimeout: onTimeout$4,
	status: (s) => s.result,
	chooseMove: chooseMove$6
};
function redactDominoes(s, seat, hidden) {
	return {
		...s,
		hands: s.hands.map((h, i) => i === seat ? h : h.map(() => hidden)),
		boneyard: s.boneyard.map(() => hidden)
	};
}
// src/games/war/rules.ts
var WAR_LENGTHS = [
	"15",
	"30",
	"60",
	"full"
];
/** Unknown or old values ('quick') become a 15-minute game. */
function warLength(raw) {
	return WAR_LENGTHS.includes(raw) ? raw : "15";
}
var clock = () => Date.now();
var RANKS$2 = [
	"2",
	"3",
	"4",
	"5",
	"6",
	"7",
	"8",
	"9",
	"10",
	"J",
	"Q",
	"K",
	"A"
];
var rankOf$2 = (c) => c.slice(0, -1);
var power$1 = (c) => RANKS$2.indexOf(rankOf$2(c));
function makeDeck$2() {
	const out = [];
	for (const s of [
		"S",
		"H",
		"D",
		"C"
	]) for (const r of RANKS$2) out.push(r + s);
	return out;
}
function finish$2(piles) {
	const best = Math.max(...piles.map((p) => p.length));
	return {
		kind: "won",
		winners: piles.flatMap((p, i) => p.length === best ? [i] : [])
	};
}
/** Starts the next battle, or ends the game. */
function nextBattle(s, players) {
	const holding = s.piles.flatMap((p, i) => p.length > 0 ? [i] : []);
	const timeUp = s.endsAt !== null && clock() >= s.endsAt;
	const over = holding.length <= 1 || timeUp || s.battles >= 5e3;
	return {
		...s,
		up: Array(players).fill(null),
		contenders: over ? [] : holding,
		wars: 0,
		turn: holding[0] ?? 0,
		result: over ? finish$2(s.piles) : { kind: "playing" }
	};
}
function createState$4(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("War needs 2–4 players");
	const deck = shuffle$2(makeDeck$2(), rng);
	const each = Math.floor(52 / players);
	const piles = Array.from({ length: players }, (_, i) => deck.slice(i * each, (i + 1) * each));
	const length = warLength(options.length);
	return nextBattle({
		length,
		endsAt: length === "full" ? null : clock() + Number(length) * 6e4,
		piles,
		pot: [],
		battles: 0,
		last: null,
		result: { kind: "playing" }
	}, players);
}
function legalMoves$3(s, seat) {
	return s.result.kind === "playing" && seat === s.turn ? [{ kind: "flip" }] : [];
}
function applyMove$6(state, seat, _move, rng) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("not your turn");
	const piles = state.piles.map((p) => [...p]);
	const pot = [...state.pot];
	const up = [...state.up];
	const events = [];
	const pile = piles[seat];
	if (state.wars > 0) pot.push(...pile.splice(0, Math.min(3, pile.length - 1)));
	const card = pile.shift();
	pot.push(card);
	up[seat] = card;
	events.push({
		kind: "flip",
		seat,
		card
	});
	const left = state.contenders.filter((c) => up[c] === null);
	if (left.length > 0) return {
		state: {
			...state,
			piles,
			pot,
			up,
			turn: left[0]
		},
		events
	};
	const flips = state.contenders.map((c) => ({
		seat: c,
		card: up[c]
	}));
	const top = Math.max(...flips.map((f) => power$1(f.card)));
	const tied = flips.filter((f) => power$1(f.card) === top).map((f) => f.seat);
	if (tied.length > 1) {
		const able = tied.filter((t) => piles[t].length > 0);
		if (able.length > 1) {
			events.push({
				kind: "war",
				seats: able
			});
			const cleared = up.map((u, i) => able.includes(i) ? null : u);
			return {
				state: {
					...state,
					piles,
					pot,
					up: cleared,
					contenders: able,
					wars: state.wars + 1,
					turn: able[0]
				},
				events
			};
		}
		tied.splice(0, tied.length, able[0] ?? tied[0]);
	}
	const winner = tied[0];
	piles[winner] = [...piles[winner], ...shuffle$2(pot, rng)];
	const last = {
		flips,
		winner,
		size: pot.length,
		wars: state.wars
	};
	events.push({
		kind: "battle",
		seat: winner,
		size: pot.length,
		wars: state.wars
	});
	const next = nextBattle({
		length: state.length,
		endsAt: state.endsAt,
		piles,
		pot: [],
		battles: state.battles + 1,
		last,
		result: { kind: "playing" }
	}, piles.length);
	if (next.result.kind === "won") events.push({
		kind: "win",
		winners: next.result.winners
	});
	return {
		state: next,
		events
	};
}
var warRules = {
	id: "war",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$4(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: legalMoves$3,
	applyMove: applyMove$6,
	onTimeout: (s, seat) => seat === s.turn && s.result.kind === "playing" ? applyMove$6(s, seat, { kind: "flip" }, cryptoRng()) : {
		state: s,
		events: []
	},
	status: (s) => s.result,
	chooseMove: () => ({ kind: "flip" })
};
/** What a seat may see: pile sizes and face-up cards, never pile order or face-down cards. */
function redactWar(s, hidden) {
	return {
		...s,
		piles: s.piles.map((p) => p.map(() => hidden)),
		pot: s.pot.map(() => hidden)
	};
}
// src/games/gofish/rules.ts
var RANKS$1 = [
	"2",
	"3",
	"4",
	"5",
	"6",
	"7",
	"8",
	"9",
	"10",
	"J",
	"Q",
	"K",
	"A"
];
var rankOf$1 = (c) => c.slice(0, -1);
function makeDeck$1() {
	const out = [];
	for (const s of [
		"S",
		"H",
		"D",
		"C"
	]) for (const r of RANKS$1) out.push(r + s);
	return out;
}
function sortHand$1(cards) {
	return [...cards].sort((a, b) => RANKS$1.indexOf(rankOf$1(a)) - RANKS$1.indexOf(rankOf$1(b)) || a.localeCompare(b));
}
/** Lays down every complete rank in `seat`'s hand. Mutates the copies given. */
function takeBooks(hands, books, seat, events) {
	const counts = /* @__PURE__ */ new Map();
	for (const c of hands[seat]) counts.set(rankOf$1(c), (counts.get(rankOf$1(c)) ?? 0) + 1);
	for (const [rank, n] of counts) if (n === 4) {
		hands[seat] = hands[seat].filter((c) => rankOf$1(c) !== rank);
		books[seat] = [...books[seat], rank];
		events.push({
			kind: "book",
			seat,
			rank
		});
	}
}
var totalBooks = (books) => books.reduce((n, b) => n + b.length, 0);
function finish$1(books) {
	const best = Math.max(...books.map((b) => b.length));
	return {
		kind: "won",
		winners: books.flatMap((b, i) => b.length === best ? [i] : [])
	};
}
/**
* Hands the turn to `seat` (or the next player who can play) and settles the
* start of that turn: an empty hand draws from the pond; with nobody left to
* ask, the player draws instead and the turn moves on.
*/
function startTurn(hands, pond, books, seat, events) {
	const n = hands.length;
	for (let guard = 0; guard < n * 60; guard++) {
		if (totalBooks(books) === 13) return {
			turn: seat,
			result: finish$1(books)
		};
		if (hands[seat].length === 0) {
			if (pond.length === 0) {
				seat = (seat + 1) % n;
				continue;
			}
			hands[seat] = [...hands[seat], pond.shift()];
			events.push({
				kind: "draw",
				seat
			});
			takeBooks(hands, books, seat, events);
			if (hands[seat].length === 0) continue;
		}
		if (hands.some((h, i) => i !== seat && h.length > 0)) return {
			turn: seat,
			result: { kind: "playing" }
		};
		if (pond.length > 0) {
			hands[seat] = [...hands[seat], pond.shift()];
			events.push({
				kind: "draw",
				seat
			});
			takeBooks(hands, books, seat, events);
		}
		seat = (seat + 1) % n;
	}
	return {
		turn: seat,
		result: finish$1(books)
	};
}
function createState$3(players, rng) {
	if (players < 2 || players > 4) throw new Error("Go Fish needs 2–4 players");
	const deck = shuffle$2(makeDeck$1(), rng);
	const each = players === 2 ? 7 : 5;
	const hands = Array.from({ length: players }, (_, i) => deck.slice(i * each, (i + 1) * each));
	const pond = deck.slice(players * each);
	const books = hands.map(() => []);
	const events = [];
	hands.forEach((_, i) => takeBooks(hands, books, i, events));
	const { turn, result } = startTurn(hands, pond, books, 0, events);
	return {
		hands: hands.map(sortHand$1),
		pond,
		books,
		turn,
		log: [],
		result
	};
}
function legalMoves$2(s, seat = s.turn) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	const ranks = [...new Set(s.hands[seat].map(rankOf$1))];
	return s.hands.flatMap((h, i) => i !== seat && h.length > 0 ? [i] : []).flatMap((target) => ranks.map((rank) => ({
		target,
		rank
	})));
}
function applyMove$5(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("not your turn");
	const { target, rank } = move ?? {};
	if (!legalMoves$2(state, seat).some((m) => m.target === target && m.rank === rank)) throw new Error("You can only ask someone with cards for a rank you hold.");
	const hands = state.hands.map((h) => [...h]);
	const pond = [...state.pond];
	const books = state.books.map((b) => [...b]);
	const events = [];
	const given = hands[target].filter((c) => rankOf$1(c) === rank);
	let again = false;
	let lucky = false;
	if (given.length > 0) {
		hands[target] = hands[target].filter((c) => rankOf$1(c) !== rank);
		hands[seat] = [...hands[seat], ...given];
		events.push({
			kind: "give",
			seat,
			target,
			rank,
			count: given.length
		});
		again = true;
	} else {
		events.push({
			kind: "fish",
			seat,
			target,
			rank
		});
		if (pond.length > 0) {
			const card = pond.shift();
			hands[seat] = [...hands[seat], card];
			lucky = rankOf$1(card) === rank;
			events.push(lucky ? {
				kind: "lucky",
				seat,
				rank
			} : {
				kind: "draw",
				seat
			});
			again = lucky;
		}
	}
	takeBooks(hands, books, seat, events);
	const log = [...state.log, {
		seat,
		target,
		rank,
		got: given.length,
		lucky
	}].slice(-24);
	const { turn, result } = startTurn(hands, pond, books, again ? seat : (seat + 1) % hands.length, events);
	if (result.kind === "won") events.push({
		kind: "win",
		winners: result.winners
	});
	return {
		state: {
			hands: hands.map(sortHand$1),
			pond,
			books,
			turn,
			log,
			result
		},
		events
	};
}
/** Time ran out: the player loses the turn. */
function onTimeout$3(state, seat) {
	if (seat !== state.turn || state.result.kind !== "playing") return {
		state,
		events: []
	};
	const hands = state.hands.map((h) => [...h]);
	const pond = [...state.pond];
	const books = state.books.map((b) => [...b]);
	const events = [{
		kind: "timeout",
		seat
	}];
	const { turn, result } = startTurn(hands, pond, books, (seat + 1) % hands.length, events);
	return {
		state: {
			...state,
			hands: hands.map(sortHand$1),
			pond,
			books,
			turn,
			result
		},
		events
	};
}
/** Ranks each seat is known to hold, from the public ask log. */
function knownRanks(s) {
	const known = s.hands.map(() => /* @__PURE__ */ new Set());
	for (const a of s.log) {
		known[a.seat].add(a.rank);
		known[a.target].delete(a.rank);
	}
	s.books.forEach((b) => b.forEach((r) => known.forEach((k) => k.delete(r))));
	return known;
}
function chooseMove$5(s, seat, level, rng) {
	const moves = legalMoves$2(s, seat);
	if (moves.length === 0) throw new Error("no legal moves");
	if (level === "simple") return moves[randomInt(rng, moves.length)];
	const known = knownRanks(s);
	const sure = moves.filter((m) => known[m.target].has(m.rank));
	if (sure.length) return sure[randomInt(rng, sure.length)];
	const count = (r) => s.hands[seat].filter((c) => rankOf$1(c) === r).length;
	const best = Math.max(...moves.map((m) => count(m.rank) * 10 + s.hands[m.target].length));
	const top = moves.filter((m) => count(m.rank) * 10 + s.hands[m.target].length === best);
	return top[randomInt(rng, top.length)];
}
var goFishRules = {
	id: "gofish",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, _o, rng) => createState$3(players, rng),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => legalMoves$2(s, seat),
	applyMove: (s, seat, move) => applyMove$5(s, seat, move),
	onTimeout: onTimeout$3,
	status: (s) => s.result,
	chooseMove: chooseMove$5
};
/** What `seat` may see: its own hand; everyone else's cards and the pond as backs. */
function redactGoFish(s, seat, hidden) {
	return {
		...s,
		hands: s.hands.map((h, i) => i === seat ? h : h.map(() => hidden)),
		pond: s.pond.map(() => hidden)
	};
}
// src/games/go/rules.ts
var KOMI = 7.5;
function createState$2(size) {
	return {
		size,
		board: Array(size * size).fill(null),
		turn: 0,
		prevBoard: null,
		passes: 0,
		captured: [0, 0],
		lastMove: null,
		moveCount: 0,
		result: { kind: "playing" },
		score: null
	};
}
function neighbours(size, p) {
	const r = Math.floor(p / size);
	const c = p % size;
	const out = [];
	if (r > 0) out.push(p - size);
	if (r < size - 1) out.push(p + size);
	if (c > 0) out.push(p - 1);
	if (c < size - 1) out.push(p + 1);
	return out;
}
/** The connected group containing `p` and its liberties. */
function group(board, size, p) {
	const colour = board[p];
	const stones = [];
	const liberties = /* @__PURE__ */ new Set();
	const seen = /* @__PURE__ */ new Set([p]);
	const stack = [p];
	while (stack.length) {
		const q = stack.pop();
		stones.push(q);
		for (const n of neighbours(size, q)) if (board[n] === null) liberties.add(n);
		else if (board[n] === colour && !seen.has(n)) {
			seen.add(n);
			stack.push(n);
		}
	}
	return {
		stones,
		liberties
	};
}
/** Result of placing a stone, or null if illegal (occupied, suicide, ko). */
function tryPlace(s, seat, p) {
	if (s.board[p] !== null) return null;
	const board = s.board.slice();
	board[p] = seat;
	const captured = [];
	for (const n of neighbours(s.size, p)) if (board[n] === 1 - seat) {
		const g = group(board, s.size, n);
		if (g.liberties.size === 0) {
			for (const q of g.stones) if (board[q] !== null) {
				board[q] = null;
				captured.push(q);
			}
		}
	}
	if (group(board, s.size, p).liberties.size === 0) return null;
	if (s.prevBoard && board.every((v, i) => v === s.prevBoard[i])) return null;
	return {
		board,
		captured
	};
}
function legalPlacements(s, seat = s.turn) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	const out = [];
	for (let p = 0; p < s.board.length; p++) if (s.board[p] === null && tryPlace(s, seat, p)) out.push(p);
	return out;
}
function legalMoves$1(s, seat = s.turn) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	return [...legalPlacements(s, seat).map((point) => ({
		kind: "place",
		point
	})), { kind: "pass" }];
}
function score(board, size, komi = KOMI) {
	const stones = [0, 0];
	const territory = [0, 0];
	const owner = Array(board.length).fill(null);
	for (const v of board) if (v !== null) stones[v]++;
	const seen = /* @__PURE__ */ new Set();
	for (let p = 0; p < board.length; p++) {
		if (board[p] !== null || seen.has(p)) continue;
		const region = [];
		const touches = /* @__PURE__ */ new Set();
		const stack = [p];
		seen.add(p);
		while (stack.length) {
			const q = stack.pop();
			region.push(q);
			for (const n of neighbours(size, q)) {
				const v = board[n];
				if (v === null && !seen.has(n)) {
					seen.add(n);
					stack.push(n);
				} else if (v !== null && v !== void 0) touches.add(v);
			}
		}
		if (touches.size === 1) {
			const who = [...touches][0];
			territory[who] += region.length;
			for (const q of region) owner[q] = who;
		}
	}
	return {
		stones,
		territory,
		komi,
		total: [stones[0] + territory[0], stones[1] + territory[1] + komi],
		owner
	};
}
function finish(s) {
	s.score = score(s.board, s.size);
	const [b, w] = s.score.total;
	s.result = {
		kind: "won",
		winners: [b > w ? 0 : 1]
	};
}
function applyMove$4(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("not your turn");
	const s = {
		...state,
		captured: state.captured.slice(),
		moveCount: state.moveCount + 1,
		lastMove: move,
		turn: 1 - seat
	};
	const events = [];
	if (move.kind === "pass") {
		s.passes = state.passes + 1;
		s.prevBoard = state.board;
		events.push({
			kind: "pass",
			seat
		});
		if (s.passes >= 2) {
			finish(s);
			events.push({
				kind: "win",
				winners: s.result.winners
			});
		}
		return {
			state: s,
			events
		};
	}
	const placed = tryPlace(state, seat, move.point);
	if (!placed) throw new Error("illegal move");
	s.prevBoard = state.board;
	s.board = placed.board;
	s.passes = 0;
	s.captured[seat] += placed.captured.length;
	events.push({
		kind: "place",
		seat,
		point: move.point
	});
	if (placed.captured.length) events.push({
		kind: "capture",
		seat,
		points: placed.captured
	});
	return {
		state: s,
		events
	};
}
function onTimeout$2(state, seat) {
	if (seat !== state.turn || state.result.kind !== "playing") return {
		state,
		events: []
	};
	return {
		state: {
			...state,
			turn: 1 - seat
		},
		events: []
	};
}
/** Groups of `seat` with exactly one liberty, with that liberty. */
function ataris(board, size, seat) {
	const seen = /* @__PURE__ */ new Set();
	const out = [];
	for (let p = 0; p < board.length; p++) {
		if (board[p] !== seat || seen.has(p)) continue;
		const g = group(board, size, p);
		g.stones.forEach((q) => seen.add(q));
		if (g.liberties.size === 1) out.push({
			stones: g.stones,
			liberty: [...g.liberties][0]
		});
	}
	return out;
}
/** An empty point all of whose neighbours are `seat`'s stones: filling it is almost always wrong. */
function isOwnEye(board, size, p, seat) {
	return board[p] === null && neighbours(size, p).every((n) => board[n] === seat);
}
function linePreference(size, p, moveCount) {
	if (moveCount > size * 2) return 0;
	const r = Math.floor(p / size);
	const c = p % size;
	const line = Math.min(r, c, size - 1 - r, size - 1 - c) + 1;
	if (size === 9) return line === 3 ? 6 : line === 4 || line === 5 ? 4 : line === 1 ? -10 : 0;
	return line === 3 || line === 4 ? 6 : line === 1 ? -10 : line === 2 ? -3 : 0;
}
function moveValue(s, seat, p) {
	const placed = tryPlace(s, seat, p);
	const opp = 1 - seat;
	let v = placed.captured.length * 30;
	for (const a of ataris(s.board, s.size, seat)) if (a.liberty === p) v += a.stones.length * 25;
	const mine = group(placed.board, s.size, p);
	if (mine.liberties.size === 1) v -= 40 + mine.stones.length * 10;
	else v += Math.min(mine.liberties.size, 5) * 2;
	for (const n of neighbours(s.size, p)) {
		if (placed.board[n] !== opp) continue;
		const g = group(placed.board, s.size, n);
		if (g.liberties.size === 1) v += 8 + g.stones.length * 3;
	}
	if (isOwnEye(s.board, s.size, p, seat)) v -= 100;
	v += linePreference(s.size, p, s.moveCount);
	const near = neighbours(s.size, p).filter((n) => s.board[n] !== null).length;
	v += near === 1 ? 2 : near >= 3 ? -2 : 0;
	return v;
}
function chooseMove$4(s, seat, level, rng) {
	const points = legalPlacements(s, seat).filter((p) => !isOwnEye(s.board, s.size, p, seat));
	if (points.length === 0) return { kind: "pass" };
	if (s.moveCount > s.size * s.size * 2) return { kind: "pass" };
	if (level === "simple") {
		const captures = points.filter((p) => tryPlace(s, seat, p).captured.length > 0);
		if (s.lastMove?.kind === "pass" && !captures.length && s.moveCount > s.size * s.size / 2) return { kind: "pass" };
		const pool = captures.length ? captures : points;
		return {
			kind: "place",
			point: pool[randomInt(rng, pool.length)]
		};
	}
	if (s.lastMove?.kind === "pass") {
		const sc = score(s.board, s.size);
		if (sc.total[seat] > sc.total[1 - seat]) return { kind: "pass" };
	}
	let best = -1e400;
	let picks = [];
	for (const p of points) {
		const v = moveValue(s, seat, p) + rng() * .5;
		if (v > best) {
			best = v;
			picks = [p];
		} else if (v === best) picks.push(p);
	}
	if (best < -20 || s.lastMove?.kind === "pass" && best < 10 && s.moveCount > s.size * 2) return { kind: "pass" };
	return {
		kind: "place",
		point: picks[randomInt(rng, picks.length)]
	};
}
var goRules = {
	id: "go",
	minPlayers: 2,
	maxPlayers: 2,
	setup: (_players, options) => createState$2(options.size),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => legalMoves$1(s, seat),
	applyMove: (s, seat, m) => applyMove$4(s, seat, m),
	onTimeout: onTimeout$2,
	status: (s) => s.result,
	chooseMove: chooseMove$4
};
/** The 21 pieces, smallest first. */
var PIECES = [
	[[0, 0]],
	[[0, 0], [0, 1]],
	[
		[0, 0],
		[0, 1],
		[0, 2]
	],
	[
		[0, 0],
		[1, 0],
		[1, 1]
	],
	[
		[0, 0],
		[0, 1],
		[0, 2],
		[0, 3]
	],
	[
		[0, 0],
		[1, 0],
		[2, 0],
		[2, 1]
	],
	[
		[0, 0],
		[0, 1],
		[0, 2],
		[1, 1]
	],
	[
		[0, 1],
		[0, 2],
		[1, 0],
		[1, 1]
	],
	[
		[0, 0],
		[0, 1],
		[1, 0],
		[1, 1]
	],
	[
		[0, 0],
		[0, 1],
		[0, 2],
		[0, 3],
		[0, 4]
	],
	[
		[0, 0],
		[1, 0],
		[2, 0],
		[3, 0],
		[3, 1]
	],
	[
		[0, 0],
		[1, 0],
		[2, 0],
		[3, 0],
		[1, 1]
	],
	[
		[0, 1],
		[1, 1],
		[2, 1],
		[2, 0],
		[3, 0]
	],
	[
		[0, 0],
		[0, 1],
		[1, 0],
		[1, 1],
		[2, 0]
	],
	[
		[0, 0],
		[0, 2],
		[1, 0],
		[1, 1],
		[1, 2]
	],
	[
		[0, 0],
		[1, 0],
		[2, 0],
		[2, 1],
		[2, 2]
	],
	[
		[0, 0],
		[0, 1],
		[0, 2],
		[1, 1],
		[2, 1]
	],
	[
		[0, 0],
		[1, 0],
		[1, 1],
		[2, 1],
		[2, 2]
	],
	[
		[0, 0],
		[0, 1],
		[1, 1],
		[2, 1],
		[2, 2]
	],
	[
		[0, 1],
		[0, 2],
		[1, 0],
		[1, 1],
		[2, 1]
	],
	[
		[0, 1],
		[1, 0],
		[1, 1],
		[1, 2],
		[2, 1]
	]
];
PIECES.reduce((n, p) => n + p.length, 0);
/**
* Orientation o (0–7): flip left-right if o ≥ 4, then rotate clockwise
* (o % 4) times. Cells are shifted so the top-left is (0,0) and sorted.
*/
function orient(piece, o) {
	let cells = PIECES[piece].map(([r, c]) => [r, o >= 4 ? -c : c]);
	for (let k = 0; k < o % 4; k++) cells = cells.map(([r, c]) => [c, -r]);
	const minR = Math.min(...cells.map((x) => x[0]));
	const minC = Math.min(...cells.map((x) => x[1]));
	return cells.map(([r, c]) => [r - minR, c - minC]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
var ORIENTS = PIECES.map((_, p) => Array.from({ length: 8 }, (_, o) => orient(p, o)));
var orientation = (piece, o) => ORIENTS[piece][o];
var CORNERS = [
	[0, 0],
	[0, 19],
	[19, 19],
	[19, 0]
];
function createState$1(players) {
	const colours = players === 2 ? 4 : players;
	const seatOf = Array.from({ length: colours }, (_, c) => players === 2 ? c % 2 : c);
	return {
		board: Array(400).fill(null),
		colours,
		seatOf,
		remaining: Array.from({ length: colours }, () => PIECES.map(() => true)),
		out: Array(colours).fill(false),
		turn: 0,
		lastMove: null,
		moves: 0,
		result: { kind: "playing" }
	};
}
var idx = (r, c) => r * 20 + c;
var inside = (r, c) => r >= 0 && r < 20 && c >= 0 && c < 20;
var SIDES = [
	[1, 0],
	[-1, 0],
	[0, 1],
	[0, -1]
];
var DIAGS = [
	[1, 1],
	[1, -1],
	[-1, 1],
	[-1, -1]
];
function cellsOf(m) {
	return orientation(m.piece, m.orient).map(([r, c]) => idx(m.row + r, m.col + c));
}
function isFirstMove(s, colour) {
	return s.remaining[colour].every(Boolean);
}
/** Why a placement is not allowed, or null if it is. Used for teaching. */
function whyIllegal(s, colour, m) {
	if (!s.remaining[colour]?.[m.piece]) return "That piece is already on the board.";
	const cells = orientation(m.piece, m.orient).map(([r, c]) => [m.row + r, m.col + c]);
	if (cells.some(([r, c]) => !inside(r, c))) return "The piece hangs off the board.";
	if (cells.some(([r, c]) => s.board[idx(r, c)] !== null)) return "The piece covers a square that is already taken.";
	if (cells.some(([r, c]) => SIDES.some(([dr, dc]) => inside(r + dr, c + dc) && s.board[idx(r + dr, c + dc)] === colour))) return "It touches your own colour along a side. Your pieces may only touch at corners.";
	if (isFirstMove(s, colour)) {
		const [cr, cc] = CORNERS[colour];
		return cells.some(([r, c]) => r === cr && c === cc) ? null : "Your first piece must cover your corner square.";
	}
	return cells.some(([r, c]) => DIAGS.some(([dr, dc]) => inside(r + dr, c + dc) && s.board[idx(r + dr, c + dc)] === colour)) ? null : "It must touch one of your own pieces at a corner.";
}
/** Empty squares a new piece of this colour could grow from. */
function anchors(s, colour) {
	if (isFirstMove(s, colour)) {
		const [r, c] = CORNERS[colour];
		return s.board[idx(r, c)] === null ? [idx(r, c)] : [];
	}
	const out = [];
	for (let r = 0; r < 20; r++) for (let c = 0; c < 20; c++) {
		if (s.board[idx(r, c)] !== null) continue;
		if (SIDES.some(([dr, dc]) => inside(r + dr, c + dc) && s.board[idx(r + dr, c + dc)] === colour)) continue;
		if (DIAGS.some(([dr, dc]) => inside(r + dr, c + dc) && s.board[idx(r + dr, c + dc)] === colour)) out.push(idx(r, c));
	}
	return out;
}
/** Every distinct legal placement for a colour (optionally stop after the first). */
function placements(s, colour, firstOnly = false, pieces) {
	const out = [];
	const seen = /* @__PURE__ */ new Set();
	const anc = anchors(s, colour);
	if (!anc.length) return out;
	const list = pieces ?? PIECES.map((_, i) => i);
	for (const piece of list) {
		if (!s.remaining[colour][piece]) continue;
		for (let o = 0; o < 8; o++) {
			const shape = orientation(piece, o);
			for (const a of anc) {
				const ar = Math.floor(a / 20);
				const ac = a % 20;
				for (const [pr, pc] of shape) {
					const m = {
						kind: "place",
						piece,
						orient: o,
						row: ar - pr,
						col: ac - pc
					};
					const key = `${piece}:${cellsOf(m).sort((x, y) => x - y).join(",")}`;
					if (seen.has(key)) continue;
					seen.add(key);
					if (whyIllegal(s, colour, m) === null) {
						out.push(m);
						if (firstOnly) return out;
					}
				}
			}
		}
	}
	return out;
}
function hasMove(s, colour) {
	return placements(s, colour, true).length > 0;
}
function squaresLeft(s, colour) {
	return s.remaining[colour].reduce((n, left, p) => n + (left ? PIECES[p].length : 0), 0);
}
/** Squares left per seat (a seat with two colours adds both). */
function seatScores(s) {
	const seats = Math.max(...s.seatOf) + 1;
	const out = Array(seats).fill(0);
	for (let c = 0; c < s.colours; c++) out[s.seatOf[c]] += squaresLeft(s, c);
	return out;
}
function finishOrAdvance(s, events) {
	const out = s.out.slice();
	let turn = s.turn;
	for (let k = 0; k < s.colours; k++) {
		turn = (turn + 1) % s.colours;
		if (out[turn]) continue;
		if (s.remaining[turn].some(Boolean) && hasMove(s, turn)) return {
			...s,
			out,
			turn
		};
		out[turn] = true;
		events.push({
			kind: "out",
			seat: s.seatOf[turn],
			colour: turn
		});
	}
	const scores = seatScores(s);
	const best = Math.min(...scores);
	const winners = scores.flatMap((v, i) => v === best ? [i] : []);
	const result = winners.length === scores.length ? { kind: "draw" } : {
		kind: "won",
		winners
	};
	events.push(result.kind === "won" ? {
		kind: "win",
		seats: winners
	} : { kind: "draw" });
	return {
		...s,
		out,
		result
	};
}
function legalMoves(s, seat) {
	if (s.result.kind !== "playing" || s.seatOf[s.turn] !== seat) return [];
	return placements(s, s.turn);
}
function applyMove$3(s, seat, m) {
	if (s.result.kind !== "playing" || s.seatOf[s.turn] !== seat) throw new Error("Not your turn");
	const why = whyIllegal(s, s.turn, m);
	if (why) throw new Error(why);
	const board = s.board.slice();
	const cells = cellsOf(m);
	for (const i of cells) board[i] = s.turn;
	const remaining = s.remaining.map((r, c) => c === s.turn ? r.map((v, p) => p === m.piece ? false : v) : r);
	const events = [{
		kind: "move",
		seat,
		colour: s.turn,
		cells
	}];
	return {
		state: finishOrAdvance({
			...s,
			board,
			remaining,
			lastMove: {
				colour: s.turn,
				cells
			},
			moves: s.moves + 1
		}, events),
		events
	};
}
/** Time ran out: the colour loses this turn (brief §3), no piece is placed. */
function onTimeout$1(s) {
	if (s.result.kind !== "playing") return {
		state: s,
		events: []
	};
	const events = [];
	return {
		state: finishOrAdvance(s, events),
		events
	};
}
/** New corner squares this colour would gain minus ones it takes from others. */
function evaluate(s, colour, m) {
	const cells = cellsOf(m);
	const board = s.board.slice();
	for (const i of cells) board[i] = colour;
	const mine = anchors({
		...s,
		board,
		remaining: s.remaining.map((r, c) => c === colour ? r.map((v, p) => p === m.piece ? false : v) : r)
	}, colour).length - anchors(s, colour).length;
	let blocked = 0;
	for (let c = 0; c < s.colours; c++) {
		if (c === colour || s.out[c] || s.seatOf[c] === s.seatOf[colour]) continue;
		const set = new Set(anchors(s, c));
		blocked += cells.filter((i) => set.has(i)).length;
	}
	const centre = 9.5;
	const dist = cells.reduce((d, i) => d + Math.abs(Math.floor(i / 20) - centre) + Math.abs(i % 20 - centre), 0) / cells.length;
	const early = s.moves < s.colours * 6 ? 1 : .2;
	return cells.length * 4 + mine * 1.5 + blocked * 3 - dist * early;
}
function chooseMove$3(s, seat, level, rng) {
	const colour = s.turn;
	if (level === "simple") {
		for (const size of [
			5,
			4,
			3,
			2,
			1
		]) {
			if (rng() < .35 && size > 1) continue;
			const moves = placements(s, colour, false, PIECES.flatMap((p, i) => p.length === size ? [i] : []));
			if (moves.length) return moves[randomInt(rng, moves.length)];
		}
		const all = legalMoves(s, seat);
		return all[randomInt(rng, all.length)];
	}
	const remaining = [...new Set(PIECES.flatMap((p, i) => s.remaining[colour][i] ? [p.length] : []))].sort((a, b) => b - a);
	for (const size of remaining) {
		const moves = placements(s, colour, false, PIECES.flatMap((p, i) => p.length === size ? [i] : []));
		if (!moves.length) continue;
		let best = -1e400;
		let pick = moves[0];
		for (const m of moves) {
			const v = evaluate(s, colour, m) + rng() * .3;
			if (v > best) {
				best = v;
				pick = m;
			}
		}
		return pick;
	}
	return legalMoves(s, seat)[0];
}
var corneredRules = {
	id: "cornered",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players) => createState$1(players),
	currentSeat: (s) => s.result.kind === "playing" ? s.seatOf[s.turn] : null,
	legalMoves,
	applyMove: applyMove$3,
	onTimeout: onTimeout$1,
	status: (s) => s.result,
	chooseMove: chooseMove$3
};
// src/games/spades/rules.ts
var DEFAULT_SETTINGS = {
	removed: "CH",
	bagPenalty: 100,
	target: 500
};
var LOSE_AT = -200;
var SUIT_NAME = {
	S: "Spades",
	H: "Hearts",
	D: "Diamonds",
	C: "Clubs"
};
var SUIT_SYMBOL = {
	S: "♠",
	H: "♥",
	D: "♦",
	C: "♣"
};
var RANKS = [
	"2",
	"3",
	"4",
	"5",
	"6",
	"7",
	"8",
	"9",
	"10",
	"J",
	"Q",
	"K",
	"A"
];
var partnerOf = (seat) => (seat + 2) % 4;
function suitOf(card) {
	if (card === "BJ" || card === "LJ") return "S";
	return card.slice(-1);
}
function rankOf(card) {
	return card === "BJ" ? "Big Joker" : card === "LJ" ? "Little Joker" : card.slice(0, -1);
}
var isTrump = (card) => suitOf(card) === "S";
/** Strength within its suit; trumps rank Big Joker > Little Joker > 2♠ > A♠ … 3♠. */
function power(card) {
	if (card === "BJ") return 100;
	if (card === "LJ") return 99;
	if (card === "2S") return 98;
	return RANKS.indexOf(rankOf(card)) + 2;
}
function cardName(card) {
	if (card === "BJ" || card === "LJ") return rankOf(card);
	return `${rankOf(card)}${SUIT_SYMBOL[suitOf(card)]}`;
}
function makeDeck(removed) {
	const out = ["BJ", "LJ"];
	const gone = new Set(removed.split("").map((s) => `2${s}`));
	for (const s of [
		"S",
		"H",
		"D",
		"C"
	]) for (const r of RANKS) if (!gone.has(r + s)) out.push(r + s);
	return out;
}
/** Display order: spades (high first) then hearts, clubs, diamonds. */
function sortHand(cards) {
	const order = [
		"S",
		"H",
		"C",
		"D"
	];
	return cards.slice().sort((a, b) => order.indexOf(suitOf(a)) - order.indexOf(suitOf(b)) || power(b) - power(a));
}
function deal(seed, handNo, settings) {
	const deck = shuffle$2(makeDeck(settings.removed), seededRng(seed + handNo * 7919));
	return [
		0,
		1,
		2,
		3
	].map((p) => sortHand(deck.slice(p * 13, p * 13 + 13)));
}
function newHand(s, dealer) {
	return {
		...s,
		dealer,
		hands: deal(s.seed, s.handNo, s.settings),
		phase: "bidding",
		bids: [
			null,
			null,
			null,
			null
		],
		turn: (dealer + 1) % 4,
		leader: (dealer + 1) % 4,
		trick: [],
		books: [
			0,
			0,
			0,
			0
		],
		spadesBroken: false,
		played: [],
		lastTrick: null
	};
}
function createState(settings = {}, seed = 1, dealer = 3) {
	return newHand({
		settings: {
			...DEFAULT_SETTINGS,
			...settings
		},
		seed,
		handNo: 1,
		dealer,
		scores: [0, 0],
		bags: [0, 0],
		history: [],
		result: { kind: "playing" }
	}, dealer);
}
/** Bids this seat may make now. Index 0 = Nil. */
function allowedBids(s, seat) {
	const partner = s.bids[partnerOf(seat)];
	let min = 1;
	let nil = true;
	if (partner) {
		if (partner.nil) {
			min = 4;
			nil = false;
		} else {
			min = Math.max(1, 4 - partner.n);
			nil = partner.n >= 4;
		}
	}
	const max = 13 - (partner && !partner.nil ? partner.n : 0);
	const numbers = [];
	for (let n = min; n <= max; n++) numbers.push(n);
	return {
		nil,
		blindNil: nil,
		numbers
	};
}
function legalCards(s, seat) {
	if (s.phase !== "playing" || s.turn !== seat) return [];
	const hand = s.hands[seat];
	if (s.trick.length === 0) {
		if (s.spadesBroken) return hand.slice();
		const nonSpades = hand.filter((c) => !isTrump(c));
		return nonSpades.length ? nonSpades : hand.slice();
	}
	const led = suitOf(s.trick[0].card);
	const follow = hand.filter((c) => suitOf(c) === led);
	return follow.length ? follow : hand.slice();
}
function trickWinner(trick) {
	const led = suitOf(trick[0].card);
	let best = trick[0];
	for (const t of trick.slice(1)) {
		const bt = isTrump(best.card);
		const tt = isTrump(t.card);
		if (tt && !bt || suitOf(t.card) === suitOf(best.card) && power(t.card) > power(best.card)) best = t;
		else if (!tt && !bt && suitOf(t.card) === led && suitOf(best.card) !== led) best = t;
	}
	return best;
}
function scoreHand(bids, books, bagsBefore, scoresBefore, settings, handNo = 0) {
	const teams = [0, 1].map((t) => {
		let bid = 0;
		let took = 0;
		let points = 0;
		let bags = 0;
		const lines = [];
		for (const p of [t, t + 2]) {
			const b = bids[p];
			const got = books[p];
			if (b.nil) {
				const v = b.blind ? 200 : 100;
				const name = b.blind ? "Blind nil" : "Nil";
				if (got === 0) {
					points += v;
					lines.push(`${name} made (no books): +${v}`);
				} else {
					points -= v;
					bags += got;
					lines.push(`${name} broken (took ${got}): −${v}; those ${got} count as bags`);
				}
			} else {
				bid += b.n;
				took += got;
			}
		}
		if (bid > 0) {
			if (took >= bid) {
				const over = took - bid;
				points += bid * 10 + over;
				bags += over;
				lines.push(`Bid ${bid}, took ${took}: ${bid} × 10 = +${bid * 10}${over ? `, plus ${over} bag${over > 1 ? "s" : ""} = +${over}` : ""}`);
			} else {
				points -= bid * 10;
				lines.push(`Bid ${bid}, took only ${took} — set: −${bid * 10}`);
			}
		}
		let bagTotal = bagsBefore[t] + bags;
		if (settings.bagPenalty > 0) while (bagTotal >= 10) {
			bagTotal -= 10;
			points -= settings.bagPenalty;
			lines.push(`Bags reached 10: −${settings.bagPenalty} (bags reset)`);
		}
		return {
			bid,
			took,
			points,
			bags,
			bagTotal,
			lines,
			score: scoresBefore[t] + points
		};
	});
	return {
		handNo,
		bids,
		books,
		teamBid: teams.map((x) => x.bid),
		teamBooks: teams.map((x) => x.took),
		points: teams.map((x) => x.points),
		bagsAdded: teams.map((x) => x.bags),
		lines: teams.map((x) => x.lines),
		scores: teams.map((x) => x.score),
		bags: teams.map((x) => x.bagTotal)
	};
}
function gameResult(scores, target) {
	const [a, b] = scores;
	const aLost = a <= LOSE_AT;
	const bLost = b <= LOSE_AT;
	if (aLost && !bLost) return {
		kind: "won",
		winners: [1, 3]
	};
	if (bLost && !aLost) return {
		kind: "won",
		winners: [0, 2]
	};
	if (a >= target || b >= target || aLost && bLost) {
		if (a > b) return {
			kind: "won",
			winners: [0, 2]
		};
		if (b > a) return {
			kind: "won",
			winners: [1, 3]
		};
	}
	return { kind: "playing" };
}
function applyMove$2(s, seat, m) {
	if (s.result.kind !== "playing" || s.turn !== seat) throw new Error("Not your turn");
	const events = [];
	if (m.kind === "bid") {
		if (s.phase !== "bidding") throw new Error("Bidding is over");
		const ok = allowedBids(s, seat);
		const nil = m.n === 0;
		if (nil ? !(m.blind ? ok.blindNil : ok.nil) : !ok.numbers.includes(m.n)) throw new Error("Bid not allowed");
		const bids = s.bids.slice();
		bids[seat] = {
			n: m.n,
			nil,
			blind: nil && !!m.blind
		};
		events.push({
			kind: "bid",
			seat,
			n: m.n,
			nil,
			blind: !!m.blind
		});
		const done = bids.every(Boolean);
		return {
			state: {
				...s,
				bids,
				phase: done ? "playing" : "bidding",
				turn: done ? s.leader : (seat + 1) % 4
			},
			events
		};
	}
	if (s.phase !== "playing") throw new Error("Still bidding");
	if (!legalCards(s, seat).includes(m.card)) throw new Error("Card not allowed");
	const hands = s.hands.map((h, i) => i === seat ? h.filter((c) => c !== m.card) : h);
	const trick = [...s.trick, {
		seat,
		card: m.card
	}];
	const broke = !s.spadesBroken && isTrump(m.card);
	events.push({
		kind: "play",
		seat,
		card: m.card,
		cut: broke && trick.length > 1
	});
	if (broke) events.push({
		kind: "broken",
		seat
	});
	let next = {
		...s,
		hands,
		trick,
		played: [...s.played, m.card],
		spadesBroken: s.spadesBroken || broke
	};
	if (trick.length < 4) return {
		state: {
			...next,
			turn: (seat + 1) % 4
		},
		events
	};
	const win = trickWinner(trick);
	const books = next.books.map((v, p) => p === win.seat ? v + 1 : v);
	events.push({
		kind: "trick",
		seat: win.seat,
		card: win.card
	});
	next = {
		...next,
		books,
		trick: [],
		lastTrick: {
			cards: trick,
			winner: win.seat
		},
		turn: win.seat,
		leader: win.seat
	};
	if (hands[0].length > 0) return {
		state: next,
		events
	};
	const r = scoreHand(next.bids, books, next.bags, next.scores, next.settings, next.handNo);
	const result = gameResult(r.scores, next.settings.target);
	events.push({
		kind: "hand",
		points: r.points
	});
	if (result.kind === "won") events.push({
		kind: "win",
		seats: result.winners
	});
	const base = {
		...next,
		scores: r.scores,
		bags: r.bags,
		history: [...next.history, r],
		result
	};
	if (result.kind !== "playing") return {
		state: base,
		events
	};
	const dealer = (next.dealer + 1) % 4;
	return {
		state: {
			...newHand({
				...base,
				handNo: next.handNo + 1
			}, dealer),
			lastTrick: next.lastTrick
		},
		events
	};
}
/** Lowest card first: side suits before trumps, low before high. */
function lowestFirst(cards) {
	return cards.slice().sort((a, b) => Number(isTrump(a)) - Number(isTrump(b)) || power(a) - power(b));
}
/** Owner decision 2026-12-10: on timeout the lowest legal card (or lowest allowed bid) is played. */
function onTimeout(s) {
	if (s.result.kind !== "playing") return {
		state: s,
		events: []
	};
	if (s.phase === "bidding") {
		const ok = allowedBids(s, s.turn);
		return applyMove$2(s, s.turn, {
			kind: "bid",
			n: ok.numbers[0] ?? 0
		});
	}
	return applyMove$2(s, s.turn, {
		kind: "play",
		card: lowestFirst(legalCards(s, s.turn))[0]
	});
}
/** Counts likely books in a hand, with the reason for each. */
function countBooks(hand) {
	const lines = [];
	let est = 0;
	const spades = hand.filter(isTrump);
	const top = [
		"BJ",
		"LJ",
		"2S",
		"AS"
	].filter((c) => spades.includes(c));
	for (const c of top) {
		est += 1;
		lines.push(`${cardName(c)} — a top trump, almost always a book (+1)`);
	}
	if (spades.includes("KS")) {
		const v = spades.length >= 3 ? 1 : .5;
		est += v;
		lines.push(`K♠ with ${spades.length - 1} other spade${spades.length === 2 ? "" : "s"} to protect it (+${v})`);
	}
	if (spades.includes("QS") && spades.length >= 4) {
		est += .5;
		lines.push("Q♠ with long spades (+½)");
	}
	if (spades.length > 4) {
		est += spades.length - 4;
		lines.push(`${spades.length} spades — the extra ${spades.length - 4} beyond four usually win late (+${spades.length - 4})`);
	}
	for (const s of [
		"H",
		"C",
		"D"
	]) {
		const cards = hand.filter((c) => suitOf(c) === s);
		if (cards.length === 0 && spades.length >= 3) {
			est += 1;
			lines.push(`No ${SUIT_NAME[s].toLowerCase()} — you can cut them with a spade (+1)`);
		} else if (cards.length === 1 && spades.length >= 3 && !cards.includes(`A${s}`)) {
			est += .5;
			lines.push(`Only one ${SUIT_NAME[s].toLowerCase().slice(0, -1)} — you can cut soon (+½)`);
		}
		if (cards.includes(`A${s}`) && cards.length <= 6) {
			est += 1;
			lines.push(`A${SUIT_SYMBOL[s]} — the highest ${SUIT_NAME[s].toLowerCase().slice(0, -1)} (+1)`);
		}
		if (cards.includes(`K${s}`) && cards.length >= 2 && cards.length <= 5) {
			est += .7;
			lines.push(`K${SUIT_SYMBOL[s]} with another ${SUIT_NAME[s].toLowerCase().slice(0, -1)} — wins once the ace is gone (+¾)`);
		}
	}
	if (!lines.length) lines.push("No sure books — a weak hand. Consider Nil if you also have only low spades.");
	return {
		estimate: est,
		lines
	};
}
function nilSafe(hand) {
	const spades = hand.filter(isTrump);
	if (spades.some((c) => power(c) >= 11)) return false;
	if (spades.length > 3) return false;
	for (const s of [
		"H",
		"C",
		"D"
	]) {
		const cards = hand.filter((c) => suitOf(c) === s);
		if (cards.some((c) => power(c) >= 13) && cards.length < 4) return false;
	}
	return countBooks(hand).estimate < 1.5;
}
function chooseBid(s, seat, level, rng) {
	const ok = allowedBids(s, seat);
	const hand = s.hands[seat];
	if (!ok.numbers.length) return {
		kind: "bid",
		n: 0
	};
	if (level === "challenging" && ok.nil && nilSafe(hand)) return {
		kind: "bid",
		n: 0
	};
	let n = Math.round(countBooks(hand).estimate);
	if (level === "simple") n += randomInt(rng, 3) - 1;
	n = Math.min(Math.max(n, ok.numbers[0]), ok.numbers[ok.numbers.length - 1]);
	return {
		kind: "bid",
		n
	};
}
/** Cards nobody has played that this seat cannot see. */
function unseen(s, seat) {
	const known = /* @__PURE__ */ new Set([
		...s.played,
		...s.hands[seat],
		...s.trick.map((t) => t.card)
	]);
	return new Set(makeDeck(s.settings.removed).filter((c) => !known.has(c)));
}
/** True if no unseen card of the same suit beats it. */
function isBoss(s, seat, card) {
	for (const c of unseen(s, seat)) if (suitOf(c) === suitOf(card) && power(c) > power(card)) return false;
	return true;
}
function beats(card, current, led) {
	return trickWinner([{
		seat: 0,
		card: current
	}, {
		seat: 1,
		card
	}]).seat === 1 && (isTrump(card) || suitOf(card) === led || isTrump(current));
}
/** The Challenging computer's choice, with a plain-English reason (used by the "Suggest a card" button). */
function planCard(s, seat) {
	const legal = legalCards(s, seat);
	const low = lowestFirst(legal);
	const me = s.bids[seat];
	const partner = partnerOf(seat);
	const pBid = s.bids[partner];
	const need = (me.nil ? 0 : me.n) + (pBid.nil ? 0 : pBid.n) - (me.nil ? 0 : s.books[seat]) - (pBid.nil ? 0 : s.books[partner]);
	const highestLoser = (winner, led) => {
		const losers = legal.filter((c) => !beats(c, winner, led));
		return losers.length ? losers.sort((a, b) => power(b) - power(a))[0] : null;
	};
	if (s.trick.length === 0) {
		if (me.nil) return {
			card: low[0],
			why: "You bid Nil, so lead your lowest card — let someone else win it."
		};
		const bosses = legal.filter((c) => !isTrump(c) && isBoss(s, seat, c));
		if (need > 0 && bosses.length) {
			const c = bosses.sort((a, b) => power(b) - power(a))[0];
			return {
				card: c,
				why: `${cardName(c)} is the highest ${SUIT_NAME[suitOf(c)].toLowerCase()} left, so leading it should win a book your team needs.`
			};
		}
		const trumpBoss = legal.filter((c) => isTrump(c) && isBoss(s, seat, c));
		if (need > 0 && trumpBoss.length && s.spadesBroken) {
			const c = trumpBoss[0];
			return {
				card: c,
				why: `${cardName(c)} is the highest trump left — lead it to pull out other players’ spades.`
			};
		}
		const side = low.filter((c) => !isTrump(c));
		if (side.length) {
			const counts = (c) => s.hands[seat].filter((x) => suitOf(x) === suitOf(c)).length;
			const c = side.slice().sort((a, b) => counts(b) - counts(a) || power(a) - power(b))[0];
			return {
				card: c,
				why: `Lead a low card from your longest suit (${SUIT_NAME[suitOf(c)].toLowerCase()}); keep your high cards for later.`
			};
		}
		return {
			card: low[0],
			why: "Only spades left — lead your lowest one."
		};
	}
	const led = suitOf(s.trick[0].card);
	const best = trickWinner(s.trick);
	const partnerWinning = best.seat === partner;
	const last = s.trick.length === 3;
	const winners = legal.filter((c) => beats(c, best.card, led)).sort((a, b) => Number(isTrump(a)) - Number(isTrump(b)) || power(a) - power(b));
	const following = legal.some((c) => suitOf(c) === led);
	if (me.nil) {
		const c = highestLoser(best.card, led);
		if (c) return {
			card: c,
			why: `You bid Nil: play your highest card that still loses (${cardName(c)}) to get rid of danger cards safely.`
		};
		return {
			card: low[0],
			why: "You bid Nil but every card wins here — play the lowest and hope someone beats it."
		};
	}
	if (pBid.nil && (partnerWinning || !s.trick.some((t) => t.seat === partner))) {
		if (winners.length) {
			const c = winners[winners.length - 1];
			return {
				card: c,
				why: `Your partner bid Nil — win this book with ${cardName(c)} so they don’t have to.`
			};
		}
	}
	if (partnerWinning && (last || isBoss(s, seat, best.card))) return {
		card: low[0],
		why: `Your partner is already winning this book with ${cardName(best.card)}, so play your lowest card (${cardName(low[0])}).`
	};
	if (need > 0 && winners.length) {
		const c = last ? winners[0] : winners.find((w) => isBoss(s, seat, w) || isTrump(w)) ?? winners[0];
		if (!following && isTrump(c)) return {
			card: c,
			why: `You have no ${SUIT_NAME[led].toLowerCase()}, so you may cut with a spade. ${cardName(c)} wins the book your team needs.`
		};
		return {
			card: c,
			why: `Your team still needs ${need} book${need > 1 ? "s" : ""}. ${cardName(c)} is the cheapest card that wins this one.`
		};
	}
	if (need <= 0) {
		const c = highestLoser(best.card, led);
		if (c) return {
			card: c,
			why: `Your team has made its bid. Extra books become bags, so play a card that loses (${cardName(c)}).`
		};
	}
	return {
		card: low[0],
		why: following ? `You can’t win this one — follow suit with your lowest ${SUIT_NAME[led].toLowerCase().slice(0, -1)}.` : `You can’t win this one — throw away your lowest card (${cardName(low[0])}).`
	};
}
function chooseMove$2(s, seat, level, rng) {
	if (s.phase === "bidding") return chooseBid(s, seat, level, rng);
	if (level === "challenging") return {
		kind: "play",
		card: planCard(s, seat).card
	};
	const legal = legalCards(s, seat);
	if (rng() < .5) return {
		kind: "play",
		card: lowestFirst(legal)[0]
	};
	return {
		kind: "play",
		card: legal[randomInt(rng, legal.length)]
	};
}
var spadesRules = {
	id: "spades",
	minPlayers: 4,
	maxPlayers: 4,
	setup: (_players, options, rng) => createState(options.settings, options.seed ?? Math.floor(rng() * 2 ** 31), options.dealer ?? randomInt(rng, 4)),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => {
		if (s.turn !== seat || s.result.kind !== "playing") return [];
		if (s.phase === "bidding") {
			const ok = allowedBids(s, seat);
			return [...ok.nil ? [{
				kind: "bid",
				n: 0
			}] : [], ...ok.numbers.map((n) => ({
				kind: "bid",
				n
			}))];
		}
		return legalCards(s, seat).map((card) => ({
			kind: "play",
			card
		}));
	},
	applyMove: (s, seat, m) => applyMove$2(s, seat, m),
	onTimeout: (s) => onTimeout(s),
	status: (s) => s.result,
	chooseMove: chooseMove$2
};
// src/games/sketch/words.ts
var PACKS = [
	{
		id: "90s",
		label: "90s nostalgia",
		words: [
			"Game Boy",
			"Tamagotchi",
			"pager",
			"Walkman",
			"Blockbuster",
			"dial-up internet",
			"Super Soaker",
			"flip phone",
			"boombox",
			"cassette tape",
			"VHS tape",
			"floppy disk",
			"Discman",
			"Furby",
			"Beanie Baby",
			"slap bracelet",
			"scrunchie",
			"overalls",
			"Pokémon cards",
			"Nintendo 64",
			"Polaroid camera",
			"lava lamp",
			"pogs",
			"Etch A Sketch",
			"Rubik's Cube",
			"rollerblades",
			"Trapper Keeper",
			"cordless phone",
			"answering machine",
			"mixtape",
			"bucket hat",
			"windbreaker",
			"Lite-Brite",
			"Bop It",
			"Easy-Bake Oven",
			"phone booth",
			"butterfly clips",
			"jelly sandals",
			"TV on a cart",
			"Gak",
			"yo-yo",
			"Hacky Sack",
			"Moon Shoes",
			"beeper code",
			"Tickle Me Elmo",
			"frosted tips"
		]
	},
	{
		id: "cookout",
		label: "Cookout and family",
		words: [
			"grandma",
			"the uncle on the grill",
			"the potato salad nobody trusts",
			"folding chairs",
			"the kids' table",
			"cooler full of drinks",
			"paper plates",
			"foil pan",
			"hot dog",
			"burger",
			"ribs",
			"corn on the cob",
			"watermelon",
			"baked beans",
			"mac and cheese",
			"sweet tea",
			"lemonade",
			"cornhole",
			"water balloons",
			"sprinkler",
			"bug spray",
			"citronella candle",
			"Bluetooth speaker",
			"the DJ cousin",
			"auntie with the camera",
			"plate to go wrapped in foil",
			"lawn chair",
			"charcoal bag",
			"grill smoke",
			"dominoes",
			"red cup",
			"napkins blowing away",
			"fly swatter",
			"picnic table",
			"pop-up tent",
			"kiddie pool",
			"sparklers",
			"long line for food",
			"spatula",
			"ketchup bottle",
			"ice bag",
			"bag of chips",
			"family photo",
			"baby in a stroller"
		]
	},
	{
		id: "modern",
		label: "Modern life",
		words: [
			"Ozempic",
			"Ring doorbell",
			"air fryer",
			"group chat",
			"Uber",
			"self-checkout",
			"selfie stick",
			"smartwatch",
			"AirPods",
			"video call",
			"phone charger",
			"low battery",
			"QR code",
			"Wi-Fi",
			"binge-watching",
			"food delivery",
			"robot vacuum",
			"e-scooter",
			"electric car",
			"standing desk",
			"working from home",
			"face mask",
			"hand sanitizer",
			"password",
			"emoji",
			"hashtag",
			"influencer",
			"podcast",
			"ring light",
			"smart speaker",
			"drone",
			"tablet",
			"package on the porch",
			"oat milk latte",
			"avocado toast",
			"fitness tracker",
			"pickleball",
			"dance trend",
			"voice note",
			"screenshot",
			"security code text",
			"reusable water bottle",
			"charging cable tangle",
			"muted on Zoom"
		]
	},
	{
		id: "crew",
		label: "Our crew",
		words: [
			"blow dryer",
			"salon chair",
			"lace front",
			"college dorm",
			"slam dunk",
			"flat iron",
			"hair rollers",
			"edge control",
			"bonnet",
			"box braids",
			"wig stand",
			"nail salon",
			"false eyelashes",
			"lipstick",
			"curling iron",
			"shampoo bowl",
			"scissors",
			"barber clippers",
			"basketball hoop",
			"jump shot",
			"sneakers",
			"jersey",
			"scoreboard",
			"referee whistle",
			"crossover",
			"free throw",
			"graduation cap",
			"diploma",
			"textbook",
			"backpack",
			"dining hall",
			"roommate",
			"bunk bed",
			"mini fridge",
			"ramen noodles",
			"all-nighter",
			"library",
			"lecture hall",
			"spring break",
			"hair appointment",
			"mirror selfie",
			"hair bonnet dryer",
			"press-on nails",
			"buzzer beater"
		]
	},
	{
		id: "jamaica",
		label: "Jamaican yard",
		words: [
			"jerk chicken on a drum grill",
			"ackee and saltfish",
			"beef patty",
			"bun and cheese",
			"slamming a domino",
			"dutch pot",
			"sorrel at Christmas",
			"packed route taxi",
			"Red Stripe",
			"cricket",
			"rice and peas",
			"fried dumpling",
			"festival",
			"bammy",
			"oxtail",
			"curry goat",
			"escovitch fish",
			"fried plantain",
			"breadfruit",
			"coconut water",
			"sugar cane",
			"mango tree",
			"hammock",
			"sound system",
			"Jamaican flag",
			"Blue Mountains",
			"waterfall",
			"beach",
			"zinc fence",
			"verandah",
			"tamarind ball",
			"grater cake",
			"Scotch bonnet pepper",
			"coconut tree",
			"callaloo",
			"black cake",
			"peanut porridge",
			"sprinter pose",
			"bobsled",
			"market stall",
			"church hat",
			"June plum",
			"goat in the road",
			"rum cake"
		]
	},
	{
		id: "classics",
		label: "Black American classics",
		words: [
			"Soul Train line",
			"family reunion T-shirts",
			"durag",
			"hot comb on the stove",
			"Sunday dinner",
			"HBCU marching band",
			"Electric Slide",
			"step show",
			"church fan",
			"church hat",
			"choir robe",
			"gospel choir",
			"collard greens",
			"cornbread",
			"sweet potato pie",
			"peach cobbler",
			"fried chicken",
			"red velvet cake",
			"Double Dutch",
			"block party",
			"fire hydrant spray",
			"ice cream truck",
			"barbershop",
			"record player",
			"afro pick",
			"high-top fade",
			"Juneteenth",
			"kente stole",
			"Cupid Shuffle",
			"praise dance",
			"potluck",
			"plastic-covered couch",
			"candy dish",
			"Easter speech",
			"cocoa butter",
			"satin pillowcase",
			"deviled eggs",
			"drumline",
			"graduation party",
			"cookout spades game",
			"grandma’s good china",
			"pressed Sunday suit",
			"big family photo",
			"bowl of grits"
		]
	}
];
function wordsFor(packId, custom = []) {
	if (packId === "custom") return custom;
	if (packId === "mix") return [...new Set(PACKS.flatMap((p) => p.words))];
	return PACKS.find((p) => p.id === packId)?.words ?? [];
}
// src/games/imposter/rules.ts
var CHARACTERS = [
	{
		id: "cubist",
		name: "The Cubist"
	},
	{
		id: "splatter",
		name: "Splatter"
	},
	{
		id: "dots",
		name: "Pop Dot"
	},
	{
		id: "squiggle",
		name: "Neon Squiggle"
	},
	{
		id: "blocks",
		name: "Block Party"
	},
	{
		id: "drip",
		name: "Drip"
	},
	{
		id: "moon",
		name: "Half Moon"
	},
	{
		id: "zigzag",
		name: "Zigzag"
	}
];
/** Gallery-themed words for the default pack; drawn and described easily. */
var ART_WORDS = [
	"paintbrush",
	"easel",
	"museum guard",
	"sculpture",
	"paint splatter",
	"picture frame",
	"selfie with a statue",
	"gift shop",
	"velvet rope",
	"spray paint",
	"mural",
	"clay pot",
	"self-portrait",
	"gold frame",
	"art class",
	"crayon",
	"sketchbook",
	"paint palette",
	"giant banana sculpture",
	"neon sign",
	"stained glass",
	"mosaic",
	"graffiti wall",
	"finger painting",
	"watercolour",
	"statue",
	"gallery opening",
	"price tag",
	"beret",
	"smock",
	"abstract painting",
	"pottery wheel",
	"chalk drawing",
	"comic strip",
	"photo booth",
	"tattoo",
	"origami",
	"glitter",
	"disco ball",
	"balloon animal"
];
var PACK_OPTIONS = [
	{
		id: "art",
		label: "Art gallery"
	},
	...PACKS.map((p) => ({
		id: p.id,
		label: p.label
	})),
	{
		id: "mix",
		label: "Mix of everything"
	}
];
function wordPool(packId) {
	if (packId === "art") return ART_WORDS;
	if (packId === "mix") return [.../* @__PURE__ */ new Set([...ART_WORDS, ...PACKS.flatMap((p) => p.words)])];
	return PACKS.find((p) => p.id === packId)?.words ?? ART_WORDS;
}
function shuffle$1(xs, rng) {
	const a = xs.slice();
	for (let i = a.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1));
		[a[i], a[j]] = [a[j], a[i]];
	}
	return a;
}
/** Lower-case letters and digits only, for comparing words and clues. */
function normalise(text) {
	return text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
}
/** A clue as stored: trimmed, single spaces, no control characters, at most MAX_CLUE characters. */
function cleanClue(text) {
	if (typeof text !== "string") return "";
	return text.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 30);
}
/** True if the clue gives the word away (contains it, or one of its main words). */
function givesAway(clue, word) {
	const c = ` ${normalise(clue)} `;
	const w = normalise(word);
	if (c.includes(` ${w} `)) return true;
	return w.split(" ").filter((x) => x.length >= 4 && ![
		"with",
		"nobody",
		"trusts",
		"full"
	].includes(x)).some((k) => c.includes(` ${k} `) || c.includes(` ${k}s `));
}
/** This seat's secret: from the plan on one screen or the server, from `mine` in a remote view. */
function secretFor(s, seat) {
	const r = s.plan[s.round];
	if (r) return {
		word: r.imposter === seat ? null : r.word,
		imposter: r.imposter === seat
	};
	return s.mine ?? {
		word: null,
		imposter: false
	};
}
function makePlan(players, options, rng) {
	const pool = wordPool(options.pack ?? "art");
	const total = options.rounds === "3" ? 3 : players;
	const imposters = shuffle$1(Array.from({ length: players }, (_, i) => i), rng);
	while (imposters.length < total) imposters.push(Math.floor(rng() * players));
	const words = shuffle$1(pool, rng);
	return Array.from({ length: total }, (_, i) => {
		const word = words[i % words.length];
		const decoys = shuffle$1(pool.filter((w) => w !== word), rng).slice(0, 5);
		return {
			word,
			imposter: imposters[i],
			choices: shuffle$1([word, ...decoys], rng)
		};
	});
}
function freshRound(s, round) {
	return {
		...s,
		round,
		phase: "clue",
		turn: round % s.players,
		clues: [],
		votes: Array(s.players).fill(-2),
		accused: null,
		revealedImposter: null,
		choices: [],
		revealedWord: null,
		guess: null,
		outcome: null
	};
}
function setup$1(players, options, rng) {
	const plan = makePlan(players, options, rng);
	return {
		players,
		plan,
		totalRounds: plan.length,
		round: 0,
		phase: "pick",
		turn: 0,
		characters: Array(players).fill(null),
		clues: [],
		cluesPerPlayer: players >= 6 ? 1 : 2,
		votes: Array(players).fill(-2),
		accused: null,
		revealedImposter: null,
		choices: [],
		revealedWord: null,
		guess: null,
		outcome: null,
		scores: Array(players).fill(0),
		history: []
	};
}
function freeCharacters(s) {
	return CHARACTERS.map((c) => c.id).filter((id) => !s.characters.includes(id));
}
function tally(votes) {
	const counts = /* @__PURE__ */ new Map();
	for (const v of votes) if (v >= 0) counts.set(v, (counts.get(v) ?? 0) + 1);
	let best = null;
	let top = 0;
	let tie = false;
	for (const [seat, n] of counts) if (n > top) [best, top, tie] = [
		seat,
		n,
		false
	];
	else if (n === top) tie = true;
	return tie ? null : best;
}
/** Finishes the round with an outcome: reveals word and imposter, scores it. */
function endRound$1(s, outcome, guess) {
	const plan = s.plan[s.round];
	const scores = s.scores.slice();
	if (outcome === "caught") scores.forEach((_, i) => i !== plan.imposter && (scores[i] = scores[i] + 1));
	else scores[plan.imposter] = scores[plan.imposter] + 2;
	return {
		state: {
			...s,
			phase: "reveal",
			turn: 0,
			guess,
			outcome,
			scores,
			revealedImposter: plan.imposter,
			revealedWord: plan.word,
			choices: plan.choices,
			history: [...s.history, {
				word: plan.word,
				imposter: plan.imposter,
				outcome
			}]
		},
		events: [{
			kind: outcome,
			seat: plan.imposter
		}]
	};
}
function applyMove$1(s, seat, move) {
	if (s.phase === "over") throw new Error("match is over");
	if (seat !== s.turn) throw new Error("not your turn");
	const m = move;
	if (s.phase === "pick") {
		const character = m.character;
		if (m.kind !== "pick" || !freeCharacters(s).includes(character)) throw new Error("pick a free character");
		const characters = s.characters.slice();
		characters[seat] = character;
		const done = seat === s.players - 1;
		const next = {
			...s,
			characters,
			turn: seat + 1
		};
		return {
			state: done ? freshRound(next, 0) : next,
			events: [{
				kind: done ? "round" : "pick",
				seat
			}]
		};
	}
	if (s.phase === "clue") {
		if (m.kind !== "clue") throw new Error("give a clue");
		const text = cleanClue(m.text);
		if (!text) throw new Error("clue is empty");
		const plan = s.plan[s.round];
		if (plan && plan.imposter !== seat && givesAway(text, plan.word)) throw new Error("clue gives the word away");
		return addClue(s, seat, text, false);
	}
	if (s.phase === "vote") {
		const target = m.target;
		if (m.kind !== "vote" || typeof target !== "number" || !Number.isInteger(target) || target < 0 || target >= s.players || target === seat) throw new Error("vote for another player");
		return castVote(s, seat, target);
	}
	if (s.phase === "guess") {
		const word = m.word;
		if (m.kind !== "guess" || typeof word !== "string" || !s.choices.includes(word)) throw new Error("pick one of the choices");
		return endRound$1(s, word === s.plan[s.round].word ? "stole" : "caught", word);
	}
	if (m.kind !== "next") throw new Error("tap Next");
	return nextRound$1(s);
}
function addClue(s, seat, text, skipped) {
	const clues = [...s.clues, skipped ? {
		seat,
		text,
		skipped
	} : {
		seat,
		text
	}];
	return {
		state: clues.length >= s.players * s.cluesPerPlayer ? {
			...s,
			clues,
			phase: "vote",
			turn: s.round % s.players
		} : {
			...s,
			clues,
			turn: (seat + 1) % s.players
		},
		events: [{
			kind: skipped ? "skip" : "clue",
			seat
		}]
	};
}
function castVote(s, seat, target) {
	const votes = s.votes.slice();
	votes[seat] = target;
	if (votes.filter((v) => v === -2).length > 0) return {
		state: {
			...s,
			votes,
			turn: (seat + 1) % s.players
		},
		events: [{
			kind: "vote",
			seat
		}]
	};
	const accused = tally(votes);
	const plan = s.plan[s.round];
	const counted = {
		...s,
		votes,
		accused
	};
	if (accused !== plan.imposter) return endRound$1(counted, "escaped", null);
	return {
		state: {
			...counted,
			phase: "guess",
			turn: plan.imposter,
			revealedImposter: plan.imposter,
			choices: plan.choices
		},
		events: [{
			kind: "unmasked",
			seat: plan.imposter
		}]
	};
}
function nextRound$1(s) {
	if (s.round + 1 >= s.totalRounds) {
		const winners = winnersOf(s.scores);
		return {
			state: {
				...s,
				phase: "over"
			},
			events: [{
				kind: "win",
				winners
			}]
		};
	}
	return {
		state: freshRound(s, s.round + 1),
		events: [{ kind: "round" }]
	};
}
function winnersOf(scores) {
	const top = Math.max(...scores);
	return scores.flatMap((x, i) => x === top ? [i] : []);
}
/** A clue the computer can give: generic, and never the word itself. */
var SAFE_CLUES = [
	"fun",
	"colourful",
	"everyday",
	"classic",
	"family",
	"outside",
	"small",
	"loud"
];
function chooseMove$1(s, seat, _level, rng) {
	switch (s.phase) {
		case "pick": return {
			kind: "pick",
			character: freeCharacters(s)[0]
		};
		case "clue": {
			const plan = s.plan[s.round];
			const ok = SAFE_CLUES.filter((c) => !plan || !givesAway(c, plan.word));
			return {
				kind: "clue",
				text: ok[Math.floor(rng() * ok.length)] ?? "hmm"
			};
		}
		case "vote": {
			const others = Array.from({ length: s.players }, (_, i) => i).filter((i) => i !== seat);
			return {
				kind: "vote",
				target: others[Math.floor(rng() * others.length)]
			};
		}
		case "guess": return {
			kind: "guess",
			word: s.choices[Math.floor(rng() * s.choices.length)]
		};
		default: return { kind: "next" };
	}
}
var imposterRules = {
	id: "imposter",
	minPlayers: 3,
	maxPlayers: 8,
	setup: setup$1,
	currentSeat: (s) => s.phase === "over" ? null : s.turn,
	legalMoves(s, seat) {
		if (s.phase === "over" || seat !== s.turn) return [];
		if (s.phase === "pick") return freeCharacters(s).map((character) => ({
			kind: "pick",
			character
		}));
		if (s.phase === "vote") return Array.from({ length: s.players }, (_, i) => i).filter((i) => i !== seat).map((target) => ({
			kind: "vote",
			target
		}));
		if (s.phase === "guess") return s.choices.map((word) => ({
			kind: "guess",
			word
		}));
		if (s.phase === "reveal") return [{ kind: "next" }];
		return [{
			kind: "clue",
			text: "pass"
		}];
	},
	applyMove: (s, seat, move) => applyMove$1(s, seat, move),
	onTimeout(s, seat) {
		switch (s.phase) {
			case "pick": return applyMove$1(s, seat, {
				kind: "pick",
				character: freeCharacters(s)[0]
			});
			case "clue": return addClue(s, seat, "ran out of time", true);
			case "vote": return castVote(s, seat, -1);
			case "guess": return endRound$1(s, "caught", null);
			case "reveal": return nextRound$1(s);
			default: return {
				state: s,
				events: []
			};
		}
	},
	status(s) {
		return s.phase === "over" ? {
			kind: "won",
			winners: winnersOf(s.scores)
		} : { kind: "playing" };
	},
	chooseMove: chooseMove$1
};
/** What one seat may see in a remote room. */
function redactImposter(s, seat) {
	const over = s.phase === "over";
	return {
		...s,
		plan: over ? s.plan : [],
		mine: seat === null ? {
			word: null,
			imposter: false
		} : secretFor(s, seat),
		votes: s.phase === "vote" ? s.votes.map((v, i) => i === seat || v === -2 ? v : -3) : s.votes
	};
}
// src/games/mystery/cases.ts
/** The family, who appear as suspects in every family case. A player with one of these names plays themselves. */
var FAMILY = [
	"Dorian",
	"Niah",
	"Donyah",
	"Terry",
	"Shaheen",
	"Eli",
	"Grandma Yvonne",
	"Sheikh",
	"Cicero",
	"Nyala",
	"Kaden",
	"Nicky",
	"Phil"
];
var fam = (notes) => FAMILY.map((name) => ({
	name,
	note: notes[name]
}));
var STORY_CASES = [
	{
		id: "cookout",
		title: "The Family Cookout",
		tagline: "The grill was hot. The family was hotter.",
		intro: "The whole family came out for the summer reunion: music in the yard, cards on the table, smoke from the grill. Just after the fireworks, Uncle Reggie — grill master, loan shark, keeper of the secret sauce recipe — was found dead. Nobody has left. Somebody in this family did it.",
		victim: "Uncle Reggie",
		victimNote: "Grill master for thirty years. Lent everybody money. Wrote it all down in a little red book that is now missing.",
		timeOfDeath: "around 9:40 pm, right after the fireworks",
		found: "Uncle Reggie was found face-down by the cooler, apron still on, tongs still in his hand.",
		places: [
			{
				name: "Grill",
				look: "Coals still glowing. A tray of half-done ribs nobody wants to touch now.",
				herrings: ["A burned hot dog bun with one bite out of it.", "An empty bottle of hot sauce, wiped clean of fingerprints — but it was always like that."]
			},
			{
				name: "Spades Table",
				look: "Cards scattered mid-hand. Somebody was about to win a book.",
				herrings: ["A scorecard where someone clearly cheated in round two.", "A sticky cup of red punch with lipstick on the rim."]
			},
			{
				name: "Kitchen",
				look: "Pots everywhere, foil on everything, a fan buzzing in the window.",
				herrings: ["A pan of mac and cheese with a suspicious crater in the middle.", "A recipe card in Grandma’s handwriting, torn in half."]
			},
			{
				name: "Garage",
				look: "Folding chairs, a deep freezer, and the smell of motor oil.",
				herrings: ["An open toolbox with one wrench missing — it has been missing since Easter.", "A cooler full of melted ice and one lonely soda."]
			},
			{
				name: "Front Porch",
				look: "A swing creaking in the breeze. Mosquito coils burning down.",
				herrings: ["A pair of sunglasses left on the swing.", "A phone face-down on the step, buzzing with a group chat."]
			},
			{
				name: "Pool",
				look: "The water is still. A pool noodle floats in a slow circle.",
				herrings: ["Wet footprints from a kid who was told to stay out of the pool.", "A towel with the price tag still on."]
			}
		],
		personas: fam({
			Dorian: "Ran the music all day. Owes Reggie for the new speakers.",
			Niah: "Brought the potato salad. Has wanted the sauce recipe for years.",
			Donyah: "Asked Reggie for a loan last week. Got told no in front of everybody.",
			Terry: "Lost the grill job to Reggie years ago. Still brings his own tongs.",
			Shaheen: "Kept score at the spades table. Swears the scorecard was right.",
			Eli: "Was in charge of the fireworks. Had a perfect view of the yard.",
			"Grandma Yvonne": "Sees all. Says nothing. Until now.",
			Sheikh: "Said grace before the meal. Knows everybody’s business.",
			Cicero: "Showed up late with a mystery dish nobody asked for.",
			Nyala: "Watched the kids by the pool. Says nobody went near the garage.",
			Kaden: "Reggie caught them sneaking ribs off the grill. Twice.",
			Nicky: "Made the mac and cheese. Somebody dug a crater in it, and Nicky wants answers.",
			Phil: "Fixed the cooler this morning. Knows exactly what was in it."
		}),
		weapons: [
			"cast-iron skillet",
			"grill tongs",
			"extension cord",
			"bag of charcoal",
			"folding chair",
			"cooler lid"
		],
		motives: [
			"Reggie’s little red book showed they owed him more than they could ever pay back.",
			"Reggie was going to give the secret sauce recipe to someone else.",
			"Reggie knew a family secret and threatened to tell it at dinner.",
			"Reggie was selling the family house, and they would have lost everything."
		]
	},
	{
		id: "gallery",
		title: "Death at the Art Gallery",
		tagline: "The art was priceless. The collector, less so.",
		intro: "Opening night at the Ashford Gallery: champagne, a string quartet, and a new painting worth more than the building. During the toast the lights flickered. When they came back on, the collector Victor Lane was dead behind the velvet rope — and the painting was still on the wall. So why did he die?",
		victim: "Victor Lane",
		victimNote: "Famous collector. Made artists rich, then ruined them. Carried a ledger of fakes he planned to expose tonight.",
		timeOfDeath: "around 8:15 pm, during the toast",
		found: "Victor Lane lay behind the velvet rope, champagne flute shattered beside him, eyes on the painting.",
		places: [
			{
				name: "Main Hall",
				look: "White walls, one enormous canvas, a velvet rope that is now crooked.",
				herrings: ["A guest book where someone signed “Picasso”.", "A spilled tray of tiny crab cakes."]
			},
			{
				name: "Sculpture Garden",
				look: "Lanterns, marble figures, and a fountain with coins in it.",
				herrings: ["A coin in the fountain from a country that no longer exists.", "A broken statue finger — it broke years ago, the label says so."]
			},
			{
				name: "Artist Studio",
				look: "Turpentine smell, half-finished canvases, a radio playing jazz.",
				herrings: ["A sketch of the victim, with devil horns drawn on.", "A paint palette, still wet, in every colour but red."]
			},
			{
				name: "Gift Shop",
				look: "Postcards, tote bags, and a till left open.",
				herrings: ["A receipt for forty postcards of the same painting.", "A snow globe of the gallery, cracked."]
			},
			{
				name: "Rooftop Bar",
				look: "City lights and an abandoned DJ booth.",
				herrings: ["A business card for a private detective.", "Two glasses, one with ice still melting."]
			},
			{
				name: "Storage Vault",
				look: "Crates, bubble wrap, and a security camera that was unplugged.",
				herrings: ["A crate labelled FRAGILE that is completely empty.", "A forged certificate — for a painting nobody here owns."]
			}
		],
		personas: fam({
			Dorian: "Painted the big canvas on the wall. Victor called it “wallpaper” in the paper.",
			Niah: "Runs the gallery. Owes Victor more than the building is worth.",
			Donyah: "Art history buff. Has whispered all night that the painting is fake.",
			Terry: "Working security tonight. Was not at the post during the toast.",
			Shaheen: "Victor’s assistant for one week. Already knows where the secrets are filed.",
			Eli: "Rival collector. Victor outbid them three times this year.",
			"Grandma Yvonne": "Bought a painting from Victor in 1975. It turned out to be a fake.",
			Sheikh: "Writes the reviews that make or break careers. Brought a notebook.",
			Cicero: "Young painter. Victor bought their first piece, then sold it cheap just to embarrass them.",
			Nyala: "Ran the gift shop till. It came up short tonight.",
			Kaden: "DJ at the rooftop bar. Left the booth right before the toast.",
			Nicky: "Catered the opening. Victor sent the crab cakes back.",
			Phil: "Moved crates in the storage vault all afternoon. The camera down there was unplugged."
		}),
		weapons: [
			"marble bust",
			"poisoned champagne",
			"palette knife",
			"picture wire",
			"bronze award",
			"heavy frame"
		],
		motives: [
			"Victor’s ledger proved they had sold a forgery.",
			"Victor was about to ruin their career in tomorrow’s paper.",
			"Victor had cut them out of a fortune in his will.",
			"Victor was blackmailing them over an old scandal."
		]
	},
	{
		id: "lounge",
		title: "Blackout at the Sullivan Lounge",
		tagline: "The band played on. One guest didn’t.",
		intro: "Friday night at the Sullivan Lounge: candles, a smoky trumpet, and a packed room. At the end of the second set the power cut out for ninety seconds. When the lights came back, club owner Lionel “Sugar” Banks was slumped at his own corner table. The doors were locked. The killer is still in the room.",
		victim: "Sugar Banks",
		victimNote: "Owned the club for twenty years. Sold it secretly last week. Told no one — or so he thought.",
		timeOfDeath: "around 11:30 pm, during the blackout",
		found: "Sugar Banks was slumped at his corner table, a lit cigar still burning in the ashtray.",
		places: [
			{
				name: "Stage",
				look: "Instruments abandoned mid-song. A spotlight stuck on an empty mic.",
				herrings: ["A set list with one song crossed out three times.", "A trumpet mute with gum stuck inside."]
			},
			{
				name: "Bar",
				look: "Rows of bottles, a register drawer hanging open.",
				herrings: ["A cocktail napkin with a phone number and a heart.", "A tip jar that is suddenly very full."]
			},
			{
				name: "Dressing Room",
				look: "Mirror lights, sequins, flowers from an admirer.",
				herrings: ["A bouquet with no card, just a pressed petal.", "Stage makeup in a shade nobody here wears."]
			},
			{
				name: "Back Office",
				look: "A safe, a ledger, and a photo of Sugar with a famous singer.",
				herrings: ["A bill from the electric company, three months overdue.", "A framed gold record — the frame is real, the record is not."]
			},
			{
				name: "Coat Check",
				look: "Racks of coats, a bell, and a ticket book.",
				herrings: ["A coat with a pocket full of sunflower seeds.", "A lost umbrella with initials that match no one."]
			},
			{
				name: "Alley Door",
				look: "Rain, a flickering bulb, and a fire exit propped open with a brick.",
				herrings: ["Cigarette butts — dozens, from many nights.", "A cat that refuses to explain itself."]
			}
		],
		personas: fam({
			Dorian: "Trumpet player. Sugar fired them tonight, then hired them back an hour later.",
			Niah: "Headline singer. The contract ends Sunday.",
			Donyah: "Works coat check. Hears every whisper in the room.",
			Terry: "Regular at the corner table. Retired cop, still carries a notebook.",
			Shaheen: "Bartender. The register is short, and Shaheen knows it.",
			Eli: "Sound tech. Was standing by the fuse box when the lights died.",
			"Grandma Yvonne": "Danced here the night it opened. Says Sugar never deserved the place.",
			Sheikh: "The quiet buyer who signed the papers last week.",
			Cicero: "Piano player. Swears they never stopped playing in the dark.",
			Nyala: "Took photos all night. The camera roll stops right before the blackout.",
			Kaden: "Busser. Cleared Sugar’s table five minutes before the blackout.",
			Nicky: "Cooks in the back kitchen. Sugar owed three weeks of pay.",
			Phil: "Sugar’s oldest friend. Always thought the club would go to Phil one day."
		}),
		weapons: [
			"candlestick lamp",
			"microphone cord",
			"champagne bottle",
			"letter opener",
			"pool cue",
			"brass ashtray"
		],
		motives: [
			"Sugar had sold the club out from under them.",
			"Sugar found out they had been stealing from the register for years.",
			"Sugar was about to reveal who really wrote the club’s biggest hit.",
			"Sugar had changed his will that very morning."
		]
	}
];
var CASES = [...[
	{
		id: "lodge",
		title: "Snowed In at Pine Ridge Lodge",
		tagline: "No roads out. No phone signal. One less guest by morning.",
		intro: "The family rented a cabin lodge for the holidays. Then the blizzard hit: roads closed, power flickering, fire roaring. At midnight the lodge owner, Mr. Halvorsen, was found frozen stiff on the back deck — and the snow outside shows no footprints leaving. Whoever did it is still inside, warming their hands by the fire.",
		victim: "Mr. Halvorsen",
		victimNote: "Grumpy lodge owner. Charged for everything, even the firewood. Kept a lockbox nobody was allowed to touch.",
		timeOfDeath: "around midnight, when the lights went out",
		found: "Mr. Halvorsen was found on the deck, a mug of cocoa frozen solid in his hand.",
		places: [
			{
				name: "Fireplace Lounge",
				look: "A crackling fire, antlers on the wall, a half-finished puzzle on the rug.",
				herrings: ["A puzzle piece hidden under the couch cushion — someone was cheating.", "A marshmallow, burnt to charcoal, still on the stick."]
			},
			{
				name: "Hot Tub",
				look: "Steam rising into the snow. The bubbles are still on.",
				herrings: ["A rubber duck wearing tiny sunglasses.", "A towel frozen into the shape of a chair."]
			},
			{
				name: "Ski Room",
				look: "Skis, poles and a wall of wet boots dripping on the mat.",
				herrings: ["A ski pass from a resort three states away.", "A single mitten with a hole in the thumb."]
			},
			{
				name: "Kitchen",
				look: "A pot of chili, a stack of bowls, and a fridge humming loud.",
				herrings: ["A bag of cocoa powder with a hole chewed in it.", "A burnt grilled cheese hidden in the trash."]
			},
			{
				name: "Loft Bunks",
				look: "Bunk beds, sleeping bags, a flashlight left on.",
				herrings: ["A diary that just says “It’s too cold” forty times.", "A phone charger plugged into nothing."]
			},
			{
				name: "Back Deck",
				look: "Snow piled high, wind howling, a frozen grill under a tarp.",
				herrings: ["A snowman with a carrot nose and a suspicious smile.", "Icicles snapped off the railing — the wind did that."]
			}
		],
		personas: fam({
			Dorian: "Booked the lodge. Argued with Halvorsen about the deposit.",
			Niah: "Claims she was in the hot tub the whole time. Her hair says otherwise.",
			Donyah: "Saw Halvorsen open the lockbox earlier. Hasn’t said a word about it.",
			Terry: "Volunteered to get more firewood — and was gone a long time.",
			Shaheen: "Found the lodge’s Wi-Fi password taped inside the owner’s office.",
			Eli: "First one awake, last one asleep. Notices everything.",
			"Grandma Yvonne": "Knew Halvorsen from back in the day. Won’t say how.",
			Sheikh: "Planned the trip schedule down to the minute. Midnight wasn’t on it.",
			Cicero: "Fixed the fuse box when the power first went out. Knows where every switch is.",
			Nyala: "Was building a snow fort by the deck before the storm got bad.",
			Kaden: "Lost a card game to Halvorsen. Paid for it in firewood duty.",
			Nicky: "Cooked the chili. Halvorsen said it needed salt. Big mistake.",
			Phil: "Took the last hot shower. Nobody has forgiven him."
		}),
		weapons: [
			"icicle",
			"fire poker",
			"snow shovel",
			"frozen fish",
			"ski pole",
			"cast-iron kettle"
		],
		motives: [
			"Halvorsen’s lockbox held the deed to land that belonged to their family.",
			"Halvorsen threatened to keep everyone’s deposit and call the police over a broken window.",
			"Halvorsen knew they had been sneaking out of the lodge every night.",
			"Halvorsen was planning to sell the lodge — the place where they proposed."
		]
	},
	{
		id: "wedding",
		title: "Something Borrowed, Someone Dead",
		tagline: "Dearly beloved, we are gathered here to find a killer.",
		intro: "The wedding was perfect — until the cake. Right after the first dance, the wedding planner, Clarence Vane, was found behind the dessert table, face-down in the second tier. The DJ is still playing. The guests are still dancing. And somewhere in the electric slide line, a killer is keeping perfect time.",
		victim: "Clarence Vane",
		victimNote: "Bossy wedding planner. Had a clipboard, a headset and a secret list of every guest’s embarrassing stories.",
		timeOfDeath: "around 9:15 pm, during the cake cutting",
		found: "Clarence Vane was found face-down in the second tier of the cake, headset still on.",
		places: [
			{
				name: "Dance Floor",
				look: "Disco lights, a crowd mid-slide, and a DJ who won’t stop.",
				herrings: ["A heel snapped clean off a shoe.", "A glow stick, still glowing, stuck to the ceiling."]
			},
			{
				name: "Dessert Table",
				look: "A ruined cake, a chocolate fountain, and nobody standing near it now.",
				herrings: ["A fork with frosting from the top tier — someone sneaked a taste.", "A cupcake with one candle, never lit."]
			},
			{
				name: "Photo Booth",
				look: "Props everywhere: giant glasses, feather boas, a cardboard crown.",
				herrings: ["A photo strip of four people making the same face.", "A rubber chicken prop. Why is there a rubber chicken?"]
			},
			{
				name: "Bridal Suite",
				look: "Garment bags, a mirror covered in sticky notes, flowers everywhere.",
				herrings: ["A spare veil with a coffee stain.", "A note: “DO NOT let Uncle sing.”"]
			},
			{
				name: "Parking Lot",
				look: "Tin cans tied to a car, “Just Married” written in shaving cream.",
				herrings: ["A shaving cream can, completely empty.", "A car alarm that has been going off since 8 pm."]
			},
			{
				name: "Kitchen",
				look: "Caterers rushing, plates stacked high, a sink full of champagne glasses.",
				herrings: ["A tray of shrimp that has definitely been out too long.", "A chef’s hat with a name stitched inside — the chef is on break."]
			}
		],
		personas: fam({
			Dorian: "Best man. Had the rings. Lost the rings. Found the rings.",
			Niah: "Maid of honour. Clarence took her microphone during the toast.",
			Donyah: "In charge of the guest book. Says half the names in it are fake.",
			Terry: "Brought his own playlist. Clarence said no. Twice.",
			Shaheen: "Caught the bouquet. Looked terrified about it.",
			Eli: "Ring bearer energy. Everywhere at once, all night.",
			"Grandma Yvonne": "Sat front row. Saw everything. Approved of almost nothing.",
			Sheikh: "Gave the toast. Clarence cut it off at minute nine.",
			Cicero: "Ushered the guests. Seated Clarence right next to the speakers.",
			Nyala: "Flower girl duties. Has petals in places petals shouldn’t be.",
			Kaden: "Ran the photos. Has a picture of everyone — except at 9:15.",
			Nicky: "Did everyone’s hair. Clarence said the bride’s was “fine”.",
			Phil: "Showed up in a white suit. To a wedding. Clarence had words."
		}),
		weapons: [
			"cake knife",
			"champagne bottle",
			"flower vase",
			"microphone stand",
			"garter belt",
			"heavy centerpiece"
		],
		motives: [
			"Clarence was about to read their most embarrassing story out loud at the reception.",
			"Clarence had overcharged the family thousands of dollars and they found the receipts.",
			"Clarence tried to stop the wedding — and nearly succeeded.",
			"Clarence knew who really lost the rings, and was going to tell."
		]
	},
	{
		id: "videoshoot",
		title: "Cut! Murder on the Music Video Set",
		tagline: "Lights. Camera. Homicide.",
		intro: "The family landed cameo roles in a music video for a rising star. Smoke machines, a vintage car, an entire crew. Between takes, the director, Jax Monroe, was found slumped in his folding chair, megaphone at his feet. The cameras were rolling — but somebody switched them off for exactly two minutes.",
		victim: "Jax Monroe",
		victimNote: "Hotshot director. Yelled “again!” forty times a day. Owned the only copy of the footage everyone wanted.",
		timeOfDeath: "around 3:00 pm, during the lunch break",
		found: "Jax Monroe was found slumped in his director’s chair, megaphone at his feet.",
		places: [
			{
				name: "Main Stage",
				look: "A vintage car under bright lights, smoke drifting across the floor.",
				herrings: ["A tub of glitter, spilled in a perfect circle.", "A cardboard cutout of the singer, knocked over."]
			},
			{
				name: "Makeup Trailer",
				look: "Mirrors ringed with bulbs, wigs on stands, a curling iron still hot.",
				herrings: ["A wig with a twig stuck in it.", "A lipstick worn down to nothing."]
			},
			{
				name: "Wardrobe Rack",
				look: "Racks of sequins, leather jackets and one very large hat.",
				herrings: ["A jacket with a phone number written inside the collar.", "A sock. Just one. Glittery."]
			},
			{
				name: "Catering Tent",
				look: "Trays of wraps, a coffee urn, and a sign saying CAST FIRST.",
				herrings: ["A coffee cup with someone’s name spelled four different ways.", "A plate of wings with only the flats eaten."]
			},
			{
				name: "Control Booth",
				look: "Monitors, cables, a soundboard blinking red.",
				herrings: ["A sticky note with a password crossed out.", "An energy drink can, still cold, nobody claims."]
			},
			{
				name: "Back Lot",
				look: "Generators humming, a golf cart, and a fence with a gap in it.",
				herrings: ["Golf cart tyre tracks in a big lazy loop.", "A security badge for a totally different movie."]
			}
		],
		personas: fam({
			Dorian: "Background dancer. Jax cut his best move from the final edit.",
			Niah: "Stylist for the day. Jax called her outfit choices “a crime”.",
			Donyah: "Ran the clapboard. Knows exactly who was where on every take.",
			Terry: "Drove the vintage car. Scratched it. Jax noticed.",
			Shaheen: "Wanted a speaking line. Didn’t get one.",
			Eli: "Kept wandering into the shot. Jax had him banned from set.",
			"Grandma Yvonne": "Brought her own folding chair. Sat in Jax’s by “accident”.",
			Sheikh: "Executive producer, technically. Paid for the shoot and wanted the final cut.",
			Cicero: "Ran the smoke machine. The smoke was thickest right at 3:00.",
			Nyala: "Choreographed the dance. Jax changed it twelve times.",
			Kaden: "Filmed behind-the-scenes on his phone. The battery died at the worst moment.",
			Nicky: "Did makeup. Jax made her redo his eyebrows four times.",
			Phil: "Did the lunch run. Came back with the wrong order and a strange story."
		}),
		weapons: [
			"boom microphone",
			"sandbag",
			"curling iron",
			"clapboard",
			"light stand",
			"trophy prop"
		],
		motives: [
			"Jax’s footage showed them doing something they swore never happened.",
			"Jax was cutting them out of the video entirely.",
			"Jax owed them money from a gig years ago and laughed about it.",
			"Jax was going to post their blooper reel online."
		]
	},
	{
		id: "cruise",
		title: "Overboard on the Family Cruise",
		tagline: "All-you-can-eat buffet. All-you-can-suspect family.",
		intro: "Seven days in the Caribbean, all inclusive. Night four: island night on the top deck, steel drums and limbo. At the stroke of eleven, the ship’s entertainment director, Captain Fun (real name: Gerald), was found tangled in the limbo pole. The ship is in the middle of the ocean. Nobody can leave — and the killer knows it.",
		victim: "Gerald “Captain Fun”",
		victimNote: "Entertainment director. Ran every game with a whistle. Had been quietly cheating the trivia night so his favourites won.",
		timeOfDeath: "around 11:00 pm, during limbo night",
		found: "Captain Fun was found tangled in the limbo pole, whistle still around his neck.",
		places: [
			{
				name: "Pool Deck",
				look: "Lounge chairs, steel drums, and a limbo pole lying in the water.",
				herrings: ["A coconut cup with a tiny umbrella, still full.", "A flip-flop floating in circles in the pool."]
			},
			{
				name: "Buffet",
				look: "A dessert station, an ice sculpture of a dolphin, and a lot of crab legs.",
				herrings: ["A plate piled with eleven crab legs, abandoned.", "The ice dolphin is missing its nose — it melted, the chef says."]
			},
			{
				name: "Casino",
				look: "Slot machines ringing, a blackjack table, and a chip on the carpet.",
				herrings: ["A poker chip worth more than the whole trip.", "A lucky rabbit’s foot keychain, not so lucky now."]
			},
			{
				name: "Cabin Hallway",
				look: "Long, narrow, identical doors, room service trays stacked outside.",
				herrings: ["A “Do Not Disturb” sign hung upside down.", "A room service order for nine desserts and no meal."]
			},
			{
				name: "Karaoke Lounge",
				look: "Neon lights, a tiny stage, and a microphone still warm.",
				herrings: ["A song request slip: “Anything but this song again”.", "A tambourine with a dent in it from enthusiasm."]
			},
			{
				name: "Lifeboat Station",
				look: "Orange vests, a dark corner, and the sound of waves below.",
				herrings: ["A life vest with a name tag from a different ship.", "Binoculars pointed at a passing island."]
			}
		],
		personas: fam({
			Dorian: "Won the limbo contest two nights running. Lost tonight. Took it hard.",
			Niah: "Spa day every day. Says she never left the spa. The spa closes at nine.",
			Donyah: "Booked the trip for everyone. Found an extra charge on the bill.",
			Terry: "Challenged Captain Fun to trivia. Lost to a question that was wrong.",
			Shaheen: "Has been to the casino every night. Up big, he says.",
			Eli: "Made friends with the whole crew in two days. Knows the ship’s secrets.",
			"Grandma Yvonne": "Brought her own seasoning to the buffet. The chef took it personally.",
			Sheikh: "Planned every shore excursion. Captain Fun cancelled his favourite.",
			Cicero: "Signed up for the talent show. Captain Fun gave his slot away.",
			Nyala: "Her cabin is right by the lifeboat station. She heard something.",
			Kaden: "Won the belly-flop contest. The prize never showed up.",
			Nicky: "Captain Fun dragged her into the dance-off without asking.",
			Phil: "Fell asleep by the pool on day one. The sunburn makes him easy to spot."
		}),
		weapons: [
			"limbo pole",
			"life preserver",
			"conga drum",
			"anchor paperweight",
			"frozen lobster",
			"champagne flute"
		],
		motives: [
			"Captain Fun rigged trivia night and cost them the grand prize.",
			"Captain Fun saw them doing something at the casino they would rather keep quiet.",
			"Captain Fun was about to have them kicked off the ship at the next port.",
			"Captain Fun found out they had sneaked a stowaway on board."
		]
	},
	{
		id: "gameshow",
		title: "Final Round: Murder on Family Feast",
		tagline: "Survey says… somebody did it.",
		intro: "The family made it onto Family Feast, the hottest game show on TV. Bright lights, a live audience, a $50,000 grand prize. During the commercial break before the final round, host Chip Diamond — perfect teeth, terrible jokes — was found slumped behind the prize wheel. The cameras come back on in five minutes. Find the killer before the show goes live.",
		victim: "Chip Diamond",
		victimNote: "Game show host for twenty years. Charming on camera, cruel off it. Kept the answer cards in his jacket pocket — and they are missing.",
		timeOfDeath: "around 7:45 pm, during the commercial break",
		found: "Chip Diamond was found slumped behind the prize wheel, still holding his cue cards.",
		places: [
			{
				name: "Main Stage",
				look: "Podiums, a giant scoreboard, and the prize wheel still spinning slowly.",
				herrings: ["A buzzer that sticks every time you press it.", "Confetti from the last show, swept into a corner."]
			},
			{
				name: "Green Room",
				look: "A couch, a mirror, and a snack table that has been completely raided.",
				herrings: ["An empty bag of hot chips and orange fingerprints on the remote.", "A contestant badge for a family from last season."]
			},
			{
				name: "Control Room",
				look: "Rows of screens, a countdown clock, and a producer’s cold coffee.",
				herrings: ["A script with every joke crossed out in red pen.", "A sticky note: “Do NOT let Chip ad-lib.”"]
			},
			{
				name: "Prize Vault",
				look: "A cage of prizes: a jet ski, a fridge, and a giant novelty cheque.",
				herrings: ["A jet ski key on a floating keychain.", "A blender still in its box with a dent in the corner."]
			},
			{
				name: "Makeup Room",
				look: "Powder, hairspray, and a chair with CHIP stitched on the back.",
				herrings: ["A tub of teeth-whitening strips, nearly empty.", "A toupee on a stand. Whose? Nobody will say."]
			},
			{
				name: "Audience Seats",
				look: "Three hundred empty chairs and an APPLAUSE sign flickering.",
				herrings: ["A homemade sign: “WE LOVE YOU CHIP” with the CHIP scribbled out.", "A lost phone playing the show’s theme song on repeat."]
			}
		],
		personas: fam({
			Dorian: "Team captain. Chip mocked his answer on live TV.",
			Niah: "Buzzed in early three times. Chip docked the points every time.",
			Donyah: "Walked past the answer cards in the green room. Says she didn’t look.",
			Terry: "Spun the prize wheel so hard it came off its hinge.",
			Shaheen: "Kept the family’s score. Thinks the scoreboard was rigged.",
			Eli: "Took the backstage tour twice. Knows every hallway.",
			"Grandma Yvonne": "Shouted every answer before the contestants could. Chip did not like it.",
			Sheikh: "Read the prize contract. Found a clause that cancels the prize if the host “is unavailable”.",
			Cicero: "Sat in the audience to cheer. Left his seat during the break.",
			Nyala: "Was promised a walk-on. Chip forgot her name on air.",
			Kaden: "Filmed everything for the family group chat — except the break.",
			Nicky: "Designed the team’s matching outfits. Chip called them “loud”.",
			Phil: "Ate all the green room snacks. Chip banned him from the green room."
		}),
		weapons: [
			"golden buzzer",
			"host trophy",
			"prize wheel peg",
			"stage spotlight",
			"novelty cheque",
			"microphone"
		],
		motives: [
			"Chip was rigging the final round so another family would win.",
			"Chip was about to disqualify them for seeing the answers.",
			"Chip had their worst blooper and planned to play it on air.",
			"Chip owed them money from a bet he swore he never made."
		]
	},
	{
		id: "dits",
		title: "Last Call at Dit’s Restaurant & Grill",
		tagline: "Oxtail on the stove. A body in the walk-in.",
		intro: "Saturday night at Dit’s Restaurant & Grill: a full house, jerk smoke rolling off the grill, and the family’s long table booked for a birthday dinner. Just before the cake came out, the restaurant’s new investor, Mr. Bartholomew Crane, was found locked in the walk-in freezer. The front door was bolted for the private party. Whoever did it is still sitting at the table.",
		victim: "Mr. Crane",
		victimNote: "Bought half of Dit’s last month. Wanted to change the recipes, shrink the portions and raise the prices.",
		timeOfDeath: "around 9:15 pm, just before the birthday cake",
		found: "Mr. Crane was found in the walk-in freezer, a clipboard of new menu prices frozen to his glove.",
		places: [
			{
				name: "Dining Room",
				look: "Long tables pushed together, balloons, and a birthday banner hanging a little crooked.",
				herrings: ["A birthday card signed by everyone except one person.", "A napkin folded into a swan, then crushed flat."]
			},
			{
				name: "Grill Line",
				look: "Jerk chicken smoking, flames jumping, a ticket rail full of orders.",
				herrings: ["A burnt festival with one bite out of it.", "A bottle of scotch bonnet sauce with the cap missing."]
			},
			{
				name: "Walk-in Freezer",
				look: "Frosted shelves, boxes of meat, and a latch that sticks if you slam it.",
				herrings: ["A tub of rum raisin ice cream with a spoon still in it.", "A frozen work glove that belongs to the kitchen staff."]
			},
			{
				name: "Bar",
				look: "Sorrel on tap and a TV replaying the cricket highlights.",
				herrings: ["A bar tab left open under a fake name.", "A lime wedge squeezed completely dry."]
			},
			{
				name: "Back Office",
				look: "A desk buried in receipts and a photo from the restaurant’s opening day.",
				herrings: ["A letter from the health inspector — the restaurant passed.", "The first dollar the restaurant ever made, framed on the wall."]
			},
			{
				name: "Patio",
				look: "String lights, dominoes slapping the table, and old reggae on the speaker.",
				herrings: ["A domino game stopped on a double six.", "Sunglasses left on a chair — at night."]
			}
		],
		personas: fam({
			Dorian: "Booked the private party. Got into it with Crane over the bill.",
			Niah: "Guest of honor. Crane cut the cake order in half.",
			Donyah: "Waited tables here for years. Crane wanted to cut the staff.",
			Terry: "Runs the grill. Crane wanted to change the jerk recipe.",
			Shaheen: "Keeps the books at Dit’s. Found numbers in Crane’s papers that don’t add up.",
			Eli: "Won every domino game on the patio. Had a clear view of the back door.",
			"Grandma Yvonne": "Gave Dit’s the original oxtail recipe. Crane wanted it off the menu.",
			Sheikh: "Gave a toast before dinner. Disappeared right after.",
			Cicero: "Brought a cooler of their own drinks. Crane made them leave it outside.",
			Nyala: "Decorated the dining room. Swears someone moved the balloons.",
			Kaden: "Was sent to the walk-in for ice. Says the latch was already stuck.",
			Nicky: "Baked the birthday cake at home. Crane said it tasted store-bought.",
			Phil: "Fixed the freezer door last week. Knows exactly how the latch sticks."
		}),
		weapons: [
			"cast-iron Dutch pot",
			"meat cleaver",
			"rolling pin",
			"bottle of rum",
			"frozen leg of lamb",
			"box of dominoes"
		],
		motives: [
			"Crane was going to fire the whole staff and close Dit’s for a remodel.",
			"Crane found out they had been taking food home without paying.",
			"Crane was going to sell the family oxtail recipe to a restaurant chain.",
			"Crane had proof they still owed him money from an old bet."
		]
	},
	{
		id: "bank",
		title: "Heist Night at Island Bank",
		tagline: "The vault was locked. The manager wasn’t so lucky.",
		intro: "The family was invited to an after-hours gala in the grand hall of Island Bank in Kingston. Halfway through the speeches the alarms blared and the lights went red. When the guards got the doors open again, vault manager Mr. Augustus Pryce was dead beside the vault — and one gold bar was gone. The building went into lockdown. Nobody has left.",
		victim: "Mr. Pryce",
		victimNote: "Ran the vault for twenty years. Knew every combination. Kept a black notebook of everybody’s debts.",
		timeOfDeath: "around 10:00 pm, when the alarms went off",
		found: "Mr. Pryce lay beside the open vault door, one gold coin clutched in his fist.",
		places: [
			{
				name: "Grand Hall",
				look: "Marble floors, a chandelier, and rows of chairs facing an empty podium.",
				herrings: ["A speech with the last page missing.", "A champagne glass with a tiny Jamaican flag pin dropped inside."]
			},
			{
				name: "Vault",
				look: "A steel door a foot thick and safety deposit boxes floor to ceiling.",
				herrings: ["A deposit box full of old coins from 1969.", "A gold bar wrapper — it’s chocolate."]
			},
			{
				name: "Money Museum",
				look: "Glass cases of old banknotes and coins, and a display about Jamaica’s first dollar.",
				herrings: ["A fingerprint smudge on a display case — from a school trip this morning.", "A museum brochure folded into a paper airplane."]
			},
			{
				name: "Security Room",
				look: "A wall of screens, half of them showing nothing but static.",
				herrings: ["A guard’s crossword, finished in pen.", "A cold cup of Blue Mountain coffee."]
			},
			{
				name: "Teller Windows",
				look: "A long counter, pens on chains, and a “Next customer, please” sign.",
				herrings: ["A deposit slip with a phone number on the back.", "A pen that isn’t chained to anything."]
			},
			{
				name: "Rooftop Terrace",
				look: "Kingston lights, a cool breeze, and the harbour far below.",
				herrings: ["Cigar ash on the railing, hours old.", "A dropped earring shaped like a hummingbird."]
			}
		],
		personas: fam({
			Dorian: "Got an invitation to the gala. Nobody knows how.",
			Niah: "Opened a safety deposit box this afternoon. Won’t say what’s inside.",
			Donyah: "Took the vault tour and asked a lot of questions about the locks.",
			Terry: "Retired bank guard. Still knows the shift change by heart.",
			Shaheen: "Accountant. Spotted something wrong in Pryce’s ledger last month.",
			Eli: "Was on the rooftop when the alarms went off. Alone.",
			"Grandma Yvonne": "Has banked here for fifty years. Pryce once lost her savings book.",
			Sheikh: "Gave a speech at the gala. Pryce heckled from the front row.",
			Cicero: "Fixed the security cameras last week. Half of them are static tonight.",
			Nyala: "Spent the whole night in the money museum. Knows every coin by heart.",
			Kaden: "Asked Pryce for a summer job. Got laughed at.",
			Nicky: "Catered the gala. Pryce complained about the patties.",
			Phil: "Owes Pryce money. It’s in the black notebook — and the notebook is missing."
		}),
		weapons: [
			"gold bar",
			"bag of coins",
			"velvet rope",
			"letter opener",
			"marble paperweight",
			"heavy ledger"
		],
		motives: [
			"Pryce’s black notebook showed exactly how much they owed.",
			"Pryce caught them trying to open a deposit box that wasn’t theirs.",
			"Pryce was about to report a mistake that would cost them their job.",
			"Pryce knew the real story of where the family money came from."
		]
	}
], ...STORY_CASES];
/** Physical traits every suspect has, in public. The killer’s traits leave evidence. */
var TRAIT_CATS = [
	{
		id: "shoes",
		label: "Shoes",
		values: [
			"boots",
			"sneakers",
			"dress shoes",
			"sandals"
		]
	},
	{
		id: "extra",
		label: "Wearing",
		values: [
			"glasses",
			"a hat",
			"a watch",
			"a gold chain"
		]
	},
	{
		id: "hand",
		label: "Hand",
		values: ["left-handed", "right-handed"]
	}
];
/** Two wordings for each trait clue, so repeated clues read differently. */
var TRAIT_CLUES = {
	boots: ["Heavy boot prints at the {place}, heading for the door.", "A clump of mud from a boot tread, still wet, by the {place}."],
	sneakers: ["A sneaker scuff on the {place} floor — someone left in a hurry.", "A sneaker lace, snapped, caught on a nail at the {place}."],
	"dress shoes": ["A hard-soled dress-shoe print, sharp and clean, at the {place}.", "A shoe-shine smear on the {place} floorboards."],
	sandals: ["A sandal strap, torn off, left at the {place}.", "Bare toe prints next to a sandal sole at the {place}."],
	glasses: ["A cracked lens from a pair of glasses at the {place}.", "A tiny glasses screw on the {place} floor."],
	"a hat": ["A hat lying upside down at the {place}, brim bent.", "Hat-band fibres snagged on a hook at the {place}."],
	"a watch": ["A broken watch strap — not the victim’s — at the {place}.", "A watch face, stopped at the time of death, at the {place}."],
	"a gold chain": ["A gold chain link caught on the victim’s sleeve — found at the {place}.", "A gold clasp, freshly snapped, at the {place}."],
	"left-handed": ["A note at the {place} written by a left hand — the ink smeared to the right.", "The bruise pattern found at the {place} shows a left-handed blow."],
	"right-handed": ["A note at the {place} written by a right hand, slanting hard.", "The bruise pattern found at the {place} shows a right-handed blow."]
};
/** Personas for seats: a player whose name matches a suspect plays that suspect; the rest are dealt from what is left. */
function matchPersonas(file, names, deal) {
	const norm = (x) => x.toLowerCase().replace(/[^a-z]+/g, " ").trim();
	const taken = /* @__PURE__ */ new Set();
	const out = names.map((n) => {
		const nm = norm(n);
		if (!nm) return null;
		const i = file.personas.findIndex((p, k) => !taken.has(k) && (norm(p.name) === nm || norm(p.name).split(" ").includes(nm)));
		if (i < 0) return null;
		taken.add(i);
		return i;
	});
	const rest = deal.filter((k) => !taken.has(k));
	return out.map((v) => v ?? rest.shift());
}
function caseById(id) {
	return CASES.find((c) => c.id === id) ?? CASES[0];
}
var CASE_OPTIONS = [{
	id: "random",
	label: "Surprise me",
	hint: "A random case file."
}, ...CASES.map((c) => ({
	id: c.id,
	label: c.title,
	hint: c.tagline
}))];
/** First round the Killer may silence: later in small games, so they don’t end too fast. */
var silenceFrom = (players) => players < 6 ? 3 : 2;
var shuffle = (xs, rng) => {
	const a = xs.slice();
	for (let i = a.length - 1; i > 0; i--) {
		const j = Math.floor(rng() * (i + 1));
		[a[i], a[j]] = [a[j], a[i]];
	}
	return a;
};
var pick = (xs, rng) => xs[Math.floor(rng() * xs.length)];
var cardId = (rng) => Math.floor(rng() * 36 ** 8).toString(36).padStart(8, "0");
var isBad = (r) => r === "killer" || r === "accomplice";
var traitKey = (t) => TRAIT_CATS.map((c) => t[c.id]).join("|");
function traitClue(value, variant, placeName) {
	return (TRAIT_CLUES[value] ?? ["Something strange in the {place}.", "Something strange in the {place}."])[variant % 2].replace("{place}", placeName.toLowerCase());
}
function setup(players, options, rng) {
	const file = options.caseId && options.caseId !== "random" ? caseById(options.caseId) : pick(CASES, rng);
	const seats = shuffle(Array.from({ length: players }, (_, i) => i), rng);
	const roles = Array(players).fill("witness");
	roles[seats[0]] = "killer";
	roles[seats[1]] = "detective";
	if (players >= 7) roles[seats[2]] = "accomplice";
	const killer = seats[0];
	const randomTraits = () => Object.fromEntries(TRAIT_CATS.map((c) => [c.id, pick(c.values, rng)]));
	const traits = Array.from({ length: players }, randomTraits);
	for (let i = 0; i < players; i++) while (i !== killer && traitKey(traits[i]) === traitKey(traits[killer])) traits[i] = randomTraits();
	const scene = Math.floor(rng() * 6);
	const weapon = Math.floor(rng() * file.weapons.length);
	const motive = Math.floor(rng() * file.motives.length);
	const others = Array.from({ length: 6 }, (_, i) => i).filter((i) => i !== scene);
	const piles = Array.from({ length: 6 }, () => []);
	const add = (place, c) => piles[place].push({
		...c,
		id: cardId(rng),
		place
	});
	for (const c of TRAIT_CATS) {
		const value = traits[killer][c.id];
		[scene, pick(others, rng)].forEach((place, v) => add(place, {
			kind: "trait",
			cat: c.id,
			value,
			text: traitClue(value, v, file.places[place].name)
		}));
	}
	const personas = matchPersonas(file, Array.from({ length: players }, (_, i) => typeof options.names?.[i] === "string" ? options.names[i] : ""), shuffle(file.personas.map((_, i) => i), rng));
	for (let s = 0; s < players; s++) {
		if (s === killer) continue;
		const where = file.places[pick(others, rng)].name;
		add(pick(others, rng), {
			kind: "alibi",
			text: `${file.personas[personas[s]].name} was seen at the ${where.toLowerCase()} at the time of death.`
		});
	}
	file.places.forEach((p, place) => p.herrings.forEach((text) => add(place, {
		kind: "herring",
		text
	})));
	add(scene, {
		kind: "weapon",
		text: `The ${file.weapons[weapon]} — wiped down, but out of place.`
	});
	return {
		players,
		caseId: file.id,
		scene,
		round: 1,
		maxRounds: 5,
		phase: "night",
		turn: 0,
		personas,
		traits,
		standing: Array(players).fill("in"),
		roles,
		piles: piles.map((p) => shuffle(p, rng)),
		hands: Array.from({ length: players }, () => []),
		board: [],
		pendingSilence: null,
		dawn: null,
		votes: Array(players).fill(-2),
		verdicts: [],
		weapon,
		motive,
		winner: null
	};
}
var alive = (s) => s.standing.flatMap((st, i) => st === "in" ? [i] : []);
/** First seat still in, starting from the round's rotating first seat. */
function firstIn(s) {
	const order = alive(s);
	return order[(s.round - 1) % order.length];
}
/** Turn order this round: alive seats, rotated so a different player goes first each round. */
function order$1(s) {
	const a = alive(s);
	const k = (s.round - 1) % a.length;
	return [...a.slice(k), ...a.slice(0, k)];
}
function after(s, seat) {
	const o = order$1(s);
	const i = o.indexOf(seat);
	return i >= 0 && i + 1 < o.length ? o[i + 1] : null;
}
/** Killer wins when the town still in is no bigger than the Killer's team still in. */
function killerAhead(s) {
	const a = alive(s);
	const bad = a.filter((i) => isBad(s.roles[i])).length;
	return s.roles.some((r, i) => r === "killer" && s.standing[i] === "in") && a.length - bad <= bad;
}
function cleanText(text) {
	if (typeof text !== "string") return "";
	return text.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}
function endNight(s) {
	let next = s;
	const silenced = s.pendingSilence;
	if (silenced !== null && s.standing[silenced] === "in") {
		const standing = s.standing.slice();
		standing[silenced] = "silenced";
		const lastWords = s.hands[silenced].filter((c) => c.kind !== "lab").map((card) => ({
			seat: silenced,
			round: s.round,
			card,
			lastWords: true
		}));
		const hands = s.hands.slice();
		hands[silenced] = [];
		next = {
			...s,
			standing,
			hands,
			board: [...s.board, ...lastWords]
		};
	}
	next = {
		...next,
		pendingSilence: null,
		dawn: {
			round: s.round,
			silenced: silenced ?? null
		}
	};
	if (killerAhead(next)) return {
		state: {
			...next,
			phase: "over",
			winner: "killer"
		},
		events: [{
			kind: "dawn",
			seat: silenced ?? void 0
		}, {
			kind: "win",
			team: "killer"
		}]
	};
	const talk = {
		...next,
		phase: "talk"
	};
	return {
		state: {
			...talk,
			turn: firstIn(talk)
		},
		events: [{
			kind: "dawn",
			seat: silenced ?? void 0
		}]
	};
}
function afterNightAction(s, seat, events) {
	const n = after(s, seat);
	if (n !== null) return {
		state: {
			...s,
			turn: n
		},
		events
	};
	const t = endNight(s);
	return {
		state: t.state,
		events: [...events, ...t.events]
	};
}
function count(s) {
	const tally = /* @__PURE__ */ new Map();
	let abstain = 0;
	for (const v of s.votes) if (v >= 0) tally.set(v, (tally.get(v) ?? 0) + 1);
	else if (v === -1) abstain++;
	let accused = null;
	let top = 0;
	let tie = false;
	for (const [seat, n] of tally) if (n > top) [accused, top, tie] = [
		seat,
		n,
		false
	];
	else if (n === top) tie = true;
	if (tie || top <= abstain) accused = null;
	const standing = s.standing.slice();
	if (accused !== null) standing[accused] = "jailed";
	const role = accused === null ? null : s.roles[accused];
	let next = {
		...s,
		standing,
		phase: "verdict",
		verdicts: [...s.verdicts, {
			round: s.round,
			accused,
			role
		}]
	};
	if (role === "killer") next = {
		...next,
		winner: "town"
	};
	else if (killerAhead(next) || s.round >= s.maxRounds) next = {
		...next,
		winner: "killer"
	};
	return {
		state: {
			...next,
			turn: alive(next)[0] ?? 0
		},
		events: [{
			kind: accused === null ? "hung" : "jailed",
			seat: accused ?? void 0,
			role
		}]
	};
}
function applyMove(s, seat, move, rng) {
	if (s.phase === "over") throw new Error("case closed");
	if (seat !== s.turn) throw new Error("not your turn");
	const m = move ?? {};
	const role = s.roles[seat];
	if (s.phase === "night") {
		if (m.kind === "pass") return afterNightAction(s, seat, [{
			kind: "act",
			seat
		}]);
		if (m.kind === "search") {
			const place = m.place;
			if (typeof place !== "number" || !Number.isInteger(place) || place < 0 || place >= 6) throw new Error("search a place");
			const piles = s.piles.slice();
			const pile = piles[place].slice();
			const card = pile.shift();
			piles[place] = pile;
			const hands = s.hands.slice();
			if (card) hands[seat] = [...hands[seat], card];
			return afterNightAction({
				...s,
				piles,
				hands
			}, seat, [{
				kind: "act",
				seat
			}]);
		}
		if (m.kind === "plant") {
			if (!isBad(role)) throw new Error("only the killer’s team can plant");
			const { place, cat, value } = m;
			const c = TRAIT_CATS.find((x) => x.id === cat);
			const killer = s.roles.indexOf("killer");
			if (typeof place !== "number" || !Number.isInteger(place) || place < 0 || place >= 6) throw new Error("plant in a place");
			if (!c || !c.values.includes(value) || s.traits[killer][c.id] === value) throw new Error("plant a false trait");
			const file = caseById(s.caseId);
			const card = {
				id: cardId(rng),
				kind: "trait",
				cat: c.id,
				value,
				place,
				planted: true,
				by: seat,
				text: traitClue(value, Math.floor(rng() * 2), file.places[place].name)
			};
			const piles = s.piles.slice();
			const pile = piles[place].slice();
			pile.splice(Math.floor(rng() * (pile.length + 1)), 0, card);
			piles[place] = pile;
			return afterNightAction({
				...s,
				piles
			}, seat, [{
				kind: "act",
				seat
			}]);
		}
		if (m.kind === "silence") {
			const target = m.target;
			if (role !== "killer" || s.round < silenceFrom(s.players)) throw new Error("the killer cannot silence yet");
			if (typeof target !== "number" || s.standing[target] !== "in" || target === seat || isBad(s.roles[target])) throw new Error("silence another player");
			return afterNightAction({
				...s,
				pendingSilence: target
			}, seat, [{
				kind: "act",
				seat
			}]);
		}
		if (m.kind === "analyze") {
			if (role !== "detective") throw new Error("only the detective");
			const id = m.cardId;
			const card = [...s.hands[seat], ...s.board.flatMap((b) => b.card ? [b.card] : [])].find((c) => c.id === id && c.kind !== "lab");
			if (!card) throw new Error("analyze one of your cards or one on the board");
			const genuine = !card.planted;
			const short = card.text.length > 60 ? `${card.text.slice(0, 57)}…` : card.text;
			const lab = {
				id: cardId(rng),
				kind: "lab",
				place: null,
				labOf: card.id,
				genuine,
				text: `Lab result: “${short}” is ${genuine ? "GENUINE" : "PLANTED — fake evidence"}.`
			};
			const hands = s.hands.slice();
			hands[seat] = [...hands[seat], lab];
			return afterNightAction({
				...s,
				hands
			}, seat, [{
				kind: "act",
				seat
			}]);
		}
		throw new Error("choose a night action");
	}
	if (s.phase === "talk") {
		if (m.kind !== "talk") throw new Error("share or speak");
		const text = cleanText(m.text);
		const hands = s.hands.slice();
		let card;
		if (m.cardId !== void 0) {
			card = hands[seat].find((c) => c.id === m.cardId);
			if (!card) throw new Error("share a card from your hand");
			hands[seat] = hands[seat].filter((c) => c.id !== m.cardId);
		}
		const board = card || text ? [...s.board, {
			seat,
			round: s.round,
			...card ? { card } : {},
			...text ? { text } : {}
		}] : s.board;
		const next = {
			...s,
			hands,
			board
		};
		const n = after(s, seat);
		if (n !== null) return {
			state: {
				...next,
				turn: n
			},
			events: [{
				kind: card ? "share" : "talk",
				seat
			}]
		};
		return {
			state: {
				...next,
				phase: "vote",
				turn: order$1(s)[0],
				votes: Array(s.players).fill(-2)
			},
			events: [{
				kind: card ? "share" : "talk",
				seat
			}, { kind: "vote-open" }]
		};
	}
	if (s.phase === "vote") {
		const target = m.target;
		if (m.kind !== "vote" || typeof target !== "number" || !(target === -1 || s.standing[target] === "in" && target !== seat)) throw new Error("accuse a player or abstain");
		const votes = s.votes.slice();
		votes[seat] = target;
		const next = {
			...s,
			votes
		};
		const n = after(s, seat);
		if (n !== null) return {
			state: {
				...next,
				turn: n
			},
			events: [{
				kind: "vote",
				seat
			}]
		};
		return count(next);
	}
	if (m.kind !== "next") throw new Error("tap Next");
	if (s.winner) return {
		state: {
			...s,
			phase: "over"
		},
		events: [{
			kind: "win",
			team: s.winner
		}]
	};
	const night = {
		...s,
		phase: "night",
		round: s.round + 1,
		dawn: null,
		votes: Array(s.players).fill(-2)
	};
	return {
		state: {
			...night,
			turn: firstIn(night)
		},
		events: [{ kind: "night" }]
	};
}
function team(s, winner) {
	return s.roles.flatMap((r, i) => winner === "killer" === isBad(r) ? [i] : []);
}
function chooseMove(s, seat, _level, rng) {
	const role = s.roles[seat];
	switch (s.phase) {
		case "night": {
			if (role === "killer" && s.round >= silenceFrom(s.players)) {
				const targets = alive(s).filter((i) => i !== seat && !isBad(s.roles[i]));
				if (targets.length) return {
					kind: "silence",
					target: pick(targets, rng)
				};
			}
			if (role === "detective") {
				const tested = new Set(s.hands[seat].map((c) => c.labOf));
				const cards = [...s.hands[seat], ...s.board.flatMap((b) => b.card ? [b.card] : [])].filter((c) => c.kind === "trait" && !tested.has(c.id));
				if (cards.length && rng() < .5) return {
					kind: "analyze",
					cardId: pick(cards, rng).id
				};
			}
			const places = s.piles.flatMap((p, i) => p.length ? [i] : []);
			return places.length ? {
				kind: "search",
				place: pick(places, rng)
			} : { kind: "pass" };
		}
		case "talk": {
			const share = s.hands[seat].find((c) => isBad(role) ? c.kind === "herring" : c.kind === "trait" || c.kind === "alibi");
			return share ? {
				kind: "talk",
				cardId: share.id
			} : { kind: "talk" };
		}
		case "vote": {
			const others = alive(s).filter((i) => i !== seat);
			return {
				kind: "vote",
				target: rng() < .3 ? -1 : pick(others, rng)
			};
		}
		default: return { kind: "next" };
	}
}
var mysteryRules = {
	id: "mystery",
	minPlayers: 4,
	maxPlayers: 8,
	setup,
	currentSeat: (s) => s.phase === "over" ? null : s.turn,
	legalMoves(s, seat) {
		if (s.phase === "over" || seat !== s.turn) return [];
		if (s.phase === "night") return [...s.piles.flatMap((p, place) => p.length ? [{
			kind: "search",
			place
		}] : []), { kind: "pass" }];
		if (s.phase === "talk") return [{ kind: "talk" }];
		if (s.phase === "vote") return [...alive(s).filter((i) => i !== seat).map((target) => ({
			kind: "vote",
			target
		})), {
			kind: "vote",
			target: -1
		}];
		return [{ kind: "next" }];
	},
	applyMove,
	onTimeout(s, seat) {
		switch (s.phase) {
			case "night": return afterNightAction(s, seat, [{
				kind: "timeout-act",
				seat
			}]);
			case "talk": return applyMove(s, seat, { kind: "talk" }, () => 0);
			case "vote": return applyMove(s, seat, {
				kind: "vote",
				target: -1
			}, () => 0);
			case "verdict": return applyMove(s, seat, { kind: "next" }, () => 0);
			default: return {
				state: s,
				events: []
			};
		}
	},
	status(s) {
		return s.phase === "over" && s.winner ? {
			kind: "won",
			winners: team(s, s.winner)
		} : { kind: "playing" };
	},
	chooseMove
};
/** Strips server-only details from a card for a view. */
function hideCard(c, keepBy) {
	const { planted, by, ...rest } = c;
	return keepBy(by) ? {
		...rest,
		planted,
		by
	} : rest;
}
/** What one seat may see in a remote room. */
function redactMystery(s, seat) {
	if (s.phase === "over") return {
		...s,
		viewer: seat
	};
	const myRole = seat === null ? null : s.roles[seat];
	const roles = s.roles.map((r, i) => i === seat || s.standing[i] !== "in" || isBad(myRole) && isBad(r) ? r : null);
	const keepBy = (by) => by !== void 0 && seat !== null && (by === seat || isBad(myRole) && isBad(s.roles[by]));
	return {
		...s,
		roles,
		piles: s.piles.map(() => []),
		pileSizes: s.piles.map((p) => p.length),
		hands: s.hands.map((h, i) => i === seat ? h.map((c) => hideCard(c, keepBy)) : []),
		handSizes: s.hands.map((h) => h.length),
		board: s.board.map((b) => b.card ? {
			...b,
			card: hideCard(b.card, keepBy)
		} : b),
		pendingSilence: null,
		votes: s.phase === "vote" ? s.votes.map((v, i) => i === seat || v === -2 ? v : -3) : s.votes,
		weapon: -1,
		motive: -1,
		viewer: seat
	};
}
// src/games/sketch/Canvas.tsx
var INKS = [
	{
		id: "#111827",
		label: "Black"
	},
	{
		id: "#e8478b",
		label: "Pink"
	},
	{
		id: "#dc2626",
		label: "Red"
	},
	{
		id: "#f59e0b",
		label: "Yellow"
	},
	{
		id: "#16a34a",
		label: "Green"
	},
	{
		id: "#2563eb",
		label: "Blue"
	},
	{
		id: "#7c2d12",
		label: "Brown"
	},
	{
		id: "#ffffff",
		label: "Eraser"
	}
];
var BRUSHES = [
	{
		width: .008,
		label: "Thin"
	},
	{
		width: .018,
		label: "Medium"
	},
	{
		width: .04,
		label: "Thick"
	}
];
// src/games/sketch/rules.ts
/** Points for the 1st, 2nd, 3rd correct guesser in a round. */
var GUESS_POINTS = [
	10,
	7,
	5
];
function createGame(players, words, rng, turnsEach = 2) {
	const unique = [...new Set(words.map((w) => w.trim()).filter(Boolean))];
	const totalRounds = players * turnsEach;
	if (unique.length < totalRounds) throw new Error(`Need at least ${totalRounds} words`);
	const deck = shuffle$2(unique, rng);
	return {
		players,
		deck: deck.slice(1),
		round: 1,
		totalRounds,
		drawer: 0,
		word: deck[0],
		phase: "reveal",
		endsAt: null,
		correct: [],
		scores: Array(players).fill(0),
		ended: null
	};
}
/** Lower case, letters and digits only, so "Walkman!" matches "walkman". */
function normalize(text) {
	return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/^(the|a|an)\s+/, "").replace(/[^a-z0-9]/g, "");
}
function editDistance(a, b) {
	const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
	for (let j = 1; j <= b.length; j++) d[0][j] = j;
	for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
	return d[a.length][b.length];
}
/** 'yes' counts; 'close' is one letter off (shown to the guesser as a nudge). */
function checkGuess(guess, word) {
	const g = normalize(guess);
	const w = normalize(word);
	if (!g) return "no";
	if (g === w || g === w + "s" || g + "s" === w) return "yes";
	const dist = editDistance(g, w);
	if (w.length >= 6 && dist === 1) return "yes";
	if (dist <= 2 && w.length >= 4) return "close";
	return "no";
}
function guessers(s) {
	return s.players - 1;
}
function endRound(s, why) {
	return {
		...s,
		phase: "roundEnd",
		endsAt: null,
		ended: why
	};
}
/**
* Credits `seat` with a correct guess. Used directly on one screen (the drawer
* taps who got it) and by `guess` for typed guesses.
*/
function markCorrect(s, seat, now) {
	if (s.phase !== "drawing" || seat === s.drawer || seat < 0 || seat >= s.players) return s;
	if (s.correct.some((c) => c.seat === seat)) return s;
	const points = GUESS_POINTS[Math.min(s.correct.length, GUESS_POINTS.length - 1)];
	const scores = s.scores.slice();
	scores[seat] += points;
	scores[s.drawer] += 4;
	const next = {
		...s,
		scores,
		correct: [...s.correct, {
			seat,
			at: now,
			points
		}]
	};
	return next.correct.length >= guessers(next) ? endRound(next, "all-guessed") : next;
}
function guess(s, seat, text, now) {
	if (s.phase !== "drawing" || seat === s.drawer) return {
		state: s,
		result: "no"
	};
	const result = checkGuess(text, s.word);
	return {
		state: result === "yes" ? markCorrect(s, seat, now) : s,
		result
	};
}
/** The drawer (or host) ends the round early, e.g. nobody can get it. */
function giveUp(s) {
	return s.phase === "drawing" ? endRound(s, "gave-up") : s;
}
function nextRound(s) {
	if (s.phase !== "roundEnd") return s;
	if (s.round >= s.totalRounds) return {
		...s,
		phase: "over"
	};
	return {
		...s,
		round: s.round + 1,
		drawer: (s.drawer + 1) % s.players,
		word: s.deck[0],
		deck: s.deck.slice(1),
		phase: "reveal",
		correct: [],
		ended: null
	};
}
/** Swap the word before drawing starts (once per round is the screen's choice). */
function skipWord(s) {
	if (s.phase !== "reveal" || s.deck.length === 0) return s;
	return {
		...s,
		word: s.deck[0],
		deck: [...s.deck.slice(1), s.word]
	};
}
function winners(s) {
	const best = Math.max(...s.scores);
	return s.scores.flatMap((v, i) => v === best ? [i] : []);
}
var INK_IDS = INKS.map((i) => i.id);
var BRUSH_WIDTHS = BRUSHES.map((b) => b.width);
/** Room options from the host's setup. Custom words stay on one screen, so they become the mix. */
function sketchRoomOptions(variant) {
	return { pack: PACKS.some((p) => p.id === variant) ? variant : "mix" };
}
/** "Game Boy" → "_ _ _ _   _ _ _" so guessers know the shape of the answer. */
function blanks(word) {
	return word.split(/\s+/).map((w) => [...w].map((ch) => /[\p{L}\p{N}]/u.test(ch) ? "_" : ch).join(" ")).join("   ");
}
function validStroke(s) {
	const r = s;
	return !!r && Number.isInteger(r.id) && r.id >= 0 && r.id < 1e6 && Number.isInteger(r.part) && r.part >= 0 && r.part < 100 && INK_IDS.includes(r.c) && BRUSH_WIDTHS.includes(r.w) && Array.isArray(r.p) && r.p.length >= 2 && r.p.length <= 280 && r.p.length % 2 === 0 && r.p.every((v) => Number.isInteger(v) && v >= 0 && v <= 1e3);
}
var order = (a, b) => a.id - b.id || a.part - b.part;
function newRound() {
	return {
		strokes: [],
		feed: [],
		skipped: false
	};
}
var sketchRoomRules = {
	id: "sketch",
	minPlayers: 2,
	maxPlayers: 4,
	setup(players, options, rng) {
		return {
			...createGame(players, wordsFor(sketchRoomOptions(options.pack).pack), rng),
			...newRound()
		};
	},
	currentSeat(s) {
		return s.phase === "over" ? null : s.drawer;
	},
	canMove(s, seat) {
		if (s.phase === "over" || seat < 0 || seat >= s.players) return false;
		return s.phase === "drawing" || seat === s.drawer;
	},
	turnKey(s) {
		return `${s.round}:${s.phase}`;
	},
	legalMoves(s, seat) {
		if (s.phase === "reveal" && seat === s.drawer) return s.skipped ? [{ type: "start" }] : [{ type: "start" }, { type: "skip" }];
		if (s.phase === "drawing") return seat === s.drawer ? [
			{ type: "undo" },
			{ type: "clear" },
			{ type: "giveUp" }
		] : [{
			type: "guess",
			text: ""
		}];
		if (s.phase === "roundEnd" && seat === s.drawer) return [{ type: "next" }];
		return [];
	},
	applyMove(s, seat, move) {
		const drawer = seat === s.drawer;
		const bad = () => {
			throw new Error("illegal move");
		};
		switch (move?.type) {
			case "start":
				if (!drawer || s.phase !== "reveal") bad();
				return {
					state: {
						...s,
						phase: "drawing",
						endsAt: null
					},
					events: [{
						kind: "start",
						seat
					}]
				};
			case "skip":
				if (!drawer || s.phase !== "reveal" || s.skipped) bad();
				return {
					state: {
						...s,
						...skipWord(s),
						skipped: true
					},
					events: []
				};
			case "stroke": {
				if (!drawer || s.phase !== "drawing" || !validStroke(move.s) || s.strokes.length >= 600) bad();
				const st = move.s;
				if (s.strokes.some((x) => x.id === st.id && x.part === st.part)) return {
					state: s,
					events: []
				};
				const clean = {
					id: st.id,
					part: st.part,
					c: st.c,
					w: st.w,
					p: st.p.slice()
				};
				return {
					state: {
						...s,
						strokes: [...s.strokes, clean].sort(order)
					},
					events: []
				};
			}
			case "undo": {
				if (!drawer || s.phase !== "drawing") bad();
				const last = s.strokes.at(-1)?.id;
				return {
					state: {
						...s,
						strokes: s.strokes.filter((x) => x.id !== last)
					},
					events: []
				};
			}
			case "clear":
				if (!drawer || s.phase !== "drawing") bad();
				return {
					state: {
						...s,
						strokes: []
					},
					events: []
				};
			case "guess": {
				if (drawer || s.phase !== "drawing" || s.correct.some((c) => c.seat === seat)) bad();
				const text = typeof move.text === "string" ? move.text.replace(/\s+/g, " ").trim().slice(0, 40) : "";
				if (!text) bad();
				const r = guess(s, seat, text, s.correct.length);
				const item = r.result === "yes" ? {
					seat,
					text: "",
					kind: "correct"
				} : r.result === "close" ? {
					seat,
					text: "",
					kind: "close"
				} : {
					seat,
					text,
					kind: "wrong"
				};
				const next = {
					...s,
					...r.state,
					strokes: s.strokes,
					feed: [...s.feed, item].slice(-30),
					skipped: s.skipped
				};
				const events = r.result === "yes" ? [{
					kind: "correct",
					seat
				}] : [];
				if (next.phase === "roundEnd") events.push({ kind: "roundEnd" });
				return {
					state: next,
					events
				};
			}
			case "giveUp":
				if (!drawer || s.phase !== "drawing") bad();
				return {
					state: {
						...s,
						...giveUp(s),
						strokes: s.strokes,
						feed: s.feed,
						skipped: s.skipped
					},
					events: [{ kind: "roundEnd" }]
				};
			case "next": {
				if (!drawer || s.phase !== "roundEnd") bad();
				const n = nextRound(s);
				if (n.phase === "over") return {
					state: {
						...s,
						phase: "over"
					},
					events: [{ kind: "win" }]
				};
				return {
					state: {
						...n,
						...newRound()
					},
					events: [{ kind: "round" }]
				};
			}
			default: return bad();
		}
	},
	onTimeout(s) {
		if (s.phase === "reveal") return {
			state: {
				...s,
				phase: "drawing",
				endsAt: null
			},
			events: [{ kind: "start" }]
		};
		if (s.phase === "drawing") return {
			state: {
				...s,
				phase: "roundEnd",
				endsAt: null,
				ended: "time"
			},
			events: [{ kind: "roundEnd" }]
		};
		if (s.phase === "roundEnd") {
			const n = nextRound(s);
			if (n.phase === "over") return {
				state: {
					...s,
					phase: "over"
				},
				events: [{ kind: "win" }]
			};
			return {
				state: {
					...n,
					...newRound()
				},
				events: [{ kind: "round" }]
			};
		}
		return {
			state: s,
			events: []
		};
	},
	status(s) {
		return s.phase === "over" ? {
			kind: "won",
			winners: winners(s)
		} : { kind: "playing" };
	},
	chooseMove() {
		throw new Error("Sketch It is for people only");
	}
};
/**
* What one seat may see. The upcoming words never leave the server, and the
* current word reaches only the drawer until the round ends.
*/
function redactSketch(s, seat) {
	const open = s.phase === "roundEnd" || s.phase === "over" || seat === s.drawer;
	return {
		...s,
		deck: [],
		word: open ? s.word : "",
		shape: blanks(s.word)
	};
}
// src/online/registry.ts
function spadesSettings(raw = {}) {
	return {
		removed: [
			"CH",
			"CD",
			"HD"
		].includes(raw.removed ?? "") ? raw.removed : "CH",
		bagPenalty: raw.bagPenalty === "0" ? 0 : 100,
		target: raw.target === "300" ? 300 : 500
	};
}
var same = (state) => state;
var ONLINE_GAMES = {
	spades: {
		rules: spadesRules,
		turnSeconds: 15,
		options: (c) => ({ settings: spadesSettings(c.settings) }),
		redact: (state, seat) => {
			const s = state;
			return {
				...s,
				seed: 0,
				hands: s.hands.map((h, i) => i === seat ? h : h.map(() => "??"))
			};
		},
		pauseAfter: (events) => events.some((e) => e.kind === "hand") ? 8e3 : events.some((e) => e.kind === "trick") ? 1500 : 0
	},
	"ultimate-ttt": {
		rules: utttRules,
		turnSeconds: 15,
		options: () => ({}),
		redact: (state, _seat, over) => {
			const s = state;
			return over ? s : {
				...s,
				mines: [],
				mineMap: s.mineMap.filter((c) => !s.mines.includes(c))
			};
		},
		hiddenMap: (state) => state.mineMap
	},
	checkers: {
		rules: checkersRules,
		turnSeconds: 15,
		options: (c) => ({ variant: c.variant === "modern" ? "modern" : "classic" }),
		redact: (state, seat, over) => {
			const s = state;
			if (over) return s;
			const own = (m) => m.map((x, i) => i === seat ? x : []);
			const planted = s.planted.map((x, i) => i === seat ? x : x.map(() => -1));
			return {
				...s,
				mines: own(s.mines),
				planted
			};
		},
		concurrent: true
	},
	morris: {
		rules: morrisRules,
		turnSeconds: 15,
		options: () => ({}),
		redact: same
	},
	four: {
		rules: fourRules,
		turnSeconds: 15,
		options: () => ({}),
		redact: same
	},
	ludi: {
		rules: ludiRules,
		turnSeconds: 15,
		options: () => ({}),
		redact: same
	},
	factfib: {
		rules: factFibRules,
		turnSeconds: 20,
		options: (c) => ({ cards: factFibCards(c.settings?.cards) }),
		redact: (state, seat, over) => redactFactFib(state, seat, over),
		concurrent: true,
		pauseAfter: (events) => events.some((e) => e.kind === "reveal") ? 4500 : 0
	},
	auction: {
		rules: auctionRules,
		turnSeconds: 20,
		options: (c) => ({
			lots: auctionLots(c.settings?.lots),
			pack: auctionPack(c.settings?.pack),
			level: auctionLevel(c.settings?.level)
		}),
		redact: (s, seat, over) => redactAuction(s, seat, over),
		concurrent: true,
		pauseAfter: (events) => events.some((e) => e.kind === "lot") ? 5e3 : 0
	},
	feud: {
		rules: feudRules,
		turnSeconds: 25,
		options: (c) => ({
			rounds: feudRounds(c.settings?.rounds),
			era: feudEra(c.settings?.era),
			level: feudLevel(c.settings?.level)
		}),
		redact: (s, seat, over) => redactFeud(s, seat, over),
		concurrent: true,
		pauseAfter: (events) => events.some((e) => e.kind === "round") ? 6e3 : 0
	},
	bluff: {
		rules: bluffRules,
		turnSeconds: 45,
		options: (c) => ({
			rounds: bluffRounds(c.settings?.rounds),
			level: bluffLevel(c.settings?.level)
		}),
		redact: (s, seat, over) => redactBluff(s, seat, over),
		concurrent: true,
		pauseAfter: (events) => events.some((e) => e.kind === "reveal") ? 6e3 : 0
	},
	timeline: {
		rules: timelineRules,
		turnSeconds: 30,
		options: (c) => ({
			turns: timelineTurns(c.settings?.turns),
			era: capsuleEra(c.settings?.era)
		}),
		redact: same
	},
	hiddenlink: {
		rules: hiddenLinkRules,
		turnSeconds: 90,
		options: (c) => ({ puzzles: linkPuzzles(c.settings?.puzzles) }),
		redact: same,
		concurrent: true,
		pauseAfter: (events) => events.some((e) => e.kind === "done") ? 5e3 : 0
	},
	bidprove: {
		rules: bidProveRules,
		turnSeconds: 45,
		options: (c) => ({ rounds: bidRounds(c.settings?.rounds) }),
		redact: (state, seat, over) => redactBidProve(state, seat, over),
		concurrent: true,
		pauseAfter: (events) => events.some((e) => e.kind === "settled") ? 5e3 : 0
	},
	clockclash: {
		rules: clockRules,
		turnSeconds: 30,
		options: (c) => ({
			rounds: clockRounds(c.settings?.rounds),
			clock: clockBank(c.settings?.clock),
			pack: clockPack(c.settings?.pack)
		}),
		redact: same,
		pauseAfter: (events) => events.some((e) => e.kind === "round") ? 3500 : 0
	},
	riddles: {
		rules: riddleRules,
		turnSeconds: 15,
		options: (c) => ({
			riddles: riddleCount(c.settings?.riddles),
			level: riddleLevel(c.settings?.level)
		}),
		redact: same,
		concurrent: true,
		pauseAfter: (events) => events.some((e) => e.kind === "solved") ? 4e3 : 0
	},
	timecapsule: {
		rules: timeCapsuleRules,
		turnSeconds: 25,
		options: (c) => ({
			events: capsuleEvents(c.settings?.events),
			era: capsuleEra(c.settings?.era)
		}),
		redact: (state, seat, over) => redactTimeCapsule(state, seat, over),
		concurrent: true,
		pauseAfter: (events) => events.some((e) => e.kind === "reveal") ? 5e3 : 0
	},
	hangman: {
		rules: hangmanRules,
		turnSeconds: 30,
		options: (c) => ({ rounds: hangmanRounds(c.settings?.rounds) }),
		redact: (state, _seat, over) => redactHangman(state, over),
		pauseAfter: (events) => events.some((e) => e.kind === "round") ? 2500 : 0
	},
	bingo: {
		rules: bingoRules,
		turnSeconds: 10,
		options: (c) => ({
			pattern: bingoPattern(c.settings?.pattern),
			daub: bingoDaub(c.settings?.daub)
		}),
		redact: same,
		concurrent: true
	},
	dominoes: {
		rules: dominoRules,
		turnSeconds: 20,
		options: (c) => ({
			target: dominoTarget(c.settings?.target),
			partners: c.settings?.partners === "on"
		}),
		redact: (state, seat) => redactDominoes(state, seat, "??"),
		pauseAfter: (events) => events.some((e) => e.kind === "hand") ? 3500 : 0
	},
	war: {
		rules: warRules,
		turnSeconds: 10,
		options: (c) => ({ length: warLength(c.settings?.length) }),
		redact: (state) => redactWar(state, "??"),
		pauseAfter: (events) => events.some((e) => e.kind === "battle") ? 1400 : events.some((e) => e.kind === "war") ? 1200 : 0
	},
	ttt: {
		rules: tttRules,
		turnSeconds: 15,
		options: (c) => ({ variant: c.variant === "modern" ? "modern" : "classic" }),
		redact: same
	},
	gofish: {
		rules: goFishRules,
		turnSeconds: 20,
		options: () => ({}),
		redact: (state, seat) => redactGoFish(state, seat, "??"),
		pauseAfter: (events) => events.some((e) => e.kind === "fish" || e.kind === "give") ? 1200 : 0
	},
	go: {
		rules: goRules,
		turnSeconds: 30,
		options: (c) => ({ size: [
			9,
			13,
			19
		].includes(Number(c.variant)) ? Number(c.variant) : 9 }),
		redact: same
	},
	cornered: {
		rules: corneredRules,
		turnSeconds: 15,
		options: (c) => ({ players: c.seats.length }),
		redact: same
	},
	imposter: {
		rules: imposterRules,
		turnSeconds: 40,
		options: (c) => imposterOptions(c.variant, c.settings),
		redact: (state, seat) => redactImposter(state, seat),
		pauseAfter: (events) => events.some((e) => e.kind === "unmasked") ? 2500 : 0
	},
	sketch: {
		rules: sketchRoomRules,
		turnSeconds: 60,
		options: (c) => sketchRoomOptions(c.variant),
		redact: (state, seat) => redactSketch(state, seat),
		humansOnly: true,
		concurrent: true
	},
	mystery: {
		rules: mysteryRules,
		turnSeconds: 60,
		options: (c) => mysteryOptions(c.variant, c.profiles.map((p) => p.name)),
		redact: (state, seat) => redactMystery(state, seat),
		pauseAfter: (events) => events.some((e) => e.kind === "dawn") ? 3e3 : 0
	}
};
/** Murder Mystery options from the host's setup; unknown cases become a random one. */
function mysteryOptions(variant, names = []) {
	return {
		caseId: CASE_OPTIONS.some((c) => c.id === variant) ? variant : "random",
		names: names.map((n) => String(n).slice(0, 40))
	};
}
/** Imposter options from the host's setup; unknown values fall back to the defaults. */
function imposterOptions(variant, settings = {}) {
	return {
		pack: PACK_OPTIONS.some((p) => p.id === variant) ? variant : "art",
		rounds: settings.rounds === "3" ? "3" : "each"
	};
}
/** Cards in a Fact or Fib game; unknown values become 10. */
function factFibCards(raw) {
	const n = Number(raw);
	return CARD_OPTIONS.includes(n) ? n : 10;
}
/** Turns each in a Timeline Wars game; unknown values become 4. */
function timelineTurns(raw) {
	const n = Number(raw);
	return TURN_OPTIONS.includes(n) ? n : 4;
}
/** Puzzles in a Hidden Link game; unknown values become 6. */
function linkPuzzles(raw) {
	const n = Number(raw);
	return PUZZLE_COUNTS.includes(n) ? n : 6;
}
/** Topics in a Bid & Prove game; unknown values become 5. */
function bidRounds(raw) {
	const n = Number(raw);
	return ROUND_OPTIONS$2.includes(n) ? n : 5;
}
/** Riddles in a Riddle Me This game; unknown values become 8. */
function riddleCount(raw) {
	const n = Number(raw);
	return RIDDLE_COUNTS.includes(n) ? n : 8;
}
/** Clock Clash rounds; unknown values become 3. */
function clockRounds(raw) {
	const n = Number(raw);
	return ROUND_OPTIONS$1.includes(n) ? n : 3;
}
/** Clock Clash seconds per bank; unknown values become 30. */
function clockBank(raw) {
	const n = Number(raw);
	return CLOCK_OPTIONS.includes(n) ? n : 30;
}
/** Clock Clash pack; unknown values become Mixed. */
function clockPack(raw) {
	return PACK_CHOICES.includes(raw) ? raw : "mixed";
}
/** Riddle difficulty; unknown values become The Climb. */
function riddleLevel(raw) {
	return LEVELS.includes(raw) ? raw : "climb";
}
/** Lots in an Auction House game; unknown values become 8. */
function auctionLots(raw) {
	const n = Number(raw);
	return LOT_OPTIONS.includes(n) ? n : 8;
}
/** Auction House question pack; unknown values become everything. */
function auctionPack(raw) {
	return PACKS$2.includes(raw) ? raw : "all";
}
/** Auction House difficulty; unknown values become medium. */
function auctionLevel(raw) {
	return LEVELS$3.includes(raw) ? raw : "medium";
}
/** Rounds in an Era Feud game; unknown values become 4. */
function feudRounds(raw) {
	const n = Number(raw);
	return ROUND_OPTIONS$4.includes(n) ? n : 4;
}
/** Era Feud generation; unknown values rotate. */
function feudEra(raw) {
	return ERA_OPTIONS.includes(raw) ? raw : "rotate";
}
/** Era Feud difficulty; unknown values become medium. */
function feudLevel(raw) {
	return LEVELS$2.includes(raw) ? raw : "medium";
}
/** Facts in a Bluff Master game; unknown values become 5. */
function bluffRounds(raw) {
	const n = Number(raw);
	return ROUND_OPTIONS$3.includes(n) ? n : 5;
}
/** Bluff Master difficulty; unknown values become all. */
function bluffLevel(raw) {
	return LEVELS$1.includes(raw) ? raw : "all";
}
/** Events in a Time Capsule game; unknown values become 12. */
function capsuleEvents(raw) {
	const n = Number(raw);
	return EVENT_OPTIONS.includes(n) ? n : 12;
}
/** Time Capsule era; unknown values become all years. */
function capsuleEra(raw) {
	return ERAS.includes(raw) ? raw : "all";
}
/** Words in a Hangman game; unknown values become 3. */
function hangmanRounds(raw) {
	const n = Number(raw);
	return ROUND_OPTIONS.includes(n) ? n : 3;
}
/** Bingo marking; unknown values become automatic. */
function bingoDaub(raw) {
	return DAUBS.includes(raw) ? raw : "auto";
}
/** Bingo winning pattern; unknown values become a line. */
function bingoPattern(raw) {
	return PATTERNS.includes(raw) ? raw : "line";
}
/** Hands to win a Dominoes game; unknown values become 6 (six love). */
function dominoTarget(raw) {
	const n = Number(raw);
	return TARGETS.includes(n) ? n : 6;
}
function isOnlineGame(id) {
	return Object.prototype.hasOwnProperty.call(ONLINE_GAMES, id);
}
// src/games/catalog.ts
/**
* The lobby's list of games, in build order. `ready` flips to true as each
* game passes its definition of done (brief §7).
*/
var IMPOSTER_PACKS = [
	{
		id: "art",
		label: "Art gallery",
		hint: "Easels, murals, the museum gift shop…"
	},
	{
		id: "mix",
		label: "Mix of everything",
		hint: "Gallery words plus every Sketch It pack."
	},
	{
		id: "90s",
		label: "90s nostalgia",
		hint: "The Sketch It 90s pack."
	},
	{
		id: "cookout",
		label: "Cookout and family",
		hint: "The Sketch It cookout pack."
	},
	{
		id: "modern",
		label: "Modern life",
		hint: "The Sketch It modern pack."
	},
	{
		id: "crew",
		label: "Our crew",
		hint: "The Sketch It crew pack."
	},
	{
		id: "jamaica",
		label: "Jamaican yard",
		hint: "The Sketch It Jamaica pack."
	},
	{
		id: "classics",
		label: "Black American classics",
		hint: "The Sketch It classics pack."
	}
];
var GAMES = [
	{
		id: "spades",
		category: "cards",
		name: "Spades",
		tagline: "Cookout rules. Partners across.",
		minPlayers: 4,
		maxPlayers: 4,
		theme: "theme-spades",
		featured: true,
		ready: true,
		settings: [
			{
				id: "removed",
				label: "2s taken out for the Jokers",
				hint: "Two Jokers join the deck as the strongest spades, so two 2s come out.",
				options: [
					{
						id: "CH",
						label: "2♣ & 2♥"
					},
					{
						id: "CD",
						label: "2♣ & 2♦"
					},
					{
						id: "HD",
						label: "2♥ & 2♦"
					}
				]
			},
			{
				id: "bagPenalty",
				label: "Bags",
				hint: "A bag is a book won beyond your team’s bid.",
				options: [{
					id: "100",
					label: "10 bags = −100"
				}, {
					id: "0",
					label: "No bag penalty"
				}]
			},
			{
				id: "target",
				label: "Play to",
				hint: "300 is a shorter game.",
				options: [{
					id: "500",
					label: "500"
				}, {
					id: "300",
					label: "300"
				}]
			}
		],
		seatLabels: [
			"Team 1 · partners with the 3rd seat",
			"Team 2 · partners with the 4th seat",
			"Team 1 · partners with the 1st seat",
			"Team 2 · partners with the 2nd seat"
		]
	},
	{
		id: "ultimate-ttt",
		category: "board",
		name: "Ultimate Tic Tac Toe",
		tagline: "Nine boards, hidden mines.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-uttt",
		ready: true
	},
	{
		id: "checkers",
		category: "board",
		name: "Checkers",
		tagline: "Classic, or Modern with mines and a shield.",
		minPlayers: 2,
		maxPlayers: 2,
		theme: "theme-checkers",
		ready: true,
		variants: [{
			id: "classic",
			label: "Classic",
			hint: "Standard American rules."
		}, {
			id: "modern",
			label: "Modern",
			hint: "Flying kings, 2 secret mines each that you plant in your own half, and one shield per game."
		}]
	},
	{
		id: "ttt",
		category: "board",
		name: "Tic Tac Toe",
		tagline: "Classic 3×3, or Modern 6×6 for up to four.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-ttt",
		ready: true,
		variants: [{
			id: "classic",
			label: "Classic",
			hint: "3×3, three in a row. Two players.",
			maxPlayers: 2
		}, {
			id: "modern",
			label: "Modern",
			hint: "6×6, four in a row. Two to four players."
		}]
	},
	{
		id: "ludi",
		category: "board",
		name: "Ludi",
		tagline: "Roll a six to come out. Send them home.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-ludi",
		ready: true
	},
	{
		id: "dominoes",
		category: "cards",
		name: "Dominoes",
		tagline: "Match the ends. Domino!",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-dominoes",
		turnSeconds: 20,
		ready: true,
		settings: [{
			id: "target",
			label: "Play to",
			hint: "First to win this many hands wins the game.",
			options: [
				{
					id: "6",
					label: "Six love · 6 hands"
				},
				{
					id: "3",
					label: "3 hands"
				},
				{
					id: "1",
					label: "1 hand"
				}
			]
		}, {
			id: "partners",
			label: "Partners",
			hint: "Four players only. Partners sit across: Players 1 & 3 against Players 2 & 4, and a hand won by either counts for both.",
			options: [{
				id: "off",
				label: "Every player for themselves"
			}, {
				id: "on",
				label: "Partners (4 players)"
			}]
		}]
	},
	{
		id: "factfib",
		category: "trivia",
		name: "Fact or Fib",
		tagline: "'80s, '90s and 2000s claims. Call it on your phone, in secret.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-factfib",
		turnSeconds: 20,
		ready: true,
		settings: [{
			id: "cards",
			label: "Cards",
			hint: "Highest score after the last card wins. Ties go to sudden death.",
			options: [{
				id: "10",
				label: "10 cards"
			}, {
				id: "20",
				label: "20 cards"
			}]
		}]
	},
	{
		id: "timecapsule",
		category: "trivia",
		name: "Time Capsule",
		tagline: "Guess the year it happened. Closest wins, exact pays double.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-timecapsule",
		turnSeconds: 25,
		ready: true,
		settings: [{
			id: "events",
			label: "Events",
			hint: "Highest score after the last event wins. The last one is worth double; ties go to sudden death.",
			options: [{
				id: "12",
				label: "12 events"
			}, {
				id: "8",
				label: "8 events"
			}]
		}, {
			id: "era",
			label: "Years",
			hint: "Classic is the 1980s to early 2010s. Now is 2010 to 2025, for the kids.",
			options: [
				{
					id: "all",
					label: "All years"
				},
				{
					id: "classic",
					label: "Classic (1984–2014)"
				},
				{
					id: "now",
					label: "Now (2010–2025)"
				}
			]
		}]
	},
	{
		id: "timeline",
		category: "trivia",
		name: "Timeline Wars",
		tagline: "Put each event in its place. Bank it or push your luck.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-timeline",
		turnSeconds: 30,
		ready: true,
		settings: [{
			id: "turns",
			label: "Turns each",
			hint: "Every player gets the same number of turns. Highest score wins.",
			options: [{
				id: "4",
				label: "4 turns each"
			}, {
				id: "6",
				label: "6 turns each"
			}]
		}, {
			id: "era",
			label: "Years",
			hint: "Classic is the 1980s to early 2010s. Now is 2010 to 2025, for the kids.",
			options: [
				{
					id: "all",
					label: "All years"
				},
				{
					id: "classic",
					label: "Classic (1984–2014)"
				},
				{
					id: "now",
					label: "Now (2010–2025)"
				}
			]
		}]
	},
	{
		id: "auction",
		category: "trivia",
		name: "Auction House",
		tagline: "Bid on the category before you see the question.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-auction",
		turnSeconds: 20,
		ready: true,
		settings: [
			{
				id: "pack",
				label: "Questions",
				hint: "Brain is quick math and punctuation.",
				options: [
					{
						id: "all",
						label: "Everything"
					},
					{
						id: "nostalgia",
						label: "’90s & 2000s"
					},
					{
						id: "now",
						label: "Gen Z & now"
					},
					{
						id: "brain",
						label: "Brain"
					}
				]
			},
			{
				id: "level",
				label: "Difficulty",
				hint: "Medium opens at 200 (+100 a raise). Challenging opens at 400 (+200). Hard opens at 600 (+300) with the hardest questions.",
				options: [
					{
						id: "medium",
						label: "Medium"
					},
					{
						id: "challenging",
						label: "Challenging"
					},
					{
						id: "hard",
						label: "Hard"
					}
				]
			},
			{
				id: "lots",
				label: "Lots",
				hint: "Every 4th lot is a Mystery Lot; the last is the Grand Lot and pays double.",
				options: [{
					id: "8",
					label: "8 lots"
				}, {
					id: "12",
					label: "12 lots"
				}]
			}
		]
	},
	{
		id: "feud",
		category: "trivia",
		name: "Era Feud",
		tagline: "Millennials, Gen Z, Gen Alpha: name the top answers.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-feud",
		turnSeconds: 25,
		ready: true,
		settings: [
			{
				id: "era",
				label: "Generation",
				hint: "Rotate gives every round a different generation.",
				options: [
					{
						id: "rotate",
						label: "Rotate"
					},
					{
						id: "mil",
						label: "Millennials"
					},
					{
						id: "genz",
						label: "Gen Z"
					},
					{
						id: "alpha",
						label: "Gen Alpha"
					}
				]
			},
			{
				id: "level",
				label: "Difficulty",
				hint: "Medium: top 6 answers, 3 strikes. Challenging: top 7, 3 strikes. Hard: all 8, 2 strikes.",
				options: [
					{
						id: "medium",
						label: "Medium"
					},
					{
						id: "challenging",
						label: "Challenging"
					},
					{
						id: "hard",
						label: "Hard"
					}
				]
			},
			{
				id: "rounds",
				label: "Rounds",
				hint: "The second-to-last round pays double, the last pays triple.",
				options: [{
					id: "4",
					label: "4 rounds"
				}, {
					id: "6",
					label: "6 rounds"
				}]
			}
		]
	},
	{
		id: "bluff",
		category: "trivia",
		name: "Bluff Master",
		tagline: "Write a fake answer. Fool your family. Spot the truth.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-bluff",
		turnSeconds: 45,
		ready: true,
		settings: [{
			id: "rounds",
			label: "Facts",
			hint: "Highest score after the last fact wins. The last one is worth double.",
			options: [{
				id: "5",
				label: "5 facts"
			}, {
				id: "8",
				label: "8 facts"
			}]
		}, {
			id: "level",
			label: "Difficulty",
			hint: "Easier keeps to 200 and 400 facts. Harder keeps to 400 and 600.",
			options: [
				{
					id: "all",
					label: "Mixed"
				},
				{
					id: "easier",
					label: "Easier"
				},
				{
					id: "harder",
					label: "Harder"
				}
			]
		}]
	},
	{
		id: "hiddenlink",
		category: "trivia",
		name: "Hidden Link",
		tagline: "Nine tiles, three hidden groups, one red herring.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-hiddenlink",
		turnSeconds: 90,
		ready: true,
		settings: [{
			id: "puzzles",
			label: "Puzzles",
			hint: "They climb from medium to hard. Ties go to sudden death.",
			options: [{
				id: "6",
				label: "6 puzzles"
			}, {
				id: "4",
				label: "4 puzzles"
			}]
		}]
	},
	{
		id: "bidprove",
		category: "trivia",
		name: "Bid & Prove",
		tagline: "How many can you name? Bid high, then prove it.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-bidprove",
		turnSeconds: 45,
		ready: true,
		settings: [{
			id: "rounds",
			label: "Topics",
			hint: "Most points after the last topic wins.",
			options: [{
				id: "5",
				label: "5 topics"
			}, {
				id: "8",
				label: "8 topics"
			}]
		}]
	},
	{
		id: "clockclash",
		category: "trivia",
		name: "Clock Clash",
		tagline: "A chess clock for trivia. Answer right to pass the clock.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-clockclash",
		turnSeconds: 30,
		ready: true,
		alwaysTimed: true,
		timerLabel: "Each player gets a time bank per round. It only runs on your turn.",
		settings: [
			{
				id: "pack",
				label: "Cards",
				hint: "Mixed plays a different pack each round.",
				options: [
					{
						id: "mixed",
						label: "Mixed: everything"
					},
					{
						id: "mixed-pictures",
						label: "Mixed pictures"
					},
					{
						id: "mixed-words",
						label: "Mixed words"
					},
					...PACK_IDS.map((id) => ({
						id,
						label: PACKS$1[id].label
					}))
				]
			},
			{
				id: "clock",
				label: "Time bank",
				hint: "Per player, per round. A wrong answer costs 3 seconds.",
				options: [{
					id: "30",
					label: "30 seconds"
				}, {
					id: "60",
					label: "60 seconds"
				}]
			},
			{
				id: "rounds",
				label: "Rounds",
				hint: "Most rounds won takes the match.",
				options: [{
					id: "3",
					label: "3 rounds"
				}, {
					id: "5",
					label: "5 rounds"
				}]
			}
		]
	},
	{
		id: "riddles",
		category: "trivia",
		name: "Riddle Me This",
		tagline: "One line at a time. Answer early for double.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-riddles",
		turnSeconds: 15,
		ready: true,
		settings: [{
			id: "riddles",
			label: "Riddles",
			hint: "The last riddle, the Sphinx, is worth double. Ties go to sudden death.",
			options: [{
				id: "8",
				label: "8 riddles"
			}, {
				id: "12",
				label: "12 riddles"
			}]
		}, {
			id: "level",
			label: "Difficulty",
			hint: "The Climb starts medium and ends hard.",
			options: [
				{
					id: "climb",
					label: "The Climb"
				},
				{
					id: "200",
					label: "Medium"
				},
				{
					id: "400",
					label: "Challenging"
				},
				{
					id: "600",
					label: "Hard"
				}
			]
		}]
	},
	{
		id: "hangman",
		category: "trivia",
		name: "Hangman",
		tagline: "Call letters. Solve the word before the gallows fills.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-hangman",
		turnSeconds: 30,
		ready: true,
		settings: [{
			id: "rounds",
			label: "Words",
			hint: "Most points after this many words wins.",
			options: [{
				id: "3",
				label: "3 words"
			}, {
				id: "5",
				label: "5 words"
			}]
		}]
	},
	{
		id: "bingo",
		category: "cards",
		name: "Bingo",
		tagline: "Take turns calling. First to the pattern wins.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-bingo",
		turnSeconds: 10,
		ready: true,
		settings: [{
			id: "pattern",
			label: "Win with",
			hint: "Any row, column or diagonal; the four corners; or every square.",
			options: [
				{
					id: "line",
					label: "A line"
				},
				{
					id: "corners",
					label: "Four corners"
				},
				{
					id: "full",
					label: "Full card"
				}
			]
		}, {
			id: "daub",
			label: "Marking",
			hint: "Automatic daubs every card and spots the winner. Mark it yourself: tap your own numbers and race to call Bingo! A false call sits you out until the next ball.",
			options: [{
				id: "auto",
				label: "Automatic"
			}, {
				id: "self",
				label: "Mark it yourself"
			}]
		}]
	},
	{
		id: "war",
		category: "cards",
		name: "War",
		tagline: "Flip. Highest card takes them all.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-war",
		turnSeconds: 10,
		ready: true,
		settings: [{
			id: "length",
			label: "I declare war",
			hint: "Timed: when time is up, most cards wins. Unlimited: play until one player has every card — can run long into the night.",
			options: [
				{
					id: "15",
					label: "Timed · 15 min"
				},
				{
					id: "30",
					label: "Timed · 30 min"
				},
				{
					id: "60",
					label: "Timed · 1 hour"
				},
				{
					id: "full",
					label: "Unlimited"
				}
			]
		}]
	},
	{
		id: "gofish",
		category: "cards",
		name: "Go Fish",
		tagline: "Got any sevens? Collect the most books.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-gofish",
		turnSeconds: 20,
		ready: true
	},
	{
		id: "four",
		category: "board",
		name: "Four in a Row",
		tagline: "Drop discs. Line up four.",
		minPlayers: 2,
		maxPlayers: 2,
		theme: "theme-four",
		ready: true
	},
	{
		id: "morris",
		category: "board",
		name: "Nine Men's Morris",
		tagline: "Make a mill, take a piece.",
		minPlayers: 2,
		maxPlayers: 2,
		theme: "theme-morris",
		ready: true
	},
	{
		id: "go",
		category: "board",
		name: "Go",
		tagline: "Surround to capture.",
		minPlayers: 2,
		maxPlayers: 2,
		theme: "theme-go",
		turnSeconds: 30,
		ready: true,
		variants: [
			{
				id: "9",
				label: "9×9",
				hint: "Quick game, about 15 minutes. Best for learning."
			},
			{
				id: "13",
				label: "13×13",
				hint: "Medium game."
			},
			{
				id: "19",
				label: "19×19",
				hint: "Full-size board. Long game; best on a big screen."
			}
		]
	},
	{
		id: "sketch",
		category: "party",
		name: "Sketch It",
		tagline: "Draw it. Guess it. Fast.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-sketch",
		ready: true,
		humansOnly: true,
		timerLabel: "60-second drawing timer",
		wordsInputVariant: "custom",
		variants: [
			{
				id: "mix",
				label: "Mix of all",
				hint: "Words from every pack."
			},
			{
				id: "90s",
				label: "90s nostalgia",
				hint: "Game Boy, Tamagotchi, pager, Walkman…"
			},
			{
				id: "cookout",
				label: "Cookout and family",
				hint: "Grandma, the uncle on the grill, folding chairs…"
			},
			{
				id: "modern",
				label: "Modern life",
				hint: "Ozempic, Ring doorbell, air fryer, group chat…"
			},
			{
				id: "crew",
				label: "Our crew",
				hint: "Blow dryer, salon chair, lace front, slam dunk…"
			},
			{
				id: "jamaica",
				label: "Jamaican yard",
				hint: "Jerk chicken on a drum grill, ackee and saltfish, dutch pot…"
			},
			{
				id: "classics",
				label: "Black American classics",
				hint: "Soul Train line, durag, Sunday dinner, step show…"
			},
			{
				id: "custom",
				label: "Custom",
				hint: "Type your own words below."
			}
		]
	},
	{
		id: "imposter",
		category: "party",
		name: "Imposter",
		tagline: "One of you is faking it. Find them.",
		minPlayers: 3,
		maxPlayers: 8,
		theme: "theme-imposter",
		ready: true,
		humansOnly: true,
		turnSeconds: 40,
		timerLabel: "40-second turn timer",
		variants: IMPOSTER_PACKS,
		settings: [{
			id: "rounds",
			label: "Rounds",
			hint: "Everyone gets a turn as the imposter, or play a quick three.",
			options: [{
				id: "each",
				label: "One each"
			}, {
				id: "3",
				label: "Quick 3"
			}]
		}]
	},
	{
		id: "mystery",
		category: "party",
		name: "Murder Mystery",
		tagline: "Someone here did it. Find out who.",
		minPlayers: 4,
		maxPlayers: 8,
		theme: "theme-mystery",
		ready: true,
		humansOnly: true,
		turnSeconds: 60,
		timerLabel: "60-second turn timer",
		variants: CASE_OPTIONS
	},
	{
		id: "cornered",
		category: "board",
		name: "Cornered",
		tagline: "Corners only. Never sides.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-cornered",
		ready: true
	}
];
function gameById(id) {
	return GAMES.find((g) => g.id === id);
}
// server/stats.ts
var StatsError = class extends Error {};
var LOCK_MS = 9e5;
var ITERATIONS = 1e5;
var nameKey = (name) => name.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
var b64 = (bytes) => btoa(String.fromCharCode(...bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)));
var unb64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
async function hashPin(pin, salt) {
	const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
	return b64(await crypto.subtle.deriveBits({
		name: "PBKDF2",
		hash: "SHA-256",
		salt: unb64(salt),
		iterations: ITERATIONS
	}, key, 256));
}
function sameText(a, b) {
	if (a.length !== b.length) return false;
	let diff = 0;
	for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
	return diff === 0;
}
/** Win/loss/draw for each person seat when a game ends. */
function outcomes(status, seats) {
	const out = /* @__PURE__ */ new Map();
	for (const seat of seats) if (status.kind === "draw") out.set(seat, "draw");
	else if (status.kind === "won") out.set(seat, status.winners.includes(seat) ? "win" : "loss");
	return out;
}
function createStatsService(store, now = Date.now) {
	/** Locks in a name with a PIN (new name: starts its record; known name: checks the PIN). */
	async function lockIn(userId, name, pin) {
		if (!/^\d{4}$/.test(pin)) throw new StatsError("The PIN is 4 numbers.");
		const key = nameKey(name);
		if (!key) throw new StatsError("Please type a name.");
		let player = await store.findPlayer(key);
		let created = false;
		if (!player) {
			const salt = b64(crypto.getRandomValues(/* @__PURE__ */ new Uint8Array(16)));
			player = await store.createPlayer({
				nameKey: key,
				name,
				pinSalt: salt,
				pinHash: await hashPin(pin, salt)
			});
			created = Boolean(player);
			player ??= await store.findPlayer(key);
			if (!player) throw new StatsError("Could not save that name. Try again.");
		}
		if (!created) {
			const t = now();
			if (player.lockedUntil && player.lockedUntil > t) throw new StatsError(`Too many wrong PINs for ${player.name}. Try again in ${Math.ceil((player.lockedUntil - t) / 6e4)} minutes.`);
			if (!sameText(await hashPin(pin, player.pinSalt), player.pinHash)) {
				const tries = player.failedTries + 1;
				await store.setTries(player.id, tries >= 5 ? 0 : tries, tries >= 5 ? t + LOCK_MS : null);
				throw new StatsError(tries >= 5 ? `Too many wrong PINs for ${player.name}. Try again in 15 minutes.` : `Wrong PIN for ${player.name}. ${player.name} is already saved, so use the PIN picked the first time.`);
			}
			if (player.failedTries || player.lockedUntil) await store.setTries(player.id, 0, null);
		}
		await store.devicePut(userId, player.id);
		return {
			playerId: player.id,
			created,
			name: player.name
		};
	}
	/** The saved player for this phone, if it locked in under this same name before. */
	async function linked(userId, name) {
		try {
			const d = await store.deviceGet(userId);
			return d && d.nameKey === nameKey(name) ? d.playerId : null;
		} catch {
			return null;
		}
	}
	async function record(rows) {
		if (rows.length) await store.record(rows);
	}
	async function table() {
		const byPlayer = /* @__PURE__ */ new Map();
		for (const r of await store.results()) {
			const p = byPlayer.get(r.playerId) ?? {
				name: r.name,
				wins: 0,
				losses: 0,
				draws: 0,
				games: {}
			};
			const g = p.games[r.game] ??= {
				wins: 0,
				losses: 0,
				draws: 0
			};
			const field = r.outcome === "win" ? "wins" : r.outcome === "loss" ? "losses" : "draws";
			p[field]++;
			g[field]++;
			byPlayer.set(r.playerId, p);
		}
		return [...byPlayer.values()].sort((a, b) => b.wins - a.wins || a.losses - b.losses || a.name.localeCompare(b.name));
	}
	return {
		lockIn,
		linked,
		record,
		table
	};
}
// src/online/protocol.ts
/** Unambiguous letters and digits (no 0/O, 1/I/L). */
var CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
var CODE_RE = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/;
var MAX_NAME = 24;
var MAX_MOVE_BYTES = 2e3;
var RoomError = class extends Error {};
var fail = (msg) => {
	throw new RoomError(msg);
};
function cleanName(raw) {
	return (typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, MAX_NAME) : "") || fail("Please type a name.");
}
function cleanConfig(raw) {
	const c = raw ?? {};
	if (typeof c.game !== "string" || !isOnlineGame(c.game)) fail("That game cannot be played online.");
	const game = ONLINE_GAMES[c.game];
	const seats = Array.isArray(c.seats) ? c.seats : [];
	if (seats.length < game.rules.minPlayers || seats.length > game.rules.maxPlayers) fail("Wrong number of players for this game.");
	if (!seats.every((s) => s === "remote" || s === "simple" || s === "challenging")) fail("Unknown player type.");
	if (!seats.includes("remote")) fail("At least one seat must be for a person.");
	if (game.humansOnly && !seats.every((s) => s === "remote")) fail("This game is for people only.");
	const profiles = Array.isArray(c.profiles) ? c.profiles : [];
	if (profiles.length !== seats.length) fail("Each seat needs a player.");
	const icons = PLAYER_ICONS.map((i) => i.id);
	const colours = PLAYER_COLOURS.map((x) => x.id);
	const clean = profiles.map((p, i) => ({
		name: typeof p?.name === "string" && p.name.trim().slice(0, MAX_NAME) || `Player ${i + 1}`,
		icon: icons.includes(p?.icon) ? p.icon : icons[i % icons.length],
		colour: colours.includes(p?.colour) ? p.colour : colours[i % colours.length]
	}));
	const settings = {};
	for (const [k, v] of Object.entries(c.settings ?? {})) if (typeof v === "string" && k.length < 20 && v.length < 20) settings[k] = v;
	return {
		game: c.game,
		profiles: clean,
		seats,
		timerOn: c.timerOn !== false,
		variant: typeof c.variant === "string" ? c.variant.slice(0, 20) : void 0,
		settings
	};
}
/** A profile for a new seat: an icon and colour no other seat uses. */
function freshProfile(taken, name) {
	return {
		name,
		icon: PLAYER_ICONS.map((i) => i.id).find((id) => !taken.some((p) => p.icon === id)) ?? PLAYER_ICONS[0].id,
		colour: PLAYER_COLOURS.map((c) => c.id).find((id) => !taken.some((p) => p.colour === id)) ?? PLAYER_COLOURS[0].id
	};
}
/**
* Moves the room to another game while everyone stays in it. People keep
* their order, name, icon and colour; seats left open by people who never
* joined are dropped; computers fill up to the new game's minimum.
*/
function switchConfig(room, raw) {
	const c = raw ?? {};
	if (typeof c.game !== "string" || !isOnlineGame(c.game)) fail("That game cannot be played online.");
	const game = ONLINE_GAMES[c.game];
	const people = [...room.members].sort((a, b) => a.seat - b.seat);
	if (people.length > game.rules.maxPlayers) fail(`That game is for up to ${game.rules.maxPlayers} players.`);
	if ((game.humansOnly || gameById(c.game)?.humansOnly) && people.length < game.rules.minPlayers) fail(`That game needs at least ${game.rules.minPlayers} people.`);
	const profiles = people.map((m) => ({
		...room.config.profiles[m.seat],
		name: m.name
	}));
	const seats = people.map(() => "remote");
	while (seats.length < game.rules.minPlayers) {
		profiles.push(freshProfile(profiles, `Computer ${seats.length + 1 - people.length}`));
		seats.push("simple");
	}
	return {
		config: cleanConfig({
			game: c.game,
			profiles,
			seats,
			timerOn: typeof c.timerOn === "boolean" ? c.timerOn : room.config.timerOn,
			variant: c.variant,
			settings: c.settings
		}),
		members: people.map((m, i) => ({
			...m,
			seat: i
		}))
	};
}
function controllers(config) {
	return config.seats.map((s) => s === "remote" ? { kind: "human" } : {
		kind: "computer",
		level: s
	});
}
/** A seat's view of the room. The only path by which game data leaves the server. */
function viewFor(room, seat, now) {
	const game = ONLINE_GAMES[room.config.game];
	const over = room.phase === "over";
	const s = room.session;
	return {
		code: room.code,
		seat,
		version: room.version,
		phase: room.phase,
		config: room.config,
		members: room.members.map(({ userId, seat: s, name, playerId }) => ({
			userId,
			seat: s,
			name,
			...playerId ? { stats: true } : {}
		})),
		host: room.host,
		game: s ? game.redact(s.game, seat, over) : null,
		status: s ? s.status : { kind: "playing" },
		turnSeat: s && s.status.kind === "playing" ? game.rules.currentSeat(s.game) : null,
		deadline: s ? s.timer.deadline : null,
		resumeAt: room.resumeAt,
		lastEvents: s ? s.lastEvents : [],
		lock: room.lock ? {
			hash: room.lock.hash,
			secret: over ? room.lock.secret : null,
			map: over ? room.lock.map : null
		} : null,
		serverNow: now
	};
}
function allViews(room, now) {
	return room.config.seats.map((_, seat) => ({
		seat,
		view: viewFor(room, seat, now)
	}));
}
function createRoomService(store, deps = {
	now: Date.now,
	rng: cryptoRng()
}, stats) {
	/** Saves each locked-in person's result when a game has just ended. Never blocks the game. */
	async function recordEnd(before, after) {
		if (!stats || before.phase !== "playing" || after.phase !== "over" || !after.session) return;
		const result = outcomes(after.session.status, after.members.map((m) => m.seat));
		const rows = after.members.flatMap((m) => m.playerId && result.has(m.seat) ? [{
			playerId: m.playerId,
			game: after.config.game,
			outcome: result.get(m.seat),
			roomCode: after.code,
			roomVersion: after.version
		}] : []);
		try {
			await stats.record(rows);
		} catch (e) {
			console.error("stats record failed", e);
		}
	}
	const newCode = () => Array.from({ length: 5 }, () => CODE_ALPHABET[Math.floor(deps.rng() * CODE_ALPHABET.length)]).join("");
	async function load(code) {
		if (typeof code !== "string" || !CODE_RE.test(code.toUpperCase())) fail("Room codes are 5 letters or numbers.");
		return await store.load(code.toUpperCase()) ?? fail("No room with that code. Check the code and try again.");
	}
	const memberOf = (room, userId) => room.members.find((m) => m.userId === userId);
	/** Load, change, save; retried if another request saved in between. */
	async function mutate(code, userId, change) {
		for (let attempt = 0; attempt < 4; attempt++) {
			const room = await load(code);
			const now = deps.now();
			const next = await change(room, now);
			if (!next) return respond(room, userId, now);
			const saved = {
				...next,
				version: room.version + 1,
				updatedAt: now
			};
			if (await store.save(saved, room.version, allViews(saved, now))) {
				await recordEnd(room, saved);
				return respond(saved, userId, now);
			}
		}
		return fail("The room is busy. Try again.");
	}
	function respond(room, userId, now) {
		return {
			ok: true,
			view: viewFor(room, (memberOf(room, userId) ?? fail("You are not in this room.")).seat, now)
		};
	}
	/** Applies a finished session step: game-over phase and pauses after tricks/hands. */
	function advance(room, session, now) {
		const pause = ONLINE_GAMES[room.config.game].pauseAfter?.(session.lastEvents) ?? 0;
		const timer = pause && session.timer.deadline !== null ? {
			...session.timer,
			deadline: session.timer.deadline + pause
		} : session.timer;
		return {
			...room,
			session: {
				...session,
				timer
			},
			phase: session.status.kind === "playing" ? "playing" : "over",
			resumeAt: pause ? now + pause : now
		};
	}
	async function create(userId, rawConfig, rawName) {
		const config = cleanConfig(rawConfig);
		const name = cleanName(rawName);
		const seat = config.seats.indexOf("remote");
		config.profiles[seat] = {
			...config.profiles[seat],
			name
		};
		for (let attempt = 0; attempt < 6; attempt++) {
			const now = deps.now();
			const room = {
				code: newCode(),
				host: userId,
				config,
				phase: "lobby",
				version: 1,
				members: [{
					userId,
					seat,
					name,
					playerId: await stats?.linked(userId, name) ?? null
				}],
				session: null,
				lock: null,
				resumeAt: now,
				updatedAt: now
			};
			if (await store.save(room, null, allViews(room, now))) return respond(room, userId, now);
		}
		return fail("Could not make a room code. Try again.");
	}
	async function handle(userId, req) {
		try {
			switch (req?.action) {
				case "create": return await create(userId, req.config, req.name);
				case "view": return respond(await load(req.code), userId, deps.now());
				case "join": {
					const name = cleanName(req.name);
					const playerId = await stats?.linked(userId, name) ?? null;
					return await mutate(req.code, userId, (room) => {
						if (memberOf(room, userId)) return null;
						if (room.phase !== "lobby") fail("This game has already started. You can join when they are back in the room lobby.");
						const taken = new Set(room.members.map((m) => m.seat));
						let seats = room.config.seats;
						let profiles = room.config.profiles;
						let seat = seats.findIndex((s, i) => s === "remote" && !taken.has(i));
						if (seat < 0) seat = seats.findIndex((s) => s !== "remote");
						if (seat >= 0) seats = seats.map((s, i) => i === seat ? "remote" : s);
						else if (seats.length < ONLINE_GAMES[room.config.game].rules.maxPlayers) {
							seat = seats.length;
							seats = [...seats, "remote"];
							profiles = [...profiles, freshProfile(profiles, name)];
						} else fail("This room is full.");
						profiles = profiles.map((p, i) => i === seat ? {
							...p,
							name
						} : p);
						return {
							...room,
							config: {
								...room.config,
								seats,
								profiles
							},
							members: [...room.members, {
								userId,
								seat,
								name,
								playerId
							}]
						};
					});
				}
				case "start": return await mutate(req.code, userId, async (room, now) => {
					memberOf(room, userId) ?? fail("You are not in this room.");
					if (room.phase === "playing") return null;
					const remote = room.config.seats.filter((s) => s === "remote").length;
					if (room.members.length < remote) fail("Waiting for everyone to join.");
					const game = ONLINE_GAMES[room.config.game];
					const timer = createTimer(room.config.timerOn, game.turnSeconds * 1e3);
					const session = startSession(game.rules, controllers(room.config), game.options(room.config), timer, deps.rng, now);
					const map = game.hiddenMap?.(session.game) ?? [];
					let lock = null;
					if (map.length) {
						const secret = generateSecret();
						lock = {
							hash: (await commit({ cells: map }, secret)).hash,
							secret,
							map: [...map].sort((a, b) => a - b)
						};
					}
					return {
						...room,
						session,
						lock,
						phase: "playing",
						resumeAt: now
					};
				});
				case "lockin": {
					if (!stats) fail("Saved stats are not set up yet.");
					const room = await load(req.code);
					const me = memberOf(room, userId) ?? fail("You are not in this room.");
					const pin = typeof req.pin === "string" ? req.pin : "";
					let locked;
					try {
						locked = await stats.lockIn(userId, me.name, pin);
					} catch (e) {
						if (e instanceof StatsError) throw e;
						console.error("stats lock-in failed", e);
						return fail("Saved stats are not switched on yet. Try again later.");
					}
					const r = await mutate(req.code, userId, (cur) => ({
						...cur,
						members: cur.members.map((m) => m.userId === userId ? {
							...m,
							playerId: locked.playerId
						} : m)
					}));
					const notice = locked.created ? `${locked.name} is locked in. Your stats start now, with this game.` : `Welcome back, ${locked.name}. Your record carries on from here.`;
					return r.ok ? {
						...r,
						notice
					} : r;
				}
				case "lobby": return await mutate(req.code, userId, (room, now) => {
					memberOf(room, userId) ?? fail("You are not in this room.");
					if (room.phase === "lobby") return null;
					return {
						...room,
						phase: "lobby",
						session: null,
						lock: null,
						resumeAt: now
					};
				});
				case "switch": return await mutate(req.code, userId, (room) => {
					memberOf(room, userId) ?? fail("You are not in this room.");
					if (room.phase !== "lobby") fail("Go back to the room lobby first.");
					return {
						...room,
						...switchConfig(room, req.config)
					};
				});
				case "move":
					if (JSON.stringify(req.move ?? null).length > MAX_MOVE_BYTES) fail("Move too large.");
					return await mutate(req.code, userId, (room, now) => {
						const me = memberOf(room, userId) ?? fail("You are not in this room.");
						if (room.phase !== "playing" || !room.session) fail("The game is not running.");
						const game = ONLINE_GAMES[room.config.game];
						if (!game.concurrent && req.version !== room.version) fail("stale");
						if (!mayMove(game.rules, room.session.game, me.seat)) fail("It is not your turn.");
						let session;
						try {
							session = playMove(game.rules, room.session, me.seat, req.move, deps.rng, now);
						} catch {
							return fail("That move is not allowed.");
						}
						return advance(room, session, now);
					});
				case "tick": return await mutate(req.code, userId, (room, now) => {
					memberOf(room, userId) ?? fail("You are not in this room.");
					if (room.phase !== "playing" || !room.session || now < room.resumeAt) return null;
					const session = tick(ONLINE_GAMES[room.config.game].rules, room.session, now);
					return session === room.session ? null : advance(room, session, now);
				});
				case "step": return await mutate(req.code, userId, (room, now) => {
					memberOf(room, userId) ?? fail("You are not in this room.");
					if (room.phase !== "playing" || !room.session) return null;
					if (now < room.resumeAt || now < room.updatedAt + 700) return null;
					const session = playComputerTurn(ONLINE_GAMES[room.config.game].rules, room.session, deps.rng, now);
					return session === room.session ? null : advance(room, session, now);
				});
				default: return fail("Unknown request.");
			}
		} catch (e) {
			if (e instanceof RoomError || e instanceof StatsError) return {
				ok: false,
				error: e.message
			};
			throw e;
		}
	}
	async function table() {
		if (!stats) return {
			ok: false,
			error: "Saved stats are not set up yet."
		};
		try {
			return {
				ok: true,
				players: await stats.table()
			};
		} catch (e) {
			console.error("stats read failed", e);
			return {
				ok: false,
				error: "Could not load the stats. Try again."
			};
		}
	}
	return {
		handle,
		table
	};
}
// server/supabaseStore.ts
function supabaseStore(db) {
	return {
		async load(code) {
			const { data, error } = await db.rpc("cg_load_room", { p_code: code });
			if (error) throw new Error(`load failed: ${error.message}`);
			return data ?? null;
		},
		async save(room, expected, views) {
			const { data, error } = await db.rpc("cg_save_room", {
				p_room: room,
				p_expected: expected,
				p_views: views
			});
			if (error) throw new Error(`save failed: ${error.message}`);
			return data === true;
		}
	};
}
// server/supabaseStats.ts
var toRow = (p) => ({
	id: p.id,
	nameKey: p.name_key,
	name: p.name,
	pinSalt: p.pin_salt,
	pinHash: p.pin_hash,
	failedTries: p.failed_tries,
	lockedUntil: p.locked_until ? Date.parse(p.locked_until) : null
});
var check = (what, error) => {
	if (error) throw new Error(`${what} failed: ${error.message}`);
};
function supabaseStats(db) {
	return {
		async findPlayer(key) {
			const { data, error } = await db.from("players").select("*").eq("name_key", key).maybeSingle();
			check("find player", error);
			return data ? toRow(data) : null;
		},
		async createPlayer(row) {
			const { data, error } = await db.from("players").insert({
				name_key: row.nameKey,
				name: row.name,
				pin_salt: row.pinSalt,
				pin_hash: row.pinHash
			}).select("*").maybeSingle();
			if (error?.code === "23505") return null;
			check("create player", error);
			return data ? toRow(data) : null;
		},
		async setTries(id, failedTries, lockedUntil) {
			const { error } = await db.from("players").update({
				failed_tries: failedTries,
				locked_until: lockedUntil ? new Date(lockedUntil).toISOString() : null
			}).eq("id", id);
			check("set tries", error);
		},
		async deviceGet(userId) {
			const { data, error } = await db.from("player_devices").select("player_id, players(name_key)").eq("user_id", userId).maybeSingle();
			check("device get", error);
			const d = data;
			return d?.players ? {
				playerId: d.player_id,
				nameKey: d.players.name_key
			} : null;
		},
		async devicePut(userId, playerId) {
			const { error } = await db.from("player_devices").upsert({
				user_id: userId,
				player_id: playerId,
				linked_at: (/* @__PURE__ */ new Date()).toISOString()
			});
			check("device put", error);
		},
		async record(rows) {
			const { error } = await db.from("player_results").upsert(rows.map((r) => ({
				player_id: r.playerId,
				game: r.game,
				outcome: r.outcome,
				room_code: r.roomCode,
				room_version: r.roomVersion
			})), {
				onConflict: "player_id,room_code,room_version",
				ignoreDuplicates: true
			});
			check("record", error);
		},
		async results() {
			const { data, error } = await db.from("player_results").select("player_id, game, outcome, players(name)").limit(2e4);
			check("results", error);
			return (data ?? []).map((r) => ({
				playerId: r.player_id,
				name: r.players?.name ?? "Player",
				game: r.game,
				outcome: r.outcome
			}));
		}
	};
}
// server/handler.ts
/**
* Room server (Vercel function): POST /api/room. Bundled into api/room.js by
* `npm run build` (Vercel cannot load extensionless TypeScript imports).
*
* Needs two settings in the Vercel project:
*   VITE_SUPABASE_URL      public project URL (already set)
*   SUPABASE_SECRET_KEY    secret key, added by the owner as Sensitive.
*                          Never sent to browsers, never committed.
*/
var json = (body, status = 200) => new Response(JSON.stringify(body), {
	status,
	headers: {
		"content-type": "application/json",
		"cache-control": "no-store"
	}
});
function service() {
	const url = process.env.VITE_SUPABASE_URL;
	const key = process.env.SUPABASE_SECRET_KEY;
	if (!url || !key) return null;
	const db = createClient(url, key, { auth: {
		persistSession: false,
		autoRefreshToken: false
	} });
	return {
		db,
		rooms: createRoomService(supabaseStore(db), void 0, createStatsService(supabaseStats(db)))
	};
}
var cached = null;
async function GET() {
	return json({
		ok: true,
		configured: Boolean(process.env.VITE_SUPABASE_URL && process.env.SUPABASE_SECRET_KEY)
	});
}
async function POST(request) {
	cached ??= service();
	if (!cached) return json({
		ok: false,
		error: "Online rooms are not set up yet (server key missing)."
	}, 503);
	const token = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
	if (!token) return json({
		ok: false,
		error: "Please sign in again."
	}, 401);
	const { data, error } = await cached.db.auth.getUser(token);
	if (error || !data.user) return json({
		ok: false,
		error: "Please sign in again."
	}, 401);
	const raw = await request.text();
	if (raw.length > 2e4) return json({
		ok: false,
		error: "Request too large."
	}, 413);
	let body;
	try {
		body = JSON.parse(raw);
	} catch {
		return json({
			ok: false,
			error: "Bad request."
		}, 400);
	}
	try {
		if (body?.action === "stats") return json(await cached.rooms.table());
		const result = await cached.rooms.handle(data.user.id, body);
		return json(result, result.ok ? 200 : 400);
	} catch (e) {
		console.error("room error", e);
		return json({
			ok: false,
			error: "Something went wrong on the server. Try again."
		}, 500);
	}
}
export { GET, POST };
