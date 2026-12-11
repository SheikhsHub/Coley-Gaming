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
	const timer = s.seats[seat]?.kind === "human" ? startTurn$1(s.timer, now) : stopTurn(s.timer);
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
	const t = rules.applyMove(s.game, seat, move, rng);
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
var TRAPS$1 = [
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
function createState$21(players, mineMap) {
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
function legalMoves$20(s) {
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
function settle$3(s) {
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
function applyMove$23(state, seat, cell, rng) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("not your turn");
	if (!legalMoves$20(state).includes(cell)) throw new Error(`illegal move ${cell}`);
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
		const trap = TRAPS$1[randomInt(rng, TRAPS$1.length)];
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
		settle$3(s);
	} else {
		const w = gridFourAt(s.cells, cell);
		if (w !== null) s.result = {
			kind: "won",
			winners: [w]
		};
		else settle$3(s);
	}
	if (s.result.kind === "playing") {
		setForced(s, cell);
		advanceTurn(s, events);
		if (legalMoves$20(s).length === 0) {
			s.forced = null;
			if (legalMoves$20(s).length === 0) s.result = { kind: "draw" };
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
function onTimeout$20(state, seat) {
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
function chooseMove$21(s, seat, level, rng) {
	const moves = legalMoves$20(s);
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
		return createState$21(players, placeBalancedMines(mineRegions(mode), MINES_PER_REGION[mode], rng).cells);
	},
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => seat === s.turn ? legalMoves$20(s) : [],
	applyMove: applyMove$23,
	onTimeout: onTimeout$20,
	status: (s) => s.result,
	chooseMove: chooseMove$21
};
// src/games/checkers/rules.ts
var TRAPS = [
	"remove",
	"freeze",
	"home"
];
var rowOf = (sq) => Math.floor(sq / 8);
var colOf = (sq) => sq % 8;
var isDark = (sq) => (rowOf(sq) + colOf(sq)) % 2 === 1;
var at = (r, c) => r >= 0 && r < 8 && c >= 0 && c < 8 ? r * 8 + c : -1;
var forward = (seat) => seat === 0 ? -1 : 1;
var homeRow = (seat) => seat === 0 ? 7 : 0;
var kingRow = (seat) => seat === 0 ? 0 : 7;
/** One trap per quarter of the board, on dark squares. */
function trapRegions() {
	const regions = [
		[],
		[],
		[],
		[]
	];
	for (let sq = 0; sq < 64; sq++) if (isDark(sq)) regions[(rowOf(sq) < 4 ? 0 : 2) + (colOf(sq) < 4 ? 0 : 1)].push(sq);
	return regions;
}
function createState$20(variant, trapMap = []) {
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
		traps: [...trapMap],
		trapMap: [...trapMap],
		frozen: [null, null],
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
function flyingJumps(board, seat, from, sq, captures) {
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
		if (victim < 0 || board[victim].seat === seat || captures.includes(victim)) continue;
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
/** All jump sequences for the piece on `from` (American rules; flying kings in Modern). */
function jumpsFrom(board, from, flying = false) {
	const piece = board[from];
	const out = [];
	const walk = (sq, path, captures, king) => {
		let extended = false;
		if (king && flying) {
			for (const [mid, land] of flyingJumps(board, piece.seat, from, sq, captures)) {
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
			if (!victim || victim.seat === piece.seat || captures.includes(mid)) continue;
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
function legalMoves$19(s, seat = s.turn) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	const mine = [];
	for (let sq = 0; sq < 64; sq++) if (s.board[sq]?.seat === seat && s.frozen[seat] !== sq) mine.push(sq);
	const flying = s.variant === "modern";
	const jumps = mine.flatMap((sq) => jumpsFrom(s.board, sq, flying));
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
		traps: s.traps.slice(),
		frozen: s.frozen.slice()
	};
}
/** Nearest empty dark square on the seat's home row, then the rows inward. */
function homeSquare(board, seat, nearCol) {
	const home = homeRow(seat);
	for (let k = 0; k < 8; k++) {
		const r = home - forward(seat) * k;
		const options = [];
		for (let c = 0; c < 8; c++) {
			const sq = r * 8 + c;
			if (isDark(sq) && !board[sq]) options.push(sq);
		}
		if (options.length) return options.sort((a, b) => Math.abs(colOf(a) - nearCol) - Math.abs(colOf(b) - nearCol) || a - b)[0];
	}
	return null;
}
/** Ends the turn: hands over, checks for a win or draw. */
function finishTurn(s, mover, events) {
	const next = (mover + 1) % 2;
	s.turn = next;
	if (pieceCount(s.board, mover) === 0) s.result = {
		kind: "won",
		winners: [next]
	};
	else if (pieceCount(s.board, next) === 0) s.result = {
		kind: "won",
		winners: [mover]
	};
	else if (s.pliesSinceCapture >= 80) s.result = { kind: "draw" };
	else if (legalMoves$19(s).length === 0) {
		const frozenSq = s.frozen[next];
		if (frozenSq !== null && frozenSq !== void 0) {
			if (legalMoves$19({
				...s,
				frozen: s.frozen.map((f, i) => i === next ? null : f)
			}).length > 0) {
				events.push({
					kind: "frozen-pass",
					seat: next
				});
				s.frozen[next] = null;
				s.turn = mover;
				if (legalMoves$19(s).length === 0) s.result = { kind: "draw" };
				return;
			}
		}
		s.result = {
			kind: "won",
			winners: [mover]
		};
	}
	if (s.result.kind === "won") events.push({
		kind: "win",
		winners: s.result.winners
	});
}
/** Moves without traps. Used by play (before the trap check) and by the computer's lookahead. */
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
	for (let o = 0; o < 2; o++) if (s.frozen[o] !== null && move.captures.includes(s.frozen[o])) s.frozen[o] = null;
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
function applyMove$22(state, seat, move, rng) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("not your turn");
	const legal = legalMoves$19(state).find((m) => sameMove$1(m, move));
	if (!legal) throw new Error("illegal move");
	const { s, events } = moveCore(state, seat, legal);
	const to = legal.path[legal.path.length - 1];
	const trapIdx = s.traps.indexOf(to);
	if (trapIdx >= 0) {
		s.traps.splice(trapIdx, 1);
		const trap = TRAPS[randomInt(rng, TRAPS.length)];
		events.push({
			kind: "trap",
			seat,
			square: to,
			trap
		});
		if (trap === "remove") s.board[to] = null;
		else if (trap === "freeze") s.frozen[seat] = to;
		else {
			const piece = s.board[to];
			s.board[to] = null;
			const home = homeSquare(s.board, seat, colOf(to));
			if (home !== null) s.board[home] = piece;
			events.push({
				kind: "sent-home",
				seat,
				from: to,
				to: home
			});
		}
	}
	const served = state.frozen[seat];
	if (served !== null && served !== void 0 && s.frozen[seat] === served) s.frozen[seat] = null;
	finishTurn(s, seat, events);
	return {
		state: s,
		events
	};
}
function onTimeout$19(state, seat) {
	if (seat !== state.turn || state.result.kind !== "playing") return {
		state,
		events: []
	};
	const s = clone(state);
	s.frozen[seat] = null;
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
	const moves = legalMoves$19(s);
	if (moves.length === 0) return s.turn === me ? -1e5 - depth : 1e5 + depth;
	if (depth === 0) return evaluate$2(s.board, me);
	const maximizing = s.turn === me;
	let best = maximizing ? -1e400 : 1e400;
	for (const m of moves) {
		const { s: next } = moveCore(s, s.turn, m);
		next.turn = (s.turn + 1) % 2;
		next.frozen = [null, null];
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
function chooseMove$20(s, seat, level, rng) {
	const moves = legalMoves$19(s, seat);
	if (moves.length === 0) throw new Error("no legal moves");
	if (level === "simple") {
		const most = Math.max(...moves.map((m) => m.captures.length));
		const pool = most > 0 ? moves.filter((m) => m.captures.length === most) : moves;
		return pool[randomInt(rng, pool.length)];
	}
	const blind = {
		...s,
		traps: [],
		trapMap: []
	};
	let best = -1e400;
	let picks = [];
	for (const m of moves) {
		const { s: next } = moveCore(blind, seat, m);
		next.turn = (seat + 1) % 2;
		next.frozen = [null, null];
		const v = search$2(next, 4, -1e400, 1e400, seat);
		if (v > best) {
			best = v;
			picks = [m];
		} else if (v === best) picks.push(m);
	}
	return picks[randomInt(rng, picks.length)];
}
var checkersRules = {
	id: "checkers",
	minPlayers: 2,
	maxPlayers: 2,
	setup: (_players, options, rng) => createState$20(options.variant, options.variant === "modern" ? placeBalancedMines(trapRegions(), 1, rng).cells : []),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => legalMoves$19(s, seat),
	applyMove: applyMove$22,
	onTimeout: onTimeout$19,
	status: (s) => s.result,
	chooseMove: chooseMove$20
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
function createState$19() {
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
function legalMoves$18(s, seat = s.turn) {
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
function settle$2(s, mover) {
	const opp = 1 - mover;
	if (onBoard(s, opp) + s.inHand[opp] < 3) s.result = {
		kind: "won",
		winners: [mover]
	};
	else if (legalMoves$18(s, opp).length === 0) s.result = {
		kind: "won",
		winners: [mover]
	};
	else if (s.pliesSinceRemoval >= 100) s.result = { kind: "draw" };
}
function applyMove$21(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("not your turn");
	if (!legalMoves$18(state).some((m) => sameMove(m, move))) throw new Error("illegal move");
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
	settle$2(s, seat);
	if (s.result.kind === "won") events.push({
		kind: "win",
		winners: s.result.winners
	});
	return {
		state: s,
		events
	};
}
function onTimeout$18(state, seat) {
	if (seat !== state.turn || state.result.kind !== "playing") return {
		state,
		events: []
	};
	const s = {
		...state,
		turn: 1 - seat,
		pliesSinceRemoval: state.pliesSinceRemoval + 1
	};
	if (legalMoves$18(s).length === 0) s.result = {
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
	return legalMoves$18(s, seat).filter((m) => makesMill(s.points, seat, m.from, m.to));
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
	const moves = legalMoves$18(s);
	const maximizing = s.turn === me;
	let best = maximizing ? -1e400 : 1e400;
	for (const m of moves) {
		const next = rawApply(s, s.turn, m);
		settle$2(next, s.turn);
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
function chooseMove$19(s, seat, level, rng) {
	const moves = legalMoves$18(s, seat);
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
		settle$2(next, seat);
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
	setup: () => createState$19(),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => legalMoves$18(s, seat),
	applyMove: (s, seat, m) => applyMove$21(s, seat, m),
	onTimeout: onTimeout$18,
	status: (s) => s.result,
	chooseMove: chooseMove$19
};
function createState$18() {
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
function legalMoves$17(s, seat = s.turn) {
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
function applyMove$20(state, seat, col) {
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
function onTimeout$17(state, seat) {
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
function chooseMove$18(s, seat, level, rng) {
	const moves = legalMoves$17(s, seat);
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
	setup: () => createState$18(),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => legalMoves$17(s, seat),
	applyMove: (s, seat, move) => applyMove$20(s, seat, move),
	onTimeout: onTimeout$17,
	status: (s) => s.result,
	chooseMove: chooseMove$18
};
// src/games/ttt/rules.ts
function createState$17(players, variant = "classic") {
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
function legalMoves$16(s, seat = s.turn) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	return s.cells.flatMap((c, i) => c === null ? [i] : []);
}
function applyMove$19(state, seat, cell) {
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
function onTimeout$16(state, seat) {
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
function chooseMove$17(s, seat, level, rng) {
	const moves = legalMoves$16(s, seat);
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
	setup: (players, o) => createState$17(players, o?.variant ?? "classic"),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => legalMoves$16(s, seat),
	applyMove: (s, seat, move) => applyMove$19(s, seat, move),
	onTimeout: onTimeout$16,
	status: (s) => s.result,
	chooseMove: chooseMove$17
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
function createState$16(players) {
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
function legalMoves$15(s, seat) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	if (s.phase === "roll") return [{ kind: "roll" }];
	return movable(s, seat).map((piece) => ({
		kind: "move",
		piece
	}));
}
var next$1 = (s, seat) => (seat + 1) % s.players;
function applyMove$18(state, seat, move, rng) {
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
function onTimeout$15(state, seat) {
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
function chooseMove$16(s, seat, level, rng) {
	const moves = legalMoves$15(s, seat);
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
	setup: (players) => createState$16(players),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: legalMoves$15,
	applyMove: applyMove$18,
	onTimeout: onTimeout$15,
	status: (s) => s.result,
	chooseMove: chooseMove$16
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
function createState$15(players, options, rng) {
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
var waiting$4 = (s) => s.inPlay.filter((i) => !s.order.includes(i));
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
function canMove$6(s, seat) {
	return s.result.kind === "playing" && s.inPlay.includes(seat) && !s.order.includes(seat);
}
function legalMoves$14(s, seat) {
	if (!canMove$6(s, seat)) return [];
	const [lo, hi] = yearRange(s.era);
	return Array.from({ length: hi - lo + 1 }, (_, i) => ({
		kind: "guess",
		year: lo + i
	}));
}
function applyMove$17(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!canMove$6(state, seat)) throw new Error("You already locked in.");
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
		state: waiting$4(s).length === 0 ? reveal$3(s, events) : s,
		events
	};
}
/** Time is up: anyone who has not locked in gets nothing, and the year is revealed. */
function onTimeout$14(state) {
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
function chooseMove$15(s, _seat, level, rng) {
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
	setup: (players, options, rng) => createState$15(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? waiting$4(s)[0] ?? null : null,
	canMove: canMove$6,
	turnKey: (s) => `${s.idx}`,
	legalMoves: legalMoves$14,
	applyMove: (s, seat, move) => applyMove$17(s, seat, move),
	onTimeout: (s) => onTimeout$14(s),
	status: (s) => s.result,
	chooseMove: chooseMove$15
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
var atOf$4 = (s) => `${s.turnsTaken}:${s.streak}:${s.phase}`;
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
function createState$14(players, options, rng) {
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
function legalMoves$13(s, seat) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	const at = atOf$4(s);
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
function applyMove$16(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("Not your turn.");
	if (move?.at !== void 0 && move.at !== atOf$4(state)) throw new Error("Too late: that card has moved on.");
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
function onTimeout$13(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	if (state.phase === "decide") return applyMove$16(state, state.turn, { kind: "bank" });
	return place(state, state.turn, -1, []);
}
function chooseMove$14(s, _seat, level, rng) {
	const at = atOf$4(s);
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
	setup: (players, options, rng) => createState$14(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: legalMoves$13,
	applyMove: (s, seat, move) => applyMove$16(s, seat, move),
	onTimeout: (s) => onTimeout$13(s),
	status: (s) => s.result,
	chooseMove: chooseMove$14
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
var ROUND_OPTIONS$3 = [4, 6];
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
var atOf$3 = (s) => `${s.idx}:${s.phase}:${s.found.filter((f) => f !== null).length}:${s.strikes}`;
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
function createState$13(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Era Feud needs 2–4 players");
	const total = ROUND_OPTIONS$3.includes(options.rounds) ? options.rounds : 4;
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
function canMove$5(s, seat) {
	return waiting$3(s).includes(seat);
}
function legalMoves$12(s, seat) {
	if (!canMove$5(s, seat)) return [];
	return surveyOf(s).ans.slice(0, boardSize(s)).filter((_, i) => s.found[i] === null).map((a) => ({
		kind: "guess",
		text: a.t
	}));
}
function applyMove$15(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (move?.at !== void 0 && move.at !== atOf$3(state)) throw new Error("Too late, the board moved on.");
	if (!canMove$5(state, seat)) throw new Error(state.phase === "play" ? "It’s not your turn." : "You already locked in.");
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
function onTimeout$12(state) {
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
function chooseMove$13(s, _seat, level, rng) {
	const at = atOf$3(s);
	const open = legalMoves$12(s, _seat);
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
	setup: (players, options, rng) => createState$13(players, options ?? {}, rng),
	currentSeat: (s) => waiting$3(s)[0] ?? null,
	canMove: canMove$5,
	turnKey: (s) => atOf$3(s),
	legalMoves: legalMoves$12,
	applyMove: (s, seat, move) => applyMove$15(s, seat, move),
	onTimeout: (s) => onTimeout$12(s),
	status: (s) => s.result,
	chooseMove: chooseMove$13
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
var ROUND_OPTIONS$2 = [5, 8];
var LEVELS$1 = [
	"all",
	"easier",
	"harder"
];
var promptOf = (s) => PROMPTS[s.deck[s.idx]];
var isDouble$1 = (s) => s.idx === s.total - 1;
var valueOf = (s) => promptOf(s).v * (isDouble$1(s) ? 2 : 1);
/** Which round and phase a move was made for, so a late one is refused. */
var atOf$2 = (s) => `${s.idx}:${s.phase}`;
var inLevel = (level, v) => level === "all" || (level === "easier" ? v <= 400 : v >= 400);
function createState$12(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Bluff Master needs 2–4 players");
	const total = ROUND_OPTIONS$2.includes(options.rounds) ? options.rounds : 5;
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
function canMove$4(s, seat) {
	return s.result.kind === "playing" && waiting$2(s).includes(seat);
}
function legalMoves$11(s, seat) {
	if (!canMove$4(s, seat)) return [];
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
function applyMove$14(state, seat, move, rng) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (move?.at !== void 0 && move.at !== atOf$2(state)) throw new Error("Too late, the round moved on.");
	if (!canMove$4(state, seat)) throw new Error("You already locked in.");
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
function onTimeout$11(state) {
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
function chooseMove$12(s, seat, level, rng) {
	if (s.phase === "write") {
		const pool = borrowed(s);
		return {
			kind: "fake",
			text: pool[randomInt(rng, pool.length)],
			at: atOf$2(s)
		};
	}
	const moves = legalMoves$11(s, seat);
	const truth = moves.find((m) => s.owners[m.pick]?.includes(-1));
	const odds = level === "simple" ? .35 : .6;
	return {
		...truth && rng() < odds ? truth : moves[randomInt(rng, moves.length)],
		at: atOf$2(s)
	};
}
var bluffRules = {
	id: "bluff",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$12(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? waiting$2(s)[0] ?? null : null,
	canMove: canMove$4,
	turnKey: (s) => atOf$2(s),
	legalMoves: legalMoves$11,
	applyMove: applyMove$14,
	onTimeout: (s) => onTimeout$11(s),
	status: (s) => s.result,
	chooseMove: chooseMove$12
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
var atOf$1 = (s) => `${s.idx}:${s.phase}:${s.solved.length}`;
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
function createState$11(players, options, rng) {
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
function canMove$3(s, seat) {
	return s.result.kind === "playing" && eligible(s).includes(seat);
}
function legalMoves$10(s, seat) {
	if (!canMove$3(s, seat)) return [];
	const at = atOf$1(s);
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
function applyMove$13(state, seat, move, rng) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!canMove$3(state, seat)) throw new Error("You sit this one out.");
	if (move?.at !== void 0 && move.at !== atOf$1(state)) throw new Error("Too late: the board has changed.");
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
function onTimeout$10(state) {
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
function chooseMove$11(s, _seat, level, rng) {
	const sharp = level === "simple" ? .3 : .55;
	const at = atOf$1(s);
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
	setup: (players, options, rng) => createState$11(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind !== "playing" ? null : eligible(s).includes(s.turn) ? s.turn : eligible(s)[0] ?? null,
	canMove: canMove$3,
	turnKey: (s) => `${s.idx}:${s.phase}`,
	legalMoves: legalMoves$10,
	applyMove: applyMove$13,
	onTimeout: (s) => onTimeout$10(s),
	status: (s) => s.result,
	chooseMove: chooseMove$11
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
var ROUND_OPTIONS$1 = [5, 8];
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
function createState$10(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Bid & Prove needs 2–4 players");
	const rounds = ROUND_OPTIONS$1.includes(options.rounds) ? options.rounds : 5;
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
function settle$1(s, ok, events) {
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
function canMove$2(s, seat) {
	if (s.result.kind !== "playing") return false;
	return s.phase === "bid" ? waitingBids(s).includes(seat) : s.holder === seat;
}
function legalMoves$9(s, seat) {
	if (!canMove$2(s, seat)) return [];
	if (s.phase === "prove") return [{ kind: "stop" }];
	return Array.from({ length: maxBid(listOf(s)) - 2 + 1 }, (_, i) => ({
		kind: "bid",
		n: 2 + i
	}));
}
function applyMove$12(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!canMove$2(state, seat)) throw new Error(state.phase === "bid" ? "You already bid." : "Only the high bidder names answers.");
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
		state: settle$1(state, false, events),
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
		state: s.found.length >= s.bid ? settle$1(s, true, events) : s,
		events
	};
}
/** Bidding time is up: bid as it stands. Proving time is up: fell short. */
function onTimeout$9(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	return {
		state: state.phase === "bid" ? startProve(state, events) : settle$1(state, false, events),
		events
	};
}
/** The computer bids what it thinks it knows, then names answers it knows. */
function chooseMove$10(s, _seat, level, rng) {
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
	setup: (players, options, rng) => createState$10(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind !== "playing" ? null : s.phase === "bid" ? waitingBids(s)[0] ?? null : s.holder,
	canMove: canMove$2,
	turnKey: (s) => `${s.round}:${s.phase}`,
	legalMoves: legalMoves$9,
	applyMove: (s, seat, move) => applyMove$12(s, seat, move),
	onTimeout: (s) => onTimeout$9(s),
	status: (s) => s.result,
	chooseMove: chooseMove$10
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
var atOf = (s) => `${s.idx}:${s.line}`;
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
function createState$9(players, options, rng) {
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
function canMove$1(s, seat) {
	return s.result.kind === "playing" && waiting$1(s).includes(seat);
}
function legalMoves$8(s, seat) {
	return canMove$1(s, seat) ? [{
		kind: "pass",
		at: atOf(s)
	}, {
		kind: "answer",
		text: riddleOf(s).a,
		at: atOf(s)
	}] : [];
}
function applyMove$11(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!canMove$1(state, seat)) throw new Error(state.out.includes(seat) ? "You are out for this riddle." : "Wait for the next line.");
	if (move?.at !== void 0 && move.at !== atOf(state)) {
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
function onTimeout$8(state) {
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
function chooseMove$9(s, _seat, level, rng) {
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
		at: atOf(s)
	} : {
		kind: "pass",
		at: atOf(s)
	};
}
var riddleRules = {
	id: "riddles",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$9(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? waiting$1(s)[0] ?? null : null,
	canMove: canMove$1,
	turnKey: atOf,
	legalMoves: legalMoves$8,
	applyMove: (s, seat, move) => applyMove$11(s, seat, move),
	onTimeout: (s) => onTimeout$8(s),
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
	return canMove(s, seat) ? [{
		kind: "call",
		fact: true
	}, {
		kind: "call",
		fact: false
	}] : [];
}
/** Everyone still to call this card may call at once. */
function canMove(s, seat) {
	return s.result.kind === "playing" && s.inPlay.includes(seat) && !s.order.includes(seat);
}
function applyMove$10(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!canMove(state, seat)) throw new Error("You already called this one.");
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
	canMove,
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
	return {
		players,
		pattern: PATTERNS.includes(options.pattern) ? options.pattern : "line",
		cards: Array.from({ length: players }, () => makeCard(rng)),
		called: [],
		turn: 0,
		result: { kind: "playing" }
	};
}
function legalMoves$5(s, seat) {
	return s.result.kind === "playing" && seat === s.turn && s.called.length < 75 ? [{ kind: "call" }] : [];
}
function applyMove$8(s, seat, move, rng) {
	if (s.result.kind !== "playing") throw new Error("game over");
	if (seat !== s.turn) throw new Error("not your turn");
	if (move?.kind !== "call" || s.called.length >= 75) throw new Error("Tap Call to draw a ball.");
	const left = Array.from({ length: 75 }, (_, i) => i + 1).filter((n) => !s.called.includes(n));
	const ball = left[randomInt(rng, left.length)];
	const called = [...s.called, ball];
	const events = [{
		kind: "call",
		seat,
		ball
	}];
	const winners = s.cards.flatMap((card, i) => needs(card, called, s.pattern) === 0 ? [i] : []);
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
	return applyMove$8(s, seat, { kind: "call" }, cryptoRng());
}
var bingoRules = {
	id: "bingo",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$6(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: legalMoves$5,
	applyMove: applyMove$8,
	onTimeout: onTimeout$5,
	status: (s) => s.result,
	chooseMove: () => ({ kind: "call" })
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
		redact: (state, _seat, over) => {
			const s = state;
			return over ? s : {
				...s,
				traps: [],
				trapMap: s.trapMap.filter((c) => !s.traps.includes(c))
			};
		},
		hiddenMap: (state) => {
			const s = state;
			return s.variant === "modern" ? s.trapMap : [];
		}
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
		options: (c) => ({ pattern: bingoPattern(c.settings?.pattern) }),
		redact: same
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
	return ROUND_OPTIONS$1.includes(n) ? n : 5;
}
/** Riddles in a Riddle Me This game; unknown values become 8. */
function riddleCount(raw) {
	const n = Number(raw);
	return RIDDLE_COUNTS.includes(n) ? n : 8;
}
/** Riddle difficulty; unknown values become The Climb. */
function riddleLevel(raw) {
	return LEVELS.includes(raw) ? raw : "climb";
}
/** Rounds in an Era Feud game; unknown values become 4. */
function feudRounds(raw) {
	const n = Number(raw);
	return ROUND_OPTIONS$3.includes(n) ? n : 4;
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
	return ROUND_OPTIONS$2.includes(n) ? n : 5;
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
var GAMES = [
	{
		id: "spades",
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
		name: "Ultimate Tic Tac Toe",
		tagline: "Nine boards, hidden mines.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-uttt",
		ready: true
	},
	{
		id: "checkers",
		name: "Checkers",
		tagline: "Classic or Modern with traps.",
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
			hint: "Flying kings that slide the whole diagonal, plus four hidden traps, one per quarter of the board."
		}]
	},
	{
		id: "ttt",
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
		name: "Ludi",
		tagline: "Roll a six to come out. Send them home.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-ludi",
		ready: true
	},
	{
		id: "dominoes",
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
		id: "feud",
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
		id: "riddles",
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
			hint: "Cards are daubed for you, so nobody misses a number.",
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
		}]
	},
	{
		id: "war",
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
		name: "Four in a Row",
		tagline: "Drop discs. Line up four.",
		minPlayers: 2,
		maxPlayers: 2,
		theme: "theme-four",
		ready: true
	},
	{
		id: "morris",
		name: "Nine Men's Morris",
		tagline: "Make a mill, take a piece.",
		minPlayers: 2,
		maxPlayers: 2,
		theme: "theme-morris",
		ready: true
	},
	{
		id: "go",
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
		name: "Imposter",
		tagline: "One of you is faking it. Find them.",
		minPlayers: 3,
		maxPlayers: 8,
		theme: "theme-imposter",
		ready: true,
		humansOnly: true,
		turnSeconds: 40,
		timerLabel: "40-second turn timer",
		variants: [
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
		],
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
