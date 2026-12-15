import { createClient } from "@supabase/supabase-js";
import "react";
import "react/jsx-runtime";
// src/engine/types.ts
var AI_LEVELS = [
	"simple",
	"challenging",
	"expert"
];
function isAiLevel(value) {
	return AI_LEVELS.some((level) => level === value);
}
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
	const game = rules.setup(seats.length, options, rng, now);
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
	if (rules.nextDeadline) return {
		...s,
		status,
		timedSeat: seat,
		timer: {
			...s.timer,
			enabled: true,
			deadline: rules.nextDeadline(s.game)
		}
	};
	const key = rules.turnKey?.(s.game);
	if (key !== void 0 && key === s.timedKey && seat === s.timedSeat && s.timer.deadline !== null) return {
		...s,
		status
	};
	const timed = s.seats[seat]?.kind === "human" || rules.computerDelayMs !== void 0;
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
	const t = rules.applyMove(s.game, seat, move, rng, {
		remainingMs,
		now
	});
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
	const t = rules.onTimeout(s.game, seat, now);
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
var PLAYER_ICONS = [
	{
		id: "lion",
		label: "Lion · Silver"
	},
	{
		id: "blow-dryer",
		label: "Blow dryer"
	},
	{
		id: "basketball",
		label: "Basketball"
	},
	{
		id: "graduation-cap",
		label: "Graduation cap"
	},
	{
		id: "crown",
		label: "Crown"
	},
	{
		id: "keyboard",
		label: "Keyboard"
	},
	{
		id: "lightning",
		label: "Lightning bolt"
	},
	{
		id: "moon",
		label: "Crescent moon"
	},
	{
		id: "heart",
		label: "Heart"
	},
	{
		id: "flame",
		label: "Flame"
	},
	{
		id: "diamond",
		label: "Diamond"
	},
	{
		id: "controller",
		label: "Game controller"
	},
	{
		id: "phone",
		label: "Phone"
	},
	{
		id: "lion-pink",
		label: "Lion · Pink"
	},
	{
		id: "lion-yellow",
		label: "Lion · Yellow"
	},
	{
		id: "lion-red",
		label: "Lion · Red"
	}
];
function isToken(id) {
	return PLAYER_ICONS.some((icon) => icon.id === id);
}
function isPlayerIcon(id) {
	return isToken(id) || id === "book" || id === "x" || id === "o";
}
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
	},
	{
		id: "red",
		label: "Red",
		hex: "#d7283d"
	},
	{
		id: "black",
		label: "Black",
		hex: "#161616"
	},
	{
		id: "white",
		label: "White",
		hex: "#f5f3ec"
	},
	{
		id: "lilac",
		label: "Lilac",
		hex: "#c5a1ed"
	},
	{
		id: "navy",
		label: "Navy",
		hex: "#132447"
	},
	{
		id: "sky",
		label: "Sky blue",
		hex: "#81cefa"
	},
	{
		id: "brown",
		label: "Brown",
		hex: "#855334"
	},
	{
		id: "lime",
		label: "Lime",
		hex: "#a6db4e"
	}
];
// src/games/fivedice/rules.ts
var sum = (dice) => dice.reduce((total, value) => total + value, 0);
var tally$1 = (dice) => Array.from({ length: 6 }, (_, i) => dice.filter((value) => value === i + 1).length);
var set = (dice) => new Set(dice);
var SCORE_CARDS = [
	{
		name: "Low numbers",
		detail: "Add dice showing 1, 2 or 3",
		score: (dice) => sum(dice.filter((n) => n <= 3))
	},
	{
		name: "High numbers",
		detail: "Add dice showing 4, 5 or 6",
		score: (dice) => sum(dice.filter((n) => n >= 4))
	},
	{
		name: "Two pairs",
		detail: "Two different pairs score 20",
		score: (dice) => tally$1(dice).filter((n) => n >= 2).length >= 2 ? 20 : 0
	},
	{
		name: "Three plus two",
		detail: "A triple and a pair score 28",
		score: (dice) => tally$1(dice).includes(3) && tally$1(dice).includes(2) ? 28 : 0
	},
	{
		name: "Four in a run",
		detail: "Four consecutive values score 32",
		score: (dice) => [
			1,
			2,
			3
		].some((start) => [
			0,
			1,
			2,
			3
		].every((n) => set(dice).has(start + n))) ? 32 : 0
	},
	{
		name: "Four alike",
		detail: "Four or more alike score 36",
		score: (dice) => tally$1(dice).some((n) => n >= 4) ? 36 : 0
	},
	{
		name: "All alike",
		detail: "Five matching dice score 50",
		score: (dice) => set(dice).size === 1 ? 50 : 0
	},
	{
		name: "Open total",
		detail: "Add all five dice",
		score: sum
	}
];
var total$2 = (scores) => sum(scores.map((value) => value ?? 0));
function status$2(s) {
	if (s.scores.some((row) => row.includes(null))) return { kind: "playing" };
	const totals = s.scores.map(total$2);
	const high = Math.max(...totals);
	return {
		kind: "won",
		winners: totals.flatMap((n, seat) => n === high ? [seat] : [])
	};
}
function record(s, row, score) {
	const scores = s.scores.map((sheet, seat) => seat === s.turn ? sheet.map((v, i) => i === row ? score : v) : sheet);
	return {
		scores,
		dice: [],
		rolls: 0,
		turn: (s.turn + 1) % scores.length
	};
}
function bestRow(s) {
	return SCORE_CARDS.flatMap((card, i) => s.scores[s.turn][i] === null ? [{
		i,
		score: card.score(s.dice)
	}] : []).reduce((best, next) => next.score > best.score ? next : best);
}
var fiveRules = {
	id: "five-dice",
	minPlayers: 1,
	maxPlayers: 4,
	setup: (count) => ({
		scores: Array.from({ length: count }, () => Array(SCORE_CARDS.length).fill(null)),
		turn: 0,
		dice: [],
		rolls: 0
	}),
	currentSeat: (s) => status$2(s).kind === "playing" ? s.turn : null,
	legalMoves(s, seat) {
		if (this.currentSeat(s) !== seat) return [];
		const moves = [];
		if (s.rolls < 3) for (let keep = 0; keep < (s.rolls ? 31 : 1); keep++) moves.push({
			kind: "roll",
			keep
		});
		if (s.rolls) s.scores[seat].forEach((value, row) => {
			if (value === null) moves.push({
				kind: "score",
				row
			});
		});
		return moves;
	},
	applyMove(s, seat, move, rng) {
		if (!move || this.currentSeat(s) !== seat) throw new Error("Play on your turn");
		if (move.kind === "roll" && Number.isInteger(move.keep) && move.keep >= 0 && move.keep < (s.rolls ? 31 : 1) && s.rolls < 3) {
			const dice = Array.from({ length: 5 }, (_, i) => move.keep & 1 << i ? s.dice[i] : randomInt(rng, 6) + 1);
			return {
				state: {
					...s,
					dice,
					rolls: s.rolls + 1
				},
				events: [{
					kind: "roll",
					seat
				}]
			};
		}
		if (move.kind === "score" && s.rolls && s.scores[seat]?.[move.row] === null && SCORE_CARDS[move.row]) {
			const state = record(s, move.row, SCORE_CARDS[move.row].score(s.dice));
			return {
				state,
				events: [{
					kind: status$2(state).kind === "won" ? "win" : "score",
					seat
				}]
			};
		}
		throw new Error("Choose a valid roll or an open score");
	},
	onTimeout(s) {
		const row = s.rolls ? bestRow(s).i : s.scores[s.turn].indexOf(null);
		return {
			state: record(s, row, s.rolls ? SCORE_CARDS[row].score(s.dice) : 0),
			events: []
		};
	},
	status: status$2,
	chooseMove(s, _seat, level) {
		if (!s.rolls) return {
			kind: "roll",
			keep: 0
		};
		const best = bestRow(s);
		if (level === "expert" && (s.rolls === 3 || best.score >= 24)) {
			const reserved = [
				9,
				16,
				8,
				6,
				8,
				5,
				3,
				19
			];
			return {
				kind: "score",
				row: SCORE_CARDS.flatMap((card, i) => s.scores[s.turn][i] === null ? [{
					i,
					value: card.score(s.dice) - reserved[i]
				}] : []).reduce((best, next) => next.value > best.value ? next : best).i
			};
		}
		if (s.rolls === 3 || best.score >= 24) return {
			kind: "score",
			row: best.i
		};
		if (level !== "simple" && s.scores[s.turn][4] === null) {
			const widest = [
				1,
				2,
				3
			].map((start) => new Set([
				start,
				start + 1,
				start + 2,
				start + 3
			].filter((n) => s.dice.includes(n)))).reduce((best, next) => next.size > best.size ? next : best);
			if (widest.size === 3) return {
				kind: "roll",
				keep: s.dice.reduce((mask, n, i) => widest.has(n) && s.dice.indexOf(n) === i ? mask | 1 << i : mask, 0)
			};
		}
		const counts = tally$1(s.dice);
		const largest = Math.max(...counts);
		const value = (level === "expert" ? counts.lastIndexOf(largest) : counts.indexOf(largest)) + 1;
		const keep = s.dice.reduce((mask, n, i) => n === value ? mask | 1 << i : mask, 0);
		return keep === 31 ? {
			kind: "score",
			row: best.i
		} : {
			kind: "roll",
			keep
		};
	}
};
// src/games/stash/rules.ts
var FACES = [
	"L",
	"R",
	"S",
	"•",
	"•",
	"•"
];
function status$1(s) {
	if (s.delivered) return { kind: "playing" };
	const funded = s.cash.flatMap((amount, seat) => amount ? [seat] : []);
	return funded.length === 1 ? {
		kind: "won",
		winners: funded
	} : { kind: "playing" };
}
function neighbor(seat, count, face) {
	return (seat + count + (face === "L" ? -1 : 1)) % count;
}
function startRoll(s, faces) {
	if (s.delivered || status$1(s).kind !== "playing" || faces.length !== Math.min(3, s.cash[s.turn]) || faces.some((face) => !FACES.includes(face))) throw new Error("Invalid Stash roll");
	return {
		...s,
		last: {
			seat: s.turn,
			faces
		},
		delivered: faces.map(() => false),
		round: (s.round ?? 0) + 1
	};
}
function deliver(s, die) {
	const face = s.last?.faces[die];
	if (!Number.isInteger(die) || !face || s.delivered?.[die] !== false) throw new Error("That die has already been handled.");
	const cash = [...s.cash];
	if (face !== "•") cash[s.turn]--;
	if (face === "L" || face === "R") cash[neighbor(s.turn, cash.length, face)]++;
	return {
		...s,
		cash,
		pot: s.pot + (face === "S" ? 1 : 0),
		delivered: s.delivered.map((done, index) => index === die || done)
	};
}
function finishTurn$1(s) {
	if (!s.delivered || s.delivered.includes(false)) throw new Error("Handle each die before ending the turn.");
	let turn = s.turn;
	do
		turn = (turn + 1) % s.cash.length;
	while (turn !== s.turn && !s.cash[turn]);
	return {
		...s,
		delivered: null,
		turn
	};
}
var stashRules = {
	id: "stash",
	minPlayers: 3,
	maxPlayers: 8,
	setup: (count) => ({
		cash: Array(count).fill(20),
		pot: 0,
		turn: 0,
		last: null,
		round: 0
	}),
	currentSeat: (s) => status$1(s).kind === "playing" ? s.turn : null,
	legalMoves(s, seat) {
		if (this.currentSeat(s) !== seat) return [];
		if (!s.delivered) return ["roll"];
		const todo = s.delivered.flatMap((done, die) => done ? [] : [{
			kind: "deliver",
			die
		}]);
		return todo.length ? todo : ["end-turn"];
	},
	applyMove(s, seat, move, rng) {
		if (this.currentSeat(s) !== seat) throw new Error("Wait for your turn.");
		if (move === "roll") {
			if (s.delivered) throw new Error("Finish handing out this roll first.");
			return {
				state: startRoll(s, Array.from({ length: Math.min(3, s.cash[seat]) }, () => FACES[randomInt(rng, FACES.length)])),
				events: [{
					kind: "roll",
					seat
				}]
			};
		}
		if (move === "end-turn") {
			const state = finishTurn$1(s);
			return {
				state,
				events: [{
					kind: status$1(state).kind === "won" ? "win" : "pass",
					seat
				}]
			};
		}
		if (!move || move.kind !== "deliver") throw new Error("Choose a die to hand out.");
		return {
			state: deliver(s, move.die),
			events: [{
				kind: "cash",
				seat,
				die: move.die,
				face: s.last.faces[move.die]
			}]
		};
	},
	onTimeout: (s) => ({
		state: s,
		events: []
	}),
	status: status$1,
	chooseMove(s, seat) {
		const move = this.legalMoves(s, seat)[0];
		if (!move) throw new Error("No Stash move available.");
		return move;
	}
};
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
function createState$22(players, mineMap) {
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
function legalMoves$18(s) {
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
function nextSeat$1(s, from) {
	return (from + 1) % s.players;
}
/** Passes the turn on, consuming any "skip next turn" penalties. */
function advanceTurn(s, events) {
	let seat = nextSeat$1(s, s.turn);
	for (let guard = 0; guard < s.players && s.skipNext[seat]; guard++) {
		s.skipNext[seat] = false;
		events.push({
			kind: "skipped",
			seat
		});
		seat = nextSeat$1(s, seat);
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
function applyMove$24(state, seat, cell, rng) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("not your turn");
	if (!legalMoves$18(state).includes(cell)) throw new Error(`illegal move ${cell}`);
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
		if (trap === "flip") s.cells[cell] = nextSeat$1(s, seat);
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
		if (legalMoves$18(s).length === 0) {
			s.forced = null;
			if (legalMoves$18(s).length === 0) s.result = { kind: "draw" };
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
function onTimeout$21(state, seat) {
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
	const opp = nextSeat$1(s, seat);
	const after = s.boards.slice();
	if (wouldWinBoard(s, cell, seat)) after[boardOf$1(cell)] = seat;
	if (after[target] !== null) score -= 120;
	else if (canWinBoardNow(s, target, opp)) score -= 250;
	const local = localOf(cell);
	score += local === 4 ? 15 : local % 2 === 0 ? 8 : 0;
	return score;
}
function chooseMove$19(s, seat, level, rng) {
	const moves = legalMoves$18(s);
	if (moves.length === 0) throw new Error("no legal moves");
	if (level === "simple") return moves.find((m) => wouldWinGame(s, m, seat)) ?? moves[randomInt(rng, moves.length)];
	const ranked = moves.map((move) => ({
		move,
		score: scoreMove(s, move, seat)
	})).sort((a, b) => b.score - a.score);
	const top = ranked[0];
	if (level === "challenging" || top.score >= 5e3) {
		const tied = ranked.filter((entry) => entry.score === top.score);
		return tied[randomInt(rng, tied.length)].move;
	}
	return ranked.slice(0, 10).map(({ move, score }) => {
		const after = applyMove$24({
			...s,
			mines: []
		}, seat, move, rng).state;
		const replies = after.result.kind === "playing" ? legalMoves$18(after) : [];
		return {
			move,
			score: score - Math.max(0, ...replies.map((reply) => scoreMove(after, reply, after.turn))) * .55
		};
	}).reduce((best, next) => next.score > best.score ? next : best).move;
}
var utttRules = {
	id: "ultimate-ttt",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, _options, rng) => {
		const mode = players === 2 ? "nine" : "grid";
		return createState$22(players, placeBalancedMines(mineRegions(mode), MINES_PER_REGION[mode], rng).cells);
	},
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => seat === s.turn ? legalMoves$18(s) : [],
	applyMove: applyMove$24,
	onTimeout: onTimeout$21,
	status: (s) => s.result,
	chooseMove: chooseMove$19
};
// src/games/checkers/rules.ts
function checkersVariant(value) {
	return value === "kitchen" || value === "modern" ? value : "classic";
}
var isPlant = (m) => m?.kind === "plant";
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
function createState$21(variant) {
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
function dirs(p, backward = false) {
	const f = forward(p.seat);
	return p.king || backward ? [
		[-1, -1],
		[-1, 1],
		[1, -1],
		[1, 1]
	] : [[f, -1], [f, 1]];
}
/** Squares a piece may occupy mid-move: empty, or the square it started on. */
var open = (board, sq, from, cleared) => sq === from || !board[sq] || cleared.includes(sq);
/** Flying-king jumps from `sq`: [captured square, landing square] pairs. */
function flyingJumps(board, seat, from, sq, captures, guard, cleared, firstForward) {
	const out = [];
	for (const [dr, dc] of dirs({
		seat,
		king: !firstForward
	})) {
		let r = rowOf(sq) + dr;
		let c = colOf(sq) + dc;
		while (at(r, c) >= 0 && open(board, at(r, c), from, cleared)) {
			r += dr;
			c += dc;
		}
		const victim = at(r, c);
		if (victim < 0 || board[victim].seat === seat || captures.includes(victim) || victim === guard) continue;
		r += dr;
		c += dc;
		while (at(r, c) >= 0 && open(board, at(r, c), from, cleared)) {
			out.push([victim, at(r, c)]);
			r += dr;
			c += dc;
		}
	}
	return out;
}
/** All complete capture paths, with one enemy and an empty landing per jump. */
function jumpsFrom(board, from, variant, guard) {
	const kitchen = variant === "kitchen";
	const piece = board[from];
	const out = [];
	const walk = (sq, path, captures, king) => {
		let extended = false;
		const cleared = kitchen ? captures : [];
		if (king && variant !== "classic") {
			for (const [mid, land] of flyingJumps(board, piece.seat, from, sq, captures, guard, cleared, kitchen && path.length === 0)) {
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
		}, kitchen && captures.length > 0)) {
			const mid = at(rowOf(sq) + dr, colOf(sq) + dc);
			const land = at(rowOf(sq) + 2 * dr, colOf(sq) + 2 * dc);
			if (mid < 0 || land < 0) continue;
			const victim = board[mid];
			if (!victim || victim.seat === piece.seat || captures.includes(mid) || mid === guard) continue;
			if (!open(board, land, from, cleared)) continue;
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
function legalMoves$17(s, seat = s.turn) {
	if (s.result.kind !== "playing" || s.phase !== "play" || seat !== s.turn) return [];
	const mine = [];
	for (let sq = 0; sq < 64; sq++) if (s.board[sq]?.seat === seat) mine.push(sq);
	const guard = s.shielded[(seat + 1) % 2] ?? null;
	const jumps = mine.flatMap((sq) => jumpsFrom(s.board, sq, s.variant, guard));
	if (jumps.length && s.variant !== "kitchen") return jumps;
	return [...jumps, ...mine.flatMap((sq) => stepsFrom(s.board, sq, s.variant !== "classic"))];
}
function availableHuffs(s, seat) {
	if (s.variant !== "kitchen" || s.result.kind !== "playing" || s.turn !== seat) return [];
	return (s.huffable ?? []).filter((square) => s.board[square]?.seat === 1 - seat).map((square) => ({
		kind: "huff",
		square
	}));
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
	else if (legalMoves$17(s).length === 0 && availableHuffs(s, next).length === 0) s.result = {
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
	if (state.variant === "kitchen") {
		const guard = state.shielded[1 - seat] ?? null;
		s.huffable = move.captures.length ? [] : state.board.flatMap((candidate, square) => candidate?.seat === seat && jumpsFrom(state.board, square, state.variant, guard).length ? [square === move.from ? to : square] : []);
	}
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
function huff(state, seat, square) {
	if (!availableHuffs(state, seat).some((move) => move.square === square)) throw new Error("That piece cannot be huffed.");
	const s = clone(state);
	s.board[square] = null;
	s.huffable = [];
	s.pliesSinceCapture = 0;
	const events = [{
		kind: "huff",
		seat,
		square
	}];
	if (pieceCount(s.board, 1 - seat) === 0) s.result = {
		kind: "won",
		winners: [seat]
	};
	else if (legalMoves$17(s).length === 0) s.result = {
		kind: "won",
		winners: [1 - seat]
	};
	if (s.result.kind === "won") events.push({
		kind: "win",
		winners: s.result.winners
	});
	return {
		state: s,
		events
	};
}
function applyMove$23(state, seat, move, _rng) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!move || typeof move !== "object") throw new Error("illegal move");
	if (isPlant(move)) return plant(state, seat, move);
	if (state.phase !== "play") throw new Error("Plant your mines first.");
	if (seat !== state.turn) throw new Error("not your turn");
	if ("kind" in move) {
		if (move.kind !== "huff") throw new Error("illegal move");
		return huff(state, seat, move.square);
	}
	const legal = legalMoves$17(state).find((m) => sameMove$1(m, move));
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
function onTimeout$20(state, seat) {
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
	if (s.variant === "kitchen") s.huffable = [];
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
	const penalty = chooseHuff(s, s.turn);
	if (penalty) {
		const after = huff(s, s.turn, penalty.square).state;
		if (after.result.kind === "won") return after.result.winners.includes(me) ? 1e5 + depth : -1e5 - depth;
		return search$2(after, depth, alpha, beta, me);
	}
	const moves = legalMoves$17(s);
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
	return legalMoves$17(next).some((r) => r.captures.includes(to));
}
function chooseHuff(s, seat) {
	const moves = availableHuffs(s, seat);
	return moves.find((move) => s.board[move.square]?.king) ?? moves[0];
}
function chooseMove$18(s, seat, level, rng) {
	if (s.phase === "plant") return randomPlant(seat, rng);
	const penalty = chooseHuff(s, seat);
	if (penalty) return penalty;
	const moves = legalMoves$17(s, seat);
	if (moves.length === 0) throw new Error("no legal moves");
	let pick;
	if (level === "simple") {
		const most = Math.max(...moves.map((m) => m.captures.length));
		const pool = most > 0 ? moves.filter((m) => m.captures.length === most) : moves;
		pick = pool[randomInt(rng, pool.length)];
	} else {
		const depth = s.variant === "kitchen" ? level === "expert" ? 3 : 2 : level === "expert" ? 5 : 4;
		let best = -1e400;
		let picks = [];
		for (const m of moves) {
			const { s: next } = moveCore(s, seat, m);
			next.turn = (seat + 1) % 2;
			next.shielded = [null, null];
			const v = search$2(next, depth, -1e400, 1e400, seat);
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
	setup: (_players, options) => createState$21(options.variant),
	currentSeat: (s) => s.result.kind !== "playing" ? null : s.phase === "plant" ? toPlant(s)[0] ?? null : s.turn,
	canMove: (s, seat) => s.result.kind === "playing" && (s.phase === "plant" ? toPlant(s).includes(seat) : s.turn === seat),
	legalMoves: (s, seat) => s.phase === "plant" ? toPlant(s).includes(seat) ? [{
		kind: "plant",
		squares: plantSquares(seat).slice(0, 2)
	}] : [] : [...availableHuffs(s, seat), ...legalMoves$17(s, seat)],
	turnKey: (s) => s.variant === "kitchen" ? String(s.turn) : void 0,
	applyMove: applyMove$23,
	onTimeout: onTimeout$20,
	status: (s) => s.result,
	chooseMove: chooseMove$18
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
function createState$20() {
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
function legalMoves$16(s, seat = s.turn) {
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
	else if (legalMoves$16(s, opp).length === 0) s.result = {
		kind: "won",
		winners: [mover]
	};
	else if (s.pliesSinceRemoval >= 100) s.result = { kind: "draw" };
}
function applyMove$22(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (seat !== state.turn) throw new Error("not your turn");
	if (!legalMoves$16(state).some((m) => sameMove(m, move))) throw new Error("illegal move");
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
function onTimeout$19(state, seat) {
	if (seat !== state.turn || state.result.kind !== "playing") return {
		state,
		events: []
	};
	const s = {
		...state,
		turn: 1 - seat,
		pliesSinceRemoval: state.pliesSinceRemoval + 1
	};
	if (legalMoves$16(s).length === 0) s.result = {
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
	return legalMoves$16(s, seat).filter((m) => makesMill(s.points, seat, m.from, m.to));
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
	const moves = legalMoves$16(s);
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
function chooseMove$17(s, seat, level, rng) {
	const moves = legalMoves$16(s, seat);
	if (moves.length === 0) throw new Error("no legal moves");
	if (level === "simple") {
		const mills = millMoves(s, seat);
		const pool = mills.length ? mills : moves;
		return pool[randomInt(rng, pool.length)];
	}
	let best = -1e400;
	let picks = [];
	const depth = phaseOf(s, seat) === "flying" || phaseOf(s, 1 - seat) === "flying" ? 2 : level === "expert" ? 4 : 3;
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
	setup: () => createState$20(),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => legalMoves$16(s, seat),
	applyMove: (s, seat, m) => applyMove$22(s, seat, m),
	onTimeout: onTimeout$19,
	status: (s) => s.result,
	chooseMove: chooseMove$17
};
function createState$19() {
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
function legalMoves$15(s, seat = s.turn) {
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
function applyMove$21(state, seat, col) {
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
function onTimeout$18(state, seat) {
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
var ORDER$1 = [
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
	const cols = ORDER$1.filter((c) => cells[c] === null);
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
function chooseMove$16(s, seat, level, rng) {
	const moves = legalMoves$15(s, seat);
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
	for (const col of ORDER$1.filter((c) => moves.includes(c))) {
		const cell = dropCell(cells, col);
		cells[cell] = seat;
		const v = search(cells, (seat + 1) % 2, seat, level === "expert" ? 6 : 5, -1e400, 1e400);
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
	setup: () => createState$19(),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => legalMoves$15(s, seat),
	applyMove: (s, seat, move) => applyMove$21(s, seat, move),
	onTimeout: onTimeout$18,
	status: (s) => s.result,
	chooseMove: chooseMove$16
};
// src/games/ttt/rules.ts
function createState$18(players, variant = "classic") {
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
function legalMoves$14(s, seat = s.turn) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	return s.cells.flatMap((c, i) => c === null ? [i] : []);
}
function applyMove$20(state, seat, cell) {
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
function onTimeout$17(state, seat) {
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
function chooseMove$15(s, seat, level, rng) {
	const moves = legalMoves$14(s, seat);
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
		const safe = [];
		for (const c of moves) {
			cells[c] = seat;
			const v = minimax(s, cells, (seat + 1) % 2, seat, 1);
			cells[c] = null;
			if (v >= 0) safe.push(c);
			if (v > best) [best, top] = [v, [c]];
			else if (v === best) top.push(c);
		}
		return pick(level === "challenging" && best === 0 && safe.length ? safe : top);
	}
	const scored = moves.map((c) => {
		const cells = s.cells.slice();
		cells[c] = seat;
		const threats = moves.filter((next) => next !== c && wins({
			...s,
			cells
		}, next, seat)).length;
		const enemy = (seat + 1) % s.players;
		const forks = s.variant === "classic" ? moves.filter((next) => {
			if (next === c) return false;
			cells[next] = enemy;
			const threats = moves.filter((to) => to !== c && to !== next && wins({
				...s,
				cells
			}, to, enemy)).length;
			cells[next] = null;
			return threats > 1;
		}).length : 0;
		return {
			c,
			v: cellValue(s, c, seat) + threats * (level === "expert" ? 14 : 9) - forks * 18
		};
	});
	const best = Math.max(...scored.map((x) => x.v));
	return pick(scored.filter((x) => x.v >= best - 1e-9).map((x) => x.c));
}
var tttRules = {
	id: "ttt",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, o) => createState$18(players, o?.variant ?? "classic"),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: (s, seat) => legalMoves$14(s, seat),
	applyMove: (s, seat, move) => applyMove$20(s, seat, move),
	onTimeout: onTimeout$17,
	status: (s) => s.result,
	chooseMove: chooseMove$15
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
function createState$17(players) {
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
function legalMoves$13(s, seat) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	if (s.phase === "roll") return [{ kind: "roll" }];
	return movable(s, seat).map((piece) => ({
		kind: "move",
		piece
	}));
}
var next$3 = (s, seat) => (seat + 1) % s.players;
function applyMove$19(state, seat, move, rng) {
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
					turn: next$3(state, seat)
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
					turn: die === 6 ? seat : next$3(state, seat)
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
			turn: again ? seat : next$3(state, seat)
		},
		events
	};
}
/** Time ran out: the player loses the turn. */
function onTimeout$16(state, seat) {
	if (seat !== state.turn || state.result.kind !== "playing") return {
		state,
		events: []
	};
	return {
		state: {
			...state,
			phase: "roll",
			sixes: 0,
			turn: next$3(state, seat)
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
function chooseMove$14(s, seat, level, rng) {
	const moves = legalMoves$13(s, seat);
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
		if (level === "expert") {
			if (to === 56) v += 20;
			if (sq !== null && threatened(s, seat, sq, after)) v -= 20;
			if (to > 50) v += 10;
		}
		if (v > best) [best, picks] = [v, [m]];
		else if (v === best) picks.push(m);
	}
	return picks[randomInt(rng, picks.length)];
}
var ludiRules = {
	id: "ludi",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players) => createState$17(players),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	legalMoves: legalMoves$13,
	applyMove: applyMove$19,
	onTimeout: onTimeout$16,
	status: (s) => s.result,
	chooseMove: chooseMove$14
};
function ludiMovement(events) {
	return events.find((event) => (event.kind === "enter" || event.kind === "move" || event.kind === "home") && typeof event.seat === "number" && typeof event.piece === "number" && typeof event.from === "number" && typeof event.to === "number");
}
function ludiMoveTime(from, to) {
	return from < 0 ? 340 : (to - from) * 180;
}
function ludiPause(events) {
	const move = ludiMovement(events);
	if (!move) return 0;
	const capture = events.some((event) => event.kind === "capture");
	return ludiMoveTime(move.from, move.to) + (capture ? 290 : 0) + 120;
}
// src/engine/computer.ts
/** Baseline accuracy for scripted quiz opponents. It is not a match outcome. */
var ACCURACY = {
	simple: .3,
	challenging: .55,
	expert: .6
};
// src/games/hiddenlink/bank2.ts
var RAW = `
200 ~ Grandparent nicknames: Nana; Granny; Pops ~ Family palindromes: Dad; Mum; Sis ~ Baby-shower gifts: Bib; Bottle; Booties ~ ___ Shower: Bridal; April; Meteor ~ Pops could pass for a dad; Sis reads the same both ways.
200 ~ ___ Chicken: Stew; Curry; Fried ~ ___ Out: Call; Chill; Strike ~ ___ Ring: Engagement; Promise; Mood ~ ___ Day: Labor; Memorial; Wedding ~ Wedding ring works too, but the ring group is already full.
200 ~ Gardening tools: Wheelbarrow; Rake; Hose ~ ___ Bag: Doggy; Shopping; Sand ~ Rodeo words: Cowgirl; Rope; Boots ~ Social media actions: Follows; Likes; Shares ~ Rope could tie up a garden; here it belongs to the rodeo.
200 ~ Pixar films: Toy Story; Finding Nemo; Up ~ Tom Hanks films: Forrest Gump; Cast Away; Big ~ Steven Spielberg films: Jaws; E.T.; Jurassic Park ~ Will Smith films: Hancock; Men in Black; I Am Legend ~ Tom Hanks voices Woody, but Toy Story is Pixar's.
200 ~ Natural hairstyles: Afro; Cornrows; Locs ~ HBCUs: Howard; Spelman; Morehouse ~ Hair-care brands: Cantu; ORS; Blue Magic ~ Hair coverings: Bonnet; Wrap; Cap ~ Cap sounds like graduation day at Howard.
200 ~ Reggae legends: Bob Marley; Peter Tosh; Jimmy Cliff ~ Jamaican plates: Curry Goat; Rice and Peas; Escovitch Fish ~ Wedding planning: Invitations; Seating Chart; Registry ~ Anagrams of LISTEN: Silent; Enlist; Inlets ~ Silent uses the same six letters as Listen.
200 ~ Baseball words: Pitch; Diamond; Plate ~ Music words: Note; Scale; Rest ~ Jewelry words: Band; Clasp; Stud ~ Table settings: Fork; Spoon; Saucer ~ Band could be music and Diamond could be jewelry.
200 ~ Uber rides: UberX; UberXL; Comfort ~ Ways to get a car: Lease; Finance; Auction ~ Agreements: Terms; Vow; Pact ~ Ways to quit: Withdraw; Leave; Forfeit ~ Leave sounds like Lease, one letter off.
200 ~ Superhero gear: Shield; Hammer; Lasso ~ Avengers' last names: Stark; Rogers; Banner ~ DC cities: Gotham; Metropolis; Central City ~ Marvel films: Iron Man; Thor; Black Panther ~ The Hammer is Thor's, but Thor is the film.
400 ~ Palindromes: Race Car; Rotator; Level ~ Hidden RAT: Strategy; Grate; Separation ~ Starts with a pronoun: Iron; Hear; User ~ Hidden EAR: Beard; Gear; Pear ~ Hear hides EAR too, but it starts with HE.
400 ~ Starts with a number: Oneself; Twofold; Fourth ~ Ends with a body part: Earlobe; Backbone; Sweetheart ~ Hidden animals: Foxtrot; Dandelion; Coward ~ Hidden directions: Support; Sundown; Leftover ~ Foxtrot is also a dance.
400 ~ Birds that are verbs: Crane; Duck; Swallow ~ ___ Parent: Co; God; Step ~ Animal minus its last letter: Badge; Came; Rabbi ~ State abbreviations that are words: Me; Ok; Pa ~ Pa is a parent, but here it is Pennsylvania.
400 ~ ___ Moon: Honey; Blue; Harvest ~ ___ Board: Mother; Skate; Chess ~ A new word backwards: Diaper; Drawer; Stressed ~ Hidden number: Stone; Freight; Attend ~ Stressed backwards is desserts.
400 ~ ___ Case: Book; Suit; Lower ~ ___ Work: Frame; Paper; Clock ~ Silent first letter: Knight; Wrist; Gnome ~ Add S to the front: Car; Tar; Pin ~ Paperwork and Bookcase; Scar, Star and Spin.
400 ~ Sound like letters: Are; Why; Tea ~ Anagrams of STONE: Notes; Onset; Tones ~ Palindromes: Deified; Reviver; Repaper ~ Sound like pronouns: Eye; Ewe; Wee ~ Eye sounds like the letter I as well.
400 ~ Ballroom dances: Waltz; Tango; Quickstep ~ Latin dances: Samba; Rumba; Cha-Cha ~ Animal dances: Bunny Hop; Chicken Dance; Turkey Trot ~ ___ Step: Box; Two; Lock ~ Two-step is a dance on its own.
400 ~ Boxing moves: Bob; Weave; Roll ~ Ways to lose your footing: Slip; Trip; Tumble ~ Fasteners: Clip; Snap; Hook ~ Tall tales: Yarn; Tale; Fib ~ A hook is a punch, and a slip is a boxing move.
400 ~ Mariah Carey songs: Honey; Butterfly; Heartbreaker ~ Beyoncé songs: Halo; Formation; Irreplaceable ~ Bad Boy Records acts: Biggie; Mase; 112 ~ JAY-Z album endings: Doubt; Blueprint; Grail ~ Butterfly is also a dance.
400 ~ Ways to follow: Chase; Pursue; Trail ~ Football plays: Spike; Blitz; Screen ~ Stock moves: Sell; Spread; Split ~ ___day: May; Sun; Hump ~ Chase is a bank too.
400 ~ Things with keys: Lock; Keyboard; Piano ~ Things with shells: Turtle; Taco; Egg ~ Things with scales: Fish; Snake; Dragon ~ Things that bark: Tree; Dog; Seal ~ A piano has scales, but it also has keys.
400 ~ Card games: Spades; Hearts; Go Fish ~ Board games: Chess; Checkers; Sorry ~ Dice games: Yahtzee; Farkle; Bunco ~ Kitchen tools: Whisk; Ladle; Spatula ~ Spades is also a garden tool.
400 ~ Breakfast foods: Waffle; Pancake; Grits ~ Ways to cook an egg: Scrambled; Poached; Sunny-Side Up ~ Coffee orders: Latte; Mocha; Cappuccino ~ Pancake toppings: Syrup; Butter; Berries ~ Grits and waffles want butter too.
400 ~ Planets: Venus; Jupiter; Neptune ~ Candy bars: Mars; Snickers; Milky Way ~ Car brands: Saturn; Mercury; Tesla ~ In the night sky: Star; Comet; Moon ~ Mars, Saturn and Mercury are planets too.
400 ~ In a pencil case: Eraser; Ruler; Glue Stick ~ In a first-aid kit: Bandage; Gauze; Tweezers ~ In a toolbox: Wrench; Pliers; Tape Measure ~ In a lunchbox: Sandwich; Juice Box; Apple ~ A ruler and a tape measure both measure; only one fits a pencil case.
600 ~ Equals −4: −2²; 8 − 3 × 4; −12 ÷ 3 ~ Equals 0: 5² − 25; √49 − 7; 3/4 − 6/8 ~ Equals 3: √81 ÷ 3; 2³ − 5; 9 × 1/3 ~ Equals 9: (−3)²; 6 + 12 ÷ 4; √(36 + 45) ~ −2² is −4, not 4: the square comes first.
600 ~ Contronyms: Cleave; Sanction; Dust ~ Silent B: Lamb; Thumb; Debt ~ Silent L: Salmon; Calm; Walk ~ Silent W: Sword; Answer; Wreck ~ A contronym means its own opposite: dust a cake, dust a shelf.
600 ~ Hidden countries: Woman; Perusal; Piranha ~ Hidden colors: Credit; Untangle; Marigold ~ Hidden body parts: Charming; Shipping; Clipper ~ Hidden relatives: Sonnet; Unclear; Bromide ~ Oman, Peru, Iran; red, tan, gold; arm, hip, lip; son, uncle, bro.
600 ~ Before FLY: Butter; Dragon; Fire ~ Before FISH: Gold; Star; Cat ~ Before BIRD: Humming; Blue; Mocking ~ Before BUG: Lady; Bed; Litter ~ Fire could be a bug, and Cat could be a bird.
600 ~ You can break it: Record; News; Ice ~ You can catch it: Cold; Breath; Bus ~ You can throw it: Shade; Party; Fit ~ You can spill it: Beans; Tea; Milk ~ You can catch a break, but Record is broken.
600 ~ ___ Light: Moon; Flash; Spot ~ ___ Ball: Basket; Foot; Snow ~ ___ Man: Post; Mail; Super ~ ___ Cake: Cheese; Carrot; Pan ~ Snowman works, but the man group is already full.
600 ~ Things with tails: Comet; Kite; Tuxedo ~ Things with heads: Lettuce; Hammer; Nail ~ Things with eyes: Needle; Potato; Hurricane ~ Things with teeth: Comb; Saw; Zipper ~ A comet's tail, a hurricane's eye.
600 ~ Animals spelled backward: Tab; Tar; Flow ~ Body part plus a letter: Earn; Shine; Handy ~ Fruit plus a letter: Pearl; Plump; Limey ~ Tool plus a letter: Shoe; Brake; Snail ~ A snail is an animal, but it hides a nail.
200 ~ Cookout sides: Potato Salad; Mac and Cheese; Baked Beans ~ Cookout drinks: Kool-Aid; Sweet Tea; Lemonade ~ At the grill: Tongs; Spatula; Charcoal ~ Cookout card games: Spades; Bid Whist; Tonk ~ Ask who made the potato salad.
400 ~ Line dances: Electric Slide; Wobble; Cupid Shuffle ~ '80s and '90s dances: Running Man; Roger Rabbit; Cabbage Patch ~ 2000s dance crazes: Soulja Boy; Stanky Leg; Dougie ~ Jamaican dances: Willie Bounce; Bogle; Butterfly ~ Cupid Shuffle sounds like the reindeer.
400 ~ Soul food: Collard Greens; Candied Yams; Cornbread ~ Jamaican dishes: Ackee and Saltfish; Jerk Chicken; Festival ~ Hot sauces: Texas Pete; Crystal; Tabasco ~ Seasonings: Lawry's; Old Bay; Adobo ~ Festival is the fried dumpling. Crystal is a hot sauce.
200 ~ Protective styles: Box Braids; Cornrows; Locs ~ Barbershop cuts: Fade; Caesar; Edge Up ~ On the vanity: Hot Comb; Pick; Bonnet ~ Classic hair products: Blue Magic; Pink Lotion; Murray's ~ Pick can be a guitar pick.
400 ~ Black sitcoms: Martin; Moesha; Living Single ~ Sitcom dads: Uncle Phil; Carl Winslow; Cliff Huxtable ~ Sitcom moms: Clair; Aunt Viv; Harriette ~ Sitcom kids: Rudy; Ashley; Eddie ~ Martin is a show here, not a person.
400 ~ HBCUs: Howard; Spelman; Morehouse ~ Ivy League: Harvard; Yale; Princeton ~ Big Ten schools: Michigan; Ohio State; Purdue ~ New Jersey colleges: Rutgers; Seton Hall; Montclair State ~ Howard and Harvard.
200 ~ In Grandma's purse: Peppermints; Tissues; Lotion ~ Junk drawer: Batteries; Rubber Bands; Takeout Menus ~ Sewing kit: Needle; Thimble; Thread ~ Under the sink: Bleach; Sponges; Plunger ~ The cookie tin always holds the sewing kit.
400 ~ Rappers from Queens: Nas; LL Cool J; 50 Cent ~ Rappers from Brooklyn: Jay-Z; Biggie; Lil' Kim ~ Stars from New Jersey: Queen Latifah; Redman; Lauryn Hill ~ Rappers from LA County: Dr. Dre; Kendrick Lamar; Ice Cube ~ Queen Latifah sounds like Queens.
400 ~ Nets greats: Kidd; Vince Carter; Dr. J ~ Knicks greats: Ewing; Frazier; Melo ~ Lakers greats: Kobe; Magic; Kareem ~ Celtics greats: Bird; Russell; Pierce ~ Magic is also Orlando's team.
200 ~ NFL teams: Bears; Eagles; Dolphins ~ MLB teams: Yankees; Mets; Dodgers ~ NBA teams: Heat; Thunder; Bucks ~ NHL teams: Devils; Islanders; Penguins ~ Penguins and Eagles are both birds.
200 ~ Fast food mascots: Ronald; The King; Jack ~ Cereals: Froot Loops; Honey Nut Cheerios; Lucky Charms ~ Pizza chains: Domino's; Papa John's; Little Caesars ~ Chicken spots: Popeyes; Church's; Bojangles ~ Domino's and the game. Jack is Jack in the Box.
400 ~ Penny candy: Now and Later; Laffy Taffy; Jolly Rancher ~ Ice cream truck: Choco Taco; Bomb Pop; Strawberry Shortcake ~ Little Debbie: Oatmeal Creme Pie; Swiss Roll; Honey Bun ~ Corner store drinks: Arizona; Snapple; Quarter Water ~ Strawberry Shortcake is also a cartoon.
400 ~ ___ Pie: Sweet Potato; Pot; Key Lime ~ ___ Cake: Pound; Cup; Pan ~ ___ Bread: Corn; Banana; Ginger ~ ___ Roll: Egg; Cinnamon; Spring ~ Banana cake exists, but bread is the classic.
400 ~ Things with keys: Piano; Keyboard; Map ~ Things with teeth: Comb; Saw; Zipper ~ Things with eyes: Needle; Potato; Hurricane ~ Things with tongues: Shoe; Bell; Wagon ~ A map has a key; a needle has an eye.
200 ~ Shades of red: Crimson; Scarlet; Maroon ~ Shades of blue: Navy; Teal; Cobalt ~ Shades of green: Olive; Jade; Emerald ~ Shades of yellow: Mustard; Gold; Lemon ~ Olive, mustard and lemon are foods too.
200 ~ Baby animals: Kid; Joey; Calf ~ Animal groups: Pride; Herd; Flock ~ Animal homes: Den; Hive; Burrow ~ Male animals: Buck; Rooster; Bull ~ Kid is a goat. Buck is also money.
400 ~ Spades talk: Books; Bags; Nil ~ Dominoes talk: Boneyard; Spinner; Six Love ~ Poker talk: Flush; Bluff; River ~ Bingo talk: Free Space; Dauber; Blackout ~ Books and Bags are Spades.
200 ~ Money slang: Bread; Bands; Paper ~ Coins: Penny; Nickel; Dime ~ Big banks: Chase; Wells Fargo; Citi ~ Credit bureaus: Equifax; Experian; TransUnion ~ Chase is also a verb.
400 ~ New Jersey cities: Hackensack; Paterson; Newark ~ Jersey Shore towns: Asbury Park; Wildwood; Atlantic City ~ New Jersey music legends: Bon Jovi; Whitney Houston; Bruce Springsteen ~ New York boroughs: Queens; Bronx; Brooklyn ~ Whitney is from Newark.
200 ~ School supplies: Protractor; Trapper Keeper; Lunchbox ~ School subjects: Algebra; Chemistry; Gym ~ School staff: Principal; Counselor; Janitor ~ School events: Field Day; Prom; Picture Day ~ Principal and principle.
400 ~ Nurse's gear: Stethoscope; Scrubs; Clipboard ~ Chef's gear: Apron; Whisk; Toque ~ Barber's gear: Clippers; Cape; Razor ~ Mechanic's gear: Wrench; Jack; Dipstick ~ Cape sounds like a superhero.
200 ~ How you like your eggs: Scrambled; Poached; Over Easy ~ Pancake toppings: Syrup; Blueberries; Whipped Cream ~ Grits toppings: Cheese; Shrimp; Sugar ~ Breakfast meats: Bacon; Sausage; Scrapple ~ Salt or sugar on grits.
400 ~ Greek gods: Zeus; Poseidon; Hades ~ NASA programs: Apollo; Gemini; Artemis ~ Planets: Venus; Neptune; Saturn ~ Brands from myth: Nike; Pandora; Trident ~ Apollo and Artemis are gods too.
200 ~ Storms: Hurricane; Tornado; Blizzard ~ Clouds: Cumulus; Cirrus; Stratus ~ Weather tools: Thermometer; Barometer; Rain Gauge ~ Forecast words: Humid; Overcast; Breezy
400 ~ Countertop cookers: Air Fryer; Crock-Pot; Instant Pot ~ Pans: Cast Iron; Wok; Dutch Oven ~ Utensils: Ladle; Spatula; Whisk ~ Leftover containers: Tupperware; Cool Whip Tub; Ziploc ~ The Cool Whip tub never holds Cool Whip.
200 ~ Social apps: Instagram; TikTok; Snapchat ~ Payment apps: Cash App; Venmo; PayPal ~ Ride apps: Uber; Lyft; Via ~ Streaming services: Netflix; Hulu; Peacock ~ Peacock is a bird.
600 ~ Fresh ___: Prince; Start; Air ~ Purple ___: Rain; Heart; Haze ~ Golden ___: Girls; Retriever; Gate ~ Silver ___: Spoon; Lining; Screen ~ Golden Gate and Silver Screen.
200 ~ Motown groups: Temptations; Supremes; Four Tops ~ Soul singers: Aretha; Otis; Marvin ~ Funk bands: Parliament; Earth Wind & Fire; Kool & the Gang ~ Divas: Whitney; Mariah; Celine ~ Marvin Gaye was Motown, but he was not a group.
400 ~ Black movie classics: Friday; Boyz n the Hood; Coming to America ~ Spike Lee films: Do the Right Thing; Malcolm X; She's Gotta Have It ~ Tyler Perry characters: Madea; Mr. Brown; Joe ~ Martin Lawrence movies: Bad Boys; Big Momma's House; Life ~ Malcolm X starred Denzel.
400 ~ The Proud Family: Penny; Suga Mama; Oscar ~ Arthur: Arthur; D.W.; Grandma Thora ~ Bluey: Bluey; Bingo; Bandit ~ The Simpsons kids: Bart; Lisa; Maggie ~ Suga Mama and Grandma Thora are both grandparents.
200 ~ Supermarkets: ShopRite; Stop & Shop; Kroger ~ Big-box stores: Target; Walmart; Costco ~ Drugstores: CVS; Walgreens; Rite Aid ~ Dollar stores: Dollar Tree; Family Dollar; Dollar General
400 ~ ___ Sauce: Hot; Soy; Mumbo ~ ___ Salad: Potato; Fruit; Tuna ~ ___ Wings: Buffalo; Lemon Pepper; Honey Garlic ~ ___ Fries: French; Curly; Waffle ~ Mumbo sauce is a D.C. thing.
200 ~ In a car: Glove Box; Sunroof; Cup Holder ~ Road signs: Yield; Merge; Detour ~ Parts of a tire: Tread; Rim; Valve ~ Car brands: Buick; Lexus; Kia
400 ~ Bones: Femur; Tibia; Rib ~ Organs: Liver; Spleen; Pancreas ~ Muscles: Bicep; Quad; Hamstring ~ Teeth: Molar; Incisor; Canine ~ Canine is also a dog.
200 ~ Tropical fruit: Mango; Papaya; Guava ~ Berries: Raspberry; Blackberry; Cranberry ~ Citrus: Grapefruit; Lime; Tangerine ~ Stone fruit: Peach; Plum; Cherry ~ BlackBerry was a phone.
400 ~ Tech named after fruit: Apple; BlackBerry; Raspberry Pi ~ Nuts: Cashew; Pecan; Almond ~ Hot peppers: Jalapeño; Habanero; Scotch Bonnet ~ Spices: Allspice; Paprika; Turmeric ~ Scotch Bonnet sounds like a hat.
200 ~ Ocean animals: Octopus; Dolphin; Stingray ~ Backyard birds: Robin; Cardinal; Blue Jay ~ Bugs: Ladybug; Firefly; Cricket ~ Reptiles: Iguana; Gecko; Turtle ~ Cricket is a sport. Cardinal is a team.
400 ~ Basketball: Dunk; Rebound; Free Throw ~ Football: Touchdown; Blitz; Punt ~ Baseball: Bunt; Strike; Home Run ~ Boxing: Jab; Uppercut; Knockout ~ Bunt and Punt.
400 ~ Kings of Comedy: Steve Harvey; Cedric; Bernie Mac ~ In Living Color cast: Jamie Foxx; Jim Carrey; Damon Wayans ~ SNL stars: Eddie Murphy; Tracy Morgan; Kenan Thompson ~ Talk show hosts: Arsenio; Oprah; Wendy ~ Steve Harvey hosts talk shows too, but he's a King of Comedy.
200 ~ Board games: Monopoly; Scrabble; Sorry! ~ Card games for kids: Uno; Old Maid; Crazy Eights ~ Yard games: Cornhole; Horseshoes; Ladder Toss ~ Playground games: Red Light Green Light; Freeze Tag; Simon Says ~ Sorry! is a board game.
600 ~ On a Monopoly board: Boardwalk; Park Place; Free Parking ~ In Scrabble: Triple Word; Rack; Blank ~ Chess pieces: Bishop; Rook; Knight ~ Rooms in Clue: Conservatory; Ballroom; Library ~ Free Parking is not Free Space.
400 ~ At a wedding: Bouquet; Garter; Veil ~ At a baby shower: Diaper Cake; Onesie; Rattle ~ At a graduation: Cap; Gown; Tassel ~ At a birthday: Candles; Piñata; Balloons
200 ~ Summer holidays: Memorial Day; Juneteenth; July 4th ~ Fall holidays: Labor Day; Veterans Day; Thanksgiving ~ Winter holidays: New Year's Day; MLK Day; Presidents' Day ~ Not days off: Valentine's Day; Halloween; Mother's Day ~ Labor Day is in September.
400 ~ Press ___: Release; Conference; Box ~ Fire ___: Drill; Truck; Place ~ Back ___: Pack; Bone; Yard ~ Hand ___: Shake; Bag; Writing ~ Backfire and firewall don't count here.
200 ~ Things with a shell: Turtle; Egg; Taco ~ Things with a ring: Phone; Saturn; Boxing ~ Things with a trunk: Elephant; Car; Tree ~ Things with a bill: Duck; Platypus; Restaurant ~ Saturn has rings.
400 ~ Known by one name: Prince; Drake; Cher ~ First Ladies: Michelle; Hillary; Melania ~ Black authors: Morrison; Angelou; Baldwin ~ Olympians: Biles; Bolt; Phelps ~ Prince is also royalty.
200 ~ Ice cream flavors: Butter Pecan; Rocky Road; Cookies and Cream ~ Kool-Aid flavors: Tropical Punch; Grape; Black Cherry ~ Doritos flavors: Cool Ranch; Nacho Cheese; Spicy Sweet Chili ~ Gatorade flavors: Cool Blue; Glacier Freeze; Lemon-Lime ~ Cool Ranch and Cool Blue.
200 ~ At the beach: Sunscreen; Boogie Board; Cooler ~ At the pool: Noodle; Diving Board; Lifeguard ~ Camping: Tent; S'mores; Sleeping Bag ~ At the park: Swings; Slide; Seesaw ~ Boogie Board and Diving Board.
400 ~ Luxury brands: Gucci; Prada; Louis Vuitton ~ Streetwear: Supreme; Off-White; BAPE ~ Sneaker stores: Foot Locker; Champs; Finish Line ~ Jewelers: Kay; Zales; Tiffany ~ Supreme sounds like the Supremes.
200 ~ Cookout desserts: Banana Pudding; Peach Cobbler; Pound Cake ~ Girl Scout cookies: Thin Mints; Samoas; Tagalongs ~ Halloween candy: Tootsie Roll; Smarties; Dum Dums ~ Bakery pastries: Croissant; Danish; Éclair ~ Danish is also a nationality.
200 ~ Caribbean countries: Jamaica; Haiti; Trinidad ~ African countries: Ghana; Nigeria; Kenya ~ South American countries: Brazil; Colombia; Guyana ~ Central American countries: Panama; Belize; Honduras ~ Guyana is in South America, with Caribbean culture.
400 ~ Capital cities: Kingston; Accra; Nairobi ~ Currencies: Peso; Rand; Naira ~ Languages: Patois; Creole; Swahili ~ Dishes: Jollof Rice; Roti; Pupusa ~ Kingston is also in New York.
200 ~ Strings: Violin; Cello; Banjo ~ Brass: Trumpet; Tuba; Trombone ~ Woodwinds: Flute; Clarinet; Saxophone ~ Percussion: Congas; Tambourine; Xylophone
400 ~ Hip-hop styles: Go-Go; Trap; Drill ~ Jamaican music: Reggae; Dancehall; Ska ~ Latin music: Salsa; Bachata; Reggaeton ~ Old-school sounds: Jazz; Blues; Doo-Wop ~ Reggaeton and Reggae. Salsa is a sauce; Drill is a tool.
600 ~ The Smiths: Will; Jada; Jaden ~ The Knowles: Beyoncé; Solange; Tina ~ The Obamas: Barack; Michelle; Sasha ~ The Winans: BeBe; CeCe; Marvin ~ Michelle and Marvin both feel like they belong elsewhere.
400 ~ Things you spill: Tea; Beans; Milk ~ Things you throw: Shade; Fit; Party ~ Things you drop: Mic; Beat; Album ~ Things you pop: Collar; Wheelie; Bottle ~ Spill the tea.
200 ~ Dog breeds: Pit Bull; Chihuahua; Husky ~ Cat breeds: Siamese; Persian; Sphynx ~ Pet fish: Goldfish; Betta; Guppy ~ Small pets: Hamster; Gerbil; Ferret
400 ~ Sweet ___: Tooth; Heart; Pea ~ Sour ___: Cream; Grapes; Dough ~ Hot ___: Dog; Comb; Pocket ~ Bitter ___: Melon; End; Pill ~ Hot Comb.
400 ~ Famous Robinsons: Jackie; Smokey; Sugar Ray ~ Famous Williamses: Serena; Venus; Pharrell ~ Famous Jacksons: Samuel L.; Jesse; Bo ~ Famous Johnsons: Magic; Dwayne; Boris ~ Venus is a planet; Magic is a team.
200 ~ Living room: Couch; Coffee Table; Recliner ~ Bathroom: Shower Curtain; Toilet; Bath Mat ~ Bedroom: Dresser; Nightstand; Headboard ~ Kitchen: Fridge; Stove; Microwave
400 ~ Grandma covered it in plastic: Sofa; Lampshade; Remote Control ~ Grandma's candy dish: Butterscotch; Starlight Mints; Werther's ~ Grandma's kitchen: Cast-Iron Skillet; Grease Can; Cookie Tin ~ Grandma's shows: The Price Is Right; Wheel of Fortune; Jeopardy! ~ The cookie tin holds sewing supplies.
200 ~ Game shows: Family Feud; Deal or No Deal; Press Your Luck ~ Reality shows: Survivor; Big Brother; The Bachelor ~ Talent shows: American Idol; The Voice; Showtime at the Apollo ~ Cooking shows: Chopped; Top Chef; Iron Chef ~ The Apollo is also a NASA program.
400 ~ Monthly bills: Rent; Car Note; Light Bill ~ Credit score factors: Utilization; Payment History; Hard Inquiry ~ Tax forms and terms: W-2; 1099; Refund ~ On a pay stub: Gross; Net; Direct Deposit ~ Net is also for fishing.
600 ~ Add S for an NBA team: Net; Sun; Buck ~ Add S for an NFL team: Jet; Giant; Ram ~ Add S for an MLB team: Met; Brave; Cub ~ Add S for an NHL team: Islander; Penguin; Flyer ~ Jets, Giants, Rams.
400 ~ Piece of ___: Cake; Advice; Jewelry ~ Out of ___: Pocket; Order; Line ~ Under the ___: Weather; Table; Radar ~ On the ___: House; Fence; Clock ~ On the house means free.
200 ~ Yellow things: Banana; School Bus; Taxi ~ Red things: Fire Truck; Stop Sign; Tomato ~ Green things: Grass; Shrek; Kermit ~ Blue things: Smurf; Cookie Monster; Sky
400 ~ Black superheroes: Black Panther; Storm; Static ~ Villains: Joker; Thanos; Lex Luthor ~ Sidekicks: Robin; Kid Flash; Bucky ~ Hero teams: Avengers; Justice League; X-Men ~ Storm is on the X-Men, but she's a hero here. Robin is a bird.
400 ~ New York City: Bodega; Stoop; Fire Escape ~ London: Double-Decker; Big Ben; Tube ~ Paris: Eiffel Tower; Louvre; Beret ~ Rome: Colosseum; Pantheon; Trevi Fountain ~ The Tube is London's subway.
200 ~ For the baby: Stroller; Crib; Bottle ~ For the toddler: Sippy Cup; Potty; Pull-Ups ~ For the teen: Curfew; Learner's Permit; Prom ~ For the grandparent: Medicare; Reading Glasses; Early Bird Special
400 ~ Patented by Black inventors: Traffic Signal; Ironing Board; Home Security System ~ Edison patents: Light Bulb; Phonograph; Kinetoscope ~ Invented by accident: Post-it Notes; Microwave Oven; Slinky ~ Invented in Japan: Emoji; Karaoke; Instant Noodles ~ Garrett Morgan, Sarah Boone, Marie Van Brittan Brown.
200 ~ On the dinner table: Placemat; Napkin; Salt Shaker ~ Silverware: Fork; Knife; Spoon ~ Serving dishes: Platter; Gravy Boat; Casserole Dish ~ Things you drink from: Mug; Goblet; Tumbler ~ Set the table!
400 ~ Table ___: Cloth; Spoon; Manners ~ Dinner ___: Party; Roll; Jacket ~ Kitchen ___: Sink; Cabinet; Island ~ Dish ___: Washer; Towel; Network ~ Spoon sits on the table too.
200 ~ Basketball legends: LeBron; Kobe; Shaq ~ Tennis legends: Serena; Coco; Ashe ~ Golf legends: Tiger; Jack; Arnold ~ Track legends: Usain; Flo-Jo; Carl ~ Tiger is an animal.
200 ~ Sneaker brands: Nike; Adidas; Puma ~ Hat styles: Fitted; Snapback; Beanie ~ Jean fits: Skinny; Bootcut; Relaxed ~ Jackets: Bomber; Puffer; Windbreaker ~ Beanie Babies are not here.
400 ~ Things you run: Errand; Tab; Bath ~ Things you catch: Feelings; Flight; Cold ~ Things you break: Ice; Bread; Record ~ Things you pull: Strings; Muscle; All-Nighter ~ Break the ice.
200 ~ Pasta: Penne; Rigatoni; Ziti ~ Rice dishes: Jambalaya; Rice and Peas; Fried Rice ~ Soups and stews: Gumbo; Chicken Noodle; Pepper Pot ~ Sandwiches: Cheesesteak; Po' Boy; Reuben ~ Jambalaya and Gumbo are both Louisiana.
200 ~ In a classroom: Smartboard; Chalk; Globe ~ In an office: Stapler; Cubicle; Water Cooler ~ At the gym: Treadmill; Dumbbell; Locker ~ At the library: Stacks; Card Catalog; Librarian
600 ~ Famous Carters: Jimmy; Vince; Shawn ~ Famous Browns: James; Chris; Jim ~ Famous Washingtons: Denzel; Kerry; George ~ Famous Davises: Viola; Miles; Sammy ~ Shawn Carter is Jay-Z. Jim Brown played for Cleveland.
400 ~ Soul ___: Food; Train; Mate ~ Hip ___: Hop; Flask; Bone ~ Block ___: Party; Buster; Chain ~ House ___: Arrest; Plant; Warming ~ Block Party, not House Party.
200 ~ In a lunchbox: Juice Box; Lunchables; Fruit Cup ~ In a first-aid kit: Band-Aid; Gauze; Peroxide ~ In a toolbox: Hammer; Screwdriver; Tape Measure ~ In a makeup bag: Lip Gloss; Mascara; Eyeliner
`;
function parse(line) {
	const parts = line.split(" ~ ").map((p) => p.trim());
	const v = Number(parts[0]);
	if (v !== 200 && v !== 400 && v !== 600) throw new Error(`Bad value: ${line}`);
	return {
		v,
		groups: parts.slice(1, 5).map((g) => {
			const cut = g.indexOf(": ");
			return {
				link: g.slice(0, cut),
				items: g.slice(cut + 2).split("; ").map((i) => i.trim())
			};
		}),
		herring: parts[5] ?? ""
	};
}
var MORE_PUZZLES = RAW.trim().split("\n").map(parse);
var PUZZLES$2 = [...[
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
			},
			{
				"link": "TLC members",
				"items": [
					"T-Boz",
					"Left Eye",
					"Chilli"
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
			},
			{
				"link": "Portable music players",
				"items": [
					"Walkman",
					"Discman",
					"Zune"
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
			},
			{
				"link": "Sitcom housekeepers",
				"items": [
					"Alice",
					"Florence",
					"Rosario"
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
			},
			{
				"link": "Play ___",
				"items": [
					"Station",
					"Doh",
					"Ground"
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
			},
			{
				"link": "The Beatles",
				"items": [
					"John",
					"Paul",
					"Ringo"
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
			},
			{
				"link": "Famous Kevins",
				"items": [
					"Hart",
					"Bacon",
					"Garnett"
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
			},
			{
				"link": "Candy bars",
				"items": [
					"Snickers",
					"Twix",
					"Milky Way"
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
			},
			{
				"link": "2004 Pistons champions",
				"items": [
					"Billups",
					"Wallace",
					"Hamilton"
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
			},
			{
				"link": "Cartoon ducks",
				"items": [
					"Donald",
					"Daffy",
					"Darkwing"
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
			},
			{
				"link": "Pokémon Gen 3 games",
				"items": [
					"Ruby",
					"Sapphire",
					"Emerald"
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
			},
			{
				"link": "Disney princesses",
				"items": [
					"Ariel",
					"Jasmine",
					"Mulan"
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
			},
			{
				"link": "'90s hip-hop groups",
				"items": [
					"Kris Kross",
					"De La Soul",
					"Arrested Development"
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
			},
			{
				"link": "Converse sneakers",
				"items": [
					"Chuck Taylor",
					"Weapon",
					"One Star"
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
			},
			{
				"link": "Spider-Man characters' last names",
				"items": [
					"Parker",
					"Osborn",
					"Watson"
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
			},
			{
				"link": "Fox Kids shows",
				"items": [
					"Power Rangers",
					"Goosebumps",
					"Batman: The Animated Series"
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
			},
			{
				"link": "Gummy ___",
				"items": [
					"Bears",
					"Worms",
					"Sharks"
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
			},
			{
				"link": "Building toys",
				"items": [
					"LEGO",
					"K'NEX",
					"Lincoln Logs"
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
			},
			{
				"link": "Sportswear brands",
				"items": [
					"Starter",
					"Champion",
					"Fila"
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
			},
			{
				"link": "Movies with number titles",
				"items": [
					"300",
					"2012",
					"21"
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
			},
			{
				"link": "Chevy models",
				"items": [
					"Impala",
					"Malibu",
					"Tahoe"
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
			},
			{
				"link": "Denzel Washington roles",
				"items": [
					"Alonzo Harris",
					"Malcolm X",
					"Coach Boone"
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
			},
			{
				"link": "MC ___ rappers",
				"items": [
					"Hammer",
					"Lyte",
					"Ren"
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
			},
			{
				"link": "Famous Chrises",
				"items": [
					"Rock",
					"Pratt",
					"Hemsworth"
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
			},
			{
				"link": "McDonald's",
				"items": [
					"Big Mac",
					"McRib",
					"Filet-O-Fish"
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
			},
			{
				"link": "Monsters, Inc. characters",
				"items": [
					"Sulley",
					"Mike",
					"Boo"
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
			},
			{
				"link": "Wayans siblings",
				"items": [
					"Keenen",
					"Damon",
					"Marlon"
				]
			}
		],
		"herring": "Three famous families. Kim isn't Lil' Kim here."
	},
	{
		"v": 400,
		"groups": [
			{
				"link": "Car makers named after their founders",
				"items": [
					"Ford",
					"Ferrari",
					"Porsche"
				]
			},
			{
				"link": "U.S. presidents",
				"items": [
					"Washington",
					"Kennedy",
					"Obama"
				]
			},
			{
				"link": "Planets",
				"items": [
					"Mars",
					"Jupiter",
					"Saturn"
				]
			},
			{
				"link": "Dog breeds",
				"items": [
					"Beagle",
					"Poodle",
					"Boxer"
				]
			}
		],
		"herring": "Ford was a president too, but the cars need him. Mars is also a candy company."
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
			},
			{
				"link": "Street Fighter characters",
				"items": [
					"Ryu",
					"Ken",
					"Chun-Li"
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
			},
			{
				"link": "'___ Story' movies",
				"items": [
					"Toy",
					"Love",
					"West Side"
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
			},
			{
				"link": "Adobe apps",
				"items": [
					"Photoshop",
					"Acrobat",
					"Illustrator"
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
			},
			{
				"link": "Sarah Michelle Gellar movies",
				"items": [
					"Cruel Intentions",
					"Simply Irresistible",
					"The Grudge"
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
			},
			{
				"link": "Doug characters",
				"items": [
					"Patti",
					"Skeeter",
					"Porkchop"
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
			},
			{
				"link": "Second half of pop and country duos",
				"items": [
					"Oates",
					"Garfunkel",
					"Dunn"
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
			},
			{
				"link": "Boxer nicknames",
				"items": [
					"The Greatest",
					"The Real Deal",
					"The Hitman"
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
			},
			{
				"link": "Snack cakes",
				"items": [
					"Twinkies",
					"Ding Dongs",
					"Zebra Cakes"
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
			},
			{
				"link": "Martin characters",
				"items": [
					"Gina",
					"Pam",
					"Tommy"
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
			},
			{
				"link": "Sony consoles",
				"items": [
					"PlayStation",
					"PSP",
					"PS Vita"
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
			},
			{
				"link": "Morgan Freeman roles",
				"items": [
					"Red",
					"Lucius Fox",
					"Easy Reader"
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
					"312"
				]
			},
			{
				"link": "Famous jersey numbers",
				"items": [
					"23",
					"24",
					"99"
				]
			},
			{
				"link": "Levi's jeans styles",
				"items": [
					"501",
					"505",
					"550"
				]
			}
		],
		"herring": "143 means I love you. 312 is Chicago. 23 Jordan, 24 Kobe, 99 Gretzky."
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
			},
			{
				"link": "Words before 'Pack'",
				"items": [
					"Six",
					"Back",
					"Wolf"
				]
			}
		],
		"herring": "Boom sounds like a ball. Mothball and lily pad."
	}
], ...MORE_PUZZLES];
// src/games/clockclash/packIndex.ts
/**
* Clock Clash pack ids and names without the cards, so the lobby and setup
* can list packs without downloading them. tests/options.test.ts keeps this
* in step with packs.ts and picturePacks.ts.
*/
var WORD_IDS = [
	"phrase",
	"acronyms",
	"symbols",
	"times",
	"roman",
	"games",
	"names"
];
var PICTURE_IDS = [
	"p-animals",
	"p-flags",
	"p-landmarks",
	"p-food",
	"p-style",
	"p-stuff",
	"p-puzzles"
];
var PACK_IDS = [...WORD_IDS, ...PICTURE_IDS];
var PACK_LABELS = {
	phrase: "Finish the Phrase",
	acronyms: "Acronyms",
	symbols: "Symbols & Units",
	times: "Times Tables",
	roman: "Roman Numerals",
	games: "Playground & Board Games",
	names: "Famous Names",
	"p-animals": "Animals",
	"p-flags": "Flags & Symbols",
	"p-landmarks": "American Landmarks",
	"p-food": "Food & Sweets",
	"p-style": "Hair & Style",
	"p-stuff": "Everyday Things",
	"p-puzzles": "Picture Puzzles"
};
// src/games/mystery/cases.ts
/** The family, who appear as suspects in every family case. A player with one of these names plays themselves. */
var FAMILY = [
	"Rowan",
	"Imani",
	"Amara",
	"Riley",
	"Malik",
	"Jules",
	"Grandma Hazel",
	"Avery",
	"Ellis",
	"Zora",
	"Miles",
	"Nico",
	"Theo"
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
			Rowan: "Ran the music all day. Owes Reggie for the new speakers.",
			Imani: "Brought the potato salad. Has wanted the sauce recipe for years.",
			Amara: "Asked Reggie for a loan last week. Got told no in front of everybody.",
			Riley: "Lost the grill job to Reggie years ago. Still brings his own tongs.",
			Malik: "Kept score at the spades table. Swears the scorecard was right.",
			Jules: "Was in charge of the fireworks. Had a perfect view of the yard.",
			"Grandma Hazel": "Sees all. Says nothing. Until now.",
			Avery: "Said grace before the meal. Knows everybody’s business.",
			Ellis: "Showed up late with a mystery dish nobody asked for.",
			Zora: "Watched the kids by the pool. Says nobody went near the garage.",
			Miles: "Reggie caught them sneaking ribs off the grill. Twice.",
			Nico: "Made the mac and cheese. Somebody dug a crater in it, and Nico wants answers.",
			Theo: "Fixed the cooler this morning. Knows exactly what was in it."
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
		intro: "Opening night at the Ashford Gallery: sparkling cider, a string quartet, and a new painting worth more than the building. During the toast the lights flickered. When they came back on, the collector Victor Lane was dead behind the velvet rope — and the painting was still on the wall. So why did he die?",
		victim: "Victor Lane",
		victimNote: "Famous collector. Made artists rich, then ruined them. Carried a ledger of fakes he planned to expose tonight.",
		timeOfDeath: "around 8:15 pm, during the toast",
		found: "Victor Lane lay behind the velvet rope, crystal glass shattered beside him, eyes on the painting.",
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
			Rowan: "Painted the big canvas on the wall. Victor called it “wallpaper” in the paper.",
			Imani: "Runs the gallery. Owes Victor more than the building is worth.",
			Amara: "Art history buff. Has whispered all night that the painting is fake.",
			Riley: "Working security tonight. Was not at the post during the toast.",
			Malik: "Victor’s assistant for one week. Already knows where the secrets are filed.",
			Jules: "Rival collector. Victor outbid them three times this year.",
			"Grandma Hazel": "Bought a painting from Victor in 1975. It turned out to be a fake.",
			Avery: "Writes the reviews that make or break careers. Brought a notebook.",
			Ellis: "Young painter. Victor bought their first piece, then sold it cheap just to embarrass them.",
			Zora: "Ran the gift shop till. It came up short tonight.",
			Miles: "DJ at the rooftop bar. Left the booth right before the toast.",
			Nico: "Catered the opening. Victor sent the crab cakes back.",
			Theo: "Moved crates in the storage vault all afternoon. The camera down there was unplugged."
		}),
		weapons: [
			"marble bust",
			"poisoned punch",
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
		found: "Sugar Banks was slumped at his corner table, a cup of coffee still warm beside him.",
		places: [
			{
				name: "Stage",
				look: "Instruments abandoned mid-song. A spotlight stuck on an empty mic.",
				herrings: ["A set list with one song crossed out three times.", "A trumpet mute with gum stuck inside."]
			},
			{
				name: "Bar",
				look: "Rows of bottles, a register drawer hanging open.",
				herrings: ["A paper napkin with a phone number and a heart.", "A tip jar that is suddenly very full."]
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
				herrings: ["Gum wrappers — dozens, from many nights.", "A cat that refuses to explain itself."]
			}
		],
		personas: fam({
			Rowan: "Trumpet player. Sugar fired them tonight, then hired them back an hour later.",
			Imani: "Headline singer. The contract ends Sunday.",
			Amara: "Works coat check. Hears every whisper in the room.",
			Riley: "Regular at the corner table. Retired cop, still carries a notebook.",
			Malik: "Head waiter. The register is short, and Malik knows it.",
			Jules: "Sound tech. Was standing by the fuse box when the lights died.",
			"Grandma Hazel": "Danced here the night it opened. Says Sugar never deserved the place.",
			Avery: "The quiet buyer who signed the papers last week.",
			Ellis: "Piano player. Swears they never stopped playing in the dark.",
			Zora: "Took photos all night. The camera roll stops right before the blackout.",
			Miles: "Busser. Cleared Sugar’s table five minutes before the blackout.",
			Nico: "Cooks in the back kitchen. Sugar owed three weeks of pay.",
			Theo: "Sugar’s oldest friend. Always thought the club would go to Theo one day."
		}),
		weapons: [
			"candlestick lamp",
			"microphone cord",
			"sparkling cider bottle",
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
			Rowan: "Booked the lodge. Argued with Halvorsen about the deposit.",
			Imani: "Claims she was in the hot tub the whole time. Her hair says otherwise.",
			Amara: "Saw Halvorsen open the lockbox earlier. Hasn’t said a word about it.",
			Riley: "Volunteered to get more firewood — and was gone a long time.",
			Malik: "Found the lodge’s Wi-Fi password taped inside the owner’s office.",
			Jules: "First one awake, last one asleep. Notices everything.",
			"Grandma Hazel": "Knew Halvorsen from back in the day. Won’t say how.",
			Avery: "Planned the trip schedule down to the minute. Midnight wasn’t on it.",
			Ellis: "Fixed the fuse box when the power first went out. Knows where every switch is.",
			Zora: "Was building a snow fort by the deck before the storm got bad.",
			Miles: "Lost a card game to Halvorsen. Paid for it in firewood duty.",
			Nico: "Cooked the chili. Halvorsen said it needed salt. Big mistake.",
			Theo: "Took the last hot shower. Nobody has forgiven him."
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
				look: "Caterers rushing, plates stacked high, a sink full of punch glasses.",
				herrings: ["A tray of shrimp that has definitely been out too long.", "A chef’s hat with a name stitched inside — the chef is on break."]
			}
		],
		personas: fam({
			Rowan: "Best man. Had the rings. Lost the rings. Found the rings.",
			Imani: "Maid of honour. Clarence took her microphone during the toast.",
			Amara: "In charge of the guest book. Says half the names in it are fake.",
			Riley: "Brought his own playlist. Clarence said no. Twice.",
			Malik: "Caught the bouquet. Looked terrified about it.",
			Jules: "Ring bearer energy. Everywhere at once, all night.",
			"Grandma Hazel": "Sat front row. Saw everything. Approved of almost nothing.",
			Avery: "Gave the toast. Clarence cut it off at minute nine.",
			Ellis: "Ushered the guests. Seated Clarence right next to the speakers.",
			Zora: "Flower girl duties. Has petals in places petals shouldn’t be.",
			Miles: "Ran the photos. Has a picture of everyone — except at 9:15.",
			Nico: "Did everyone’s hair. Clarence said the bride’s was “fine”.",
			Theo: "Showed up in a white suit. To a wedding. Clarence had words."
		}),
		weapons: [
			"cake knife",
			"sparkling cider bottle",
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
			Rowan: "Background dancer. Jax cut his best move from the final edit.",
			Imani: "Stylist for the day. Jax called her outfit choices “a crime”.",
			Amara: "Ran the clapboard. Knows exactly who was where on every take.",
			Riley: "Drove the vintage car. Scratched it. Jax noticed.",
			Malik: "Wanted a speaking line. Didn’t get one.",
			Jules: "Kept wandering into the shot. Jax had him banned from set.",
			"Grandma Hazel": "Brought her own folding chair. Sat in Jax’s by “accident”.",
			Avery: "Executive producer, technically. Paid for the shoot and wanted the final cut.",
			Ellis: "Ran the smoke machine. The smoke was thickest right at 3:00.",
			Zora: "Choreographed the dance. Jax changed it twelve times.",
			Miles: "Filmed behind-the-scenes on his phone. The battery died at the worst moment.",
			Nico: "Did makeup. Jax made her redo his eyebrows four times.",
			Theo: "Did the lunch run. Came back with the wrong order and a strange story."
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
				name: "Arcade",
				look: "Arcade machines ringing, a prize counter, and a token on the carpet.",
				herrings: ["A golden arcade token worth more than the whole trip.", "A lucky rabbit’s foot keychain, not so lucky now."]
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
			Rowan: "Won the limbo contest two nights running. Lost tonight. Took it hard.",
			Imani: "Spa day every day. Says she never left the spa. The spa closes at nine.",
			Amara: "Booked the trip for everyone. Found an extra charge on the bill.",
			Riley: "Challenged Captain Fun to trivia. Lost to a question that was wrong.",
			Malik: "Has been to the arcade every night. Top score, he says.",
			Jules: "Made friends with the whole crew in two days. Knows the ship’s secrets.",
			"Grandma Hazel": "Brought her own seasoning to the buffet. The chef took it personally.",
			Avery: "Planned every shore excursion. Captain Fun cancelled his favourite.",
			Ellis: "Signed up for the talent show. Captain Fun gave his slot away.",
			Zora: "Her cabin is right by the lifeboat station. She heard something.",
			Miles: "Won the belly-flop contest. The prize never showed up.",
			Nico: "Captain Fun dragged her into the dance-off without asking.",
			Theo: "Fell asleep by the pool on day one. The sunburn makes him easy to spot."
		}),
		weapons: [
			"limbo pole",
			"life preserver",
			"conga drum",
			"anchor paperweight",
			"frozen lobster",
			"crystal glass"
		],
		motives: [
			"Captain Fun rigged trivia night and cost them the grand prize.",
			"Captain Fun saw them doing something at the arcade they would rather keep quiet.",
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
			Rowan: "Team captain. Chip mocked his answer on live TV.",
			Imani: "Buzzed in early three times. Chip docked the points every time.",
			Amara: "Walked past the answer cards in the green room. Says she didn’t look.",
			Riley: "Spun the prize wheel so hard it came off its hinge.",
			Malik: "Kept the family’s score. Thinks the scoreboard was rigged.",
			Jules: "Took the backstage tour twice. Knows every hallway.",
			"Grandma Hazel": "Shouted every answer before the contestants could. Chip did not like it.",
			Avery: "Read the prize contract. Found a clause that cancels the prize if the host “is unavailable”.",
			Ellis: "Sat in the audience to cheer. Left his seat during the break.",
			Zora: "Was promised a walk-on. Chip forgot her name on air.",
			Miles: "Filmed everything for the family group chat — except the break.",
			Nico: "Designed the team’s matching outfits. Chip called them “loud”.",
			Theo: "Ate all the green room snacks. Chip banned him from the green room."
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
			"Chip owed them money from a loan he swore he never took."
		]
	},
	{
		id: "dits",
		title: "Last Call at Dit’s Restaurant & Grill",
		tagline: "Short ribs on the stove. A body in the walk-in.",
		intro: "Saturday night at Dit’s Restaurant & Grill: a full house, barbecue smoke rolling off the grill, and the family’s long table booked for a birthday dinner. Just before the cake came out, the restaurant’s new investor, Mr. Bartholomew Crane, was found locked in the walk-in freezer. The front door was bolted for the private party. Whoever did it is still sitting at the table.",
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
				look: "Barbecue chicken smoking, flames jumping, a ticket rail full of orders.",
				herrings: ["A burnt corn muffin with one bite out of it.", "A bottle of scotch bonnet sauce with the cap missing."]
			},
			{
				name: "Walk-in Freezer",
				look: "Frosted shelves, boxes of meat, and a latch that sticks if you slam it.",
				herrings: ["A tub of butter pecan ice cream with a spoon still in it.", "A frozen work glove that belongs to the kitchen staff."]
			},
			{
				name: "Bar",
				look: "Sweet tea on tap and a TV replaying the game highlights.",
				herrings: ["A bar tab left open under a fake name.", "A lime wedge squeezed completely dry."]
			},
			{
				name: "Back Office",
				look: "A desk buried in receipts and a photo from the restaurant’s opening day.",
				herrings: ["A letter from the health inspector — the restaurant passed.", "The first dollar the restaurant ever made, framed on the wall."]
			},
			{
				name: "Patio",
				look: "String lights, dominoes slapping the table, and old soul on the speaker.",
				herrings: ["A domino game stopped on a double six.", "Sunglasses left on a chair — at night."]
			}
		],
		personas: fam({
			Rowan: "Booked the private party. Got into it with Crane over the bill.",
			Imani: "Guest of honor. Crane cut the cake order in half.",
			Amara: "Waited tables here for years. Crane wanted to cut the staff.",
			Riley: "Runs the grill. Crane wanted to change the barbecue sauce recipe.",
			Malik: "Keeps the books at Dit’s. Found numbers in Crane’s papers that don’t add up.",
			Jules: "Won every domino game on the patio. Had a clear view of the back door.",
			"Grandma Hazel": "Gave Dit’s the original short rib recipe. Crane wanted it off the menu.",
			Avery: "Gave a toast before dinner. Disappeared right after.",
			Ellis: "Brought a cooler of their own drinks. Crane made them leave it outside.",
			Zora: "Decorated the dining room. Swears someone moved the balloons.",
			Miles: "Was sent to the walk-in for ice. Says the latch was already stuck.",
			Nico: "Baked the birthday cake at home. Crane said it tasted store-bought.",
			Theo: "Fixed the freezer door last week. Knows exactly how the latch sticks."
		}),
		weapons: [
			"cast-iron stockpot",
			"meat cleaver",
			"rolling pin",
			"bottle of syrup",
			"frozen leg of lamb",
			"box of dominoes"
		],
		motives: [
			"Crane was going to fire the whole staff and close Dit’s for a remodel.",
			"Crane found out they had been taking food home without paying.",
			"Crane was going to sell the family short rib recipe to a restaurant chain.",
			"Crane had proof they still owed him money from an old loan."
		]
	},
	{
		id: "bank",
		title: "Heist Night at Island Bank",
		tagline: "The vault was locked. The manager wasn’t so lucky.",
		intro: "The family was invited to an after-hours gala in the grand hall of Island Bank downtown. Halfway through the speeches the alarms blared and the lights went red. When the guards got the doors open again, vault manager Mr. Augustus Pryce was dead beside the vault — and one gold bar was gone. The building went into lockdown. Nobody has left.",
		victim: "Mr. Pryce",
		victimNote: "Ran the vault for twenty years. Knew every combination. Kept a black notebook of everybody’s debts.",
		timeOfDeath: "around 10:00 pm, when the alarms went off",
		found: "Mr. Pryce lay beside the open vault door, one gold coin clutched in his fist.",
		places: [
			{
				name: "Grand Hall",
				look: "Marble floors, a chandelier, and rows of chairs facing an empty podium.",
				herrings: ["A speech with the last page missing.", "A crystal glass with a tiny flag pin dropped inside."]
			},
			{
				name: "Vault",
				look: "A steel door a foot thick and safety deposit boxes floor to ceiling.",
				herrings: ["A deposit box full of old coins from 1969.", "A gold bar wrapper — it’s chocolate."]
			},
			{
				name: "Money Museum",
				look: "Glass cases of old banknotes and coins, and a display about the bank’s first dollar.",
				herrings: ["A fingerprint smudge on a display case — from a school trip this morning.", "A museum brochure folded into a paper airplane."]
			},
			{
				name: "Security Room",
				look: "A wall of screens, half of them showing nothing but static.",
				herrings: ["A guard’s crossword, finished in pen.", "A cold cup of black coffee."]
			},
			{
				name: "Teller Windows",
				look: "A long counter, pens on chains, and a “Next customer, please” sign.",
				herrings: ["A deposit slip with a phone number on the back.", "A pen that isn’t chained to anything."]
			},
			{
				name: "Rooftop Terrace",
				look: "City lights, a cool breeze, and the harbour far below.",
				herrings: ["Sunflower seed shells on the railing, hours old.", "A dropped earring shaped like a hummingbird."]
			}
		],
		personas: fam({
			Rowan: "Got an invitation to the gala. Nobody knows how.",
			Imani: "Opened a safety deposit box this afternoon. Won’t say what’s inside.",
			Amara: "Took the vault tour and asked a lot of questions about the locks.",
			Riley: "Retired bank guard. Still knows the shift change by heart.",
			Malik: "Accountant. Spotted something wrong in Pryce’s ledger last month.",
			Jules: "Was on the rooftop when the alarms went off. Alone.",
			"Grandma Hazel": "Has banked here for fifty years. Pryce once lost her savings book.",
			Avery: "Gave a speech at the gala. Pryce heckled from the front row.",
			Ellis: "Fixed the security cameras last week. Half of them are static tonight.",
			Zora: "Spent the whole night in the money museum. Knows every coin by heart.",
			Miles: "Asked Pryce for a summer job. Got laughed at.",
			Nico: "Catered the gala. Pryce complained about the patties.",
			Theo: "Owes Pryce money. It’s in the black notebook — and the notebook is missing."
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
// src/games/sketch/extraPrompts.ts
/** Additional draw-and-guess prompts by pack. Imposter keeps its own existing word bank. */
var EXTRA_SKETCH_WORDS = {
	everyday: [
		"alligator",
		"alpaca",
		"armadillo",
		"barn",
		"beaver",
		"bluebird",
		"bulldog",
		"camel",
		"capybara",
		"caterpillar",
		"chameleon",
		"cheetah",
		"chicken",
		"chipmunk",
		"clam",
		"cobra",
		"coral reef",
		"dalmatian",
		"deer",
		"dolphin",
		"donkey",
		"dragon",
		"dragonfly",
		"eagle",
		"falcon",
		"flamingo",
		"fox",
		"garden gnome",
		"gecko",
		"goldfish",
		"gorilla",
		"grasshopper",
		"hamster",
		"hedgehog",
		"hermit crab",
		"hippopotamus",
		"hummingbird",
		"igloo",
		"iguana",
		"jaguar",
		"kangaroo",
		"koala",
		"leopard",
		"lion",
		"llama",
		"lobster",
		"meerkat",
		"moose",
		"moth",
		"mountain goat",
		"narwhal",
		"opossum",
		"ostrich",
		"otter",
		"panda",
		"panther",
		"parrot",
		"peacock",
		"pelican",
		"platypus",
		"polar bear",
		"poodle",
		"porcupine",
		"pufferfish",
		"raccoon",
		"reindeer",
		"rhinoceros",
		"rooster",
		"salmon",
		"sand dollar",
		"scorpion",
		"seagull",
		"seahorse",
		"seal",
		"sheep",
		"shrimp",
		"skunk",
		"sloth",
		"sparrow",
		"squid",
		"squirrel",
		"swan",
		"swordfish",
		"tiger",
		"toucan",
		"turkey",
		"vulture",
		"walrus",
		"woodpecker",
		"zebra",
		"accordion",
		"acorn",
		"apron",
		"axe",
		"bandage",
		"barrel",
		"bathrobe",
		"bathtub",
		"blanket",
		"blender",
		"broom",
		"bubble wrap",
		"butterfly net",
		"button",
		"calculator",
		"can opener",
		"carpet",
		"cash register",
		"ceiling fan",
		"chain",
		"chalkboard",
		"chessboard",
		"clothespin",
		"comb",
		"compass",
		"couch",
		"crayon",
		"cutting board",
		"doormat",
		"doorbell",
		"drawer",
		"drill",
		"dustpan",
		"eye patch",
		"earmuffs",
		"eraser",
		"extension cord",
		"feather duster",
		"fire extinguisher",
		"flagpole",
		"funnel",
		"gas pump",
		"garden hose",
		"garbage bag",
		"gate",
		"globe",
		"glue stick",
		"goggles",
		"greenhouse",
		"hairbrush",
		"hammock",
		"hand saw",
		"hanger",
		"harmonica",
		"high chair",
		"ice tray",
		"iron",
		"jackhammer",
		"knitting needles",
		"laundry basket",
		"lawn mower",
		"lint roller",
		"lunchbox",
		"measuring cup",
		"megaphone",
		"microscope",
		"mirror",
		"mixing bowl",
		"mop",
		"mouse trap",
		"nail file",
		"necktie",
		"newspaper",
		"oven mitt",
		"paintbrush",
		"paper clip",
		"paper towel",
		"piano",
		"picture frame",
		"pillow",
		"pizza cutter",
		"pliers",
		"pocket watch",
		"pushpin",
		"quilt",
		"rake",
		"razor",
		"remote control",
		"rolling pin",
		"rubber band",
		"ruler",
		"safety pin",
		"salt shaker",
		"sewing machine",
		"shoe rack",
		"shopping basket",
		"shower curtain",
		"shovel",
		"sink",
		"slipper",
		"smoke detector",
		"soap dish",
		"solar panel",
		"sponge",
		"stapler",
		"stethoscope",
		"suitcase",
		"sunglasses",
		"tablecloth",
		"tape measure",
		"telescope",
		"thermometer",
		"toaster",
		"toilet",
		"toolbox",
		"toothpaste",
		"tongs",
		"towel",
		"traffic cone",
		"trumpet",
		"tuba",
		"typewriter",
		"vacuum cleaner",
		"vending machine",
		"vest",
		"violin",
		"wallet",
		"washing machine",
		"watering can",
		"wheelbarrow",
		"whisk",
		"window blinds",
		"wood stove",
		"workbench",
		"wrench",
		"zipper",
		"archery target",
		"bagpipes",
		"baseball glove",
		"baseball diamond",
		"beach ball",
		"bowling pins",
		"boxing gloves",
		"bumper car",
		"bus stop",
		"cable car",
		"canoe",
		"car tire",
		"car wash",
		"cargo ship",
		"carousel",
		"cheerleader",
		"climbing rope",
		"concert stage",
		"covered wagon",
		"crosswalk",
		"drawbridge",
		"dumpster",
		"ferry",
		"Ferris wheel",
		"fire truck",
		"goalpost",
		"go-kart",
		"gondola",
		"hang glider",
		"hard hat",
		"haunted house",
		"hockey stick",
		"ice rink",
		"jet ski",
		"kayak",
		"kick scooter",
		"lifeboat",
		"lifeguard tower",
		"life jacket",
		"limousine",
		"log cabin",
		"monster truck",
		"motorcycle",
		"obstacle course",
		"parachute",
		"parking meter",
		"pedal boat",
		"playground",
		"pogo stick",
		"police car",
		"pool float",
		"racing flag",
		"roller coaster",
		"rowboat",
		"running track",
		"satellite",
		"scuba fins",
		"seesaw",
		"ski lift",
		"sled",
		"slot machine",
		"snorkel",
		"snow boots",
		"snowflake",
		"snowplow",
		"soccer ball",
		"space helmet",
		"speedboat",
		"stadium",
		"submarine",
		"sunflower",
		"surfboard",
		"swimming pool",
		"swing set",
		"taxi",
		"tennis racket",
		"ticket booth",
		"tow truck",
		"trampoline",
		"unicycle",
		"volleyball net",
		"watchtower",
		"water slide",
		"waterfall",
		"wind turbine",
		"wooden raft",
		"wrecking ball",
		"yacht",
		"yard sale",
		"zip line",
		"avocado",
		"baguette",
		"blueberry",
		"breadstick",
		"broccoli",
		"burrito",
		"candy cane",
		"cherry",
		"cinnamon roll",
		"coconut",
		"cookie jar",
		"croissant",
		"cucumber",
		"cupcake",
		"doughnut",
		"egg carton",
		"eggplant",
		"garlic",
		"grapes",
		"gumball machine",
		"honeycomb",
		"ice cube",
		"jelly bean",
		"lemon",
		"lime",
		"lollipop",
		"milk carton",
		"nachos",
		"olive",
		"onion",
		"pancake",
		"peanut",
		"pear",
		"pickle",
		"pineapple",
		"popcorn",
		"pretzel",
		"pumpkin",
		"rice cooker",
		"sandwich",
		"soda can",
		"spaghetti",
		"strawberry",
		"sushi roll",
		"taco",
		"toast",
		"tomato",
		"waffle",
		"walnut",
		"witch hat",
		"knight helmet",
		"opera mask",
		"animal tracks",
		"clover",
		"comet",
		"cowboy boots",
		"crescent moon",
		"crystal ball",
		"diamond ring",
		"disco ball",
		"feather",
		"friendship bracelet",
		"full moon",
		"genie lamp",
		"giant footprint",
		"horseshoe",
		"jigsaw puzzle",
		"jingle bells",
		"leaf pile",
		"magician",
		"mermaid",
		"meteor",
		"mittens",
		"origami crane",
		"paint palette",
		"peace sign",
		"planet Saturn",
		"popsicle",
		"rain cloud",
		"rose bush",
		"skeleton",
		"sombrero",
		"speech bubble",
		"spiral shell",
		"superhero cape",
		"thunderbolt",
		"tin robot",
		"top hat",
		"wizard staff",
		"wooden sword"
	],
	scenes: [
		"bear roasting marshmallows",
		"octopus playing drums",
		"dog chasing a frisbee",
		"rabbit pulling a wagon",
		"hamster in a wheel",
		"giraffe tying a scarf",
		"penguin ice skating",
		"elephant spraying water",
		"turtle hiding in its shell",
		"squirrel burying an acorn",
		"cat tangled in yarn",
		"frog catching a fly",
		"lobster playing violin",
		"owl reading a book",
		"lion brushing its teeth",
		"dolphin jumping through a hoop",
		"skunk wearing a gas mask",
		"zebra carrying groceries",
		"seal balancing a ball",
		"panda eating bamboo",
		"monkey peeling a banana",
		"cow jumping over the moon",
		"goat climbing a fence",
		"duck crossing the road",
		"fox stealing a sandwich",
		"horse pulling a carriage",
		"kangaroo boxing",
		"shark at the dentist",
		"dog fetching a stick",
		"mouse ringing a doorbell",
		"beaver building a dam",
		"whale blowing a waterspout",
		"gull stealing fries",
		"rabbit in a magician’s hat",
		"cat climbing curtains",
		"snowman melting in the sun",
		"robot doing laundry",
		"astronaut planting a flag",
		"pirate digging for treasure",
		"alien eating popcorn",
		"wizard casting a spell",
		"mermaid combing her hair",
		"knight riding a dragon",
		"ghost washing dishes",
		"vampire putting on sunscreen",
		"dinosaur at a tea party",
		"astronaut walking a dog",
		"umbrella blown inside out",
		"balloons lifting a chair",
		"kite stuck in power lines",
		"popcorn spilling at the movies",
		"ice cream melting off a cone",
		"tower of pancakes falling",
		"cake with one giant candle",
		"tree growing through a roof",
		"car stuck in a snowbank",
		"rocket landing on a pancake",
		"elephant carrying an umbrella",
		"person walking a tightrope",
		"kid building a pillow fort",
		"swimmer dodging a shark fin",
		"cyclist riding through a puddle",
		"bike towing a bathtub",
		"crossed fishing lines",
		"person wrestling a garden hose",
		"cowboy riding a giant snail",
		"gardener chasing a chicken",
		"pirate wearing oven mitts",
		"robot watering a cactus",
		"caterpillar wearing shoes",
		"crab stealing a beach towel",
		"octopus juggling oranges",
		"bear trapped in a hammock",
		"giraffe looking through a skylight",
		"turtle carrying a mailbox",
		"fairy mending an umbrella",
		"snowman in a sauna",
		"cat hiding in a laundry basket",
		"crocodile blowing bubbles",
		"dog carrying too many sticks",
		"owl riding a scooter",
		"chicken hatching a dinosaur egg",
		"duckling following a toy train",
		"goldfish wearing a snorkel",
		"astronaut vacuuming the moon",
		"pirate steering a shopping cart",
		"unicorn stuck in an elevator"
	],
	"90s": [
		"arcade cabinet",
		"paper fortune teller",
		"troll doll",
		"sticker album",
		"inflatable chair",
		"bubble tape",
		"zippered CD case",
		"video rental case",
		"television antenna",
		"neon fanny pack",
		"game cartridge",
		"spiral art toy",
		"comic book rack",
		"overhead projector",
		"analog joystick",
		"novelty pencil topper",
		"disc repair kit"
	],
	cookout: [
		"picnic basket",
		"folding card table",
		"ice bucket",
		"picnic blanket",
		"picnic pavilion",
		"paper lantern",
		"lawn bowling",
		"insulated jug",
		"roasting fork",
		"outdoor movie",
		"picnic ants",
		"corn holders",
		"lemonade stand",
		"charcoal chimney",
		"outdoor string lights"
	],
	modern: [
		"USB stick",
		"fitness ring",
		"robotic lawn mower",
		"motion sensor light",
		"foldable phone",
		"magnetic charger",
		"video game headset",
		"portable battery pack",
		"digital door lock",
		"smart thermostat",
		"grocery delivery tote",
		"coffee pod machine",
		"smart glasses",
		"e-bike charger",
		"touchscreen kiosk",
		"delivery locker",
		"keyboard macro pad"
	]
};
// src/games/sketch/words.ts
var PACKS$1 = [
	{
		id: "90s",
		label: "90s nostalgia",
		words: [
			"Game Boy",
			"Tamagotchi",
			"pager",
			"Walkman",
			"Blockbuster",
			"dial-up modem",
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
			"Tickle Me Elmo",
			"frosted tips"
		]
	},
	{
		id: "cookout",
		label: "Cookout and family",
		words: [
			"grandma",
			"uncle at the grill",
			"potato salad",
			"folding chairs",
			"kids' table",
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
			"DJ",
			"auntie with the camera",
			"foil-wrapped plate",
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
			"latte",
			"avocado toast",
			"fitness tracker",
			"pickleball",
			"dance trend",
			"voice note",
			"screenshot",
			"text message",
			"water bottle",
			"tangled cable",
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
			"bonnet dryer",
			"press-on nails",
			"buzzer beater"
		]
	},
	{
		id: "classics",
		label: "Black American classics",
		words: [
			"Soul Train line",
			"family reunion T-shirts",
			"durag",
			"hot comb",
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
			"spades game",
			"china plates",
			"Sunday suit",
			"big family photo",
			"bowl of grits"
		]
	}
];
/**
* Sketch It's default: familiar objects, animals and simple scenes with a
* shape you can draw in a few lines. One or two words, no qualifiers; the
* drawing and the timer set the difficulty.
*/
var EVERYDAY_ID = "everyday";
var SCENES_ID = "scenes";
var EVERYDAY = {
	id: EVERYDAY_ID,
	label: "Everyday things",
	words: [
		"kite",
		"umbrella",
		"ladder",
		"spider",
		"crown",
		"backpack",
		"jellyfish",
		"lighthouse",
		"roller skates",
		"water bottle",
		"bucket",
		"mailbox",
		"balloon",
		"stop sign",
		"sandcastle",
		"pirate ship",
		"traffic light",
		"snow globe",
		"treasure chest",
		"binoculars",
		"fishing rod",
		"birthday cake",
		"key",
		"light bulb",
		"candle",
		"clock",
		"glasses",
		"hammer",
		"toothbrush",
		"guitar",
		"drum",
		"bicycle",
		"skateboard",
		"rocket",
		"airplane",
		"sailboat",
		"train",
		"car",
		"hot air balloon",
		"anchor",
		"teapot",
		"chair",
		"lamp",
		"camera",
		"envelope",
		"gift",
		"trophy",
		"magnet",
		"bell",
		"flashlight",
		"tent",
		"castle",
		"house",
		"bridge",
		"windmill",
		"tractor",
		"helicopter",
		"snowman",
		"rainbow",
		"tree",
		"flower",
		"cactus",
		"mushroom",
		"volcano",
		"mountain",
		"island",
		"campfire",
		"cat",
		"dog",
		"fish",
		"snake",
		"turtle",
		"rabbit",
		"elephant",
		"giraffe",
		"octopus",
		"snail",
		"butterfly",
		"bee",
		"owl",
		"penguin",
		"frog",
		"crab",
		"shark",
		"whale",
		"duck",
		"pig",
		"starfish",
		"ladybug",
		"dinosaur",
		"pizza",
		"ice cream cone",
		"banana",
		"apple"
	]
};
var SCENES = {
	id: SCENES_ID,
	label: "Silly scenes",
	words: [
		"dog on a skateboard",
		"penguin with a scarf",
		"cat in a box",
		"raccoon in a trash can",
		"fish in a bowl",
		"bird in a nest",
		"spider on a web",
		"frog on a lily pad",
		"mouse with cheese",
		"monkey on a bike",
		"turtle with a crown",
		"bear with a balloon",
		"owl with glasses",
		"duck with an umbrella",
		"pig in the mud",
		"cat with a kite",
		"snail on a skateboard",
		"elephant in a tutu",
		"shark wearing sunglasses",
		"ghost riding a bike",
		"robot with a flower"
	]
};
/**
* Themed-pack prompts Sketch It leaves out because a drawing can't show
* them (plated dishes, ideas, dances). Imposter, where players describe the
* word instead of drawing it, still uses them.
*/
var HARD_TO_DRAW = /* @__PURE__ */ new Set([
	"red velvet cake",
	"Sunday dinner",
	"potluck",
	"sweet potato pie",
	"peach cobbler",
	"collard greens",
	"cornbread",
	"bowl of grits",
	"deviled eggs",
	"mac and cheese",
	"baked beans",
	"potato salad",
	"sweet tea",
	"Juneteenth",
	"Easter speech",
	"Electric Slide",
	"Cupid Shuffle",
	"praise dance",
	"password",
	"group chat",
	"Wi-Fi",
	"influencer",
	"binge-watching",
	"working from home",
	"all-nighter",
	"roommate",
	"spring break",
	"hair appointment",
	"Ozempic",
	"podcast",
	"voice note",
	"food delivery",
	"edge control",
	"crossover",
	"Gak"
]);
var SHARED_MOMENTS_ID = "shared-moments";
var SHARED_MOMENTS_LABEL = "Shared Moments";
/** Resolve saved Sketch It selections from before the two packs merged. */
function sketchPackId(id) {
	return id === "crew" || id === "classics" ? SHARED_MOMENTS_ID : id;
}
var SHARED_MOMENTS = {
	id: SHARED_MOMENTS_ID,
	label: SHARED_MOMENTS_LABEL,
	words: [
		"blow dryer",
		"salon chair",
		"flat iron",
		"hair rollers",
		"box braids",
		"wig stand",
		"nail salon",
		"false eyelashes",
		"lipstick",
		"curling iron",
		"shampoo bowl",
		"scissors",
		"barber clippers",
		"mirror selfie",
		"bonnet dryer",
		"press-on nails",
		"hair salon cape",
		"hair washing station",
		"styling comb",
		"makeup sponge",
		"manicure table",
		"nail polish rack",
		"barber pole",
		"facial roller",
		"hair claw clip",
		"barbershop",
		"afro pick",
		"high-top fade",
		"satin pillowcase",
		"college dorm",
		"graduation cap",
		"diploma",
		"textbook",
		"backpack",
		"dining hall",
		"bunk bed",
		"mini fridge",
		"ramen noodles",
		"library",
		"lecture hall",
		"graduation gown",
		"dorm room key",
		"desk organizer",
		"slam dunk",
		"basketball hoop",
		"jump shot",
		"sneakers",
		"jersey",
		"scoreboard",
		"referee whistle",
		"free throw",
		"buzzer beater",
		"practice jersey",
		"mascot costume",
		"cheer pom-poms",
		"basketball bench",
		"youth league trophy",
		"locker room bench",
		"roller derby helmet",
		"backyard horseshoes",
		"lawn domino table",
		"Double Dutch",
		"family reunion T-shirts",
		"reunion name tag",
		"block party",
		"fire hydrant spray",
		"ice cream truck",
		"record player",
		"vinyl record sleeve",
		"drumline",
		"marching baton",
		"marching drum major",
		"tambourine",
		"graduation party",
		"big family photo",
		"candy dish",
		"candy jar",
		"picket fence",
		"porch swing",
		"bus stop bench",
		"cookout banner",
		"fish fry basket",
		"porch railing",
		"community garden",
		"grandfather clock",
		"front porch rocking chair",
		"quilting frame"
	]
};
/** Around the house: the easiest things to draw, used first in a game. */
var HOME_EASY = [
	"toothbrush",
	"razor",
	"spoon",
	"fork",
	"cup",
	"comb",
	"sock",
	"shoe",
	"hat",
	"bed",
	"door",
	"window",
	"phone",
	"TV",
	"pencil",
	"book",
	"scissors",
	"sun",
	"moon",
	"star",
	"heart",
	"cloud",
	"teddy bear",
	"bear",
	"horse",
	"deer",
	"cow",
	"bird",
	"baby bottle",
	"toilet paper",
	"soap",
	"fridge",
	"microwave",
	"pot",
	"frying pan",
	"bowl",
	"plate",
	"table",
	"couch",
	"pillow",
	"towel",
	"shirt",
	"pants",
	"dress",
	"belt",
	"ring",
	"necklace",
	"watch",
	"egg",
	"cookie",
	"carrot",
	"cheese",
	"bread",
	"donut",
	"hot dog",
	"hamburger",
	"french fries",
	"mug",
	"bottle",
	"jar",
	"box",
	"bag"
];
/** Owner's deck, Dec 2026: Simple words are easy (tier 1), Easy words medium, Medium words hard. */
var DECK_SIMPLE = [
	"apple",
	"banana",
	"pizza",
	"cupcake",
	"taco",
	"pretzel",
	"ice cream",
	"carrot",
	"chair",
	"spoon",
	"key",
	"clock",
	"lamp",
	"scissors",
	"ladder",
	"broom",
	"shoe",
	"hat",
	"glasses",
	"umbrella",
	"backpack",
	"mitten",
	"crown",
	"ring",
	"sun",
	"cloud",
	"rainbow",
	"tree",
	"flower",
	"leaf",
	"star",
	"moon",
	"cat",
	"dog",
	"fish",
	"bird",
	"snake",
	"spider",
	"boat",
	"train"
];
var DECK_EASY = [
	"lighthouse",
	"tornado",
	"cactus",
	"submarine",
	"skateboard",
	"pineapple",
	"volcano",
	"campfire",
	"scarecrow",
	"hammock",
	"flamingo",
	"snowman",
	"hourglass",
	"helicopter",
	"treehouse",
	"anchor",
	"igloo",
	"telescope",
	"giraffe",
	"toaster"
];
var DECK_MEDIUM = [
	"sleepwalking",
	"quicksand",
	"brainstorm",
	"time machine",
	"sunburn",
	"tightrope walker",
	"drive-thru",
	"photobomb",
	"seasick",
	"pickpocket",
	"traffic jam",
	"treasure map",
	"parallel parking",
	"pillow fight",
	"ghostwriter",
	"avalanche",
	"catnap",
	"sword swallower",
	"lawnmower",
	"roller coaster"
];
var GEN_Z = {
	id: "genz",
	label: "Gen Z",
	words: [
		"AirPods",
		"Crocs",
		"boba",
		"TikTok",
		"Labubu",
		"matcha",
		"Roblox",
		"BeReal",
		"doomscrolling",
		"ghosting",
		"rizz",
		"NPC",
		"mewing",
		"Skibidi",
		"selfie",
		"livestream",
		"podcast",
		"influencer",
		"Minecraft",
		"Fortnite",
		"Discord",
		"Spotify",
		"Snapchat"
	]
};
var SKETCH_PACKS = [
	EVERYDAY,
	SCENES,
	{
		id: "holidays",
		label: "Holidays",
		words: [
			"Christmas tree",
			"Santa hat",
			"mistletoe",
			"candy cane",
			"stocking",
			"gift",
			"reindeer",
			"snowman",
			"gingerbread man",
			"ornament",
			"wreath",
			"sleigh",
			"elf hat",
			"jingle bells",
			"fireplace",
			"jack-o’-lantern",
			"ghost",
			"witch hat",
			"bat",
			"candy corn",
			"trick-or-treat bag",
			"Easter egg",
			"Easter bunny",
			"Easter basket",
			"turkey",
			"pumpkin pie",
			"Pilgrim hat",
			"cornucopia",
			"fireworks",
			"American flag",
			"Uncle Sam hat",
			"heart balloon",
			"box of chocolates",
			"Cupid’s arrow",
			"love letter",
			"four-leaf clover",
			"pot of gold",
			"party hat",
			"confetti",
			"New Year’s ball drop",
			"countdown clock",
			"birthday cake",
			"party horn",
			"graduation cap"
		]
	},
	{
		id: "landmarks",
		label: "American landmarks",
		words: [
			"Mount Rushmore",
			"Statue of Liberty",
			"Golden Gate Bridge",
			"White House",
			"Washington Monument",
			"Lincoln Memorial",
			"Liberty Bell",
			"Gateway Arch",
			"Space Needle",
			"Hollywood sign",
			"Empire State Building",
			"Grand Canyon",
			"Hoover Dam",
			"Niagara Falls",
			"Brooklyn Bridge",
			"Las Vegas sign",
			"Capitol building",
			"Alcatraz",
			"Old Faithful",
			"Times Square",
			"Route 66 sign",
			"Wrigley Field",
			"Disney castle",
			"Kennedy Space Center rocket",
			"Pentagon",
			"Alamo",
			"Mount Everest",
			"Eiffel Tower",
			"Pyramids",
			"Big Ben",
			"Leaning Tower of Pisa",
			"Great Wall"
		]
	},
	{
		id: "logos",
		label: "Logos and icons",
		words: [
			"Instagram logo",
			"Twitter bird",
			"Apple logo",
			"Nike swoosh",
			"McDonald’s arches",
			"Target logo",
			"Starbucks cup",
			"YouTube play button",
			"Snapchat ghost",
			"Wi-Fi symbol",
			"Bluetooth symbol",
			"Netflix N",
			"Google G",
			"Olympic rings",
			"peace sign",
			"recycling symbol",
			"battery icon",
			"thumbs up",
			"heart emoji",
			"smiley face",
			"play button",
			"pause button",
			"power button",
			"magnifying glass",
			"shopping cart icon",
			"location pin",
			"gear icon",
			"trash can icon",
			"envelope icon",
			"camera icon",
			"music note",
			"lock icon",
			"Pepsi logo",
			"Mercedes logo",
			"Shell logo",
			"Michelin Man",
			"Pac-Man"
		]
	},
	GEN_Z,
	...PACKS$1.filter((pack) => sketchPackId(pack.id) === pack.id),
	SHARED_MOMENTS
];
var EASY = new Set([
	...EVERYDAY.words,
	...HOME_EASY,
	...DECK_SIMPLE
].map((w) => promptKey(w)));
var HARD = new Set([
	...DECK_MEDIUM,
	"Mount Rushmore",
	"Hoover Dam",
	"Grand Canyon",
	"Pentagon",
	"Alamo",
	"Times Square",
	"Capitol building",
	"Alcatraz",
	"Old Faithful",
	"Great Wall",
	"Kennedy Space Center rocket",
	"cornucopia",
	"New Year’s ball drop",
	"Michelin Man",
	"Mercedes logo",
	"Shell logo",
	"sewing machine",
	"typewriter",
	"vending machine",
	"cash register",
	"roller coaster",
	"Ferris wheel",
	"carousel",
	"stethoscope",
	"microscope",
	"accordion",
	"bagpipes",
	"covered wagon",
	"drawbridge"
].map((w) => promptKey(w)));
function tierOf(word) {
	const key = promptKey(word);
	if (EASY.has(key)) return 1;
	if (HARD.has(key) || word.trim().split(/\s+/).length >= 3) return 3;
	return 2;
}
/**
* Other answers that count, keyed by the prompt as written. Case, spaces,
* articles and simple plurals are already ignored when matching.
*/
var ALIASES = {
	umbrella: ["parasol", "brolly"],
	"roller skates": ["skates", "roller skate"],
	backpack: [
		"bookbag",
		"rucksack",
		"knapsack",
		"school bag"
	],
	"water bottle": ["bottle", "drink bottle"],
	"light bulb": ["bulb", "lightbulb"],
	glasses: ["spectacles", "eyeglasses"],
	bicycle: ["bike"],
	violin: ["fiddle"],
	airplane: [
		"plane",
		"aeroplane",
		"jet"
	],
	sailboat: ["boat", "sailing boat"],
	rocket: ["rocket ship", "spaceship"],
	"hot air balloon": ["air balloon"],
	car: ["automobile"],
	mailbox: [
		"postbox",
		"letterbox",
		"mail box"
	],
	bucket: ["pail"],
	"stop sign": ["stop"],
	sandcastle: ["sand castle"],
	gift: ["present"],
	house: ["home"],
	flashlight: ["torch"],
	teapot: ["kettle"],
	campfire: ["bonfire", "fire"],
	flower: [
		"rose",
		"tulip",
		"daisy"
	],
	rabbit: ["bunny"],
	cat: ["kitty", "kitten"],
	dog: ["puppy"],
	turtle: ["tortoise"],
	frog: ["toad"],
	bee: ["bumblebee"],
	ladybug: ["ladybird"],
	dinosaur: ["dino", "t rex"],
	starfish: ["sea star"],
	"ice cream cone": ["ice cream", "cone"],
	pizza: ["pizza slice", "slice of pizza"],
	"dog on a skateboard": ["skateboarding dog", "dog skateboarding"],
	"penguin with a scarf": ["penguin in a scarf", "penguin wearing a scarf"],
	"raccoon in a trash can": [
		"raccoon in a garbage can",
		"raccoon in a bin",
		"raccoon in the trash"
	],
	"fish in a bowl": ["goldfish bowl", "fishbowl"],
	"spider on a web": ["spider web", "spiderweb"],
	"water balloons": ["water balloon"],
	"uncle at the grill": ["uncle on the grill", "uncle grilling"],
	pager: ["beeper"],
	"pirate ship": ["pirate boat", "ship"],
	"traffic light": ["stoplight", "traffic signal"],
	"snow globe": ["snowglobe"],
	"treasure chest": ["treasure", "chest"],
	binoculars: ["field glasses"],
	"fishing rod": ["fishing pole", "rod"],
	"birthday cake": ["cake"],
	"shark wearing sunglasses": ["shark with sunglasses", "shark in sunglasses"],
	"ghost riding a bike": ["ghost on a bike", "ghost biking"]
};
/** Lower case, letters and digits only, no "a", "an" or "the", so "The Walkman!" matches "walkman" and "cat in box" matches "cat in a box". */
function normalize(text) {
	return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").replace(/\b(the|a|an)\b/g, " ").replace(/\s+/g, "");
}
function promptKey(text) {
	return normalize(text) || text.trim().toLowerCase().replace(/\s+/g, " ");
}
function uniquePrompts(words) {
	const byKey = /* @__PURE__ */ new Map();
	for (const raw of words) {
		const word = raw.trim();
		if (word && !byKey.has(promptKey(word))) byKey.set(promptKey(word), word);
	}
	return [...byKey.values()];
}
function wordsFor(packId, custom = []) {
	if (packId === "custom") return custom;
	if (packId === "everyday") return uniquePrompts([
		...HOME_EASY,
		...DECK_SIMPLE,
		...EVERYDAY.words,
		...DECK_EASY,
		...DECK_MEDIUM,
		...EXTRA_SKETCH_WORDS["everyday"] ?? []
	]);
	const fromPack = (pack) => [...pack.id === GEN_Z.id ? pack.words : pack.words.filter((word) => !HARD_TO_DRAW.has(word)), ...EXTRA_SKETCH_WORDS[pack.id] ?? []];
	if (packId === "mix") return uniquePrompts(SKETCH_PACKS.flatMap(fromPack));
	const pack = SKETCH_PACKS.find((entry) => entry.id === sketchPackId(packId));
	return pack ? fromPack(pack) : [];
}
var PACK_OPTIONS = [
	{
		id: "art",
		label: "Art gallery"
	},
	...PACKS$1.map((p) => ({
		id: p.id,
		label: p.label
	})),
	{
		id: "mix",
		label: "Mix of everything"
	}
];
var LINK_PUZZLE_COUNTS = [4, 6];
var RIDDLE_COUNTS = [8, 12];
var RIDDLE_LEVELS = [
	"climb",
	"200",
	"400",
	"600"
];
var THINK_COUNTS = [8, 12];
var TUG_LIMITS = [15, 25];
var TUG_LEVELS = [
	"mixed",
	"1",
	"2",
	"3"
];
var TUG_KINDS = [
	"all",
	"words",
	"pictures"
];
var CLOCK_ROUNDS = [3, 5];
var CLOCK_OPTIONS = [30, 60];
var PACK_CHOICES = [
	"mixed",
	"mixed-words",
	"mixed-pictures",
	...PACK_IDS
];
var HANGMAN_ROUNDS = [3, 5];
var LB_ROUNDS = [
	8,
	5,
	12
];
var LB_LEVELS = [
	"medium",
	"challenging",
	"hard",
	"adaptive"
];
var GS_CARDS = [
	16,
	10,
	24
];
var GS_MODES = [
	"matched",
	"1",
	"2",
	"3",
	"climb",
	"adaptive"
];
var MV_CARDS_OPT = [
	9,
	6,
	12
];
var MV_STUDY = [
	15,
	10,
	20
];
var PATTERNS = [
	"line",
	"corners",
	"full"
];
var DAUBS = ["auto", "self"];
var DOMINO_TARGETS = [
	1,
	3,
	6
];
var ONLINE_GAME_IDS = [
	"settable",
	"stash",
	"five-dice",
	"spades",
	"ultimate-ttt",
	"checkers",
	"morris",
	"go",
	"cornered",
	"imposter",
	"mystery",
	"sketch",
	"gofish",
	"four",
	"ttt",
	"war",
	"ludi",
	"dominoes",
	"hangman",
	"bingo",
	"riddles",
	"thinktwice",
	"hiddenlink",
	"clockclash",
	"tug",
	"lowbattery",
	"memoryvault",
	"grammar",
	"crosswords"
];
function isOnlineGame(id) {
	return ONLINE_GAME_IDS.includes(id);
}
var pick$2 = (list, raw, fallback) => list.includes(Number(raw)) ? Number(raw) : fallback;
var pickText = (list, raw, fallback) => list.includes(raw) ? raw : fallback;
/** Puzzles in a Hidden Link game; unknown values become 6. */
var linkPuzzles = (raw) => pick$2(LINK_PUZZLE_COUNTS, raw, 6);
/** Crosswise puzzle ids, easiest first (kept here so the lobby never loads the grids). */
var CROSS_PUZZLE_IDS = [
	"animal-kingdom",
	"around-the-house",
	"baby-shower",
	"computer-terms",
	"cookout",
	"holidays",
	"kitchen",
	"old-time-sayings",
	"school-days",
	"jamaican-kitchen",
	"laugh-lines",
	"nappy-roots",
	"new-dad",
	"riddles",
	"sports-talk",
	"hip-hop-rnb"
];
var crossPuzzle = (raw) => pickText(["random", ...CROSS_PUZZLE_IDS], raw, "random");
/** Riddles in a Riddle Me This game; unknown values become 8. */
var riddleCount = (raw) => pick$2(RIDDLE_COUNTS, raw, 8);
/** Riddle difficulty; unknown values become The Climb. */
var riddleLevel = (raw) => pickText(RIDDLE_LEVELS, raw, "climb");
/** Puzzles in a Think Twice game; unknown values become 8. */
var thinkCount = (raw) => pick$2(THINK_COUNTS, raw, 8);
/** Tug of War puzzle limit; unknown values become 15. */
var tugLimit = (raw) => pick$2(TUG_LIMITS, raw, 15);
/** Tug of War level; unknown values become Mixed. */
var tugLevel = (raw) => pickText(TUG_LEVELS, raw, "mixed");
/** Tug of War puzzle kinds; unknown values become All. */
var tugKinds = (raw) => pickText(TUG_KINDS, raw, "all");
/** Clock Clash rounds; unknown values become 3. */
var clockRounds = (raw) => pick$2(CLOCK_ROUNDS, raw, 3);
/** Clock Clash seconds per bank; unknown values become 30. */
var clockBank = (raw) => pick$2(CLOCK_OPTIONS, raw, 30);
/** Clock Clash pack; unknown values become Mixed. */
var clockPack = (raw) => pickText(PACK_CHOICES, raw, "mixed");
/** Words in a Balloon Pop game; unknown values become 3. */
var hangmanRounds = (raw) => pick$2(HANGMAN_ROUNDS, raw, 3);
/** Puzzles in a Low Battery match; unknown values become 8. */
var lbRounds = (raw) => pick$2(LB_ROUNDS, raw, 8);
/** Low Battery difficulty; unknown values become Medium. */
var lbLevel = (raw) => pickText(LB_LEVELS, raw, "medium");
/** Questions in a Grammar & Spelling match; unknown values become 16. */
var gsCards = (raw) => pick$2(GS_CARDS, raw, 16);
/** Grammar & Spelling difficulty; unknown values become matched levels. */
var gsMode = (raw) => pickText(GS_MODES, raw, "matched");
/** Cards in a Memory Vault match; unknown values become 9. */
var mvCards = (raw) => pick$2(MV_CARDS_OPT, raw, 9);
/** Memory Vault study seconds; unknown values become 15. */
var mvStudy = (raw) => pick$2(MV_STUDY, raw, 15);
/** Bingo marking; unknown values become automatic. */
var bingoDaub = (raw) => pickText(DAUBS, raw, "auto");
/** Bingo winning pattern; unknown values become a line. */
var bingoPattern = (raw) => pickText(PATTERNS, raw, "line");
/** Hands to win a Dominoes game; unknown values become 6 (six love). */
var dominoTarget = (raw) => pick$2(DOMINO_TARGETS, raw, 6);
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
var ALL = Array.from({ length: 4 }, (_, g) => g);
var boardOf = (s) => s.boards[s.idx];
var puzzleOf$3 = (s) => PUZZLES$2[boardOf(s).p];
var isSudden$2 = (s) => s.idx >= s.total;
var atOf$4 = (s) => `${s.idx}:${s.phase}:${s.solved.length}`;
/** The group not yet found. */
var lastGroup = (s) => ALL.find((g) => !s.solved.some((f) => f.g === g));
function makeBoard(p, rng) {
	const others = shuffle$2(PUZZLES$2.flatMap((q, i) => i === p ? [] : q.groups.map((g) => g.link)), rng);
	return {
		p,
		order: shuffle$2(Array.from({ length: 12 }, (_, t) => t), rng),
		decoys: others.slice(0, 2)
	};
}
function createState$16(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Hidden Link needs 2–4 players");
	const total = LINK_PUZZLE_COUNTS.includes(options.puzzles) ? options.puzzles : 6;
	const ids = shuffle$2(PUZZLES$2.map((_, i) => i), rng);
	const boards = [...ids.slice(0, total).sort((a, b) => PUZZLES$2[a].v - PUZZLES$2[b].v), ...ids.slice(total)].map((p) => makeBoard(p, rng));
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
var eligible$2 = (s) => s.inPlay.filter((i) => !s.locked.includes(i));
/** The next player after `from` who may still play. */
function nextTurn$1(s, from) {
	const el = eligible$2(s);
	if (!el.length) return s.turn;
	return [...s.inPlay.filter((i) => i > from), ...s.inPlay.filter((i) => i <= from)].find((i) => el.includes(i)) ?? el[0];
}
function leaders$2(scores, among) {
	const best = Math.max(...among.map((i) => scores[i]));
	return among.filter((i) => scores[i] === best);
}
function finish$5(s, linker, events) {
	const last = {
		board: boardOf(s),
		solved: s.solved,
		linker,
		sudden: isSudden$2(s)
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
		passed: [],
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
function canMove$8(s, seat) {
	return s.result.kind === "playing" && eligible$2(s).includes(seat);
}
function legalMoves$12(s, seat) {
	if (!canMove$8(s, seat)) return [];
	const at = atOf$4(s);
	if (s.phase === "link") return s.options.map((pick) => ({
		kind: "link",
		pick,
		at
	}));
	const open = ALL.filter((g) => !s.solved.some((f) => f.g === g));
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
function applyMove$18(state, seat, move, rng) {
	const t = play(state, seat, move, rng);
	return move?.kind === "pass" ? t : {
		...t,
		state: {
			...t.state,
			passed: []
		}
	};
}
function play(state, seat, move, rng) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!canMove$8(state, seat)) throw new Error("You sit this one out.");
	if (move?.at !== void 0 && move.at !== atOf$4(state)) throw new Error("Too late: the board has changed.");
	const events = [];
	const v = puzzleOf$3(state).v;
	const score = (n) => state.scores.map((x, i) => i === seat ? x + n : x);
	if (move?.kind === "pass") {
		events.push({
			kind: "pass",
			seat
		});
		const passed = [.../* @__PURE__ */ new Set([...state.passed ?? [], seat])];
		const s = {
			...state,
			passed
		};
		if (eligible$2(s).every((i) => passed.includes(i))) return {
			state: finish$5(s, null, events),
			events
		};
		return {
			state: {
				...s,
				turn: nextTurn$1(s, seat)
			},
			events
		};
	}
	if (state.phase === "link") {
		if (move?.kind !== "link" || !state.options.includes(move.pick)) throw new Error("Pick a link.");
		if (move.pick === puzzleOf$3(state).groups[lastGroup(state)].link) {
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
				state: finish$5(s, seat, events),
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
			state: eligible$2(s).length ? {
				...s,
				turn: nextTurn$1(s, seat)
			} : finish$5(s, null, events),
			events
		};
	}
	const tiles = move?.kind === "group" ? move.tiles : null;
	if (!Array.isArray(tiles) || tiles.length !== 3 || new Set(tiles).size !== 3 || tiles.some((t) => !Number.isInteger(t) || t < 0 || t >= 12 || state.solved.some((f) => f.g === Math.floor(t / 3)))) throw new Error("Pick three tiles that are still open.");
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
		if (solved.length === 3) {
			const real = puzzleOf$3(s).groups[lastGroup(s)].link;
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
				turn: nextTurn$1(s, seat)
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
	if (!eligible$2(s).length) s = {
		...s,
		locked: []
	};
	return {
		state: {
			...s,
			turn: nextTurn$1(s, seat)
		},
		events
	};
}
/** Time is up: groups still standing score nothing. */
function onTimeout$15(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	return {
		state: finish$5(state, null, events),
		events
	};
}
/** The computer spots a group some of the time. */
function chooseMove$13(s, _seat, level, rng) {
	const sharp = ACCURACY[level];
	const at = atOf$4(s);
	if (s.phase === "link") {
		const real = puzzleOf$3(s).groups[lastGroup(s)].link;
		const wrong = s.options.filter((o) => o !== real);
		return {
			kind: "link",
			pick: rng() < sharp + .2 ? real : wrong[Math.floor(rng() * wrong.length)],
			at
		};
	}
	const open = ALL.filter((g) => !s.solved.some((f) => f.g === g));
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
	setup: (players, options, rng) => createState$16(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind !== "playing" ? null : eligible$2(s).includes(s.turn) ? s.turn : eligible$2(s)[0] ?? null,
	canMove: canMove$8,
	turnKey: (s) => `${s.idx}:${s.phase}`,
	legalMoves: legalMoves$12,
	applyMove: applyMove$18,
	onTimeout: (s) => onTimeout$15(s),
	status: (s) => s.result,
	chooseMove: chooseMove$13
};
// src/games/crosswords/puzzles.ts
var CROSS_PUZZLES = [
	{
		id: "animal-kingdom",
		title: "Animal Kingdom",
		level: 1,
		grid: [
			"##S####C#P#",
			"OWL##BEAVER",
			"##O##U#M#N#",
			"##TURTLE#G#",
			"##H##T#L#U#",
			"#P###E###I#",
			"KANGAROO#N#",
			"#R###F##L##",
			"#R#DOLPHIN#",
			"#O###Y##O##",
			"#T####PANDA"
		],
		entries: [
			[
				"SLOTH",
				"Slowest hanger-on in the rainforest.",
				2,
				0,
				"d"
			],
			[
				"CAMEL",
				"Desert animal with a hump.",
				7,
				0,
				"d"
			],
			[
				"PENGUIN",
				"Bird in a tuxedo that cannot fly.",
				9,
				0,
				"d"
			],
			[
				"OWL",
				"Night bird that hoots.",
				0,
				1,
				"a"
			],
			[
				"BEAVER",
				"Builds dams with its teeth.",
				5,
				1,
				"a"
			],
			[
				"BUTTERFLY",
				"Starts life as a caterpillar.",
				5,
				1,
				"d"
			],
			[
				"TURTLE",
				"Carries its house on its back.",
				2,
				3,
				"a"
			],
			[
				"PARROT",
				"Bird that can copy what you say.",
				1,
				5,
				"d"
			],
			[
				"KANGAROO",
				"Hops around with a pouch.",
				0,
				6,
				"a"
			],
			[
				"LION",
				"King of the jungle.",
				8,
				7,
				"d"
			],
			[
				"DOLPHIN",
				"Clever sea mammal that clicks and whistles.",
				3,
				8,
				"a"
			],
			[
				"PANDA",
				"Black-and-white bear that eats bamboo.",
				6,
				10,
				"a"
			]
		]
	},
	{
		id: "around-the-house",
		title: "Around the House",
		level: 1,
		grid: [
			"#C#D#PILLOW",
			"#O#O###A###",
			"#U#O###U###",
			"#CURTAINS##",
			"#H#B###D###",
			"R##E##BROOM",
			"E##L#P#Y##I",
			"MAILBOX#L#R",
			"O####R##A#R",
			"T##VACUUM#O",
			"E####H##P#R"
		],
		entries: [
			[
				"COUCH",
				"Living-room seat for movie night.",
				1,
				0,
				"d"
			],
			[
				"DOORBELL",
				"Ding-dong at the front door.",
				3,
				0,
				"d"
			],
			[
				"PILLOW",
				"Rest your head on it.",
				5,
				0,
				"a"
			],
			[
				"LAUNDRY",
				"Wash, dry and fold it.",
				7,
				0,
				"d"
			],
			[
				"CURTAINS",
				"Close them to block the sun.",
				1,
				3,
				"a"
			],
			[
				"REMOTE",
				"Who has the TV ___?",
				0,
				5,
				"d"
			],
			[
				"BROOM",
				"Sweep the kitchen floor.",
				6,
				5,
				"a"
			],
			[
				"MIRROR",
				"Shows your reflection.",
				10,
				5,
				"d"
			],
			[
				"PORCH",
				"Covered spot by the front door.",
				5,
				6,
				"d"
			],
			[
				"MAILBOX",
				"Where letters arrive.",
				0,
				7,
				"a"
			],
			[
				"LAMP",
				"Turn it on to read.",
				8,
				7,
				"d"
			],
			[
				"VACUUM",
				"Sucks up the crumbs.",
				3,
				9,
				"a"
			]
		]
	},
	{
		id: "baby-shower",
		title: "Baby Shower",
		level: 1,
		grid: [
			"#REGISTRY##",
			"#####W###W#",
			"CARSEAT#BIB",
			"#####D#P#P#",
			"B#T##DIAPER",
			"O#E##L#C#S#",
			"ONESIE#I###",
			"T#T####F###",
			"I#H##CRIB##",
			"E#E####E###",
			"STROLLER###"
		],
		entries: [
			[
				"REGISTRY",
				"Wish list guests shop from before the party.",
				1,
				0,
				"a"
			],
			[
				"SWADDLE",
				"Wrap baby snugly like a burrito.",
				5,
				0,
				"d"
			],
			[
				"WIPES",
				"Pack of damp cloths for quick cleanups.",
				9,
				1,
				"d"
			],
			[
				"CARSEAT",
				"Needed before the ride home from the hospital (two words).",
				0,
				2,
				"a"
			],
			[
				"BIB",
				"Catches the spills at mealtime.",
				8,
				2,
				"a"
			],
			[
				"PACIFIER",
				"Soother some families call a binky.",
				7,
				3,
				"d"
			],
			[
				"BOOTIES",
				"Tiny knitted socks for tiny feet.",
				0,
				4,
				"d"
			],
			[
				"TEETHER",
				"Something to chew on when gums ache.",
				2,
				4,
				"d"
			],
			[
				"DIAPER",
				"Changed many times a day.",
				5,
				4,
				"a"
			],
			[
				"ONESIE",
				"One-piece outfit that snaps at the bottom.",
				0,
				6,
				"a"
			],
			[
				"CRIB",
				"Bed with slats and a mattress.",
				5,
				8,
				"a"
			],
			[
				"STROLLER",
				"Push it on a walk around the block.",
				0,
				10,
				"a"
			]
		]
	},
	{
		id: "computer-terms",
		title: "Computer Terms",
		level: 1,
		grid: [
			"##V##K####B",
			"PRINTER###R",
			"##R##Y####O",
			"U#U##B####W",
			"PASSWORD##S",
			"D####A####E",
			"A####ROUTER",
			"T##W#D##R##",
			"EMAIL###A##",
			"###F#CURSOR",
			"LOGIN###H##"
		],
		entries: [
			[
				"VIRUS",
				"Harmful program that spreads between computers.",
				2,
				0,
				"d"
			],
			[
				"KEYBOARD",
				"Rows of keys you type on.",
				5,
				0,
				"d"
			],
			[
				"BROWSER",
				"App you use to visit websites.",
				10,
				0,
				"d"
			],
			[
				"PRINTER",
				"Puts the page on paper.",
				0,
				1,
				"a"
			],
			[
				"UPDATE",
				"New version that fixes bugs.",
				0,
				3,
				"d"
			],
			[
				"PASSWORD",
				"Secret word that unlocks an account.",
				0,
				4,
				"a"
			],
			[
				"ROUTER",
				"Box that shares the internet around the house.",
				5,
				6,
				"a"
			],
			[
				"TRASH",
				"Where deleted files go before they’re gone for good.",
				8,
				6,
				"d"
			],
			[
				"WIFI",
				"Wireless internet at home or a café.",
				3,
				7,
				"d"
			],
			[
				"EMAIL",
				"Message with an inbox and a subject line.",
				0,
				8,
				"a"
			],
			[
				"CURSOR",
				"Blinking line that shows where you’re typing.",
				5,
				9,
				"a"
			],
			[
				"LOGIN",
				"Enter your username and password to do this.",
				0,
				10,
				"a"
			]
		]
	},
	{
		id: "cookout",
		title: "Family Cookout",
		level: 1,
		grid: [
			"####MUSIC##",
			"#F######O##",
			"HOTDOG#CORN",
			"#I#O##N#L##",
			"#LEMONADE##",
			"C##I##P#R#S",
			"H##N##K###P",
			"A#COUSINS#A",
			"I##E##N###D",
			"RIBS##SLIDE",
			"S#########S"
		],
		entries: [
			[
				"MUSIC",
				"The DJ keeps it playing.",
				4,
				0,
				"a"
			],
			[
				"COOLER",
				"Ice chest full of drinks.",
				8,
				0,
				"d"
			],
			[
				"FOIL",
				"Wrap the leftovers in aluminum ___.",
				1,
				1,
				"d"
			],
			[
				"HOTDOG",
				"Frank in a bun (two words).",
				0,
				2,
				"a"
			],
			[
				"DOMINOES",
				"Slap the bones down and call your points.",
				3,
				2,
				"d"
			],
			[
				"CORN",
				"Grilled on the cob with butter.",
				7,
				2,
				"a"
			],
			[
				"NAPKINS",
				"Paper ones blow away in the breeze.",
				6,
				3,
				"d"
			],
			[
				"LEMONADE",
				"Sweet-and-sour drink in a big glass jug.",
				1,
				4,
				"a"
			],
			[
				"CHAIRS",
				"Folding seats set out on the lawn.",
				0,
				5,
				"d"
			],
			[
				"SPADES",
				"Card game where the books get counted.",
				10,
				5,
				"d"
			],
			[
				"COUSINS",
				"Family you see every summer at the reunion.",
				2,
				7,
				"a"
			],
			[
				"RIBS",
				"Saucy rack, slow cooked.",
				0,
				9,
				"a"
			],
			[
				"SLIDE",
				"Electric ___: everybody to the dance floor.",
				6,
				9,
				"a"
			]
		]
	},
	{
		id: "holidays",
		title: "Holiday Season",
		level: 1,
		grid: [
			"COCOA##W#G#",
			"##A####R#I#",
			"##R#F##ELF#",
			"##O#I##A#T#",
			"S#L#R##T#S#",
			"N#SLEIGH##P",
			"O###W###T#A",
			"W###O###O#R",
			"MENORAH#A#A",
			"A###K###S#D",
			"N#MISTLETOE"
		],
		entries: [
			[
				"COCOA",
				"Hot drink topped with marshmallows.",
				0,
				0,
				"a"
			],
			[
				"CAROLS",
				"Songs sung door to door.",
				2,
				0,
				"d"
			],
			[
				"WREATH",
				"Ring of evergreen on the door.",
				7,
				0,
				"d"
			],
			[
				"GIFTS",
				"Wrapped and waiting under the tree.",
				9,
				0,
				"d"
			],
			[
				"FIREWORKS",
				"Bursts of color at midnight.",
				4,
				2,
				"d"
			],
			[
				"ELF",
				"Santa’s little helper.",
				7,
				2,
				"a"
			],
			[
				"SNOWMAN",
				"Carrot nose, coal eyes, three big snowballs.",
				0,
				4,
				"d"
			],
			[
				"SLEIGH",
				"Santa’s ride.",
				2,
				5,
				"a"
			],
			[
				"PARADE",
				"Thanksgiving morning floats and balloons.",
				10,
				5,
				"d"
			],
			[
				"TOAST",
				"Raise a glass of cider and make one at midnight.",
				8,
				6,
				"d"
			],
			[
				"MENORAH",
				"Eight-night candle holder.",
				0,
				8,
				"a"
			],
			[
				"MISTLETOE",
				"Hang it up and wait for a kiss on the cheek.",
				2,
				10,
				"a"
			]
		]
	},
	{
		id: "kitchen",
		title: "In the Kitchen",
		level: 1,
		grid: [
			"#TONGS#####",
			"##V########",
			"A#E###RACK#",
			"PANTRY##O#B",
			"R###E#T#L#L",
			"O#MICROWAVE",
			"N#U#I#A#N#N",
			"##G#P#S#D#D",
			"###KETTLE#E",
			"######E#R#R",
			"#PEELER####"
		],
		entries: [
			[
				"TONGS",
				"Grab hot food with these.",
				1,
				0,
				"a"
			],
			[
				"OVEN",
				"Bake the cake in here.",
				2,
				0,
				"d"
			],
			[
				"APRON",
				"Keeps your clothes clean while you cook.",
				0,
				2,
				"d"
			],
			[
				"RACK",
				"Cool the cookies on a wire ___.",
				6,
				2,
				"a"
			],
			[
				"COLANDER",
				"Bowl with holes for draining pasta.",
				8,
				2,
				"d"
			],
			[
				"PANTRY",
				"Cupboard for cans and dry goods.",
				0,
				3,
				"a"
			],
			[
				"RECIPE",
				"Steps and ingredients for a dish.",
				4,
				3,
				"d"
			],
			[
				"BLENDER",
				"Whirls fruit into a smoothie.",
				10,
				3,
				"d"
			],
			[
				"TOASTER",
				"Pops the bread up golden.",
				6,
				4,
				"d"
			],
			[
				"MICROWAVE",
				"Reheats leftovers in a minute.",
				2,
				5,
				"a"
			],
			[
				"MUG",
				"Cup with a handle for cocoa.",
				2,
				5,
				"d"
			],
			[
				"KETTLE",
				"It whistles when the water boils.",
				3,
				8,
				"a"
			],
			[
				"PEELER",
				"Takes the skin off potatoes.",
				1,
				10,
				"a"
			]
		]
	},
	{
		id: "old-time-sayings",
		title: "Old-Time Sayings",
		level: 1,
		grid: [
			"######TEETH",
			"#########A#",
			"B#C##T#RAIN",
			"E#O#COCO#L#",
			"L#R##N#C##B",
			"LINING#K##A",
			"Y####U#S##R",
			"##F#FEATHER",
			"##A####O##E",
			"##COMPANY#L",
			"##E####E###"
		],
		entries: [
			[
				"TEETH",
				"‘No every skin ___ a laugh.’ These white things appear in a grin—even a fake one.",
				6,
				0,
				"a"
			],
			[
				"TAIL",
				"‘Cow neber know di use a him ___ till him lose it.’ What does the cow swish to chase flies?",
				9,
				0,
				"d"
			],
			[
				"BELLY",
				"‘Wah sweet nanny goat a go run him ___.’ A sweet treat now can upset this part of the goat’s body later.",
				0,
				2,
				"d"
			],
			[
				"CORN",
				"‘Yuh cyaan sow ___ an expect fi reap peas.’ Which crop grows yellow kernels on a cob?",
				2,
				2,
				"d"
			],
			[
				"TONGUE",
				"‘Teeth an ___ haffi meet.’ This soft body part shares your mouth with your teeth.",
				5,
				2,
				"d"
			],
			[
				"RAIN",
				"‘Trouble nuh set like ___.’ Clouds can warn that this wet weather is coming; trouble may give no warning.",
				7,
				2,
				"a"
			],
			[
				"ROCKSTONE",
				"‘Hard ears pickney nyam ___.’ What does the stubborn child eat? Join ROCK and STONE into one word.",
				7,
				2,
				"d"
			],
			[
				"COCO",
				"‘One-one ___ full basket.’ Add one root vegetable at a time: small efforts build up. Starts CO; use four letters.",
				4,
				3,
				"a"
			],
			[
				"BARREL",
				"An empty one makes the most noise in the proverb. What large round container can hold water or oil?",
				10,
				4,
				"d"
			],
			[
				"LINING",
				"‘Every cloud has a silver ___.’ Finish the familiar saying about finding good in a bad situation.",
				0,
				5,
				"a"
			],
			[
				"FACE",
				"‘Nuh watch nuh ___.’ Don’t worry about who is judging you. Which body part has your eyes, nose and mouth?",
				2,
				7,
				"d"
			],
			[
				"FEATHER",
				"‘Birds of a ___ flock together.’ What light, soft covering grows on a bird?",
				4,
				7,
				"a"
			],
			[
				"COMPANY",
				"‘Show mi yuh ___ an mi will tell yuh who yuh be.’ The people you spend time with reveal your character.",
				2,
				9,
				"a"
			]
		]
	},
	{
		id: "school-days",
		title: "School Days",
		level: 1,
		grid: [
			"##RULER####",
			"##E#####E##",
			"##C##P##R##",
			"#REPORTCARD",
			"##S##I##S#E",
			"BUS##N##E#S",
			"E##LOCKER#K",
			"L#Q##I#####",
			"L#U##P#G###",
			"#LIBRARY###",
			"##Z##L#M###"
		],
		entries: [
			[
				"RULER",
				"Measures in inches.",
				2,
				0,
				"a"
			],
			[
				"RECESS",
				"Outdoor break between classes.",
				2,
				0,
				"d"
			],
			[
				"ERASER",
				"Fixes a pencil mistake.",
				8,
				1,
				"d"
			],
			[
				"PRINCIPAL",
				"In charge of the whole school.",
				5,
				2,
				"d"
			],
			[
				"REPORTCARD",
				"Shows your grades (two words).",
				1,
				3,
				"a"
			],
			[
				"DESK",
				"Your seat and tabletop in class.",
				10,
				3,
				"d"
			],
			[
				"BUS",
				"Big yellow ride to school.",
				0,
				5,
				"a"
			],
			[
				"BELL",
				"It rings to end the period.",
				0,
				5,
				"d"
			],
			[
				"LOCKER",
				"Metal cabinet in the hallway.",
				3,
				6,
				"a"
			],
			[
				"QUIZ",
				"Short test.",
				2,
				7,
				"d"
			],
			[
				"GYM",
				"Where you play dodgeball.",
				7,
				8,
				"d"
			],
			[
				"LIBRARY",
				"Room full of books to borrow.",
				1,
				9,
				"a"
			]
		]
	},
	{
		id: "jamaican-kitchen",
		title: "Jamaican Kitchen",
		level: 2,
		grid: [
			"###DUMPLING",
			"P#####A###I",
			"ESCOVITCH#N",
			"P#U###T###G",
			"P#R#THYME#E",
			"E#R#######R",
			"R#Y##P#B###",
			"P#G##E#U###",
			"O#OXTAIL#Y#",
			"T#A##S#L#A#",
			"##T###BAMMY"
		],
		entries: [
			[
				"DUMPLING",
				"Boiled or fried flour ball, a breakfast favorite.",
				3,
				0,
				"a"
			],
			[
				"PATTY",
				"Flaky pastry filled with spiced beef.",
				6,
				0,
				"d"
			],
			[
				"GINGER",
				"Spicy root in the beer and the tea.",
				10,
				0,
				"d"
			],
			[
				"PEPPERPOT",
				"Hearty soup of greens and meat (two words).",
				0,
				1,
				"d"
			],
			[
				"ESCOVITCH",
				"Fried fish topped with pickled peppers and onions.",
				0,
				2,
				"a"
			],
			[
				"CURRYGOAT",
				"Party favorite cooked slow with spices (two words).",
				2,
				2,
				"d"
			],
			[
				"THYME",
				"Herb tied in a bundle for the pot.",
				4,
				4,
				"a"
			],
			[
				"PEAS",
				"Rice and ___: Sunday dinner staple, made with kidney beans.",
				5,
				6,
				"d"
			],
			[
				"BULLA",
				"Dark, sweet spice cake, eaten with cheese or butter.",
				7,
				6,
				"d"
			],
			[
				"OXTAIL",
				"Stewed with butter beans.",
				2,
				8,
				"a"
			],
			[
				"YAM",
				"Boiled yellow ___, served at breakfast with ackee.",
				9,
				8,
				"d"
			],
			[
				"BAMMY",
				"Flatbread made from cassava.",
				6,
				10,
				"a"
			]
		]
	},
	{
		id: "laugh-lines",
		title: "Laugh Lines & Leading Men",
		level: 2,
		grid: [
			"A###H###S#M",
			"LUTHER##H#A",
			"R###I#CREED",
			"I###M#H###E",
			"GOODDEEDS#A",
			"H#S#A#C##W#",
			"T#T#L#K##A#",
			"##R#L#I##D#",
			"##I##UNCLE#",
			"RICKY#G####",
			"##H########"
		],
		entries: [
			[
				"ALRIGHT",
				"Reassuring word repeated three times in Hart’s impression of his father.",
				0,
				0,
				"d"
			],
			[
				"HEIMDALL",
				"Idris Elba’s all-seeing guardian of the Bifrost in the Thor films.",
				4,
				0,
				"d"
			],
			[
				"SHE",
				"Pronoun that starts Hart’s much-memed complaint ending in wasn’t ready.",
				8,
				0,
				"d"
			],
			[
				"MADEA",
				"___’s Family Reunion: finish the title of Tyler Perry’s 2006 film.",
				10,
				0,
				"d"
			],
			[
				"LUTHER",
				"Surname of Idris Elba’s intense London detective, John.",
				0,
				1,
				"a"
			],
			[
				"CREED",
				"Adonis’s boxing-family surname, played by Michael B. Jordan.",
				6,
				2,
				"a"
			],
			[
				"CHECKING",
				"In that bank-account bit, the account that needs the transfer before he can spend.",
				6,
				2,
				"d"
			],
			[
				"GOODDEEDS",
				"Perry plays businessman Wesley in this 2012 romance. (Two words)",
				0,
				4,
				"a"
			],
			[
				"OSTRICH",
				"Tall, flightless bird that terrifies Hart in an animal-encounter routine.",
				2,
				4,
				"d"
			],
			[
				"WADE",
				"Basketball star Dwyane’s surname in Hart’s unaffordable-boat story.",
				9,
				5,
				"d"
			],
			[
				"UNCLE",
				"Relative whose prison-hardened manner inspires Hart’s chest-speaking routine.",
				5,
				8,
				"a"
			],
			[
				"RICKY",
				"Morris Chestnut’s football-playing character in Boyz n the Hood. (First name)",
				0,
				9,
				"a"
			]
		]
	},
	{
		id: "nappy-roots",
		title: "Nappy Roots",
		level: 2,
		grid: [
			"BRAIDS##A#T",
			"L#####P#F#W",
			"U###L#I#R#I",
			"E##CORNROWS",
			"M#O#C#K###T",
			"A#I#S#L#B#S",
			"GEL###O#O##",
			"I#####T#N##",
			"CONDITIONER",
			"######O#E##",
			"BANTUKNOTS#"
		],
		entries: [
			[
				"BRAIDS",
				"Three strands woven together.",
				0,
				0,
				"a"
			],
			[
				"BLUEMAGIC",
				"Two-word hair-care brand behind the familiar blue Conditioner/Hair Dress jar. No wand required.",
				0,
				0,
				"d"
			],
			[
				"AFRO",
				"Rounded natural hairstyle that became a powerful symbol of Black pride in the 1960s.",
				8,
				0,
				"d"
			],
			[
				"TWISTS",
				"Two-strand styles made by wrapping sections around each other rather than three-strand braiding.",
				10,
				0,
				"d"
			],
			[
				"PINKLOTION",
				"Color-plus-product nickname for Luster’s classic Oil Moisturizer Hair Lotion. (Two words)",
				6,
				1,
				"d"
			],
			[
				"LOCS",
				"Rope-like strands formed as hair mats and intertwines over time; often maintained with a retwist.",
				4,
				2,
				"d"
			],
			[
				"CORNROWS",
				"Braids worked close to the scalp in rows or patterned paths; these crops need no soil.",
				3,
				3,
				"a"
			],
			[
				"OIL",
				"Scalp ___: jojoba, castor or coconut.",
				2,
				4,
				"d"
			],
			[
				"BONNET",
				"Silk or satin bedtime hair covering; the style’s overnight bodyguard.",
				8,
				5,
				"d"
			],
			[
				"GEL",
				"Holds the edges and slicks back a ponytail.",
				0,
				6,
				"a"
			],
			[
				"CONDITIONER",
				"Shampoo’s wash-day partner that softens strands and helps with detangling.",
				0,
				8,
				"a"
			],
			[
				"BANTUKNOTS",
				"Sectioned hair coiled into small, raised buns: these are called ___ ___. (Two words)",
				0,
				10,
				"a"
			]
		]
	},
	{
		id: "new-dad",
		title: "New Dad",
		level: 2,
		grid: [
			"CARRIER#D#F",
			"######O#I#I",
			"P#HIGHCHAIR",
			"A#####K#P#S",
			"TUMMYTIME#T",
			"I#O###N#R#W",
			"E#NAP#G#B#O",
			"N#I#R###A#R",
			"C#T#O#HUG#D",
			"E#O#U######",
			"##R#DADJOKE"
		],
		entries: [
			[
				"CARRIER",
				"Strap baby to your chest and keep both hands free.",
				0,
				0,
				"a"
			],
			[
				"ROCKING",
				"Gentle back-and-forth that finally gets them to sleep.",
				6,
				0,
				"d"
			],
			[
				"DIAPERBAG",
				"Never leave home without it, even with the baby on your hip (two words).",
				8,
				0,
				"d"
			],
			[
				"FIRSTWORD",
				"The big milestone: is it mama or dada? (two words)",
				10,
				0,
				"d"
			],
			[
				"PATIENCE",
				"What every new dad needs plenty of.",
				0,
				2,
				"d"
			],
			[
				"HIGHCHAIR",
				"Mealtime throne with a tray (two words).",
				2,
				2,
				"a"
			],
			[
				"TUMMYTIME",
				"Floor practice that builds strong necks (two words).",
				0,
				4,
				"a"
			],
			[
				"MONITOR",
				"Listen in from the next room with a baby ___.",
				2,
				4,
				"d"
			],
			[
				"NAP",
				"Sleep when the baby does, they said. Take one of these.",
				2,
				6,
				"a"
			],
			[
				"PROUD",
				"How you feel at every little milestone.",
				4,
				6,
				"d"
			],
			[
				"HUG",
				"Squeeze given at the end of a long day.",
				6,
				8,
				"a"
			],
			[
				"DADJOKE",
				"Pun so corny it makes the kids groan (two words).",
				4,
				10,
				"a"
			]
		]
	},
	{
		id: "riddles",
		title: "Riddle Me This",
		level: 2,
		grid: [
			"N##H#####C#",
			"ECHO##F#MAP",
			"E##L##O##N#",
			"D#KEYBOARD#",
			"L#####T##L#",
			"E###S#S##E#",
			"#TEAPOT#S#C",
			"##G#O#E#T#L",
			"##G#N#PIANO",
			"####G#S#M#C",
			"SECRET##P#K"
		],
		entries: [
			[
				"NEEDLE",
				"I have one eye but cannot see.",
				0,
				0,
				"d"
			],
			[
				"HOLE",
				"The more you take out of me, the bigger I get.",
				3,
				0,
				"d"
			],
			[
				"CANDLE",
				"I’m tall when I’m young and short when I’m old.",
				9,
				0,
				"d"
			],
			[
				"ECHO",
				"I speak without a mouth and answer only after you call.",
				0,
				1,
				"a"
			],
			[
				"FOOTSTEPS",
				"The more you take, the more you leave behind.",
				6,
				1,
				"d"
			],
			[
				"MAP",
				"I have cities but no houses, rivers but no water.",
				8,
				1,
				"a"
			],
			[
				"KEYBOARD",
				"I have keys and space but no room inside.",
				2,
				3,
				"a"
			],
			[
				"SPONGE",
				"I’m full of holes but still hold water.",
				4,
				5,
				"d"
			],
			[
				"TEAPOT",
				"I start with T, end with T, and have T inside.",
				1,
				6,
				"a"
			],
			[
				"EGG",
				"You have to break me before you can use me.",
				2,
				6,
				"d"
			],
			[
				"STAMP",
				"I travel the world while staying in one corner.",
				8,
				6,
				"d"
			],
			[
				"CLOCK",
				"I have hands and a face, but I can’t clap or smile.",
				10,
				6,
				"d"
			],
			[
				"PIANO",
				"I have keys but open no locks, and you can play me.",
				6,
				8,
				"a"
			],
			[
				"SECRET",
				"Share me and I’m gone.",
				0,
				10,
				"a"
			]
		]
	},
	{
		id: "sports-talk",
		title: "Sports Talk",
		level: 2,
		grid: [
			"######COACH",
			"#T####H####",
			"GOAL#FANS##",
			"#U##R#M####",
			"#C##E#P#R##",
			"#HALFTIME#R",
			"#D##E#O#B#O",
			"HOMERUN#O#O",
			"#W##E##DUNK",
			"#N##E###N#I",
			"#####HUDDLE"
		],
		entries: [
			[
				"COACH",
				"Calls the plays from the sideline.",
				6,
				0,
				"a"
			],
			[
				"CHAMPION",
				"Winner of the title.",
				6,
				0,
				"d"
			],
			[
				"TOUCHDOWN",
				"Six points in football.",
				1,
				1,
				"d"
			],
			[
				"GOAL",
				"Score in soccer or hockey.",
				0,
				2,
				"a"
			],
			[
				"FANS",
				"Cheering crowd in the stands.",
				5,
				2,
				"a"
			],
			[
				"REFEREE",
				"Official with the whistle.",
				4,
				3,
				"d"
			],
			[
				"REBOUND",
				"Grab the missed shot off the rim.",
				8,
				4,
				"d"
			],
			[
				"HALFTIME",
				"Break in the middle of the game.",
				1,
				5,
				"a"
			],
			[
				"ROOKIE",
				"First-year player.",
				10,
				5,
				"d"
			],
			[
				"HOMERUN",
				"Clear the fence and round the bases (two words).",
				0,
				7,
				"a"
			],
			[
				"DUNK",
				"Slam it through the hoop.",
				7,
				8,
				"a"
			],
			[
				"HUDDLE",
				"Team circle before the play.",
				5,
				10,
				"a"
			]
		]
	},
	{
		id: "hip-hop-rnb",
		title: "Hip Hop & R&B",
		level: 3,
		grid: [
			"#####L#####",
			"ALICIAKEYS#",
			"A####U###W#",
			"LUTHER###V#",
			"I####Y##R#B",
			"Y#HYPNOTIZE",
			"A#O##H##H#Y",
			"H#N#CIARA#O",
			"##E##L##N#N",
			"JAYZ#L##N#C",
			"#######MASE"
		],
		entries: [
			[
				"LAURYNHILL",
				"Artist whose 1998 solo debut includes Ex-Factor and Doo Wop (That Thing). (First and last name)",
				5,
				0,
				"d"
			],
			[
				"ALICIAKEYS",
				"Singer-pianist whose 2001 Songs in A Minor includes Fallin’ and A Woman’s Worth. (Full stage name)",
				0,
				1,
				"a"
			],
			[
				"AALIYAH",
				"Singer whose 1996 sophomore album includes 4 Page Letter, Hot Like Fire and A Girl Like You.",
				0,
				1,
				"d"
			],
			[
				"SWV",
				"Three-letter trio behind 1996’s You’re the One and Use Your Heart.",
				9,
				1,
				"d"
			],
			[
				"LUTHER",
				"Kendrick Lamar and SZA duet that won Record of the Year at the 2026 Grammys; its title honours Vandross.",
				0,
				3,
				"a"
			],
			[
				"RIHANNA",
				"Artist whose 2007 Good Girl Gone Bad includes Breakin’ Dishes and Shut Up and Drive.",
				8,
				4,
				"d"
			],
			[
				"BEYONCE",
				"Singer whose 2003 solo debut pairs Me, Myself and I with the Sean Paul collaboration Baby Boy.",
				10,
				4,
				"d"
			],
			[
				"HYPNOTIZE",
				"Biggie’s 1997 Life After Death lead single built around a sample of Herb Alpert’s Rise.",
				2,
				5,
				"a"
			],
			[
				"HONEY",
				"Mariah Carey’s 1997 single whose Bad Boy remix features Mase and the LOX.",
				2,
				5,
				"d"
			],
			[
				"CIARA",
				"Singer who launched her 2004 debut era with Goodies, featuring Petey Pablo.",
				4,
				7,
				"a"
			],
			[
				"JAYZ",
				"Rapper whose 2003 The Black Album pairs 99 Problems with Public Service Announcement. (Stage name)",
				0,
				9,
				"a"
			],
			[
				"MASE",
				"Harlem World rapper whose 1997 debut includes Feel So Good and What You Want. (Stage name)",
				7,
				10,
				"a"
			]
		]
	}
];
/** A puzzle's entries with their printed numbers, numbered by start square, row by row. */
function entriesOf(p) {
	const starts = [...new Set(p.entries.map(([, , x, y]) => y * 1e3 + x))].sort((a, b) => a - b);
	return p.entries.map(([answer, clue, x, y, dir]) => ({
		answer,
		clue,
		x,
		y,
		dir,
		n: starts.indexOf(y * 1e3 + x) + 1
	}));
}
/** The squares an entry covers, as [x, y]. */
function cellsOf$2(e) {
	return Array.from(e.answer, (_, i) => e.dir === "a" ? [e.x + i, e.y] : [e.x, e.y + i]);
}
var puzzleOf$2 = (s) => CROSS_PUZZLES[s.p];
var openCount = (s) => s.solved.filter((x) => x === null).length;
/** Changes whenever a word falls, so a stale check is refused. */
var atOf$3 = (s) => `${s.solved.length - openCount(s)}`;
/** Only letters and digits go in the grid. */
var clean$1 = (text) => text.toUpperCase().replace(/[^A-Z0-9]/g, "");
/** Letters showing on the grid: every square of a solved or revealed word. Key is y * 1000 + x. */
function shownLetters(s) {
	const shown = /* @__PURE__ */ new Map();
	entriesOf(puzzleOf$2(s)).forEach((e, i) => {
		if (s.solved[i] === null) return;
		cellsOf$2(e).forEach(([x, y], k) => shown.set(y * 1e3 + x, e.answer[k]));
	});
	return shown;
}
/** How many of an entry's squares are already showing. */
function showing(s, i) {
	const shown = shownLetters(s);
	return cellsOf$2(entriesOf(puzzleOf$2(s))[i]).filter(([x, y]) => shown.has(y * 1e3 + x)).length;
}
function createState$15(players, options, rng) {
	if (players < 1 || players > 4) throw new Error("Crosswise needs 1–4 players");
	const chosen = CROSS_PUZZLES.findIndex((p) => p.id === options.puzzle);
	const p = chosen >= 0 ? chosen : Math.floor(rng() * CROSS_PUZZLES.length);
	const seats = Array.from({ length: players }, (_, i) => i);
	return {
		players,
		p,
		solved: CROSS_PUZZLES[p].entries.map(() => null),
		locked: [],
		passed: [],
		turn: 0,
		scores: seats.map(() => 0),
		result: { kind: "playing" }
	};
}
var seatsOf = (s) => Array.from({ length: s.players }, (_, i) => i);
var eligible$1 = (s) => seatsOf(s).filter((i) => !s.locked.includes(i));
function nextTurn(s, from) {
	const el = eligible$1(s);
	if (!el.length) return s.turn;
	return [...seatsOf(s).filter((i) => i > from), ...seatsOf(s).filter((i) => i <= from)].find((i) => el.includes(i)) ?? el[0];
}
/** Ends the game once every word is in. */
function settle$2(s, events) {
	if (openCount(s) > 0) return s;
	const best = Math.max(...s.scores);
	const winners = seatsOf(s).filter((i) => s.scores[i] === best);
	events.push({
		kind: "win",
		winners
	});
	return {
		...s,
		result: {
			kind: "won",
			winners
		}
	};
}
/** Reveals, for nobody, the open word with the most letters showing (shortest first on a tie). */
function reveal(s, events) {
	const entries = entriesOf(puzzleOf$2(s));
	const open = s.solved.flatMap((x, i) => x === null ? [i] : []);
	if (!open.length) return s;
	const pick = [...open].sort((a, b) => showing(s, b) - showing(s, a) || entries[a].answer.length - entries[b].answer.length || a - b)[0];
	events.push({
		kind: "reveal",
		e: pick
	});
	const solved = s.solved.map((x, i) => i === pick ? -1 : x);
	return settle$2({
		...s,
		solved,
		locked: [],
		passed: []
	}, events);
}
function canMove$7(s, seat) {
	return s.result.kind === "playing" && eligible$1(s).includes(seat);
}
function legalMoves$11(s, seat) {
	if (!canMove$7(s, seat)) return [];
	const at = atOf$3(s);
	const entries = entriesOf(puzzleOf$2(s));
	return [{
		kind: "pass",
		at
	}, ...s.solved.flatMap((x, e) => x === null ? [{
		kind: "word",
		e,
		text: entries[e].answer,
		at
	}] : [])];
}
function applyMove$17(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!canMove$7(state, seat)) throw new Error("You sit this one out.");
	if (move?.at !== void 0 && move.at !== atOf$3(state)) throw new Error("Too late: the board has changed.");
	const events = [];
	if (move?.kind === "pass") {
		events.push({
			kind: "pass",
			seat
		});
		const passed = [.../* @__PURE__ */ new Set([...state.passed, seat])];
		const s = {
			...state,
			passed
		};
		if (eligible$1(s).every((i) => passed.includes(i))) {
			const r = reveal(s, events);
			return {
				state: {
					...r,
					turn: nextTurn(r, seat)
				},
				events
			};
		}
		return {
			state: {
				...s,
				turn: nextTurn(s, seat)
			},
			events
		};
	}
	if (move?.kind !== "word") throw new Error("Pick a clue.");
	const entries = entriesOf(puzzleOf$2(state));
	const e = move.e;
	if (!Number.isInteger(e) || e < 0 || e >= entries.length || state.solved[e] !== null) throw new Error("Pick a clue that is still open.");
	const answer = entries[e].answer;
	const text = clean$1(String(move.text ?? ""));
	if (text.length !== answer.length) throw new Error(`Fill all ${answer.length} squares first.`);
	const worth = answer.length * 10;
	if (text === answer) {
		events.push({
			kind: "found",
			seat,
			e
		});
		const scores = state.scores.map((x, i) => i === seat ? x + worth : x);
		const s = settle$2({
			...state,
			solved: state.solved.map((x, i) => i === e ? seat : x),
			scores,
			locked: [],
			passed: []
		}, events);
		return {
			state: {
				...s,
				turn: nextTurn(s, seat)
			},
			events
		};
	}
	events.push({
		kind: "miss",
		seat,
		e
	});
	let s = {
		...state,
		scores: state.scores.map((x, i) => i === seat ? x - worth / 2 : x),
		locked: [...state.locked, seat],
		passed: []
	};
	if (!eligible$1(s).length) s = {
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
/** Time is up: a word is revealed for nobody and the next player goes. */
function onTimeout$14(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	const r = reveal(state, events);
	return {
		state: {
			...r,
			turn: nextTurn(r, state.turn)
		},
		events
	};
}
/** The computer solves the word with the most letters showing some of the time. */
function chooseMove$12(s, _seat, level, rng) {
	const at = atOf$3(s);
	const entries = entriesOf(puzzleOf$2(s));
	const open = s.solved.flatMap((x, i) => x === null ? [i] : []);
	if (!open.length) return {
		kind: "pass",
		at
	};
	const roll = rng();
	const sharp = ACCURACY[level] * .7;
	if (roll < sharp) {
		const best = [...open].sort((a, b) => showing(s, b) - showing(s, a))[0];
		return {
			kind: "word",
			e: best,
			text: entries[best].answer,
			at
		};
	}
	if (roll < sharp + .15) {
		const e = open[Math.floor(rng() * open.length)];
		const answer = entries[e].answer;
		return {
			kind: "word",
			e,
			text: Array.from(answer, (c, i) => i === answer.length - 1 ? c === "E" ? "A" : "E" : c).join(""),
			at
		};
	}
	return {
		kind: "pass",
		at
	};
}
var crossWordsRules = {
	id: "crosswords",
	minPlayers: 1,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$15(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind !== "playing" ? null : eligible$1(s).includes(s.turn) ? s.turn : eligible$1(s)[0] ?? null,
	canMove: canMove$7,
	turnKey: (s) => atOf$3(s),
	legalMoves: legalMoves$11,
	applyMove: (s, seat, move) => applyMove$17(s, seat, move),
	onTimeout: (s) => onTimeout$14(s),
	status: (s) => s.result,
	chooseMove: chooseMove$12
};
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
			"I turn giant challenges into real game shows,",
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
// src/games/answers.ts
/** Shared helpers for games where players type answers. */
/** Lowercase letters and digits only, without a leading "a", "an", "the" or "your". */
function norm$1(text) {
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
// src/games/riddles/rules.ts
/**
* Riddle Me This, 2–4 players.
*
* A riddle appears one line at a time. Anyone may type an answer at any point:
* - Right on line 1: double points. Line 2: one and a half. Line 3: the base 200, 400 or 600.
* - Wrong: lose half the base and sit out the rest of that riddle.
* - "Next line" means you want another clue. When everyone still in has asked
*   for it (or the clock runs out), the next line shows. After line 3 nobody scores.
* The last riddle of the match, the Sphinx riddle, is worth double. A tie at
* the end goes to sudden-death riddles for the tied leaders.
*/
var LINE_MULT = [
	2,
	1.5,
	1
];
var atOf$2 = (s) => `${s.idx}:${s.line}`;
var riddleOf = (s) => RIDDLES[s.deck[s.idx]];
var isSudden$1 = (s) => s.idx >= s.total;
var isSphinx = (s) => s.idx === s.total - 1;
/** The riddle's base value, doubled for the Sphinx riddle. */
var baseOf = (s) => riddleOf(s).v * (isSphinx(s) ? 2 : 1);
/** Answers we accept: the answer (and its short form before ":" or ";"), plus the alternates. */
function accepted$1(r) {
	const short = r.a.split(/[:;(]/)[0];
	return [...new Set([
		r.a,
		short,
		...r.alt
	].map(norm$1).filter(Boolean))];
}
/** Forgiving check: exact, a small typo on longer answers, or a key phrase inside the guess. */
function isRight$2(r, text) {
	const g = norm$1(text);
	if (!g) return false;
	return accepted$1(r).some((a) => {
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
function createState$14(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Riddle Me This needs 2–4 players");
	const total = RIDDLE_COUNTS.includes(options.riddles) ? options.riddles : 8;
	const level = RIDDLE_LEVELS.includes(options.level) ? options.level : "climb";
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
var waiting$2 = (s) => s.inPlay.filter((i) => !s.out.includes(i) && !s.passed.includes(i));
function leaders$1(scores, among) {
	const best = Math.max(...among.map((i) => scores[i]));
	return among.filter((i) => scores[i] === best);
}
/** The riddle is over: solved by `winner`, or nobody got it. Move on, or end the match. */
function finish$4(s, winner, gain, events) {
	const r = riddleOf(s);
	const scores = s.scores.map((n, i) => i === winner ? n + gain : n);
	const last = {
		riddle: s.deck[s.idx],
		winner,
		gain,
		line: s.line,
		misses: s.misses,
		penalty: baseOf(s) / 2,
		sudden: isSudden$1(s),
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
	if (s.line >= 2 || !anyoneLeft) return finish$4(s, null, 0, events);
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
function canMove$6(s, seat) {
	return s.result.kind === "playing" && waiting$2(s).includes(seat);
}
function legalMoves$10(s, seat) {
	return canMove$6(s, seat) ? [{
		kind: "pass",
		at: atOf$2(s)
	}, {
		kind: "answer",
		text: riddleOf(s).a,
		at: atOf$2(s)
	}] : [];
}
function applyMove$16(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!canMove$6(state, seat)) throw new Error(state.out.includes(seat) ? "You are out for this riddle." : "Wait for the next line.");
	if (move?.at !== void 0 && move.at !== atOf$2(state)) {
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
			state: waiting$2(s).length === 0 ? advance(s, events) : s,
			events
		};
	}
	if (move?.kind !== "answer" || typeof move.text !== "string" || !move.text.trim()) throw new Error("Type an answer.");
	const text = move.text.trim().slice(0, 80);
	const base = baseOf(state);
	if (isRight$2(riddleOf(state), text)) return {
		state: finish$4(state, seat, base * LINE_MULT[state.line], events),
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
		state: waiting$2(s).length === 0 ? advance(s, events) : s,
		events
	};
}
/** Time is up on this line: the next line shows (or the riddle ends after line 3). */
function onTimeout$13(state) {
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
function chooseMove$11(s, _seat, level, rng) {
	const odds = [
		Math.max(0, ACCURACY[level] - .23),
		ACCURACY[level] - .12,
		ACCURACY[level]
	];
	return rng() < odds[s.line] ? {
		kind: "answer",
		text: riddleOf(s).a,
		at: atOf$2(s)
	} : {
		kind: "pass",
		at: atOf$2(s)
	};
}
var riddleRules = {
	id: "riddles",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$14(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? waiting$2(s)[0] ?? null : null,
	canMove: canMove$6,
	turnKey: atOf$2,
	legalMoves: legalMoves$10,
	applyMove: (s, seat, move) => applyMove$16(s, seat, move),
	onTimeout: (s) => onTimeout$13(s),
	status: (s) => s.result,
	chooseMove: chooseMove$11
};
// src/games/thinktwice/bank.js
var W = 1e3;
var H = 440;
var ink = "#111827";
var blue = "#2563eb";
var yellow = "#facc15";
var red = "#c02636";
var green = "#087e57";
var gray = "#64748b";
var esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({
	"&": "&amp;",
	"<": "&lt;",
	">": "&gt;",
	"\"": "&quot;",
	"'": "&#39;"
})[c]);
var txt = (x, y, s, size = 38, fill = ink, extra = "") => `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" font-family="Arial,sans-serif" font-weight="700" font-size="${size}" fill="${fill}" ${extra}>${esc(s)}</text>`;
var rect = (x, y, w, h, fill = "none", stroke = ink, sw = 4, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}"/>`;
var circ = (x, y, r, f = "none", s = ink, sw = 4) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}" stroke="${s}" stroke-width="${sw}"/>`;
var line = (x, y, x2, y2, s = ink, w = 5) => `<line x1="${x}" y1="${y}" x2="${x2}" y2="${y2}" stroke="${s}" stroke-width="${w}" stroke-linecap="round"/>`;
var poly = (p, f = "none", s = ink, w = 4) => `<polygon points="${p}" fill="${f}" stroke="${s}" stroke-width="${w}" stroke-linejoin="round"/>`;
var svg = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Visual puzzle">${body}</svg>`;
var ring = (x, y, r = 45) => circ(x, y, r, "none", "#dc2626", 8);
var arrow = (x, y, angle = 0, f = blue) => `<g transform="translate(${x} ${y}) rotate(${angle})">${poly("-55,-16 12,-16 12,-40 60,0 12,40 12,16 -55,16", f, ink, 3)}</g>`;
var shape = (s, x, y, r = 27, f = blue) => s === "circle" ? circ(x, y, r, f) : s === "square" ? rect(x - r, y - r, r * 2, r * 2, f) : s === "triangle" ? poly(`${x},${y - r} ${x - r},${y + r} ${x + r},${y + r}`, f) : s === "diamond" ? poly(`${x},${y - r} ${x + r},${y} ${x},${y + r} ${x - r},${y}`, f) : s === "star" ? poly(Array.from({ length: 10 }, (_, i) => {
	const a = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? r * .43 : r;
	return `${x + Math.cos(a) * d},${y + Math.sin(a) * d}`;
}).join(" "), f) : shape("circle", x, y, r, f);
var cats = [
	"Hidden in Plain Sight",
	"Visual Counting",
	"Read Carefully",
	"Don't Trust Your Eyes",
	"Rebus Puzzles",
	"Spatial Awareness",
	"Common Sense Traps",
	"What's Wrong With This Picture?",
	"Pattern Recognition",
	"Family Edition",
	"Sudden Death Exclusives"
];
var bank = [];
var roundMap = [
	[
		1,
		2,
		3,
		5,
		7
	],
	[
		2,
		3,
		4,
		6,
		7
	],
	[
		1,
		3,
		5,
		6
	],
	[
		2,
		3,
		5,
		7
	],
	[
		3,
		4,
		6,
		7
	],
	[
		3,
		4,
		6,
		7
	],
	[
		1,
		5,
		6
	],
	[
		2,
		4,
		5,
		7
	],
	[
		2,
		4,
		6,
		7
	],
	[
		1,
		2,
		4,
		6
	],
	[8]
];
var add = (c, mechanic, instructions, answer, explanation, art = "", proof = "", difficulty = 2, aliases = []) => {
	let n = bank.filter((p) => p.cat === c).length + 1;
	bank.push({
		id: `TT-${c + 1}-${String(n).padStart(2, "0")}`,
		cat: c,
		category: cats[c],
		mechanic,
		difficulty,
		rounds: roundMap[c],
		instructions,
		answer: String(answer),
		aliases: aliases.map(String),
		explanation,
		visual: Boolean(art),
		art: art ? svg(art) : "",
		reveal: proof ? svg(proof) : art ? svg(art) : "",
		duration: difficulty === 1 ? 20 : difficulty === 2 ? 25 : 30,
		accessibility: "High-contrast large-scale vectors; answer can be spoken aloud.",
		validation: "Deterministic geometry or authored answer rule",
		family: c === 9,
		sudden: c === 10
	});
};
[
	["O", "0"],
	["B", "8"],
	["S", "5"],
	["Z", "2"],
	["I", "1"]
].forEach(([normal, target], i) => {
	let p = 9 + i * 4, a = "", r = Math.floor(p / 8) + 1, c = p % 8 + 1;
	for (let j = 0; j < 32; j++) a += txt(110 + j % 8 * 111, 67 + Math.floor(j / 8) * 100, j === p ? target : normal, 64);
	add(0, "lookalike glyph", "Find the digit among the letters. Give its row and column, counting from the top left.", `Row ${r}, column ${c}`, `The only digit is ${target} at row ${r}, column ${c}.`, a, a + ring(110 + p % 8 * 111, 67 + Math.floor(p / 8) * 100, 40), 1, [`${r}, ${c}`, `R${r} C${c}`]);
});
var sh = [
	"circle",
	"square",
	"triangle",
	"diamond",
	"star"
];
sh.forEach((s, i) => {
	let p = 3 + i * 5, a = "";
	for (let j = 0; j < 25; j++) {
		let x = 120 + j % 5 * 190, y = 60 + Math.floor(j / 5) * 80;
		a += shape(j === p ? s : sh[(i + 1 + j % 4) % 5] === s ? sh[(i + 1) % 5] : sh[(i + 1 + j % 4) % 5], x, y, 26, j % 2 ? yellow : blue);
	}
	let r = Math.floor(p / 5) + 1, c = p % 5 + 1;
	add(0, "shape search", `One ${s} is hidden among the other shapes. Which row and column?`, `Row ${r}, column ${c}`, `Only this cell has the requested outline.`, a, a + ring(120 + p % 5 * 190, 60 + Math.floor(p / 5) * 80, 36), 1, [`${r}, ${c}`]);
});
[
	"NORTH",
	"SOUTH",
	"EAST",
	"WEST",
	"UP"
].forEach((word, i) => {
	const letters = "QWERTYUIOPASDFGHJKLZXCVBNM";
	let a = "", start = 2 + i, row = i % 4;
	for (let j = 0; j < 40; j++) {
		const x = j % 10, y = Math.floor(j / 10), v = y === row && x >= start && x < start + word.length ? word[x - start] : letters[(j * 7 + i * 3) % 26];
		a += txt(55 + x * 99, 65 + y * 104, v, 48);
	}
	add(0, "embedded direction", "Find the hidden direction word. It reads left to right.", word, `The word ${word} appears in row ${row + 1}.`, a, a + rect(18 + start * 99, 27 + row * 104, word.length * 99, 76, "none", red, 7, 14), 2);
});
[
	"right",
	"down",
	"left",
	"up",
	"right"
].forEach((d, i) => {
	let p = 12 - i * 2, a = "", ang = {
		right: 0,
		down: 90,
		left: 180,
		up: 270
	}[d];
	for (let j = 0; j < 15; j++) a += `<g transform="translate(${112 + j % 5 * 193} ${82 + Math.floor(j / 5) * 137}) scale(.6)">${arrow(0, 0, j === p ? ang : (ang + 180) % 360)}</g>`;
	add(0, "opposed arrow", `Find the only arrow pointing ${d}. Give its row and column.`, `Row ${Math.floor(p / 5) + 1}, column ${p % 5 + 1}`, `Its point is directed ${d}; every other arrow faces the opposite way.`, a, a + ring(112 + p % 5 * 193, 82 + Math.floor(p / 5) * 137, 53), 1);
});
[
	"APPLE",
	"LEMON",
	"GRAPE",
	"PEACH",
	"MANGO"
].forEach((word, i) => {
	let a = "", p = 2 + i;
	for (let j = 0; j < 7; j++) {
		let x = 90 + j * 137;
		a += rect(x - 57, 122, 114, 190, "#e2e8f0", ink, 4, 12) + txt(x, 190, j === p ? word.slice(0, 2) : [
			"XX",
			"AP",
			"LE",
			"GR",
			"PE",
			"MA",
			"ZZ"
		][(j + i) % 7], 30) + txt(x, 245, j === p ? word.slice(2) : [
			"Q",
			"X",
			"T",
			"V",
			"B",
			"Y",
			"J"
		][(j + i) % 7], 30);
	}
	add(0, "split word", "Read each tile from top to bottom. Which tile contains a complete fruit name?", `Tile ${p + 1}`, `The two halves join to form ${word}.`, a, a + rect(30 + p * 137, 117, 124, 200, "none", red, 7, 14), 2, [word, String(p + 1)]);
});
[
	"circle",
	"square",
	"triangle",
	"diamond",
	"star"
].forEach((s, i) => {
	let a = "", p = 1 + i;
	for (let j = 0; j < 6; j++) {
		let x = 100 + j * 160;
		a += shape(s, x, 170, 56, "#dbeafe") + shape(j === p ? "circle" : "square", x, 170, 20, j === p ? ink : yellow) + txt(x, 285, String(j + 1), 36);
	}
	add(0, "nested symbol", "Which numbered symbol contains a small circle inside it?", String(p + 1), `Number ${p + 1} has the circular center.`, a, a + ring(100 + p * 160, 170, 68), 2);
});
[
	"A",
	"V",
	"T",
	"L",
	"X"
].forEach((s, i) => {
	let p = 1 + i * 2, a = "";
	for (let j = 0; j < 12; j++) {
		let x = 100 + j % 6 * 160, y = 120 + Math.floor(j / 6) * 200;
		a += rect(x - 63, y - 66, 126, 132, "#eff6ff", ink, 3, 12) + txt(x, y, j === p ? s : "H", 65, ink, j === p ? "transform=\"rotate(180 " + x + " " + y + ")\"" : "");
	}
	add(0, "upside-down letter", "Which letter is NOT an H? Read it after turning it upright.", s, `The different glyph is ${s}; it has been rotated 180 degrees.`, a, txt(500, 210, s, 180, green) + txt(500, 330, "ROTATED UPRIGHT", 30), 2);
});
[
	"key",
	"fish",
	"house",
	"flag",
	"boat"
].forEach((name, i) => {
	const p = i + 1;
	let a = "";
	for (let j = 0; j < 7; j++) {
		let x = 90 + j * 136;
		a += rect(x - 57, 105, 114, 195, "#f1f5f9", ink, 3, 8);
		const draw = j === p ? {
			key: circ(x - 24, 190, 18, "none", ink, 7) + line(x - 5, 190, x + 40, 190) + line(x + 22, 190, x + 22, 210),
			fish: poly(`${x - 43},190 ${x},163 ${x + 28},190 ${x},217`, blue) + poly(`${x + 28},190 ${x + 45},168 ${x + 45},212`, yellow),
			house: rect(x - 31, 179, 62, 53, yellow) + poly(`${x - 45},179 ${x},132 ${x + 45},179`, blue),
			flag: line(x - 30, 135, x - 30, 244) + poly(`${x - 30},135 ${x + 42},155 ${x - 30},178`, red),
			boat: poly(`${x - 45},200 ${x + 45},200 ${x + 20},230 ${x - 20},230`, blue) + poly(`${x},130 ${x},200 ${x + 40},200`, yellow)
		}[name] : shape(sh[j % 5], x, 190, 40, blue);
		a += draw + txt(x, 272, j + 1, 26);
	}
	add(0, "object among shapes", `Find the ${name}. Which number?`, String(p + 1), `The recognizable ${name} is in panel ${p + 1}.`, a, a + rect(32 + p * 136, 100, 124, 205, "none", red, 7, 10), 1);
});
for (let i = 0; i < 5; i++) {
	let n = i + 3, step = 300 / n, a = "", r = "";
	for (let j = 0; j <= n; j++) a += line(350 + j * step, 70, 350 + j * step, 370) + line(350, 70 + j * step, 650, 70 + j * step);
	let total = 0;
	for (let k = 1; k <= n; k++) total += (n - k + 1) ** 2;
	for (let k = 1; k <= n; k++) r += rect(350, 70, step * k, step * k, "none", [
		red,
		green,
		blue,
		"#7c3aed",
		"#b45309"
	][k % 5], 5);
	add(1, "grid square count", "How many squares of ALL sizes are formed by the grid lines? Do not count rectangles that are not squares.", total, `Add ${Array.from({ length: n }, (_, j) => (n - j) ** 2).join(" + ")} = ${total}.`, a, a + r, 3);
}
for (let i = 0; i < 5; i++) {
	let n = i + 2, a = "", p = "";
	for (let j = 0; j < n; j++) {
		a += circ(180 + j * 120, 215, 88, "none", ink, 5);
		p += txt(180 + j * 120, 215, j + 1, 36, red);
	}
	add(1, "overlapping outlines", "How many complete circular outlines are drawn? Ignore the lens-shaped intersections.", n, `There are ${n} complete circles, numbered in the reveal.`, a, a + p, 1);
}
for (let i = 0; i < 5; i++) {
	let rows = 3 + i % 2, cols = 5 + i % 3, a = "", proof = "", n = 0;
	for (let j = 0; j < rows * cols; j++) {
		let x = 110 + j % cols * (780 / (cols - 1)), y = 65 + Math.floor(j / cols) * (300 / (rows - 1));
		let is = (j * 3 + i) % 7 < 3;
		a += shape(is ? "triangle" : "diamond", x, y, 31, j % 2 ? yellow : blue);
		if (is) {
			n++;
			proof += ring(x, y, 39) + txt(x, y, n, 24, ink);
		}
	}
	add(1, "count target shapes", "Count only the triangles. Diamonds do not count.", n, `The ${n} triangle outlines are marked.`, a, a + proof, 2);
}
for (let i = 0; i < 5; i++) {
	let h = [
		2,
		3,
		4,
		5,
		6
	][i], a = "", p = "", n = 0;
	for (let row = 0; row < h; row++) for (let col = 0; col <= row; col++) {
		let x = 500 - row * 32 + col * 64, y = 65 + row * 59;
		a += rect(x - 28, y - 26, 56, 52, blue, ink, 3, 4);
		p += txt(x, y, ++n, 24, "white");
	}
	add(1, "triangular stack", "How many individual blocks make this stack?", n, `Rows contain ${Array.from({ length: h }, (_, j) => j + 1).join(" + ")} = ${n}.`, a, a + p, 1);
}
for (let i = 0; i < 5; i++) {
	let n = i + 2, a = "", r = "";
	for (let j = 0; j < n; j++) {
		let x = 170 + j * 110;
		a += line(x, 80, x, 355);
		r += txt(x, 385, j + 1, 25, red);
	}
	a += line(115, 105, 875, 105) + line(115, 335, 875, 335);
	let total = n * (n - 1) / 2;
	add(1, "rectangle pair count", "How many rectangles are bounded by two of the vertical segments and the two horizontal lines?", total, `Choose any two of ${n} vertical lines: ${n}×${n - 1}÷2 = ${total}.`, a, a + r, 3);
}
for (let i = 0; i < 5; i++) {
	let a = "", p = "", n = 0;
	for (let j = 0; j < 8 + i; j++) {
		let x = 125 + j % 6 * 150, y = 105 + Math.floor(j / 6) * 215;
		let dots = (j * (i + 1) + i * 2 + j * j) % 6 + 1;
		a += rect(x - 53, y - 53, 106, 106, "white", ink, 4, 12);
		for (let k = 0; k < dots; k++) {
			a += circ(x - 30 + k % 3 * 30, y - 21 + Math.floor(k / 3) * 42, 7, ink);
			n++;
		}
		p += txt(x, y + 75, dots, 27, red);
	}
	add(1, "dice sum", "How many black pips are visible on all the dice faces combined?", n, `Add the pip counts written under each die: ${n}.`, a, a + p, 2);
}
for (let i = 0; i < 5; i++) {
	let a = "", p = "", n = 0;
	for (let j = 0; j < 8 + i; j++) {
		let x = 105 + j % 6 * 150, y = 115 + Math.floor(j / 6) * 205;
		let w = (j + i) % 3 + 1;
		for (let k = 0; k < w; k++) {
			a += rect(x - 48 + k * 29, y - 35, 25, 70, k === 0 ? yellow : blue, ink, 3);
			n++;
		}
		p += txt(x, y + 65, w, 28, red);
	}
	add(1, "cluster count", "How many individual rectangular tiles are shown across all groups?", n, `Count each group separately, then add: ${n}.`, a, a + p, 2);
}
var read = [
	[
		"Say the word “YES” backward, letter by letter.",
		"SEY",
		"Reverse Y-E-S."
	],
	[
		"Which word in this instruction is spelled with exactly five letters: “Read the SHORT word.”?",
		"SHORT",
		"SHORT has five letters."
	],
	[
		"Write the last letter of the word “first.”",
		"T",
		"The word first ends in t."
	],
	[
		"What comes immediately after the second comma: A, B, C, D?",
		"C",
		"The second comma is after B."
	],
	[
		"What is the second word in “Please do not say the second word”?",
		"do",
		"Count the words: Please, do."
	],
	[
		"Name the digit at the end of 43120.",
		"0",
		"The final character is zero."
	],
	[
		"Which is the only plural: chair, table, lamps, door?",
		"lamps",
		"The other nouns are singular."
	],
	[
		"How many times does the letter A appear in BANANA?",
		"3",
		"B-A-N-A-N-A."
	],
	[
		"Which letter begins and ends the word LEVEL?",
		"L",
		"L-E-V-E-L."
	],
	[
		"Name the word exactly between RED and BLUE: RED GREEN BLUE.",
		"GREEN",
		"GREEN is physically between them."
	],
	[
		"What is the third character of 9X7Q?",
		"7",
		"Count 9, X, 7."
	],
	[
		"Say the number of letters in the word SIX.",
		"3",
		"S-I-X has three letters."
	],
	[
		"What is the first letter after the hyphen in blue-green?",
		"G",
		"The hyphen precedes g."
	],
	[
		"How many spaces separate the words “ONE TWO THREE”?",
		"2",
		"Three words have two separating spaces."
	],
	[
		"Which word is written twice: NOW LATER NOW SOON?",
		"NOW",
		"NOW appears twice."
	],
	[
		"Which of these contains an apostrophe: its, it’s, it, is?",
		"it’s",
		"The apostrophe is between t and s."
	],
	[
		"How many digits are in the number 1,000, ignoring the comma?",
		"4",
		"1 and three zeroes."
	],
	[
		"Say the middle letter of the word CAT.",
		"A",
		"C-A-T."
	],
	[
		"Which word has no letter E: TREE, BEE, SKY, SEE?",
		"SKY",
		"Only SKY has no E."
	],
	[
		"What letter appears immediately before the final S in GLASS?",
		"S",
		"The last two letters are SS."
	],
	[
		"What punctuation ends this question?",
		"Question mark",
		"The sentence ends with ?.",
		"?"
	],
	[
		"Which number is written as a word: 4, 6, eight, 9?",
		"eight",
		"The other numbers are digits."
	],
	[
		"Say the fourth letter of “fourth.”",
		"R",
		"F-O-U-R."
	],
	[
		"Which is longer in letters, BIG or SMALL?",
		"SMALL",
		"SMALL has five; BIG has three."
	],
	[
		"How many uppercase letters are in “aBcdEF”?",
		"3",
		"B, E and F."
	],
	[
		"Which of the following contains exactly one vowel: CAT, BOAT, IDEA, EEL?",
		"CAT",
		"CAT contains only A."
	],
	[
		"What is directly before the slash in A/B/C?",
		"A and B",
		"There are two slashes, preceded by A and B."
	],
	[
		"What letter appears twice consecutively in COFFEE before the E letters?",
		"F",
		"The middle letters are FF."
	],
	[
		"Which word would come first alphabetically: Zebra, Apple, Lemon?",
		"Apple",
		"A comes before L and Z."
	],
	[
		"How many letters remain if you remove the first and last letter of BOOK?",
		"2",
		"OO remains."
	],
	[
		"What is the first digit in the phrase “room 12, floor 3”?",
		"1",
		"The number 12 appears first."
	],
	[
		"Name the third word after START: START A B C D.",
		"C",
		"The words after START are A, B, C."
	],
	[
		"What is the last word before the period: “Look before you leap.”?",
		"leap",
		"The period follows leap."
	],
	[
		"Say the first letter of the word “letter” and the last letter of “word”.",
		"L and D",
		"Letter begins L; word ends D."
	],
	[
		"How many separate words are in “do not count me twice”?",
		"5",
		"do, not, count, me, twice."
	]
];
[
	[
		"Ignore the written directions. What word is physically lowest on the board?",
		"UP",
		"UP is positioned lowest.",
		txt(500, 70, "DOWN", 65) + txt(500, 210, "MIDDLE", 65) + txt(500, 355, "UP", 65)
	],
	[
		"What letter is INSIDE the square but OUTSIDE the circle?",
		"B",
		"B lies within the square, outside the circle.",
		rect(180, 40, 640, 360, "#dbeafe") + circ(500, 220, 118, "white") + txt(500, 220, "A", 65) + txt(245, 110, "B", 60) + txt(925, 220, "C", 60)
	],
	[
		"Say the number printed on the smallest card, not the smallest number.",
		"9",
		"The smallest rectangle contains 9.",
		rect(140, 80, 210, 260, "white") + txt(245, 210, "1", 90) + rect(425, 150, 150, 120, "white") + txt(500, 210, "9", 70) + rect(650, 100, 210, 220, "white") + txt(755, 210, "3", 90)
	],
	[
		"Which word is printed upside down?",
		"TOP",
		"TOP is rotated 180 degrees.",
		txt(230, 200, "BOTTOM", 50) + txt(500, 200, "TOP", 70, ink, "transform=\"rotate(180 500 200)\"") + txt(780, 200, "SIDE", 65)
	],
	[
		"Name the only label that is below a horizontal line.",
		"B",
		"B is below its segment; A and C are above theirs.",
		line(110, 230, 310, 230) + txt(210, 165, "A", 60) + line(400, 180, 600, 180) + txt(500, 270, "B", 60) + line(690, 230, 890, 230) + txt(790, 165, "C", 60)
	],
	[
		"Do not say the digit on the arrow. Say the digit the arrow points to.",
		"3",
		"The arrow carries 8 but points at 3.",
		arrow(500, 200, 0) + txt(480, 200, "8", 30, "white") + txt(620, 200, "3", 70) + txt(380, 200, "6", 70)
	],
	[
		"Which word overlaps the vertical line?",
		"CENTER",
		"The vertical line crosses CENTER.",
		line(500, 40, 500, 400, red, 6) + txt(180, 220, "LEFT", 60) + txt(500, 220, "CENTER", 60) + txt(820, 220, "RIGHT", 60)
	],
	[
		"Which numbered box contains NO letters?",
		"2",
		"Box two contains only punctuation.",
		rect(110, 110, 210, 200, "white") + txt(215, 140, "1", 36) + txt(215, 230, "ABC", 54) + rect(395, 110, 210, 200, "white") + txt(500, 140, "2", 36) + txt(500, 230, "! ? +", 54) + rect(680, 110, 210, 200, "white") + txt(785, 140, "3", 36) + txt(785, 230, "X9", 54)
	],
	[
		"Which of the three arrows points AWAY from the central circle?",
		"C",
		"C points right, away from the circle.",
		circ(500, 220, 65, yellow) + arrow(270, 220, 0) + txt(270, 330, "A") + arrow(500, 75, 90) + txt(650, 75, "B") + arrow(735, 220, 0) + txt(735, 330, "C")
	],
	[
		"Name the shape touching the boundary of the outer box.",
		"Triangle",
		"The triangle touches the right boundary.",
		rect(150, 55, 700, 330, "white") + shape("circle", 350, 220, 75, blue) + shape("triangle", 755, 220, 95, yellow) + shape("square", 540, 220, 65, green)
	]
].forEach(([q, a, e, art], i) => add(2, "visual instruction " + i, q, a, e, art, art + rect(45, 30, 910, 380, "none", green, 5, 20), 1));
read.slice(10).forEach(([q, a, e, alt], i) => add(2, "literal reading " + (i + 10), q, a, e, "", "", i < 5 ? 1 : 2, alt ? [alt] : []));
for (let i = 0; i < 5; i++) {
	let len = 180 + i * 25, a = line(250 - len / 2, 165, 250 + len / 2, 165) + line(750 - len / 2, 165, 750 + len / 2, 165);
	for (let k = 0; k < 2; k++) {
		let x = 250 + k * 500, sgn = k === 0 ? 1 : -1;
		for (let side of [-1, 1]) {
			let ex = x + side * len / 2;
			a += line(ex, 165, ex + side * sgn * 50, 115) + line(ex, 165, ex + side * sgn * 50, 215);
		}
	}
	a += txt(250, 285, "A") + txt(750, 285, "B");
	let p = rect(250 - len / 2, 137, len, 56, "none", red, 5) + rect(750 - len / 2, 137, len, 56, "none", red, 5) + txt(500, 370, `Both shafts: ${len} units`, 28);
	add(3, "arrow length illusion", "Which horizontal shaft is longer: A, B, or equal? Ignore the arrow fins.", "Equal", "The central shafts have identical endpoints and length.", a, a + p, 2, ["same"]);
}
for (let i = 0; i < 5; i++) {
	let r = 35 + i * 3, r2 = r + [
		0,
		12,
		-10,
		0,
		8
	][i], a = "";
	for (let k = 0; k < 2; k++) {
		let x = 250 + k * 500;
		a += circ(x, 200, k ? r2 : r, blue, ink, 4);
		for (let j = 0; j < 6; j++) {
			let ang = j * Math.PI / 3;
			a += circ(x + Math.cos(ang) * 112, 200 + Math.sin(ang) * 112, k ? 53 : 18, yellow);
		}
		a += txt(x, 365, k ? "B" : "A");
	}
	let ans = r === r2 ? "Equal" : r > r2 ? "A" : "B";
	add(3, "relative circle size", "Which blue center circle is larger, A or B, or are they equal?", ans, `A has radius ${r}; B has radius ${r2}. Ignore the surrounding circles.`, a, circ(250, 200, r, blue) + circ(750, 200, r2, blue) + txt(250, 330, `A: ${r}`, 35) + txt(750, 330, `B: ${r2}`, 35), 2, ans === "Equal" ? ["same"] : []);
}
for (let i = 0; i < 5; i++) {
	let w = 125 + i * 20, a = rect(170, 170, w, 100, blue) + rect(670, 170, w, 100, blue);
	for (let j = 0; j < 5; j++) a += line(70 + j * 70, 60, 420 - j * 20, 400, gray, 3) + line(570 + j * 70, 60, 920 - j * 20, 400, gray, 3);
	a += txt(230, 350, "A") + txt(730, 350, "B");
	add(3, "perspective rectangle", "Which filled rectangle is wider, A or B, or are they equal?", "Equal", `Their widths are both ${w} units. Background lines do not affect width.`, a, rect(170, 170, w, 100, blue) + rect(670, 170, w, 100, blue) + txt(500, 355, `Both widths: ${w}`, 32), 2, ["same"]);
}
for (let i = 0; i < 5; i++) {
	let a = "", size = 56 + i * 3, other = size + [
		0,
		15,
		-13,
		0,
		10
	][i];
	for (let j = 0; j < 5; j++) {
		let w = j === i ? other : size;
		a += rect(100 + j * 150, 100 + j % 2 * 40, w, w, j === i ? yellow : blue, ink, 3);
	}
	let ans = other === size ? "Same size" : other > size ? "Larger" : "Smaller";
	add(3, "orientation size", "Is the yellow square larger, smaller, or the same size as the blue squares?", ans, `Blue squares measure ${size}×${size}; yellow measures ${other}×${other}.`, a, a + rect(100 + i * 150 - 5, 100 + i % 2 * 40 - 5, other + 10, other + 10, "none", red, 5) + txt(500, 330, `BLUE: ${size}   YELLOW: ${other}`, 35, green), 1, ans === "Same size" ? ["equal"] : []);
}
for (let i = 0; i < 5; i++) {
	let x = 220 + i * 45, a = line(x, 70, x, 365, ink, 8) + line(x + 300, 70, x + 300, 365, ink, 8);
	for (let j = 0; j < 7; j++) {
		let y = 80 + j * 44;
		a += line(x - 35, y, x + 35, y + 24, blue, 4) + line(x + 265, y + 24, x + 335, y, yellow, 4);
	}
	add(3, "parallel line illusion", "Do the two long black lines converge, diverge, or remain parallel?", "Parallel", "The main lines have constant horizontal separation.", a, line(x, 70, x, 365, ink, 8) + line(x + 300, 70, x + 300, 365, ink, 8) + line(x, 100, x + 300, 100, red, 5) + line(x, 330, x + 300, 330, red, 5), 2);
}
for (let i = 0; i < 5; i++) {
	let a = "", y = 100 + i * 16;
	for (let j = 0; j < 7; j++) a += line(80 + j * 140, 65, 150 + j * 140, 380, gray, 3);
	a += line(140, y, 490, y, red, 8) + line(510, y, 860, y, red, 8);
	add(3, "alignment illusion", "If the two red segments are extended across the gap, will they form one straight line?", "Yes", "Their y-coordinate is identical.", a, a + line(490, y, 510, y, green, 8), 2, ["one straight line"]);
}
[
	[
		"HEAD OVER HEELS",
		"HEAD|HEELS",
		"HEAD is literally above HEELS."
	],
	[
		"UNDER THE WEATHER",
		"WEATHER|ME",
		"ME is below WEATHER."
	],
	[
		"BREAKFAST",
		"BREAK  FAST",
		"A gap breaks the word BREAKFAST."
	],
	[
		"READ BETWEEN THE LINES",
		"────|READ|────",
		"READ appears between two lines."
	],
	[
		"LONG TIME NO SEE",
		"T I M E|NO C",
		"TIME is stretched and C is absent."
	],
	[
		"MIND OVER MATTER",
		"MIND|MATTER",
		"MIND is above MATTER."
	],
	[
		"LIFE AFTER DEATH",
		"DEATH → LIFE",
		"LIFE appears after DEATH."
	],
	[
		"BACK TO BACK",
		"BACK  K C A B",
		"The two BACK words face opposite ways."
	],
	[
		"UP IN THE AIR",
		"A I R|UP",
		"UP is within the air arrangement."
	],
	[
		"TOP SECRET",
		"SECRET|────",
		"SECRET sits on top."
	],
	[
		"PARALLEL PARKING",
		"PARKING  PARKING",
		"Two parallel PARKING words."
	],
	[
		"OUTSIDE THE BOX",
		"BOX      OUT",
		"OUT is outside the box."
	],
	[
		"TWO PEAS IN A POD",
		"( P  P )",
		"Two Ps are inside a pod-like bracket."
	],
	[
		"FOOT IN THE DOOR",
		"DO[FOOT]OR",
		"FOOT is inside DOOR."
	],
	[
		"ONE IN A MILLION",
		"MILL[1]ION",
		"The number one is inside MILLION."
	],
	[
		"CROSSROADS",
		"ROAD × ROAD",
		"The two roads cross."
	],
	[
		"BROKEN HEART",
		"HE    ART",
		"The word HEART is broken."
	],
	[
		"SPLIT SECOND",
		"SEC    OND",
		"SECOND is split into two parts."
	],
	[
		"FALLING STAR",
		"STAR|   STAR|      STAR",
		"STAR moves downward across the display."
	],
	[
		"STAIRWAY TO HEAVEN",
		"▁ ▂ ▃ ▄ ▅|HEAVEN",
		"Ascending steps point toward HEAVEN."
	],
	[
		"THINK OUTSIDE THE BOX",
		"THINK       □",
		"THINK is outside the box."
	],
	[
		"ALL IN ALL",
		"A[ALL]LL",
		"One ALL is in another ALL."
	],
	[
		"IN THE MIDDLE OF NOWHERE",
		"NO[ME]WHERE",
		"ME appears in the middle of NOWHERE."
	],
	[
		"DOWN TO EARTH",
		"DOWN|↓|EARTH",
		"DOWN points down toward EARTH."
	],
	[
		"HIGH FIVE",
		"5| |LOW",
		"Five sits high."
	],
	[
		"TIME AFTER TIME",
		"TIME → TIME",
		"A TIME follows another TIME."
	],
	[
		"AROUND THE CLOCK",
		"↺ CLOCK ↻",
		"Arrows wrap around CLOCK."
	],
	[
		"SEE EYE TO EYE",
		"EYE ↔ EYE",
		"Two eyes face each other."
	],
	[
		"ON THE FENCE",
		"ME|╪╪╪╪╪",
		"ME sits atop a fence."
	],
	[
		"LITTLE BY LITTLE",
		"little  little",
		"Two little words sit next to one another."
	]
].forEach(([ans, layout, exp], i) => {
	const rows = layout.split("|");
	let a = rows.map((s, j) => txt(500, 220 + (j - (rows.length - 1) / 2) * 105, s, Math.min(82, 750 / Math.max(7, s.length) * 1.6))).join("");
	if (i === 2) a = txt(300, 220, "BREAK", 82) + txt(700, 220, "FAST", 82);
	if (i === 8) {
		a = txt(280, 220, "A", 100) + txt(500, 220, "UP", 58) + txt(720, 220, "IR", 100);
		exp = "UP is inserted into the word AIR.";
	}
	if (i === 11) {
		a = rect(160, 90, 330, 260, "none", ink, 6) + txt(720, 220, "OUT", 90);
		exp = "OUT is positioned outside a box.";
	}
	if (i === 18) a = txt(250, 95, "STAR", 78) + txt(500, 220, "STAR", 78) + txt(750, 345, "STAR", 78);
	if (i === 19) {
		a = txt(760, 75, "HEAVEN", 65);
		for (let j = 0; j < 5; j++) a += rect(160 + j * 120, 350 - j * 54, 120, 40, blue, ink, 3);
	}
	if (i === 20) a = txt(280, 220, "THINK", 80) + rect(520, 90, 330, 260, "none", ink, 6);
	if (i === 24) a = txt(500, 95, "5", 125) + line(180, 350, 820, 350, gray, 5);
	if (i === 26) a = circ(500, 220, 140, "none", ink, 5) + txt(500, 220, "CLOCK", 65) + arrow(500, 50, 0) + arrow(500, 390, 180);
	add(4, "word arrangement " + i, "What familiar phrase or expression does this visual represent?", ans, exp, a, a + rect(65, 45, 870, 350, "none", green, 6, 20), i < 8 ? 2 : 3);
});
for (let i = 0; i < 5; i++) {
	let angle = i * 45, actual = i % 2 === 0, trueAngle = 180 - angle, shown = actual ? trueAngle : trueAngle + 90, a = arrow(260, 215, angle) + txt(260, 345, "ORIGINAL") + line(500, 35, 500, 405, gray, 5) + arrow(740, 215, shown) + txt(740, 345, "REFLECTION");
	add(5, "vertical mirror", "Is the right arrow the exact mirror reflection of the left across the vertical line?", actual ? "Yes" : "No", `A vertical mirror reverses the horizontal component.`, a, arrow(260, 215, angle) + line(500, 35, 500, 405, gray, 5) + arrow(740, 215, trueAngle) + txt(740, 345, "TRUE REFLECTION"), 2);
}
for (let i = 0; i < 5; i++) {
	let angle = i * 45, turn = [
		90,
		180,
		270,
		90,
		180
	][i], a = arrow(500, 200, angle) + txt(500, 355, `ROTATE ${turn}° CLOCKWISE`);
	let final = (angle + turn) % 360, dirs = [
		"right",
		"down-right",
		"down",
		"down-left",
		"left",
		"up-left",
		"up",
		"up-right"
	];
	add(5, "rotation", "Which direction will the arrow point after the indicated clockwise rotation?", dirs[final / 45], `The starting arrow angle is ${angle}°, plus ${turn}°, giving ${final}°.`, a, arrow(500, 200, final) + txt(500, 355, dirs[final / 45].toUpperCase()), 2);
}
for (let i = 0; i < 5; i++) {
	let hour = [
		2,
		4,
		7,
		9,
		11
	][i], min = [
		15,
		30,
		45,
		0,
		30
	][i], a = circ(500, 218, 172, "white", ink, 5);
	for (let j = 1; j <= 12; j++) {
		let t = j * Math.PI / 6;
		a += txt(500 + 145 * Math.sin(t), 218 - 145 * Math.cos(t), j, 29);
	}
	let ha = (hour % 12 + min / 60) * Math.PI / 6, ma = min * Math.PI / 30;
	a += line(500, 218, 500 + 88 * Math.sin(ha), 218 - 88 * Math.cos(ha), ink, 12) + line(500, 218, 500 + 120 * Math.sin(ma), 218 - 120 * Math.cos(ma), blue, 7) + circ(500, 218, 9, ink);
	let answer = `${hour}:${String(min).padStart(2, "0")}`;
	add(5, "clock reflection", "Read the time on this clock (short hand = hour, long hand = minute).", answer, `The hour hand is near ${hour}, minute hand at ${min} minutes.`, a, a + txt(825, 218, answer, 60, green), 1);
}
for (let i = 0; i < 5; i++) {
	let moves = [
		[
			"↑",
			"→",
			"→",
			"↓"
		],
		[
			"→",
			"↑",
			"↑",
			"←"
		],
		[
			"↓",
			"↓",
			"→",
			"↑"
		],
		[
			"←",
			"↓",
			"→",
			"→"
		],
		[
			"↑",
			"←",
			"↓",
			"←"
		]
	][i], x = 2, y = 2;
	let a = "";
	for (let j = 0; j < 5; j++) for (let k = 0; k < 5; k++) a += rect(305 + k * 70, 35 + j * 70, 70, 70, "white", gray, 2) + txt(340 + k * 70, 70 + j * 70, `${String.fromCharCode(65 + k)}${j + 1}`, 24);
	a += circ(480, 210, 22, yellow, ink, 3);
	let p = "", px = 480, py = 210;
	for (let m of moves) {
		if (m === "↑") y--;
		if (m === "↓") y++;
		if (m === "→") x++;
		if (m === "←") x--;
		let nx = 340 + x * 70, ny = 70 + y * 70;
		p += line(px, py, nx, ny, red, 7);
		px = nx;
		py = ny;
	}
	a += txt(500, 420, moves.join("  "), 40);
	add(5, "grid movement", "Start at the yellow center. Follow the four arrows. Name the final cell.", `${String.fromCharCode(65 + x)}${y + 1}`, "Move one square per arrow, in sequence.", a, a + p + ring(px, py, 29), 2);
}
for (let i = 0; i < 5; i++) {
	let col = [
		0,
		1,
		2,
		3,
		1
	][i], row = [
		1,
		3,
		0,
		2,
		0
	][i], a = "";
	for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) a += rect(150 + k * 92, 35 + j * 92, 92, 92, "white", gray, 2) + txt(196 + k * 92, 81 + j * 92, `${String.fromCharCode(65 + k)}${j + 1}`, 25);
	a += circ(196 + col * 92, 81 + row * 92, 28, blue);
	a += line(334, 35, 334, 403, red, 5) + txt(750, 200, "MIRROR AXIS", 42);
	add(5, "mirror coordinates", "Reflect the dot across the red vertical axis through the center of the grid. What cell will contain the reflected dot?", `${String.fromCharCode(68 - col)}${row + 1}`, "Rows remain unchanged; columns reverse A↔D and B↔C.", a, a + ring(196 + (3 - col) * 92, 81 + row * 92, 37), 2);
}
for (let i = 0; i < 5; i++) {
	let block = 460 + i % 3 * 40, lamp = block + (i % 2 ? 1 : -1) * (160 + i * 20), a = circ(lamp, 85, 28, yellow, ink, 3) + line(lamp, 115, block, 260, gray, 4) + rect(block - 25, 260, 50, 95, blue) + line(130, 355, 870, 355, ink, 4);
	let dir = lamp < block ? "Right" : "Left";
	add(5, "shadow direction", "The yellow circle is a lamp. On which side of the upright block will the shadow extend along the floor?", dir, `The light is on the ${dir === "Right" ? "left" : "right"}; the shadow extends away from it.`, a, a + arrow(block + (dir === "Right" ? 110 : -110), 390, dir === "Right" ? 0 : 180, red), 2);
}
var common = [
	[
		"A closed box contains two red balls and no blue ones. Can you remove a blue ball without adding one?",
		"No",
		"The stipulated contents contain no blue ball."
	],
	[
		"A train leaves at noon and arrives ten minutes before noon on the same clock and date. How long was the trip if the clock is accurate and did not reset?",
		"Impossible",
		"Arrival precedes departure under the given conditions."
	],
	[
		"A recipe serves four and uses two eggs. How many eggs for eight identical servings?",
		"4",
		"Doubling the servings doubles ingredients."
	],
	[
		"If a room has three lit lamps and you switch one off, how many lamps remain in the room?",
		"3",
		"Switching off does not remove anything."
	],
	[
		"Two children each have exactly one sibling, and they are siblings of each other. How many children?",
		"2",
		"They are each other’s only sibling."
	],
	[
		"A square table has four corners. You cut no wood but cover one corner with a cloth. How many corners does the table have?",
		"4",
		"Covering a corner does not remove it."
	],
	[
		"A basket contains five oranges. You put two more inside but remove none. How many are now in the basket?",
		"7",
		"Five plus two."
	],
	[
		"A glass is half full of water. You pour out all the water. Is the glass half full of water?",
		"No",
		"It now contains no water."
	],
	[
		"You have exactly one pair of shoes. How many shoes are in the pair?",
		"2",
		"A pair has two shoes."
	],
	[
		"A clock is unplugged but its battery is working. Must it stop?",
		"No",
		"It can continue on battery power."
	],
	[
		"If every ticket costs $3, what is the cost of three tickets?",
		"$9",
		"3×3 = 9."
	],
	[
		"A person stands in a doorway with one foot inside and one outside. Are both feet inside?",
		"No",
		"One is outside."
	],
	[
		"A drawer has only socks. Can it contain a hat at the same time?",
		"No",
		"Only socks excludes hats."
	],
	[
		"An elevator moves from floor 4 to floor 1. How many floor intervals does it descend?",
		"3",
		"4→3→2→1."
	],
	[
		"One sealed empty envelope is placed inside another envelope. How many envelopes exist?",
		"2",
		"Both envelopes still exist."
	],
	[
		"A day has 24 hours. How many full 24-hour periods are in 72 hours?",
		"3",
		"72 divided by 24."
	],
	[
		"A person buys a book for $10, pays with $10 exactly, and there are no taxes or fees. What change is due?",
		"$0",
		"Exact payment."
	],
	[
		"Two identical empty cups are stacked. How many cups are present?",
		"2",
		"Stacking changes arrangement, not count."
	],
	[
		"A lamp casts a shadow of a ball on a wall. Does the shadow weigh the same as the ball?",
		"No",
		"A shadow is an area of reduced light, not a material object."
	],
	[
		"A calendar page is turned from Monday to Tuesday. How many days forward?",
		"1",
		"Tuesday follows Monday."
	],
	[
		"A sealed container has one liter of water. You shake it without opening or leaking it. How much water remains?",
		"1 liter",
		"No water entered or left."
	],
	[
		"You remove the wrapper from a chocolate bar. Are there now two chocolate bars?",
		"No",
		"The wrapper is not chocolate."
	],
	[
		"An empty parking lot has ten marked spaces. How many parked cars are there?",
		"0",
		"Empty means no cars are parked."
	],
	[
		"A group has 8 people. Everyone shakes hands with exactly one other person, making distinct pairs. How many pairs?",
		"4",
		"Eight people divided into pairs."
	],
	[
		"A bag contains three identical coins, each worth 25 cents. What is their total value?",
		"75 cents",
		"3×25 cents."
	]
];
{
	let a = rect(100, 100, 800, 235, "white", ink, 4, 20);
	for (let j = 0; j < 5; j++) {
		let x = 200 + j * 150;
		a += circ(x, 210, 55, j === 2 ? "white" : yellow, ink, 5);
		if (j !== 2) a += txt(x, 210, "ON", 30);
		else a += txt(x, 210, "OFF", 30);
	}
	add(6, "unlit objects remain", "One lamp is off. How many lamp outlines remain in the drawing?", 5, "Turning a lamp off does not remove its outline.", a, a + txt(500, 370, "4 on + 1 off = 5", 35, green), 2);
}
{
	let a = rect(180, 85, 640, 270, "#dbeafe", ink, 4, 20) + line(500, 85, 500, 355, red, 7) + circ(450, 160, 30, yellow) + rect(420, 195, 60, 105, blue) + rect(475, 205, 65, 25, blue) + circ(555, 230, 23, yellow);
	add(6, "threshold overlap", "The yellow small circle on the right is a ball. Is the entire illustrated person strictly left of the red divider?", "No", "The extended blue arm crosses the divider.", a, a + ring(515, 217, 35), 2);
}
{
	let a = rect(140, 95, 720, 250, "white", ink, 5, 12) + rect(170, 125, 660, 185, "#dbeafe", ink, 4, 8) + rect(200, 155, 600, 125, "#fef3c7", ink, 4, 4);
	add(6, "nested containers", "A closed box contains another closed box, which contains a third. How many boxes are pictured, including the outer one?", 3, "All three nested outlines represent distinct boxes.", a, a + txt(500, 375, "OUTER + MIDDLE + INNER = 3", 32, green), 2);
}
{
	let a = rect(100, 85, 800, 270, "white", ink, 4, 10) + line(170, 250, 830, 250, ink, 8) + circ(360, 245, 45, blue) + circ(640, 245, 45, yellow) + arrow(360, 110, 0) + arrow(640, 110, 0);
	add(6, "equal direction", "Both objects move right at exactly the same speed. Which object gets closer to the other?", "Neither", "Equal direction and equal speed preserve the distance between them.", a, a + line(405, 320, 595, 320, red, 5) + txt(500, 370, "DISTANCE UNCHANGED", 30, green), 3);
}
{
	let a = rect(160, 95, 680, 250, "white", ink, 4, 12) + txt(500, 135, "ALL VISIBLE SHAPES", 34);
	[
		"square",
		"circle",
		"triangle",
		"square",
		"circle"
	].forEach((v, i) => a += shape(v, 220 + i * 140, 245, 45, i % 2 ? yellow : blue));
	add(6, "negative count", "How many of the five shapes are NOT squares?", 3, "Two are squares, so three are not.", a, a + [
		1,
		2,
		4
	].map((i) => ring(220 + i * 140, 245, 58)).join(""), 2);
}
{
	let a = rect(200, 80, 600, 280, "#f1f5f9", ink, 4, 20) + circ(420, 220, 75, blue) + circ(580, 220, 75, yellow) + line(500, 80, 500, 360, gray, 4);
	add(6, "overlap versus touch", "Do the two filled circles touch? Assume the displayed outlines are exact.", "No", "Their center distance is 160 units and their radii sum to 150; there is a 10-unit gap.", a, a + line(495, 220, 505, 220, red, 10) + txt(500, 385, "10 unit gap", 30), 3);
}
{
	let a = rect(155, 85, 690, 270, "#fef3c7", ink, 4, 10) + txt(500, 125, "NO OBJECTS REMOVED", 34);
	for (let i = 0; i < 6; i++) a += rect(230 + i * 105, 185, 60, 90, i === 0 || i === 5 ? blue : gray, ink, 3, 5);
	add(6, "remaining objects", "If the two blue books are moved from the ends to the middle, how many books are still present?", 6, "Moving objects within the group changes position, not quantity.", a, a + txt(500, 330, "6 BOOKS", 33, green), 2);
}
{
	let a = rect(125, 90, 750, 250, "white", ink, 4, 10) + poly("180,300 180,130 400,130 400,300", "none", red, 6) + line(600, 130, 820, 130, blue, 7) + line(820, 130, 820, 300, blue, 7) + line(820, 300, 600, 300, blue, 7);
	add(6, "missing path", "Which colored outline is NOT a closed loop?", "Blue", "The red rectangle is closed. The blue three-sided path has a gap.", a, a + line(600, 130, 600, 300, green, 5), 2);
}
{
	let a = rect(150, 85, 700, 270, "#f1f5f9", ink, 4, 15);
	for (let i = 0; i < 4; i++) {
		let x = 265 + i * 155;
		a += rect(x - 50, 180, 100, 100, "white", ink, 4, 8) + circ(x, 230, 31, i === 2 ? yellow : blue);
	}
	add(6, "inside versus outside", "How many blue circles are OUTSIDE all four square outlines?", 0, "Every blue circle lies inside its own square.", a, a + txt(500, 330, "NONE OUTSIDE", 35, green), 2, ["none"]);
}
{
	let a = rect(155, 85, 690, 270, "#dbeafe", ink, 4, 12) + line(220, 220, 780, 220, ink, 5) + circ(320, 220, 40, yellow) + circ(500, 220, 40, blue) + circ(680, 220, 40, green);
	add(6, "relative reference", "If the middle blue object is removed, how many of the two remaining objects are in the middle of the remaining pair?", 0, "A pair has no single middle member.", a, a + txt(500, 330, "TWO OBJECTS • NO MIDDLE MEMBER", 32, green), 3, ["none"]);
}
common.slice(10).forEach(([q, a, e], i) => add(6, "common sense " + (i + 10), q, a, e, "", "", 2));
var wrong = [
	[
		"NO ENTRY",
		"→",
		"Arrow points into a marked no-entry lane."
	],
	[
		"PUSH ONLY",
		"PULL",
		"Handle label contradicts instruction."
	],
	[
		"MAX 3",
		"4",
		"Four objects exceed the stated maximum."
	],
	[
		"FILL TO LINE",
		"HIGH",
		"Liquid is above the marked line."
	],
	[
		"EXIT ←",
		"→",
		"The directional arrow disagrees with the exit sign."
	]
];
for (let i = 0; i < 5; i++) {
	let [label, detail, exp] = wrong[i];
	let a = rect(100, 60, 800, 320, "#e2e8f0", ink, 4, 15) + rect(170, 90, 660, 70, yellow) + txt(500, 125, label, 43);
	if (i === 0 || i === 4) a += arrow(500, 260, 0, blue);
	else if (i === 1) a += rect(370, 180, 260, 170, "white") + txt(500, 265, "PULL", 50);
	else if (i === 2) for (let j = 0; j < 4; j++) a += circ(290 + j * 140, 260, 48, blue);
	else a += rect(400, 180, 200, 170, "white") + rect(405, 205, 190, 140, blue) + line(400, 270, 600, 270, red, 6);
	add(7, "sign mismatch " + i, "What visible detail contradicts the instruction on the sign?", exp, exp, a, a + rect(190, 172, 620, 184, "none", red, 8, 16), 2, [detail]);
}
var scene = (mechanic, q, a, e, art, proof, aliases = []) => add(7, mechanic, q, a, e, art, art + proof, 2, aliases);
scene("checkout contradiction", "The sign applies to this purchase with no taxes or fees. What is wrong with the receipt?", "$9 should be $6", "The displayed offer is three items for $6.", rect(120, 45, 760, 350, "#e2e8f0", ink, 4, 15) + txt(500, 90, "SUPERMARKET • 3 FOR $6", 42) + rect(220, 165, 560, 174, "white", ink, 4, 9) + txt(500, 216, "3 ITEMS", 40) + txt(500, 285, "TOTAL $9", 52), ring(500, 285, 120), ["total should be $6", "$6"]);
scene("quiet room", "The speaker volume is not muted. What visibly contradicts the library sign?", "Speaker volume", "The speaker is set to 100% in a specified silent area.", rect(100, 75, 800, 285, "#fef3c7", ink, 4, 10) + txt(500, 115, "LIBRARY • SILENCE", 40) + rect(380, 165, 240, 150, "#fff", ink, 4, 12) + txt(500, 204, "SPEAKER", 36) + txt(500, 267, "🔊 100%", 55), ring(500, 265, 95), ["100% volume", "speaker"]);
{
	let a = rect(140, 75, 720, 285, "#dbeafe", ink, 4, 15) + txt(500, 115, "PARKING • ONE WAY →", 45);
	for (let j = 0; j < 3; j++) {
		let x = 275 + j * 230;
		a += rect(x - 75, 190, 150, 75, blue, ink, 4, 12) + circ(x - 48, 274, 15, ink) + circ(x + 48, 274, 15, ink) + arrow(x, 228, j === 1 ? 180 : 0, yellow) + txt(x, 325, j + 1, 32);
	}
	scene("lane traffic", "All three illustrated cars must face the direction of the one-way arrow. Which car violates the rule?", "2", "Car 2 faces left; the lane is rightward.", a, ring(505, 230, 90), ["car 2"]);
}
scene("shipping orientation", "Which detail contradicts the package handling label?", "Arrow points down", "The handling label requires the arrow to point upward.", rect(170, 65, 660, 310, "#e2e8f0", ink, 4, 15) + txt(500, 105, "FRAGILE • THIS SIDE UP", 36) + rect(340, 160, 320, 170, "#fde68a", ink, 4, 10) + arrow(500, 245, 90, red), ring(500, 245, 80), ["down arrow"]);
{
	let a = rect(130, 65, 740, 310, "#fef3c7", ink, 4, 15) + txt(500, 105, "TWO PLAYERS PER TABLE", 38);
	for (let j = 0; j < 3; j++) {
		let x = 250 + j * 250;
		a += rect(x - 75, 205, 150, 85, "#a7f3d0", ink, 4, 10);
		for (let k = 0; k < (j === 2 ? 3 : 2); k++) a += circ(x - 45 + k * 45, 165, 20, blue);
		a += txt(x, 330, j + 1, 32);
	}
	scene("restaurant seating", "Every table must have exactly two players. Which table has too many?", "3", "Table 3 shows three players.", a, ring(750, 165, 78), ["table 3"]);
}
scene("stockroom weight", "Which item is on the wrong shelf according to the sign?", "20 kg item", "The heavier 20 kg box is on the upper shelf.", rect(150, 65, 700, 310, "#e2e8f0", ink, 4, 10) + txt(500, 110, "SHELF • HEAVIEST ON BOTTOM", 34) + line(260, 210, 740, 210, ink, 7) + line(260, 335, 740, 335, ink, 7) + rect(400, 137, 200, 70, blue) + txt(500, 170, "20 kg", 38, "white") + rect(420, 265, 160, 67, yellow) + txt(500, 300, "5 kg", 35), ring(500, 170, 95), ["20 kg", "top box"]);
{
	let a = rect(120, 65, 760, 310, "#e2e8f0", ink, 4, 15) + txt(500, 110, "BICYCLE LANE • BICYCLES ONLY", 38);
	a += circ(285, 270, 55, "none", ink, 6) + circ(415, 270, 55, "none", ink, 6) + line(285, 270, 350, 175) + line(350, 175, 415, 270) + line(285, 270, 415, 270) + rect(570, 185, 185, 90, red, ink, 4, 15) + circ(610, 280, 20, ink) + circ(715, 280, 20, ink);
	scene("bike lane", "Which illustrated vehicle violates the posted lane rule?", "Car", "The red car is not a bicycle.", a, ring(660, 235, 112), ["red car"]);
}
scene("luggage allowance", "How many kilograms over the posted limit is this bag?", 2, "12 kg − 10 kg = 2 kg.", rect(150, 65, 700, 310, "#fef3c7", ink, 4, 12) + txt(500, 110, "LUGGAGE LIMIT • 10 kg", 40) + rect(330, 175, 340, 145, blue, ink, 4, 12) + rect(435, 143, 130, 32, "none", ink, 5, 5) + txt(500, 247, "12 kg", 60, "white"), ring(500, 247, 104), ["2 kg"]);
scene("elevator direction", "What does the lit arrow contradict?", "Up-only direction", "The arrow points down, while the sign says up only.", rect(150, 65, 700, 310, "#dbeafe", ink, 4, 12) + txt(500, 105, "ELEVATOR • UP ONLY", 42) + rect(365, 145, 270, 175, "white", ink, 4, 10) + arrow(500, 230, 90, red), ring(500, 230, 78), ["down arrow"]);
scene("recycling sorter", "Which shape is in the wrong compartment?", "Yellow square", "The square is on the circle-only side.", rect(120, 60, 760, 320, "#e2e8f0", ink, 4, 15) + txt(500, 105, "SORTING • CIRCLES LEFT / SQUARES RIGHT", 33) + line(500, 150, 500, 340, ink, 7) + shape("circle", 280, 225, 55, blue) + shape("square", 390, 225, 45, yellow) + shape("square", 680, 225, 55, blue), ring(390, 225, 60), ["square on left"]);
{
	let a = rect(120, 65, 760, 310, "#fff", ink, 4, 12) + txt(500, 100, "PARK • DOGS ON LEASHES", 40);
	for (let j = 0; j < 3; j++) {
		let x = 260 + j * 240;
		a += circ(x, 165, 20, blue) + line(x, 185, x, 255, ink, 7) + rect(x + 45, 260, 75, 37, yellow, ink, 3, 12) + circ(x + 110, 252, 18, yellow);
		if (j !== 1) a += line(x, 210, x + 65, 270, red, 3);
		a += txt(x + 45, 340, j + 1, 32);
	}
	scene("park leash rule", "Which numbered owner has a dog without a visible leash?", "2", "Only owner 2 has no connecting line.", a, ring(545, 245, 85), ["owner 2"]);
}
{
	let a = rect(180, 70, 640, 300, "#e2e8f0", ink, 4, 10) + txt(500, 110, "RECIPE • 2 EGGS", 42);
	for (let j = 0; j < 3; j++) a += `<ellipse cx="${360 + j * 140}" cy="240" rx="44" ry="63" fill="#fde68a" stroke="#111827" stroke-width="4"/>`;
	scene("kitchen recipe", "How many extra eggs are shown compared with the recipe?", 1, "Three illustrated eggs, two needed.", a, ring(640, 240, 69), ["one"]);
}
{
	let a = rect(120, 60, 760, 320, "white", ink, 4, 10) + txt(500, 105, "PAIRS MUST MATCH", 40);
	const sym = [
		"star",
		"circle",
		"triangle",
		"triangle",
		"diamond",
		"diamond"
	];
	for (let j = 0; j < 6; j++) {
		let x = 100 + j * 160;
		a += shape(sym[j], x, 220, 40, blue) + txt(x, 305, j + 1, 26);
	}
	scene("matching pairs", "The items are paired 1–2, 3–4 and 5–6. Which pair does not match?", "1 and 2", "The first pair contains a star and circle.", a, rect(45, 160, 270, 120, "none", red, 7), ["first pair"]);
}
scene("museum exhibit", "The red line represents a visitor’s finger reaching toward the exhibit. What is wrong with this scene?", "Finger touches exhibit", "The sign says not to touch, and the finger meets the exhibit.", rect(120, 65, 760, 310, "#e2e8f0", ink, 4, 10) + txt(500, 110, "MUSEUM • DO NOT TOUCH", 40) + rect(365, 180, 270, 110, "#fde68a", ink, 4, 12) + circ(500, 165, 40, blue) + line(690, 260, 520, 175, red, 12) + circ(520, 175, 12, red), ring(520, 175, 50), ["touching"]);
scene("refrigeration reading", "The thermometer is accurate. How many degrees above the maximum is the fridge?", 4, "8°C − 4°C = 4°C.", rect(170, 65, 660, 310, "#dbeafe", ink, 4, 12) + txt(500, 110, "FRIDGE • KEEP AT 4°C OR BELOW", 36) + rect(365, 165, 270, 158, "white", ink, 4, 10) + txt(500, 243, "8°C", 75, red), ring(500, 243, 100), ["4 degrees"]);
{
	let a = rect(130, 70, 740, 300, "#fef3c7", ink, 4, 10) + txt(500, 115, "BOARD GAME • MOVE EXACTLY 2 SPACES", 32);
	for (let j = 0; j < 6; j++) a += rect(145 + j * 120, 190, 120, 100, "white", ink, 3) + txt(205 + j * 120, 240, j + 1, 42);
	a += circ(205, 240, 29, blue) + arrow(385, 155, 0, red) + circ(565, 240, 29, yellow);
	scene("board movement", "Blue is the start and yellow is the landing spot. How many spaces too far did the player move?", 1, "From square 1 to square 4 is three spaces; allowed two.", a, rect(530, 195, 70, 88, "none", red, 7), ["one"]);
}
{
	let a = rect(150, 60, 700, 320, "#e2e8f0", ink, 4, 10) + txt(500, 105, "POST OFFICE • BOXES 1–4", 42);
	[
		1,
		2,
		2,
		4
	].forEach((v, j) => a += rect(190 + j * 160, 180, 130, 120, "white", ink, 3, 8) + txt(255 + j * 160, 240, v, 60));
	scene("mailbox sequence", "Which required box number is missing?", 3, "There is a duplicate 2 and no 3.", a, ring(575, 240, 68), ["box 3"]);
}
scene("outdoor checklist", "Which required item has not been checked off?", "Boots", "Boots are marked with an X.", rect(160, 70, 680, 300, "#dbeafe", ink, 4, 10) + txt(500, 112, "CHECKLIST: HAT • COAT • BOOTS", 38) + rect(200, 180, 600, 130, "white", ink, 3, 10) + txt(300, 245, "HAT ✓", 40) + txt(500, 245, "COAT ✓", 40) + txt(700, 245, "BOOTS ✕", 35), ring(700, 245, 83));
{
	let a = rect(160, 70, 680, 300, "#fef3c7", ink, 4, 10) + txt(500, 112, "CAKE • 4 EQUAL CANDLE GROUPS", 33);
	[
		2,
		2,
		3,
		2
	].forEach((n, j) => {
		let x = 240 + j * 175;
		a += rect(x - 65, 185, 130, 125, yellow, ink, 3, 8);
		for (let k = 0; k < n; k++) a += rect(x - 42 + k * 38, 150, 17, 65, red, ink, 2);
		a += txt(x, 338, j + 1, 26);
	});
	scene("birthday candles", "Which group of candles does not match the other three?", 3, "Group 3 contains three candles; the other groups have two.", a, ring(590, 190, 85), ["group 3"]);
}
scene("floor plan direction", "North is up. What direction does the displayed exit arrow actually indicate?", "West", "East is right; the arrow points left, west.", rect(160, 70, 680, 300, "#e2e8f0", ink, 4, 10) + txt(500, 112, "FLOOR PLAN • EXIT TO THE EAST", 34) + txt(500, 180, "N ↑", 38) + arrow(500, 260, 180, red) + txt(500, 340, "EXIT ARROW", 28), ring(440, 260, 56), ["left"]);
for (let i = 0; i < 5; i++) {
	let start = i + 2, step = i + 3, seq = Array.from({ length: 5 }, (_, j) => start + j * step), a = seq.slice(0, 4).map((n, j) => rect(55 + j * 190, 130, 165, 145, "#e0f2fe", ink, 4, 12) + txt(137 + j * 190, 205, n, 64)).join("") + rect(815, 130, 130, 145, yellow) + txt(880, 205, "?", 70);
	add(8, "constant difference", "What number completes the sequence if the same amount is added each time?", seq[4], `The difference is ${step}; ${seq[3]} + ${step} = ${seq[4]}.`, a, a + txt(880, 205, seq[4], 65, green), 1);
}
for (let i = 0; i < 5; i++) {
	let s = sh[i], t = sh[(i + 2) % 5], a = "";
	for (let j = 0; j < 6; j++) a += shape(j % 2 ? s : t, 100 + j * 145, 215, 46, j % 2 ? blue : yellow);
	a += txt(950, 215, "?", 60);
	add(8, "alternating outlines", "What shape comes next if the two shapes continue alternating?", t, `The pattern is ${t}, ${s}, repeated.`, a, a + shape(t, 950, 215, 35, yellow), 1);
}
for (let i = 0; i < 5; i++) {
	let start = i * 45, step = [
		90,
		45,
		180,
		135,
		270
	][i], a = "";
	for (let j = 0; j < 4; j++) a += arrow(130 + j * 225, 210, (start + step * j) % 360);
	a += txt(920, 210, "?", 65);
	let angle = (start + step * 4) % 360;
	add(8, "angle sequence", "What direction should the next arrow point? It rotates by the same angle every step.", [
		"right",
		"down-right",
		"down",
		"down-left",
		"left",
		"up-left",
		"up",
		"up-right"
	][angle / 45], `Each arrow rotates clockwise ${step}°.`, a, a + arrow(920, 210, angle, green), 3);
}
for (let i = 0; i < 5; i++) {
	let a = "", base = 2 + i;
	for (let j = 0; j < 4; j++) {
		let v = base + j;
		a += rect(70 + j * 225, 125, 185, 160, "white", ink, 4, 12) + txt(162 + j * 225, 173, v, 43) + txt(162 + j * 225, 235, v * v, 43, blue);
	}
	a += txt(950, 130, "?");
	add(8, "input-output square", `The lower number is the upper number multiplied by itself. What lower value belongs under ${base + 4}?`, (base + 4) ** 2, `Square ${base + 4} to obtain ${(base + 4) ** 2}.`, a, a + txt(500, 360, `${base + 4} × ${base + 4} = ${(base + 4) ** 2}`, 38, green), 2);
}
for (let i = 0; i < 5; i++) {
	let a = "", base = i + 1;
	for (let j = 0; j < 4; j++) {
		let n = base + j * 2, x = 120 + j * 225;
		a += rect(x - 79, 100, 158, 210, "white", gray, 3, 9);
		for (let k = 0; k < n; k++) a += circ(x - 45 + k % 3 * 45, 125 + Math.floor(k / 3) * 48, 12, blue, ink, 2);
	}
	a += txt(950, 200, "?", 62);
	add(8, "dot progression", "How many dots should the next panel contain if the increasing pattern continues?", base + 8, `Each panel gains two dots. The next has ${base + 8}.`, a, a + txt(895, 340, base + 8, 50, green), 2);
}
{
	let a = "", p = "";
	for (let j = 0; j < 8; j++) {
		let x = 150 + j % 4 * 230, y = 65 + Math.floor(j / 4) * 200;
		a += circ(x, y, 25, yellow, ink, 3) + rect(x - 27, y + 30, 54, 68, blue, ink, 3, 12);
		p += txt(x, y + 65, j + 1, 22, "white");
	}
	add(9, "family gathering seating", "Each illustrated guest needs a seat. How many seats are needed?", 8, "Eight guests, one seat each.", a, a + p, 1);
}
{
	let a = circ(500, 220, 150, "#fde68a", ink, 5);
	for (let i = 0; i < 8; i++) {
		let t = i * Math.PI / 4;
		a += line(500, 220, 500 + 150 * Math.cos(t), 220 + 150 * Math.sin(t), ink, 4);
	}
	a += poly("500,220 650,220 606,326", "white", "white", 1) + poly("500,220 606,326 500,370", "white", "white", 1);
	add(9, "pizza sharing", "A pizza was cut into eight equal slices. How many slices remain on the illustrated plate?", 6, "Two eighths are missing; six slices remain.", a, a + txt(500, 410, "8 − 2 = 6", 34, green), 1);
}
{
	let a = "";
	[
		"A",
		"B",
		"C",
		"D"
	].forEach((v, i) => {
		let x = 185 + i * 210;
		a += rect(x - 65, 125, 130, 150, blue) + rect(x - 75, 105, 150, 32, yellow) + txt(x, 320, v, 42);
		if (i !== 2) a += line(x, 105, x, 275, red, 15);
	});
	add(9, "gift wrapping", "Which labeled gift is missing its vertical ribbon?", "C", "Gift C has no ribbon running down its front.", a, a + ring(605, 205, 86), 1);
}
{
	let a = rect(130, 75, 740, 290, "#fde68a", ink, 5, 15);
	for (let x of [
		250,
		500,
		750
	]) a += circ(x, 140, 48, "white") + circ(x, 300, 48, "white");
	a += circ(500, 140, 18, blue) + circ(250, 300, 18, blue) + circ(750, 300, 18, blue);
	add(9, "table setting", "Each blue dot marks a plate already set. How many empty plates still need a serving?", 3, "Three of the six plates have no blue dot.", a, a + ring(250, 140, 56) + ring(750, 140, 56) + ring(500, 300, 56), 1);
}
{
	let a = txt(500, 50, "FAMILY MOVIE", 42) + rect(160, 100, 680, 270, "#dbeafe", ink, 4, 20);
	[
		"X",
		"X",
		"O",
		"X",
		"O",
		"O",
		"X",
		"X"
	].forEach((v, i) => {
		let x = 200 + i * 85;
		a += rect(x, 190, 70, 80, v === "O" ? green : gray, ink, 3, 8) + txt(x + 35, 230, v, 40, "white");
	});
	add(9, "movie seating", "O = empty seat. X = occupied. How many adjacent empty seats are available together in the longest group?", 2, "Only seats five and six are consecutive empty seats.", a, a + rect(535, 182, 163, 96, "none", red, 7, 12), 2);
}
{
	let a = rect(190, 80, 620, 300, "#e2e8f0", ink, 4, 20);
	a += txt(500, 130, "GAME NIGHT", 45) + txt(500, 205, "6:30 PM", 70) + txt(500, 295, "STARTS 45 MINUTES LATER", 33);
	add(9, "family event schedule", "The displayed time is now. What time does game night start?", "7:15 PM", "Add 30 minutes to reach 7:00, then another 15.", a, a + txt(500, 350, "7:15 PM", 36, green), 2, ["7:15"]);
}
{
	let a = "";
	[
		"B",
		"A",
		"N",
		"A",
		"N",
		"A",
		"S"
	].forEach((s, i) => {
		a += rect(88 + i * 122, 160, 108, 108, i % 2 ? yellow : "#111827", ink, 3, 8) + txt(142 + i * 122, 214, s, 58, i % 2 ? ink : "white");
	});
	add(9, "Word tiles", "How many of the tiles show the letter A?", 3, "The second, fourth and sixth tiles show A.", a, a + [
		1,
		3,
		5
	].map((i) => ring(142 + i * 122, 214, 62)).join(""), 1);
}
{
	let a = rect(110, 80, 330, 280, "#fde68a", ink, 4, 12) + rect(560, 80, 330, 280, "#dbeafe", ink, 4, 12);
	for (let i = 0; i < 5; i++) a += circ(180 + i % 3 * 95, 155 + Math.floor(i / 3) * 110, 25, red);
	for (let i = 0; i < 3; i++) a += circ(630 + i * 95, 180, 25, red);
	add(9, "snack bowls", "Move one snack from the fuller bowl to the other. How many snacks will each bowl have?", 4, "Five and three become four and four.", a, a + arrow(500, 220, 0, green) + txt(500, 400, "4 and 4", 35), 2);
}
{
	let a = rect(250, 55, 500, 330, "#fff", ink, 4, 20) + txt(500, 105, "FAMILY PHOTO", 33);
	for (let i = 0; i < 4; i++) a += circ(350 + i * 100, 190, 35, blue) + rect(320 + i * 100, 230, 60, 95, yellow);
	let p = rect(550, 150, 100, 180, "none", red, 7);
	add(9, "photo composition", "Counting from the left, which person is second from the right?", 3, "With four people, second from right is number three from the left.", a, a + p, 1, ["third"]);
}
{
	let a = rect(115, 75, 770, 285, "white", ink, 4, 14);
	[
		"8",
		"12",
		"7",
		"9"
	].forEach((v, j) => {
		a += txt(225 + j * 185, 145, `PLAYER ${j + 1}`, 27) + txt(225 + j * 185, 235, v, 75, blue);
	});
	add(9, "scoreboard reading", "Which player is exactly three points below Player 2?", "Player 4", "Player 2 has 12; 12−3=9, Player 4.", a, a + ring(780, 235, 60), 2, ["4"]);
}
{
	let a = txt(500, 185, "NOON", 120) + line(500, 90, 500, 300, red, 5);
	add(10, "sudden symmetry", "Which four-letter word is displayed? Spell it backward.", "NOON", "NOON reads the same backward.", a, a + txt(500, 340, "N O O N", 52, green), 1);
}
{
	let a = shape("triangle", 250, 220, 92, yellow) + shape("square", 500, 220, 92, blue) + shape("diamond", 750, 220, 92, green);
	add(10, "sudden perimeter", "How many corners do these three outlines have in total?", 11, "3+4+4=11.", a, a + txt(500, 390, "3 + 4 + 4 = 11", 35, red), 2);
}
{
	let a = txt(250, 130, "LEFT", 62) + txt(750, 130, "RIGHT", 62) + arrow(500, 260, 180);
	add(10, "sudden literal direction", "Ignore all words. Which way does the arrow point?", "Left", "The tip is on the left.", a, a + ring(440, 260, 51), 1);
}
{
	let a = rect(140, 85, 720, 270, "white", ink, 5, 12) + txt(500, 150, "4  8  12  16  21", 65) + txt(500, 290, "+4 RULE", 48, blue);
	add(10, "sudden arithmetic anomaly", "Which number breaks the stated +4 pattern?", "21", "The fifth number should be 20.", a, a + ring(760, 150, 48), 2);
}
{
	let a = "";
	for (let i = 0; i < 4; i++) {
		let x = 200 + i * 200;
		a += circ(x, 218, 73, "#dbeafe") + txt(x, 218, [
			"N",
			"E",
			"S",
			"W"
		][i], 67);
	}
	add(10, "sudden compass", "What compass direction is opposite the first labeled circle?", "S", "North is opposite South.", a, a + ring(600, 218, 83), 1, ["South"]);
}
{
	let a = rect(230, 100, 540, 240, "#fef3c7", ink, 4, 15) + txt(500, 220, "1  1  2  3  5", 68);
	add(10, "sudden recurrence", "Each term after the first two equals the sum of its previous two. What is next?", "8", "3+5=8.", a, a + txt(500, 375, "3 + 5 = 8", 35, green), 2);
}
{
	let a = rect(290, 80, 420, 280, "white", ink, 5) + line(500, 80, 500, 360) + line(290, 220, 710, 220);
	add(10, "sudden rectangles", "How many individual rectangular regions are formed, ignoring combinations?", 4, "The two crossing lines divide the rectangle into four regions.", a, a + [
		[395, 150],
		[605, 150],
		[395, 290],
		[605, 290]
	].map(([x, y], i) => txt(x, y, i + 1, 58, red)).join(""), 2);
}
add(10, "sudden reversed order", "Read the four letters from right to left. What word do they form?", "POTS", "P-O-T-S.", txt(500, 190, "S T O P", 110) + txt(500, 310, "READ RIGHT TO LEFT", 37), txt(500, 220, "P O T S", 120, green), 1);
{
	let a = arrow(280, 210, 0) + arrow(500, 210, 90) + arrow(720, 210, 180);
	add(10, "sudden orientation", "How many displayed arrow tips point horizontally?", 2, "The first points right and the third points left.", a, a + ring(280, 210, 72) + ring(720, 210, 72), 1);
}
{
	let a = txt(500, 80, "FIND THE ODD ONE", 32);
	[
		"12",
		"24",
		"36",
		"49",
		"60"
	].forEach((v, i) => a += rect(65 + i * 188, 150, 165, 120, "white", ink, 4, 10) + txt(147 + i * 188, 210, v, 60));
	add(10, "sudden parity", "Which number is not even?", 49, "49 is odd.", a, a + ring(711, 210, 66), 1);
}
{
	let a = circ(500, 215, 140, "#dbeafe", ink, 5) + line(360, 215, 640, 215, red, 6) + line(500, 75, 500, 355, red, 6);
	add(10, "sudden quadrant", "Into how many equal quarter-circle regions do the two red diameters divide the circle?", 4, "One horizontal and one vertical diameter make four equal quadrants.", a, a + [
		[435, 150],
		[565, 150],
		[435, 280],
		[565, 280]
	].map(([x, y], i) => txt(x, y, i + 1, 32, green)).join(""), 2);
}
{
	let a = rect(200, 130, 210, 160, yellow) + rect(410, 130, 210, 160, blue) + rect(620, 130, 190, 160, green);
	add(10, "sudden adjacency", "Which filled rectangle touches BOTH other rectangles?", "Middle blue rectangle", "The middle rectangle shares an edge with both neighbors.", a, a + rect(410, 130, 210, 160, "none", red, 8), 1, ["middle", "blue"]);
}
{
	let a = txt(500, 220, "M A T H", 112) + txt(500, 330, "A is 2nd", 35, gray);
	add(10, "sudden letter position", "Which letter is third from the right?", "A", "From the right: H, T, A.", a, a + ring(435, 220, 50), 2);
}
{
	let a = rect(300, 110, 400, 220, "white", ink, 4, 10) + txt(500, 175, "8", 95, blue) + txt(500, 280, "7", 95, red);
	add(10, "sudden position", "Which digit is printed below the other?", "7", "The seven is below the eight.", a, a + ring(500, 280, 56), 1);
}
{
	let a = txt(500, 65, "EACH SMALL BOX = 1 POINT", 34);
	for (let i = 0; i < 9; i++) a += rect(165 + i * 75, 180, 62, 62, i % 3 === 0 ? yellow : blue, ink, 3);
	add(10, "sudden grouping", "How many yellow boxes and blue boxes are there combined?", 9, "Three yellow, six blue, nine total.", a, a + txt(500, 340, "3 + 6 = 9", 38, green), 1);
}
// src/games/thinktwice/rules.ts
/**
* Think Twice, 2–4 players.
*
* One observation or trick puzzle at a time, usually a picture. Everyone may type
* one answer while the clock runs:
* - First right answer scores the puzzle's value (100, 200 or 300).
* - Wrong: lose half the value and sit out the rest of that puzzle.
* - "Pass" gives up on the puzzle. When everyone still in has passed or missed,
*   or the clock runs out, the answer is shown and nobody scores.
* Puzzles get harder through the match; the last one is worth double. A tie at
* the end goes to sudden-death puzzles for the tied leaders.
*/
/** Numbers under each tile of the split-word puzzles, so the answer buttons can name a tile without showing its letters. */
var TILE_RECT = /<rect x="(\d+)" y="(\d+)" width="(\d+)" height="(\d+)"/g;
function numberTiles(svg) {
	if (!svg) return svg;
	const labels = [...svg.matchAll(TILE_RECT)].map(([, x, y, w, h], i) => `<text x="${Number(x) + Number(w) / 2}" y="${Number(y) + Number(h) + 42}" text-anchor="middle" font-family="Arial,sans-serif" font-weight="700" font-size="34" fill="#475569">${i + 1}</text>`).join("");
	return svg.replace(/<\/svg>$/, `${labels}</svg>`);
}
var PUZZLES$1 = bank.map((p) => p.mechanic.startsWith("split word") ? {
	...p,
	art: numberTiles(p.art),
	reveal: numberTiles(p.reveal)
} : p);
var VALUE = [
	0,
	100,
	200,
	300
];
var puzzleOf$1 = (s) => PUZZLES$1[s.deck[s.idx]];
var isSudden = (s) => s.idx >= s.total;
var isLast = (s) => s.idx === s.total - 1;
var valueOf$1 = (s) => VALUE[puzzleOf$1(s).difficulty] * (isLast(s) ? 2 : 1);
var NUMBERS = [
	"zero",
	"one",
	"two",
	"three",
	"four",
	"five",
	"six",
	"seven",
	"eight",
	"nine",
	"ten",
	"eleven",
	"twelve",
	"thirteen",
	"fourteen",
	"fifteen",
	"sixteen",
	"seventeen",
	"eighteen",
	"nineteen",
	"twenty"
];
/** norm, with number words turned into digits ("three" → "3"). */
var clean = (t) => norm$1(t).split(" ").map((w) => NUMBERS.includes(w) ? String(NUMBERS.indexOf(w)) : w).join(" ");
function accepted(p) {
	return [...new Set([p.answer, ...p.aliases].map(clean).filter(Boolean))];
}
var plain = (...xs) => xs.map((x) => ({
	label: x,
	value: x
}));
var numbered = (word, n) => Array.from({ length: n }, (_, i) => ({
	label: `${word} ${i + 1}`,
	value: String(i + 1)
}));
var DIRECTIONS = plain("Up", "Up-right", "Right", "Down-right", "Down", "Down-left", "Left", "Up-left");
var COMPASS = plain("North", "East", "South", "West");
var AB_EQUAL = plain("A", "B", "Equal");
/** Answers to the five sign puzzles; each one's choices are all five. */
var SIGN_ANSWERS = PUZZLES$1.filter((q) => q.mechanic.startsWith("sign mismatch")).map((q) => q.answer);
var WHATS_WRONG = {
	"checkout contradiction": [
		"$9 should be $6",
		"It should cost $3",
		"Nothing is wrong"
	],
	"quiet room": [
		"Speaker volume",
		"The sign is upside down",
		"Nothing is wrong"
	],
	"shipping orientation": [
		"Arrow points down",
		"The box is too big",
		"Nothing is wrong"
	],
	"elevator direction": [
		"Up-only direction",
		"The floor number",
		"Nothing"
	],
	"museum exhibit": [
		"Finger touches exhibit",
		"The exhibit is missing",
		"Nothing is wrong"
	]
};
/** One button per tile, named by the number printed under it (never by its letters). */
function tiles(p) {
	const n = [...p.art.matchAll(TILE_RECT)].length;
	return Array.from({ length: n }, (_, i) => ({
		label: `Tile ${i + 1}`,
		value: `Tile ${i + 1}`
	}));
}
/**
* Puzzles with a short list of possible answers are answered by tapping, not typing.
* Returns null for puzzles that need a typed answer (numbers, phrases, grid cells).
*/
function choicesOf(p) {
	const kind = p.mechanic.replace(/\s*\d+$/, "");
	if (kind === "sign mismatch") return plain(...SIGN_ANSWERS);
	const wrong = WHATS_WRONG[kind];
	if (wrong) return plain(...wrong);
	if (/^(yes|no)$/i.test(p.answer)) return plain("Yes", "No");
	switch (kind) {
		case "shadow direction":
		case "sudden literal direction": return plain("Left", "Right");
		case "rotation":
		case "angle sequence": return DIRECTIONS;
		case "embedded direction": return plain("North", "South", "East", "West", "Up", "Down");
		case "alternating outlines": return plain("Circle", "Square", "Triangle", "Diamond", "Star");
		case "arrow length illusion":
		case "relative circle size":
		case "perspective rectangle": return AB_EQUAL;
		case "orientation size": return plain("Larger", "Smaller", "Same size");
		case "parallel line illusion": return plain("Converge", "Diverge", "Parallel");
		case "equal direction": return plain("Blue", "Yellow", "Neither");
		case "missing path": return plain("Red", "Blue");
		case "upside-down letter": return plain("A", "V", "T", "L", "X");
		case "split word": return tiles(p);
		case "lane traffic": return numbered("Car", 3);
		case "restaurant seating": return numbered("Table", 3);
		case "park leash rule": return numbered("Owner", 3);
		case "mailbox sequence": return numbered("Box", 4);
		case "birthday candles": return numbered("Group", 4);
		case "scoreboard reading": return plain("Player 1", "Player 2", "Player 3", "Player 4");
		case "photo composition": return [
			"1st",
			"2nd",
			"3rd",
			"4th"
		].map((label, i) => ({
			label: `${label} from left`,
			value: String(i + 1)
		}));
		case "matching pairs": return plain("1 and 2", "3 and 4", "5 and 6");
		case "gift wrapping": return plain("A", "B", "C", "D");
		case "outdoor checklist": return plain("Hat", "Coat", "Boots");
		case "recycling sorter": return plain("Blue circle", "Yellow square", "Blue square");
		case "bike lane": return plain("Bicycle", "Car");
		case "stockroom weight": return plain("20 kg item", "5 kg item");
		case "floor plan direction":
		case "sudden compass": return COMPASS;
		case "sudden adjacency": return plain("Left yellow rectangle", "Middle blue rectangle", "Right green rectangle");
		case "sudden position": return plain("7", "8");
		default: return null;
	}
}
function isRight$1(p, text) {
	const g = clean(text);
	if (choicesOf(p)) return accepted(p).includes(g);
	if (!g || / or /.test(` ${g} `)) return false;
	return accepted(p).some((a) => {
		if (g === a || g.replace(/ /g, "") === a.replace(/ /g, "")) return true;
		if (/^\d+$/.test(g) && a.split(" ")[0] === g && !/\d/.test(a.split(" ").slice(1).join(" "))) return true;
		if (a.length >= 5 && !/\d/.test(a) && editDistance$1(g, a) <= (a.length >= 9 ? 2 : 1)) return true;
		return a.length >= 4 && g.split(" ").length <= a.split(" ").length + 4 && ` ${g} `.includes(` ${a} `);
	});
}
/** Main puzzles easiest first; then sudden-death puzzles. */
function buildDeck(total, rng) {
	const seen = /* @__PURE__ */ new Set();
	const main = shuffle$2(PUZZLES$1.map((_, i) => i).filter((i) => !PUZZLES$1[i].sudden), rng).filter((i) => {
		const q = PUZZLES$1[i];
		const key = [
			2,
			4,
			6
		].includes(q.cat) ? q.id : `${q.cat} ${q.mechanic.replace(/\s*\d+$/, "")}`;
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
	const easy = main.filter((i) => PUZZLES$1[i].difficulty === 1);
	const mid = main.filter((i) => PUZZLES$1[i].difficulty === 2);
	const hard = main.filter((i) => PUZZLES$1[i].difficulty === 3);
	const third = Math.round(total / 3);
	const match = [
		...easy.slice(0, third),
		...mid.slice(0, total - 2 * third),
		...hard.slice(0, third)
	];
	const sudden = shuffle$2(PUZZLES$1.map((_, i) => i).filter((i) => PUZZLES$1[i].sudden), rng);
	return [...match, ...sudden];
}
function createState$13(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Think Twice needs 2–4 players");
	const total = THINK_COUNTS.includes(options.puzzles) ? options.puzzles : 8;
	const seats = Array.from({ length: players }, (_, i) => i);
	return {
		players,
		deck: buildDeck(total, rng),
		total,
		idx: 0,
		inPlay: seats,
		out: [],
		passed: [],
		misses: [],
		scores: seats.map(() => 0),
		last: null,
		result: { kind: "playing" }
	};
}
var waiting$1 = (s) => s.inPlay.filter((i) => !s.out.includes(i) && !s.passed.includes(i));
function leaders(scores, among) {
	const best = Math.max(...among.map((i) => scores[i]));
	return among.filter((i) => scores[i] === best);
}
function finish$3(s, winner, gain, events) {
	const p = puzzleOf$1(s);
	const scores = s.scores.map((n, i) => i === winner ? n + gain : n);
	const last = {
		puzzle: s.deck[s.idx],
		winner,
		gain,
		misses: s.misses,
		penalty: valueOf$1(s) / 2,
		sudden: isSudden(s),
		last: isLast(s)
	};
	events.push({
		kind: "solved",
		seat: winner ?? void 0,
		answer: p.answer
	});
	const idx = s.idx + 1;
	const base = {
		...s,
		scores,
		last,
		idx,
		out: [],
		passed: [],
		misses: []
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
function canMove$5(s, seat) {
	return s.result.kind === "playing" && waiting$1(s).includes(seat);
}
function legalMoves$9(s, seat) {
	return canMove$5(s, seat) ? [{
		kind: "pass",
		at: s.idx
	}, {
		kind: "answer",
		text: puzzleOf$1(s).answer,
		at: s.idx
	}] : [];
}
function applyMove$15(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!canMove$5(state, seat)) throw new Error(state.out.includes(seat) ? "You are out for this puzzle." : "Wait for the next puzzle.");
	if (move?.at !== void 0 && move.at !== state.idx) throw new Error("Too late: that one has moved on.");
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
			state: waiting$1(s).length === 0 ? finish$3(s, null, 0, events) : s,
			events
		};
	}
	if (move?.kind !== "answer" || typeof move.text !== "string" || !move.text.trim()) throw new Error("Type an answer.");
	const text = move.text.trim().slice(0, 80);
	const value = valueOf$1(state);
	if (isRight$1(puzzleOf$1(state), text)) return {
		state: finish$3(state, seat, value, events),
		events
	};
	const s = {
		...state,
		scores: state.scores.map((n, i) => i === seat ? n - value / 2 : n),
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
		state: waiting$1(s).length === 0 ? finish$3(s, null, 0, events) : s,
		events
	};
}
/** Time is up: show the answer, nobody scores. */
function onTimeout$12(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	return {
		state: finish$3(state, null, 0, events),
		events
	};
}
/** The computer spots it sometimes, less often on harder puzzles. */
function chooseMove$10(s, _seat, level, rng) {
	const d = puzzleOf$1(s).difficulty;
	const odds = ACCURACY[level] - (d - 1) * .09;
	return rng() < odds ? {
		kind: "answer",
		text: puzzleOf$1(s).answer,
		at: s.idx
	} : {
		kind: "pass",
		at: s.idx
	};
}
var thinkRules = {
	id: "thinktwice",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (players, options, rng) => createState$13(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? waiting$1(s)[0] ?? null : null,
	canMove: canMove$5,
	turnKey: (s) => String(s.idx),
	legalMoves: legalMoves$9,
	applyMove: (s, seat, move) => applyMove$15(s, seat, move),
	onTimeout: (s) => onTimeout$12(s),
	status: (s) => s.result,
	chooseMove: chooseMove$10
};
// src/games/tug/puzzles.ts
/** Tug of War puzzles, generated from the family puzzle bank. A picture n of pack p is /pics/p/n.webp. */
var TUG_TYPES = [
	["rebus", "Rebus"],
	["spell", "Fix the Spelling"],
	["photo", "Name the Photo"],
	["emoji", "Emoji Decode"],
	["scramble", "Unscramble"],
	["vowels", "Missing Vowels"],
	["pattern", "Number Pattern"]
];
/** [type, level 1–3, answer, also right, shown text, picture, category] */
var TUG_PUZZLES = [
	[
		"rebus",
		1,
		"Drake",
		[],
		"",
		"p-puzzles/0",
		""
	],
	[
		"rebus",
		2,
		"Billie Eilish",
		["Billie"],
		"",
		"p-puzzles/1",
		""
	],
	[
		"rebus",
		1,
		"Cardi B",
		[],
		"",
		"p-puzzles/2",
		""
	],
	[
		"rebus",
		2,
		"Post Malone",
		[],
		"",
		"p-puzzles/3",
		""
	],
	[
		"rebus",
		1,
		"Snoop Dogg",
		[],
		"",
		"p-puzzles/4",
		""
	],
	[
		"rebus",
		1,
		"Chris Rock",
		[],
		"",
		"p-puzzles/5",
		""
	],
	[
		"rebus",
		2,
		"Will Smith",
		[],
		"",
		"p-puzzles/6",
		""
	],
	[
		"rebus",
		1,
		"Jay-Z",
		["Jay Z"],
		"",
		"p-puzzles/7",
		""
	],
	[
		"rebus",
		2,
		"Beyoncé",
		["Beyonce"],
		"",
		"p-puzzles/8",
		""
	],
	[
		"rebus",
		1,
		"Ice Cube",
		[],
		"",
		"p-puzzles/9",
		""
	],
	[
		"rebus",
		2,
		"Justin Bieber",
		[],
		"",
		"p-puzzles/10",
		""
	],
	[
		"rebus",
		1,
		"Ice-T",
		["Ice T"],
		"",
		"p-puzzles/11",
		""
	],
	[
		"rebus",
		3,
		"Druski",
		[],
		"",
		"p-puzzles/12",
		""
	],
	[
		"rebus",
		2,
		"Lil Wayne",
		[],
		"",
		"p-puzzles/13",
		""
	],
	[
		"rebus",
		2,
		"Nicki Minaj",
		[],
		"",
		"p-puzzles/14",
		""
	],
	[
		"rebus",
		1,
		"21 Savage",
		[],
		"",
		"p-puzzles/15",
		""
	],
	[
		"rebus",
		3,
		"Metro Boomin",
		[],
		"",
		"p-puzzles/16",
		""
	],
	[
		"rebus",
		1,
		"Eminem",
		[],
		"",
		"p-puzzles/17",
		""
	],
	[
		"rebus",
		2,
		"Ice Spice",
		[],
		"",
		"p-puzzles/18",
		""
	],
	[
		"rebus",
		2,
		"Lil Baby",
		[],
		"",
		"p-puzzles/19",
		""
	],
	[
		"rebus",
		2,
		"Future",
		[],
		"",
		"p-puzzles/20",
		""
	],
	[
		"rebus",
		2,
		"Lil Yachty",
		[],
		"",
		"p-puzzles/21",
		""
	],
	[
		"rebus",
		2,
		"Kendrick Lamar",
		["Kendrick"],
		"",
		"p-puzzles/23",
		""
	],
	[
		"rebus",
		2,
		"Touch grass",
		[],
		"",
		"p-puzzles/24",
		""
	],
	[
		"rebus",
		2,
		"Rent free",
		[],
		"",
		"p-puzzles/25",
		""
	],
	[
		"rebus",
		2,
		"Slay",
		[],
		"",
		"p-puzzles/26",
		""
	],
	[
		"rebus",
		3,
		"Rizz",
		[],
		"",
		"p-puzzles/27",
		""
	],
	[
		"rebus",
		2,
		"Brainrot",
		["Brain rot"],
		"",
		"p-puzzles/28",
		""
	],
	[
		"rebus",
		2,
		"Let him cook",
		["Let 'em cook"],
		"",
		"p-puzzles/29",
		""
	],
	[
		"rebus",
		1,
		"No cap",
		[],
		"",
		"p-puzzles/30",
		""
	],
	[
		"rebus",
		1,
		"GOAT",
		["Greatest of All Time"],
		"",
		"p-puzzles/31",
		""
	],
	[
		"rebus",
		1,
		"I understand",
		["Understand"],
		"",
		"p-puzzles/32",
		""
	],
	[
		"rebus",
		1,
		"Mind over matter",
		[],
		"",
		"p-puzzles/33",
		""
	],
	[
		"rebus",
		1,
		"Reading between the lines",
		["Read between the lines"],
		"",
		"p-puzzles/34",
		""
	],
	[
		"rebus",
		1,
		"Head over heels",
		[],
		"",
		"p-puzzles/35",
		""
	],
	[
		"rebus",
		2,
		"Once upon a time",
		[],
		"",
		"p-puzzles/36",
		""
	],
	[
		"rebus",
		1,
		"Tricycle",
		[],
		"",
		"p-puzzles/37",
		""
	],
	[
		"rebus",
		2,
		"Travel overseas",
		["Travel over seas"],
		"",
		"p-puzzles/38",
		""
	],
	[
		"rebus",
		1,
		"Crossroads",
		["Crossroad"],
		"",
		"p-puzzles/39",
		""
	],
	[
		"rebus",
		1,
		"About face",
		[],
		"",
		"p-puzzles/40",
		""
	],
	[
		"rebus",
		2,
		"Split level",
		["Split-level"],
		"",
		"p-puzzles/41",
		""
	],
	[
		"rebus",
		1,
		"Coffee break",
		[],
		"",
		"p-puzzles/42",
		""
	],
	[
		"rebus",
		1,
		"Scrambled eggs",
		[],
		"",
		"p-puzzles/43",
		""
	],
	[
		"rebus",
		2,
		"One in a million",
		[],
		"",
		"p-puzzles/44",
		""
	],
	[
		"rebus",
		2,
		"Made in China",
		[],
		"",
		"p-puzzles/45",
		""
	],
	[
		"rebus",
		2,
		"He's beside himself",
		["Beside himself"],
		"",
		"p-puzzles/46",
		""
	],
	[
		"rebus",
		3,
		"Robin Hood",
		[],
		"",
		"p-puzzles/47",
		""
	],
	[
		"rebus",
		2,
		"Get it together",
		[],
		"",
		"p-puzzles/48",
		""
	],
	[
		"rebus",
		1,
		"History repeats itself",
		[],
		"",
		"p-puzzles/49",
		""
	],
	[
		"rebus",
		2,
		"Paradise",
		["Pair of dice"],
		"",
		"p-puzzles/50",
		""
	],
	[
		"rebus",
		3,
		"Paradox",
		["Pair of docs"],
		"",
		"p-puzzles/51",
		""
	],
	[
		"rebus",
		1,
		"Big deal",
		[],
		"",
		"p-puzzles/52",
		""
	],
	[
		"rebus",
		2,
		"Walk in the park",
		["A walk in the park"],
		"",
		"p-puzzles/53",
		""
	],
	[
		"rebus",
		2,
		"Just between you and me",
		["Between you and me"],
		"",
		"p-puzzles/54",
		""
	],
	[
		"rebus",
		2,
		"You're under arrest",
		["Under arrest"],
		"",
		"p-puzzles/55",
		""
	],
	[
		"rebus",
		2,
		"Six feet underground",
		["Six feet under"],
		"",
		"p-puzzles/56",
		""
	],
	[
		"rebus",
		1,
		"Man overboard",
		[],
		"",
		"p-puzzles/57",
		""
	],
	[
		"rebus",
		3,
		"Misunderstood",
		[],
		"",
		"p-puzzles/58",
		""
	],
	[
		"rebus",
		2,
		"Feeling under the weather",
		["Under the weather"],
		"",
		"p-puzzles/59",
		""
	],
	[
		"rebus",
		2,
		"Long underwear",
		[],
		"",
		"p-puzzles/60",
		""
	],
	[
		"rebus",
		3,
		"Three degrees below zero",
		["3 degrees below zero"],
		"",
		"p-puzzles/61",
		""
	],
	[
		"rebus",
		2,
		"Hole in one",
		["Hole-in-one"],
		"",
		"p-puzzles/62",
		""
	],
	[
		"rebus",
		1,
		"Downtown",
		[],
		"",
		"p-puzzles/63",
		""
	],
	[
		"rebus",
		1,
		"Square meal",
		[],
		"",
		"p-puzzles/64",
		""
	],
	[
		"rebus",
		3,
		"Mixed feelings",
		[],
		"",
		"p-puzzles/65",
		""
	],
	[
		"rebus",
		2,
		"Little League",
		[],
		"",
		"p-puzzles/66",
		""
	],
	[
		"pattern",
		2,
		"42",
		[],
		"2, 6, 12, 20, 30, ?",
		"",
		""
	],
	[
		"pattern",
		1,
		"13",
		[],
		"1, 1, 2, 3, 5, 8, ?",
		"",
		""
	],
	[
		"pattern",
		1,
		"243",
		[],
		"3, 9, 27, 81, ?",
		"",
		""
	],
	[
		"pattern",
		1,
		"36",
		[],
		"1, 4, 9, 16, 25, ?",
		"",
		""
	],
	[
		"pattern",
		1,
		"13",
		[],
		"2, 3, 5, 7, 11, ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"22",
		[],
		"1, 2, 4, 7, 11, 16, ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"6.25",
		[],
		"100, 50, 25, 12.5, ?",
		"",
		""
	],
	[
		"pattern",
		1,
		"J",
		[],
		"J, F, M, A, M, ?",
		"",
		""
	],
	[
		"pattern",
		1,
		"S",
		[],
		"M, T, W, T, F, ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"E",
		[],
		"O, T, T, F, F, S, S, ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"U",
		[],
		"A, C, F, J, O, ?",
		"",
		""
	],
	[
		"pattern",
		1,
		"R",
		[],
		"Z, X, V, T, ?",
		"",
		""
	],
	[
		"pattern",
		1,
		"125",
		[],
		"1, 8, 27, 64, ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"21",
		[],
		"1, 3, 6, 10, 15, ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"31",
		[],
		"0, 1, 3, 7, 15, ?",
		"",
		""
	],
	[
		"pattern",
		3,
		"312211",
		[],
		"1, 11, 21, 1211, 111221, ?",
		"",
		""
	],
	[
		"pattern",
		3,
		"20.25",
		[],
		"4, 6, 9, 13.5, ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"37",
		[],
		"2, 5, 10, 17, 26, ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"720",
		[],
		"1, 2, 6, 24, 120, ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"65",
		[],
		"3, 5, 9, 17, 33, ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"10",
		[],
		"7, 10, 8, 11, 9, 12, ?",
		"",
		""
	],
	[
		"pattern",
		3,
		"18",
		[],
		"64, 32, 48, 24, 36, ?",
		"",
		""
	],
	[
		"pattern",
		3,
		"64",
		[],
		"1, 4, 3, 16, 5, 36, 7, ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"DW",
		[],
		"AZ, BY, CX, ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"30",
		[],
		"31, 28, 31, 30, 31, ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"81",
		[],
		"6, 11, 21, 36, 56, ?",
		"",
		""
	],
	[
		"pattern",
		1,
		"0",
		[],
		"10, 9, 7, 4, ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"O",
		[],
		"C, F, I, L, ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"33",
		[],
		"2, 3, 5, 9, 17, ?",
		"",
		""
	],
	[
		"pattern",
		3,
		"91",
		[],
		"1, 5, 14, 30, 55, ?",
		"",
		""
	],
	[
		"pattern",
		1,
		"🌕",
		[],
		"🌑 🌒 🌓 🌔 ?",
		"",
		""
	],
	[
		"pattern",
		2,
		"🕙",
		[],
		"🕐 🕓 🕖 ?",
		"",
		""
	],
	[
		"pattern",
		1,
		"⬅️",
		[],
		"⬆️ ➡️ ⬇️ ?",
		"",
		""
	],
	[
		"pattern",
		1,
		"🔵",
		[],
		"🔴 🔵 🔵 🔴 🔵 🔵 🔴 🔵 ?",
		"",
		""
	],
	[
		"pattern",
		3,
		"37",
		[],
		"1, 2, 3, 6, 11, 20, ?",
		"",
		""
	],
	[
		"pattern",
		3,
		"40",
		[],
		"5, 4, 10, 9, 20, 19, ?",
		"",
		""
	],
	[
		"emoji",
		1,
		"Spider-Man",
		["Spiderman"],
		"🕷️🧑",
		"",
		""
	],
	[
		"emoji",
		1,
		"Frozen",
		[],
		"❄️👸",
		"",
		""
	],
	[
		"emoji",
		1,
		"The Lion King",
		["Lion King"],
		"🦁👑",
		"",
		""
	],
	[
		"emoji",
		1,
		"Finding Nemo",
		["Finding Dory"],
		"🐠🔍",
		"",
		""
	],
	[
		"emoji",
		1,
		"SpongeBob SquarePants",
		["SpongeBob"],
		"🧽🟨👖",
		"",
		""
	],
	[
		"emoji",
		1,
		"Teenage Mutant Ninja Turtles",
		["TMNT", "Ninja Turtles"],
		"🍕🐢🥷",
		"",
		""
	],
	[
		"emoji",
		1,
		"Plants vs. Zombies",
		[],
		"🧟🌻",
		"",
		""
	],
	[
		"emoji",
		1,
		"Angry Birds",
		[],
		"🐦😡",
		"",
		""
	],
	[
		"emoji",
		1,
		"Minecraft",
		[],
		"⛏️🟩💥",
		"",
		""
	],
	[
		"emoji",
		1,
		"Cars",
		["Lightning McQueen"],
		"🚗⚡💯",
		"",
		""
	],
	[
		"emoji",
		1,
		"Toy Story",
		[],
		"🧸🤠🚀",
		"",
		""
	],
	[
		"emoji",
		1,
		"Ratatouille",
		[],
		"🐀👨‍🍳",
		"",
		""
	],
	[
		"emoji",
		1,
		"Kung Fu Panda",
		[],
		"🐼🥋",
		"",
		""
	],
	[
		"emoji",
		1,
		"Minions",
		["Despicable Me"],
		"🍌🟡👓",
		"",
		""
	],
	[
		"emoji",
		1,
		"Monsters, Inc.",
		["Monsters Inc"],
		"👹🚪😱",
		"",
		""
	],
	[
		"emoji",
		1,
		"Up",
		[],
		"🎈🏠👴",
		"",
		""
	],
	[
		"emoji",
		1,
		"How to Train Your Dragon",
		[],
		"🐉🧑🏻🏠",
		"",
		""
	],
	[
		"emoji",
		1,
		"The Incredibles",
		["Incredibles"],
		"🦸‍♂️👨‍👩‍👧‍👦",
		"",
		""
	],
	[
		"emoji",
		1,
		"Shrek",
		[],
		"🟢👹🏰",
		"",
		""
	],
	[
		"emoji",
		1,
		"Coco",
		[],
		"💀🎸🌼",
		"",
		""
	],
	[
		"emoji",
		1,
		"Zootopia",
		[],
		"🐰🦊🚓",
		"",
		""
	],
	[
		"emoji",
		1,
		"Among Us",
		[],
		"🔴🔪🚀",
		"",
		""
	],
	[
		"emoji",
		1,
		"Five Nights at Freddy's",
		["FNAF"],
		"🍕🐻🕛",
		"",
		""
	],
	[
		"emoji",
		1,
		"Harry Potter",
		[],
		"🧙‍♂️⚡👓",
		"",
		""
	],
	[
		"emoji",
		2,
		"Cloudy with a Chance of Meatballs",
		[],
		"🌧️🍝",
		"",
		""
	],
	[
		"emoji",
		2,
		"Spider-Man: Into the Spider-Verse",
		["Spider-Verse", "Into the Spider-Verse"],
		"🕸️🌌🧑🏽",
		"",
		""
	],
	[
		"emoji",
		2,
		"Encanto",
		[],
		"🦋🏠🕯️",
		"",
		""
	],
	[
		"emoji",
		2,
		"Inside Out",
		[],
		"😀😢😡🤢😱",
		"",
		""
	],
	[
		"emoji",
		2,
		"Elemental",
		[],
		"🔥💧❤️",
		"",
		""
	],
	[
		"emoji",
		2,
		"Wreck-It Ralph",
		[],
		"🔨👊🎮",
		"",
		""
	],
	[
		"emoji",
		2,
		"Stranger Things",
		[],
		"🔦🙃🧇",
		"",
		""
	],
	[
		"emoji",
		2,
		"Wednesday",
		[],
		"🖤🖐️🏫",
		"",
		""
	],
	[
		"emoji",
		2,
		"The Hunger Games",
		["Hunger Games"],
		"🏹🔥👧",
		"",
		""
	],
	[
		"emoji",
		2,
		"Piece of cake",
		[],
		"🍰🚶",
		"",
		""
	],
	[
		"emoji",
		2,
		"Raining cats and dogs",
		[],
		"☔🐱🐶",
		"",
		""
	],
	[
		"emoji",
		2,
		"Elephant in the room",
		[],
		"🐘🏠",
		"",
		""
	],
	[
		"emoji",
		2,
		"Break the ice",
		[],
		"🧊🔨",
		"",
		""
	],
	[
		"emoji",
		2,
		"Bookworm",
		[],
		"🐛📚",
		"",
		""
	],
	[
		"emoji",
		2,
		"Turning Red",
		[],
		"🔴🐼",
		"",
		""
	],
	[
		"emoji",
		2,
		"Moana",
		[],
		"🌊⛵🐔",
		"",
		""
	],
	[
		"emoji",
		3,
		"Kill two birds with one stone",
		[],
		"🐦🐦🪨",
		"",
		""
	],
	[
		"emoji",
		3,
		"Spill the tea",
		[],
		"☕🫗",
		"",
		""
	],
	[
		"emoji",
		3,
		"Break a leg",
		[],
		"🦵💥🎭",
		"",
		""
	],
	[
		"emoji",
		3,
		"No cap",
		[],
		"🧢❌",
		"",
		""
	],
	[
		"emoji",
		3,
		"Apple of my eye",
		[],
		"🍎👁️",
		"",
		""
	],
	[
		"emoji",
		3,
		"Time is money",
		[],
		"⏰💸",
		"",
		""
	],
	[
		"emoji",
		3,
		"Cold feet",
		[],
		"🥶🦶",
		"",
		""
	],
	[
		"emoji",
		3,
		"Oppenheimer",
		[],
		"💣👨‍🔬",
		"",
		""
	],
	[
		"emoji",
		3,
		"Barbie",
		[],
		"💖👱‍♀️🏖️",
		"",
		""
	],
	[
		"emoji",
		3,
		"Dune",
		[],
		"🏜️🪱",
		"",
		""
	],
	[
		"emoji",
		3,
		"Titanic",
		[],
		"🚢🧊💔",
		"",
		""
	],
	[
		"emoji",
		3,
		"The Mandalorian",
		["Grogu", "Baby Yoda"],
		"👶🟢🚀",
		"",
		""
	],
	[
		"emoji",
		3,
		"Slytherin",
		["Harry Potter"],
		"🐍🏰🧙",
		"",
		""
	],
	[
		"spell",
		1,
		"because",
		[],
		"becuase",
		"",
		""
	],
	[
		"spell",
		1,
		"friend",
		[],
		"freind",
		"",
		""
	],
	[
		"spell",
		1,
		"weird",
		[],
		"wierd",
		"",
		""
	],
	[
		"spell",
		1,
		"believe",
		[],
		"beleive",
		"",
		""
	],
	[
		"spell",
		1,
		"tomorrow",
		[],
		"tommorow",
		"",
		""
	],
	[
		"spell",
		1,
		"until",
		[],
		"untill",
		"",
		""
	],
	[
		"spell",
		1,
		"receive",
		[],
		"recieve",
		"",
		""
	],
	[
		"spell",
		1,
		"truly",
		[],
		"truely",
		"",
		""
	],
	[
		"spell",
		1,
		"finally",
		[],
		"finaly",
		"",
		""
	],
	[
		"spell",
		1,
		"different",
		[],
		"diffrent",
		"",
		""
	],
	[
		"spell",
		1,
		"probably",
		[],
		"probaly",
		"",
		""
	],
	[
		"spell",
		1,
		"library",
		[],
		"libary",
		"",
		""
	],
	[
		"spell",
		1,
		"surprise",
		[],
		"suprise",
		"",
		""
	],
	[
		"spell",
		1,
		"February",
		[],
		"Febuary",
		"",
		""
	],
	[
		"spell",
		1,
		"Wednesday",
		[],
		"Wensday",
		"",
		""
	],
	[
		"spell",
		1,
		"interesting",
		[],
		"interresting",
		"",
		""
	],
	[
		"spell",
		1,
		"favorite",
		[],
		"favrite",
		"",
		""
	],
	[
		"spell",
		1,
		"chocolate",
		[],
		"choclate",
		"",
		""
	],
	[
		"spell",
		1,
		"sandwich",
		[],
		"sandwhich",
		"",
		""
	],
	[
		"spell",
		1,
		"piece",
		[],
		"peice",
		"",
		""
	],
	[
		"spell",
		1,
		"basically",
		[],
		"basicly",
		"",
		""
	],
	[
		"spell",
		1,
		"beautiful",
		[],
		"beutiful",
		"",
		""
	],
	[
		"spell",
		1,
		"chief",
		[],
		"cheif",
		"",
		""
	],
	[
		"spell",
		1,
		"exercise",
		[],
		"excercise",
		"",
		""
	],
	[
		"spell",
		1,
		"guard",
		[],
		"gaurd",
		"",
		""
	],
	[
		"spell",
		1,
		"happened",
		[],
		"happend",
		"",
		""
	],
	[
		"spell",
		1,
		"neighbor",
		[],
		"nieghbor",
		"",
		""
	],
	[
		"spell",
		1,
		"really",
		[],
		"realy",
		"",
		""
	],
	[
		"spell",
		1,
		"scissors",
		[],
		"scisors",
		"",
		""
	],
	[
		"spell",
		1,
		"tongue",
		[],
		"tounge",
		"",
		""
	],
	[
		"spell",
		1,
		"writing",
		[],
		"writting",
		"",
		""
	],
	[
		"spell",
		1,
		"calendar",
		[],
		"calender",
		"",
		""
	],
	[
		"spell",
		1,
		"column",
		[],
		"colum",
		"",
		""
	],
	[
		"spell",
		1,
		"argument",
		[],
		"arguement",
		"",
		""
	],
	[
		"spell",
		1,
		"TikTok",
		[],
		"Tik Tock",
		"",
		""
	],
	[
		"spell",
		1,
		"Cheetos",
		[],
		"Cheetoes",
		"",
		""
	],
	[
		"spell",
		1,
		"Skittles",
		[],
		"Skittels",
		"",
		""
	],
	[
		"spell",
		1,
		"Roblox",
		[],
		"Roblocks",
		"",
		""
	],
	[
		"spell",
		1,
		"SpongeBob SquarePants",
		[],
		"Spongebob Squarepance",
		"",
		""
	],
	[
		"spell",
		1,
		"vacuum",
		[],
		"vacume",
		"",
		""
	],
	[
		"spell",
		1,
		"business",
		[],
		"buisness",
		"",
		""
	],
	[
		"spell",
		1,
		"knowledge",
		[],
		"knowlege",
		"",
		""
	],
	[
		"spell",
		1,
		"opinion",
		[],
		"opinon",
		"",
		""
	],
	[
		"spell",
		2,
		"accommodate",
		[],
		"accomodate",
		"",
		""
	],
	[
		"spell",
		2,
		"embarrass",
		[],
		"embarass",
		"",
		""
	],
	[
		"spell",
		2,
		"occurred",
		[],
		"occured",
		"",
		""
	],
	[
		"spell",
		2,
		"separate",
		[],
		"seperate",
		"",
		""
	],
	[
		"spell",
		2,
		"definitely",
		[],
		"definately",
		"",
		""
	],
	[
		"spell",
		2,
		"necessary",
		[],
		"neccessary",
		"",
		""
	],
	[
		"spell",
		2,
		"rhythm",
		[],
		"rythm",
		"",
		""
	],
	[
		"spell",
		2,
		"millennium",
		[],
		"millenium",
		"",
		""
	],
	[
		"spell",
		2,
		"privilege",
		[],
		"priviledge",
		"",
		""
	],
	[
		"spell",
		2,
		"conscious",
		[],
		"concious",
		"",
		""
	],
	[
		"spell",
		2,
		"environment",
		[],
		"enviroment",
		"",
		""
	],
	[
		"spell",
		2,
		"government",
		[],
		"goverment",
		"",
		""
	],
	[
		"spell",
		2,
		"independent",
		[],
		"independant",
		"",
		""
	],
	[
		"spell",
		2,
		"occasion",
		[],
		"occassion",
		"",
		""
	],
	[
		"spell",
		2,
		"persistent",
		[],
		"persistant",
		"",
		""
	],
	[
		"spell",
		2,
		"publicly",
		[],
		"publically",
		"",
		""
	],
	[
		"spell",
		2,
		"recommend",
		[],
		"recomend",
		"",
		""
	],
	[
		"spell",
		2,
		"restaurant",
		[],
		"restaraunt",
		"",
		""
	],
	[
		"spell",
		2,
		"successful",
		[],
		"sucessful",
		"",
		""
	],
	[
		"spell",
		2,
		"jewelry",
		[],
		"jewelery",
		"",
		""
	],
	[
		"spell",
		2,
		"mischievous",
		[],
		"mischievious",
		"",
		""
	],
	[
		"spell",
		2,
		"noticeable",
		[],
		"noticable",
		"",
		""
	],
	[
		"spell",
		2,
		"pronunciation",
		[],
		"pronounciation",
		"",
		""
	],
	[
		"spell",
		2,
		"existence",
		[],
		"existance",
		"",
		""
	],
	[
		"spell",
		2,
		"foreign",
		[],
		"foriegn",
		"",
		""
	],
	[
		"spell",
		2,
		"guarantee",
		[],
		"gaurantee",
		"",
		""
	],
	[
		"spell",
		2,
		"harass",
		[],
		"harrass",
		"",
		""
	],
	[
		"spell",
		2,
		"humorous",
		[],
		"humerous",
		"",
		""
	],
	[
		"spell",
		2,
		"knowledgeable",
		[],
		"knowledgable",
		"",
		""
	],
	[
		"spell",
		2,
		"medieval",
		[],
		"medeval",
		"",
		""
	],
	[
		"spell",
		2,
		"niece",
		[],
		"neice",
		"",
		""
	],
	[
		"spell",
		2,
		"possession",
		[],
		"posession",
		"",
		""
	],
	[
		"spell",
		2,
		"referred",
		[],
		"refered",
		"",
		""
	],
	[
		"spell",
		2,
		"seize",
		[],
		"sieze",
		"",
		""
	],
	[
		"spell",
		2,
		"tendency",
		[],
		"tendancy",
		"",
		""
	],
	[
		"spell",
		2,
		"achieve",
		[],
		"acheive",
		"",
		""
	],
	[
		"spell",
		2,
		"colleague",
		[],
		"collegue",
		"",
		""
	],
	[
		"spell",
		2,
		"Caribbean",
		[],
		"Carribean",
		"",
		""
	],
	[
		"spell",
		2,
		"cemetery",
		[],
		"cemetary",
		"",
		""
	],
	[
		"spell",
		2,
		"committee",
		[],
		"commitee",
		"",
		""
	],
	[
		"spell",
		2,
		"apparently",
		[],
		"apparantly",
		"",
		""
	],
	[
		"spell",
		2,
		"Fortnite",
		[],
		"Fortnight",
		"",
		""
	],
	[
		"spell",
		2,
		"Skechers",
		[],
		"Sketchers",
		"",
		""
	],
	[
		"spell",
		2,
		"Nickelodeon",
		[],
		"Nickelodian",
		"",
		""
	],
	[
		"spell",
		2,
		"Chick-fil-A",
		[],
		"Chik-fil-A",
		"",
		""
	],
	[
		"spell",
		2,
		"Crocs",
		[],
		"Crocks",
		"",
		""
	],
	[
		"spell",
		2,
		"McDonald's",
		[],
		"Mcdonalds",
		"",
		""
	],
	[
		"spell",
		2,
		"Porsche",
		[],
		"Porche",
		"",
		""
	],
	[
		"spell",
		3,
		"onomatopoeia",
		[],
		"onomatopeia",
		"",
		""
	],
	[
		"spell",
		3,
		"conscientious",
		[],
		"conscientous",
		"",
		""
	],
	[
		"spell",
		3,
		"entrepreneur",
		[],
		"entrepeneur",
		"",
		""
	],
	[
		"spell",
		3,
		"Massachusetts",
		[],
		"Massachusets",
		"",
		""
	],
	[
		"spell",
		3,
		"Mississippi",
		[],
		"Mississipi",
		"",
		""
	],
	[
		"spell",
		3,
		"Cincinnati",
		[],
		"Cincinatti",
		"",
		""
	],
	[
		"spell",
		3,
		"mayonnaise",
		[],
		"mayonaise",
		"",
		""
	],
	[
		"spell",
		3,
		"hemorrhage",
		[],
		"hemorrage",
		"",
		""
	],
	[
		"spell",
		3,
		"ecstasy",
		[],
		"ecstacy",
		"",
		""
	],
	[
		"spell",
		3,
		"idiosyncrasy",
		[],
		"idiosyncracy",
		"",
		""
	],
	[
		"spell",
		3,
		"supersede",
		[],
		"supercede",
		"",
		""
	],
	[
		"spell",
		3,
		"bureaucracy",
		[],
		"bureacracy",
		"",
		""
	],
	[
		"spell",
		3,
		"connoisseur",
		[],
		"conoisseur",
		"",
		""
	],
	[
		"spell",
		3,
		"dilemma",
		[],
		"dilemna",
		"",
		""
	],
	[
		"spell",
		3,
		"fluorescent",
		[],
		"flourescent",
		"",
		""
	],
	[
		"spell",
		3,
		"handkerchief",
		[],
		"hankerchief",
		"",
		""
	],
	[
		"spell",
		3,
		"hierarchy",
		[],
		"heirarchy",
		"",
		""
	],
	[
		"spell",
		3,
		"inoculate",
		[],
		"innoculate",
		"",
		""
	],
	[
		"spell",
		3,
		"indispensable",
		[],
		"indispensible",
		"",
		""
	],
	[
		"spell",
		3,
		"liquefy",
		[],
		"liquify",
		"",
		""
	],
	[
		"spell",
		3,
		"minuscule",
		[],
		"miniscule",
		"",
		""
	],
	[
		"spell",
		3,
		"playwright",
		[],
		"playwrite",
		"",
		""
	],
	[
		"spell",
		3,
		"pharaoh",
		[],
		"pharoah",
		"",
		""
	],
	[
		"spell",
		3,
		"sacrilegious",
		[],
		"sacreligious",
		"",
		""
	],
	[
		"spell",
		3,
		"silhouette",
		[],
		"silouette",
		"",
		""
	],
	[
		"spell",
		3,
		"Fahrenheit",
		[],
		"Farenheit",
		"",
		""
	],
	[
		"spell",
		3,
		"camouflage",
		[],
		"camoflauge",
		"",
		""
	],
	[
		"spell",
		3,
		"chauffeur",
		[],
		"chauffer",
		"",
		""
	],
	[
		"spell",
		3,
		"desiccate",
		[],
		"dessicate",
		"",
		""
	],
	[
		"spell",
		3,
		"fuchsia",
		[],
		"fuschia",
		"",
		""
	],
	[
		"spell",
		3,
		"gauge",
		[],
		"guage",
		"",
		""
	],
	[
		"spell",
		3,
		"mnemonic",
		[],
		"mneumonic",
		"",
		""
	],
	[
		"spell",
		3,
		"paraphernalia",
		[],
		"paraphenalia",
		"",
		""
	],
	[
		"spell",
		3,
		"pneumonia",
		[],
		"pnuemonia",
		"",
		""
	],
	[
		"spell",
		3,
		"rendezvous",
		[],
		"rendevous",
		"",
		""
	],
	[
		"spell",
		3,
		"restaurateur",
		[],
		"restauranteur",
		"",
		""
	],
	[
		"spell",
		3,
		"Worcestershire",
		[],
		"Worchestershire",
		"",
		""
	],
	[
		"spell",
		3,
		"acquiesce",
		[],
		"aquiesce",
		"",
		""
	],
	[
		"spell",
		3,
		"unnecessary",
		[],
		"unneccessary",
		"",
		""
	],
	[
		"spell",
		3,
		"Philippines",
		[],
		"Phillipines",
		"",
		""
	],
	[
		"spell",
		3,
		"Albuquerque",
		[],
		"Albequerque",
		"",
		""
	],
	[
		"spell",
		3,
		"Connecticut",
		[],
		"Conneticut",
		"",
		""
	],
	[
		"spell",
		3,
		"Lamborghini",
		[],
		"Lamborgini",
		"",
		""
	],
	[
		"spell",
		3,
		"Balenciaga",
		[],
		"Balenciega",
		"",
		""
	],
	[
		"spell",
		3,
		"vinaigrette",
		[],
		"vinagrette",
		"",
		""
	],
	[
		"spell",
		3,
		"surveillance",
		[],
		"surveilance",
		"",
		""
	],
	[
		"spell",
		3,
		"questionnaire",
		[],
		"questionaire",
		"",
		""
	],
	[
		"spell",
		3,
		"maintenance",
		[],
		"maintainance",
		"",
		""
	],
	[
		"spell",
		3,
		"liaison",
		[],
		"liason",
		"",
		""
	],
	[
		"spell",
		1,
		"definitely",
		[],
		"definately",
		"",
		""
	],
	[
		"spell",
		1,
		"rhythm",
		[],
		"rythm",
		"",
		""
	],
	[
		"spell",
		1,
		"February",
		[],
		"Febuary",
		"",
		""
	],
	[
		"spell",
		2,
		"occasion",
		[],
		"occassion",
		"",
		""
	],
	[
		"spell",
		2,
		"pharaoh",
		[],
		"pharoah",
		"",
		""
	],
	[
		"spell",
		2,
		"supersede",
		[],
		"supercede",
		"",
		""
	],
	[
		"spell",
		1,
		"accidentally",
		[],
		"accidently · acquire · argument · publicly · recommend",
		"",
		"One is misspelled"
	],
	[
		"spell",
		2,
		"consensus",
		[],
		"concensus · existence · independent · gauge · humorous",
		"",
		"One is misspelled"
	],
	[
		"spell",
		2,
		"siege",
		[],
		"seige · reign · leisure · seize · neighbor",
		"",
		"One is misspelled"
	],
	[
		"spell",
		2,
		"Caribbean",
		[],
		"Carribean",
		"",
		""
	],
	[
		"spell",
		1,
		"restaurant",
		[],
		"restaraunt",
		"",
		""
	],
	[
		"spell",
		1,
		"noticeable",
		[],
		"noticable",
		"",
		""
	],
	[
		"spell",
		2,
		"pursue",
		[],
		"persue · sergeant · lieutenant · colonel · pastime",
		"",
		"One is misspelled"
	],
	[
		"spell",
		1,
		"tomorrow",
		[],
		"tommorow",
		"",
		""
	],
	[
		"spell",
		2,
		"vacuum",
		[],
		"vacume",
		"",
		""
	],
	[
		"spell",
		3,
		"drunkenness",
		[],
		"drunkeness · suddenness · stubbornness · evenness · openness",
		"",
		"One is misspelled"
	],
	[
		"spell",
		3,
		"inoculate",
		[],
		"innoculate",
		"",
		""
	],
	[
		"spell",
		3,
		"Albuquerque",
		[],
		"Albequerque",
		"",
		""
	],
	[
		"spell",
		1,
		"Schwarzenegger",
		[],
		"Schwarzeneger · Stallone · DiCaprio · Zellweger · McConaughey",
		"",
		"One is misspelled"
	],
	[
		"spell",
		1,
		"Tamagotchi",
		[],
		"Tamagochi · Pokémon · Teletubbies · Furby · Yu-Gi-Oh!",
		"",
		"One is misspelled"
	],
	[
		"spell",
		2,
		"Febreze",
		[],
		"Berenstain Bears · Froot Loops · Febreeze · Skechers · Looney Tunes",
		"",
		"One is misspelled"
	],
	[
		"spell",
		2,
		"Berenstain Bears",
		[],
		"Berenstein Bears · Febreze · Jif · Oscar Mayer · Chick-fil-A",
		"",
		"One is misspelled"
	],
	[
		"spell",
		1,
		"Looney Tunes",
		[],
		"Looney Toons · Froot Loops · Jif · Skechers · Cheez-It",
		"",
		"One is misspelled"
	],
	[
		"spell",
		2,
		"Oscar Mayer",
		[],
		"Kool-Aid · Reese's · Oscar Meyer · Doritos · Häagen-Dazs",
		"",
		"One is misspelled"
	],
	[
		"spell",
		1,
		"Jif",
		[],
		"Skippy · Smucker's · Jiffy · Nutella · Welch's",
		"",
		"One is misspelled"
	],
	[
		"photo",
		1,
		"BlackBerry",
		["CrackBerry"],
		"",
		"p-stuff/72",
		"Gadgets"
	],
	[
		"photo",
		1,
		"Motorola Razr",
		["Razr"],
		"",
		"p-stuff/90",
		"Gadgets"
	],
	[
		"photo",
		1,
		"iPhone",
		["Original iPhone"],
		"",
		"p-stuff/82",
		"Gadgets"
	],
	[
		"photo",
		1,
		"iPod Nano",
		["iPod"],
		"",
		"p-stuff/84",
		"Gadgets"
	],
	[
		"photo",
		1,
		"Wii",
		["Nintendo Wii"],
		"",
		"p-stuff/110",
		"Gadgets"
	],
	[
		"photo",
		1,
		"Nintendo DS",
		["DS"],
		"",
		"p-stuff/93",
		"Gadgets"
	],
	[
		"photo",
		1,
		"iPad",
		["Original iPad"],
		"",
		"p-stuff/81",
		"Gadgets"
	],
	[
		"photo",
		2,
		"iPod Shuffle",
		["Shuffle"],
		"",
		"p-stuff/85",
		"Gadgets"
	],
	[
		"photo",
		2,
		"Kinect",
		["Xbox Kinect"],
		"",
		"p-stuff/87",
		"Gadgets"
	],
	[
		"photo",
		2,
		"Kindle",
		["Amazon Kindle"],
		"",
		"p-stuff/86",
		"Gadgets"
	],
	[
		"photo",
		2,
		"Sidekick",
		["T-Mobile Sidekick", "Hiptop"],
		"",
		"p-stuff/106",
		"Gadgets"
	],
	[
		"photo",
		2,
		"Netbook",
		["Netbooks"],
		"",
		"p-stuff/91",
		"Gadgets"
	],
	[
		"photo",
		2,
		"MacBook Air",
		["MacBook"],
		"",
		"p-stuff/88",
		"Gadgets"
	],
	[
		"photo",
		2,
		"Zune",
		["Microsoft Zune"],
		"",
		"p-stuff/113",
		"Gadgets"
	],
	[
		"photo",
		2,
		"PSP",
		["PlayStation Portable"],
		"",
		"p-stuff/100",
		"Gadgets"
	],
	[
		"photo",
		2,
		"GoPro",
		[],
		"",
		"p-stuff/78",
		"Gadgets"
	],
	[
		"photo",
		3,
		"Chromecast",
		[],
		"",
		"p-stuff/73",
		"Gadgets"
	],
	[
		"photo",
		1,
		"AirPods",
		[],
		"",
		"p-stuff/67",
		"Gadgets"
	],
	[
		"photo",
		1,
		"Nintendo Switch",
		["Switch"],
		"",
		"p-stuff/94",
		"Gadgets"
	],
	[
		"photo",
		1,
		"Amazon Echo",
		["Echo", "Alexa"],
		"",
		"p-stuff/68",
		"Gadgets"
	],
	[
		"photo",
		1,
		"Hoverboard",
		[],
		"",
		"p-stuff/104",
		"Gadgets"
	],
	[
		"photo",
		1,
		"Apple Watch",
		[],
		"",
		"p-stuff/70",
		"Gadgets"
	],
	[
		"photo",
		2,
		"Galaxy Note 7",
		["Note 7"],
		"",
		"p-stuff/117",
		"Gadgets"
	],
	[
		"photo",
		2,
		"Spectacles",
		["Snap Spectacles"],
		"",
		"p-stuff/105",
		"Gadgets"
	],
	[
		"photo",
		2,
		"Oculus",
		["Oculus Rift", "Meta Quest"],
		"",
		"p-stuff/97",
		"Gadgets"
	],
	[
		"photo",
		1,
		"Skittles",
		[],
		"",
		"p-food/109",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Sour Patch Kids",
		[],
		"",
		"p-food/104",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Twix",
		[],
		"",
		"p-food/108",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Starburst",
		[],
		"",
		"p-food/105",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Kit Kat",
		["KitKat"],
		"",
		"p-food/113",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Reese's",
		["Reese's Peanut Butter Cups"],
		"",
		"p-food/102",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"M&M's",
		["M&Ms"],
		"",
		"p-food/96",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Pixy Stix",
		[],
		"",
		"p-food/100",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Blow Pop",
		[],
		"",
		"p-food/111",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"iPod (Classic)",
		["iPod"],
		"",
		"p-stuff/83",
		"Gadgets"
	],
	[
		"photo",
		1,
		"Nokia 3310",
		["3310"],
		"",
		"p-stuff/95",
		"Gadgets"
	],
	[
		"photo",
		2,
		"PalmPilot",
		["Palm Pilot", "Palm"],
		"",
		"p-stuff/98",
		"Gadgets"
	],
	[
		"photo",
		1,
		"Game Boy Color",
		["GBC"],
		"",
		"p-stuff/77",
		"Gadgets"
	],
	[
		"photo",
		2,
		"Discman",
		["Sony Discman", "CD Walkman"],
		"",
		"p-stuff/74",
		"Gadgets"
	],
	[
		"photo",
		2,
		"iMac G3",
		["iMac"],
		"",
		"p-stuff/80",
		"Gadgets"
	],
	[
		"photo",
		3,
		"Zip drive",
		["Zip disk", "Iomega Zip"],
		"",
		"p-stuff/112",
		"Gadgets"
	],
	[
		"photo",
		2,
		"TiVo",
		["DVR"],
		"",
		"p-stuff/114",
		"Gadgets"
	],
	[
		"photo",
		2,
		"Dial-up modem",
		["Modem", "56K modem"],
		"",
		"p-stuff/116",
		"Gadgets"
	],
	[
		"photo",
		1,
		"USB flash drive",
		["Thumb drive", "Jump drive"],
		"",
		"p-stuff/108",
		"Gadgets"
	],
	[
		"photo",
		2,
		"GPS navigator",
		[
			"GPS",
			"Garmin",
			"TomTom"
		],
		"",
		"p-stuff/79",
		"Gadgets"
	],
	[
		"photo",
		2,
		"Xbox (original)",
		["Xbox"],
		"",
		"p-stuff/111",
		"Gadgets"
	],
	[
		"photo",
		2,
		"Dreamcast",
		["Sega Dreamcast"],
		"",
		"p-stuff/75",
		"Gadgets"
	],
	[
		"photo",
		1,
		"Nintendo 64",
		["N64"],
		"",
		"p-stuff/92",
		"Gadgets"
	],
	[
		"photo",
		1,
		"Segway",
		["Segway PT"],
		"",
		"p-stuff/103",
		"Gadgets"
	],
	[
		"photo",
		3,
		"Nokia 8110",
		["Matrix phone", "Banana phone"],
		"",
		"p-stuff/96",
		"Gadgets"
	],
	[
		"photo",
		2,
		"Talkboy",
		["Tiger Talkboy"],
		"",
		"p-stuff/107",
		"Gadgets"
	],
	[
		"photo",
		1,
		"Roomba",
		[],
		"",
		"p-stuff/101",
		"Gadgets"
	],
	[
		"photo",
		3,
		"AIBO",
		["Sony Aibo"],
		"",
		"p-stuff/66",
		"Gadgets"
	],
	[
		"photo",
		3,
		"Apple Newton",
		["Newton", "MessagePad"],
		"",
		"p-stuff/69",
		"Gadgets"
	],
	[
		"photo",
		2,
		"MiniDisc",
		["MD"],
		"",
		"p-stuff/89",
		"Gadgets"
	],
	[
		"photo",
		2,
		"Game Boy Advance",
		["GBA"],
		"",
		"p-stuff/76",
		"Gadgets"
	],
	[
		"photo",
		1,
		"PlayStation 2",
		["PS2"],
		"",
		"p-stuff/99",
		"Gadgets"
	],
	[
		"photo",
		3,
		"Virtual Boy",
		[],
		"",
		"p-stuff/109",
		"Gadgets"
	],
	[
		"photo",
		1,
		"Sega Genesis",
		["Genesis", "Mega Drive"],
		"",
		"p-stuff/102",
		"Gadgets"
	],
	[
		"photo",
		1,
		"Heelys",
		[],
		"",
		"p-style/146",
		"Fashion"
	],
	[
		"photo",
		1,
		"UGG boots",
		["Uggs"],
		"",
		"p-style/153",
		"Fashion"
	],
	[
		"photo",
		2,
		"Butterfly clips",
		["Butterfly hair clips"],
		"",
		"p-style/140",
		"Fashion"
	],
	[
		"photo",
		1,
		"Jelly shoes",
		["Jellies"],
		"",
		"p-style/147",
		"Fashion"
	],
	[
		"photo",
		1,
		"Fanny pack",
		["Bum bag", "Belt bag"],
		"",
		"p-style/143",
		"Fashion"
	],
	[
		"photo",
		2,
		"Starter jacket",
		["Starter"],
		"",
		"p-style/154",
		"Fashion"
	],
	[
		"photo",
		1,
		"Bandana",
		[],
		"",
		"p-style/139",
		"Fashion"
	],
	[
		"photo",
		1,
		"Scrunchie",
		[],
		"",
		"p-style/150",
		"Fashion"
	],
	[
		"photo",
		2,
		"Reebok Pump",
		["The Pump"],
		"",
		"p-style/149",
		"Fashion"
	],
	[
		"photo",
		1,
		"Cargo shorts",
		[],
		"",
		"p-style/142",
		"Fashion"
	],
	[
		"photo",
		3,
		"Canadian tuxedo",
		["Double denim", "All denim"],
		"",
		"p-style/141",
		"Fashion"
	],
	[
		"photo",
		2,
		"Gauchos",
		["Gaucho pants"],
		"",
		"p-style/145",
		"Fashion"
	],
	[
		"photo",
		1,
		"Timberland boots",
		["Timbs", "Timberland"],
		"",
		"p-style/152",
		"Fashion"
	],
	[
		"photo",
		1,
		"Air Force 1",
		["Air Force Ones", "AF1"],
		"",
		"p-style/138",
		"Fashion"
	],
	[
		"photo",
		1,
		"Flannel shirt",
		["Flannel"],
		"",
		"p-style/144",
		"Fashion"
	],
	[
		"photo",
		1,
		"Slap bracelet",
		["Snap bracelet"],
		"",
		"p-style/151",
		"Fashion"
	],
	[
		"photo",
		1,
		"Mood ring",
		[],
		"",
		"p-style/148",
		"Fashion"
	],
	[
		"photo",
		1,
		"Fruit by the Foot",
		[],
		"",
		"p-food/89",
		"Candy & snacks"
	],
	[
		"photo",
		2,
		"Kinder Surprise",
		["Kinder Egg"],
		"",
		"p-food/93",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Airheads",
		[],
		"",
		"p-food/84",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Butterfinger",
		[],
		"",
		"p-food/86",
		"Candy & snacks"
	],
	[
		"photo",
		2,
		"Everlasting Gobstopper",
		["Gobstopper"],
		"",
		"p-food/88",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Candy necklace",
		[],
		"",
		"p-food/110",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Mike and Ike",
		[],
		"",
		"p-food/97",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Swedish Fish",
		[],
		"",
		"p-food/106",
		"Candy & snacks"
	],
	[
		"photo",
		2,
		"Bottle Caps",
		[],
		"",
		"p-food/85",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Tootsie Pop",
		[],
		"",
		"p-food/107",
		"Candy & snacks"
	],
	[
		"photo",
		2,
		"Cookies 'n' Creme",
		["Hershey's Cookies 'n' Creme"],
		"",
		"p-food/87",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Snickers",
		[],
		"",
		"p-food/103",
		"Candy & snacks"
	],
	[
		"photo",
		2,
		"100 Grand",
		["100 Grand Bar"],
		"",
		"p-food/83",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Jolly Rancher",
		[],
		"",
		"p-food/92",
		"Candy & snacks"
	],
	[
		"photo",
		2,
		"Now and Later",
		[],
		"",
		"p-food/98",
		"Candy & snacks"
	],
	[
		"photo",
		2,
		"Lemonheads",
		[],
		"",
		"p-food/94",
		"Candy & snacks"
	],
	[
		"photo",
		2,
		"Fruit Stripe",
		[],
		"",
		"p-food/90",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Life Savers",
		[],
		"",
		"p-food/95",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Pez",
		[],
		"",
		"p-food/99",
		"Candy & snacks"
	],
	[
		"photo",
		3,
		"Razzles",
		[],
		"",
		"p-food/101",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Hershey's Kisses",
		["Kisses"],
		"",
		"p-food/91",
		"Candy & snacks"
	],
	[
		"photo",
		1,
		"Pogs",
		["Milk caps"],
		"",
		"p-stuff/15",
		"Toys"
	],
	[
		"photo",
		1,
		"Bop It",
		[],
		"",
		"p-stuff/3",
		"Toys"
	],
	[
		"photo",
		2,
		"Skip-It",
		[],
		"",
		"p-stuff/21",
		"Toys"
	],
	[
		"photo",
		1,
		"Nerf",
		["Nerf blaster"],
		"",
		"p-stuff/13",
		"Toys"
	],
	[
		"photo",
		2,
		"Koosh ball",
		["Koosh"],
		"",
		"p-stuff/9",
		"Toys"
	],
	[
		"photo",
		2,
		"Treasure Trolls",
		["Troll dolls", "Trolls"],
		"",
		"p-stuff/23",
		"Toys"
	],
	[
		"photo",
		2,
		"Yomega",
		["Yomega Brain"],
		"",
		"p-stuff/25",
		"Toys"
	],
	[
		"photo",
		2,
		"Micro Machines",
		[],
		"",
		"p-stuff/11",
		"Toys"
	],
	[
		"photo",
		2,
		"Mall Madness",
		[],
		"",
		"p-stuff/10",
		"Toys"
	],
	[
		"photo",
		2,
		"Giga Pets",
		[],
		"",
		"p-stuff/5",
		"Toys"
	],
	[
		"photo",
		2,
		"K'NEX",
		[],
		"",
		"p-stuff/8",
		"Toys"
	],
	[
		"photo",
		1,
		"Buzz Lightyear",
		[],
		"",
		"p-stuff/4",
		"Toys"
	],
	[
		"photo",
		2,
		"Crazy Bones",
		[],
		"",
		"p-stuff/26",
		"Toys"
	],
	[
		"photo",
		1,
		"Hacky sack",
		["Footbag"],
		"",
		"p-stuff/7",
		"Toys"
	],
	[
		"photo",
		1,
		"Barney",
		["Barney the Dinosaur"],
		"",
		"p-stuff/1",
		"Toys"
	],
	[
		"photo",
		1,
		"Rollerblades",
		["Inline skates"],
		"",
		"p-stuff/19",
		"Toys"
	],
	[
		"photo",
		1,
		"Razor scooter",
		["Razor"],
		"",
		"p-stuff/18",
		"Toys"
	],
	[
		"photo",
		2,
		"Mr. Bucket",
		[],
		"",
		"p-stuff/12",
		"Toys"
	],
	[
		"photo",
		1,
		"Woody doll",
		["Sheriff Woody", "Woody"],
		"",
		"p-stuff/24",
		"Toys"
	],
	[
		"photo",
		2,
		"Air Hogs",
		[],
		"",
		"p-stuff/0",
		"Toys"
	],
	[
		"photo",
		1,
		"Pokémon Pikachu",
		["Pocket Pikachu"],
		"",
		"p-stuff/16",
		"Toys"
	],
	[
		"photo",
		2,
		"Groovy Girls",
		[],
		"",
		"p-stuff/6",
		"Toys"
	],
	[
		"photo",
		2,
		"Poo-Chi",
		[],
		"",
		"p-stuff/17",
		"Toys"
	],
	[
		"photo",
		1,
		"Beyblade",
		[],
		"",
		"p-stuff/2",
		"Toys"
	],
	[
		"photo",
		3,
		"Super Scope",
		[],
		"",
		"p-stuff/22",
		"Toys"
	],
	[
		"photo",
		2,
		"Afghanistan",
		[],
		"",
		"p-flags/0",
		"Countries"
	],
	[
		"photo",
		2,
		"Albania",
		[],
		"",
		"p-flags/1",
		"Countries"
	],
	[
		"photo",
		2,
		"Algeria",
		[],
		"",
		"p-flags/2",
		"Countries"
	],
	[
		"photo",
		3,
		"Andorra",
		[],
		"",
		"p-flags/3",
		"Countries"
	],
	[
		"photo",
		2,
		"Angola",
		[],
		"",
		"p-flags/4",
		"Countries"
	],
	[
		"photo",
		3,
		"Antigua and Barbuda",
		[],
		"",
		"p-flags/5",
		"Countries"
	],
	[
		"photo",
		1,
		"Argentina",
		[],
		"",
		"p-flags/6",
		"Countries"
	],
	[
		"photo",
		2,
		"Armenia",
		[],
		"",
		"p-flags/7",
		"Countries"
	],
	[
		"photo",
		1,
		"Australia",
		[],
		"",
		"p-flags/8",
		"Countries"
	],
	[
		"photo",
		2,
		"Austria",
		[],
		"",
		"p-flags/9",
		"Countries"
	],
	[
		"photo",
		3,
		"Azerbaijan",
		[],
		"",
		"p-flags/10",
		"Countries"
	],
	[
		"photo",
		2,
		"Bahamas",
		[],
		"",
		"p-flags/11",
		"Countries"
	],
	[
		"photo",
		3,
		"Bahrain",
		[],
		"",
		"p-flags/12",
		"Countries"
	],
	[
		"photo",
		2,
		"Bangladesh",
		[],
		"",
		"p-flags/13",
		"Countries"
	],
	[
		"photo",
		2,
		"Barbados",
		[],
		"",
		"p-flags/14",
		"Countries"
	],
	[
		"photo",
		2,
		"Belarus",
		[],
		"",
		"p-flags/15",
		"Countries"
	],
	[
		"photo",
		1,
		"Belgium",
		[],
		"",
		"p-flags/16",
		"Countries"
	],
	[
		"photo",
		2,
		"Belize",
		[],
		"",
		"p-flags/17",
		"Countries"
	],
	[
		"photo",
		3,
		"Benin",
		[],
		"",
		"p-flags/18",
		"Countries"
	],
	[
		"photo",
		3,
		"Bhutan",
		[],
		"",
		"p-flags/19",
		"Countries"
	],
	[
		"photo",
		2,
		"Bolivia",
		[],
		"",
		"p-flags/20",
		"Countries"
	],
	[
		"photo",
		2,
		"Bosnia and Herzegovina",
		["Bosnia"],
		"",
		"p-flags/21",
		"Countries"
	],
	[
		"photo",
		2,
		"Botswana",
		[],
		"",
		"p-flags/22",
		"Countries"
	],
	[
		"photo",
		1,
		"Brazil",
		[],
		"",
		"p-flags/23",
		"Countries"
	],
	[
		"photo",
		3,
		"Brunei",
		[],
		"",
		"p-flags/24",
		"Countries"
	],
	[
		"photo",
		2,
		"Bulgaria",
		[],
		"",
		"p-flags/25",
		"Countries"
	],
	[
		"photo",
		3,
		"Burkina Faso",
		[],
		"",
		"p-flags/26",
		"Countries"
	],
	[
		"photo",
		3,
		"Burundi",
		[],
		"",
		"p-flags/27",
		"Countries"
	],
	[
		"photo",
		2,
		"Cambodia",
		[],
		"",
		"p-flags/28",
		"Countries"
	],
	[
		"photo",
		2,
		"Cameroon",
		[],
		"",
		"p-flags/29",
		"Countries"
	],
	[
		"photo",
		1,
		"Canada",
		[],
		"",
		"p-flags/30",
		"Countries"
	],
	[
		"photo",
		3,
		"Cape Verde",
		[],
		"",
		"p-flags/31",
		"Countries"
	],
	[
		"photo",
		3,
		"Central African Republic",
		[],
		"",
		"p-flags/32",
		"Countries"
	],
	[
		"photo",
		1,
		"Chile",
		[],
		"",
		"p-flags/34",
		"Countries"
	],
	[
		"photo",
		1,
		"China",
		[],
		"",
		"p-flags/35",
		"Countries"
	],
	[
		"photo",
		1,
		"Colombia",
		[],
		"",
		"p-flags/36",
		"Countries"
	],
	[
		"photo",
		3,
		"Comoros",
		[],
		"",
		"p-flags/37",
		"Countries"
	],
	[
		"photo",
		2,
		"Costa Rica",
		[],
		"",
		"p-flags/38",
		"Countries"
	],
	[
		"photo",
		2,
		"Croatia",
		[],
		"",
		"p-flags/40",
		"Countries"
	],
	[
		"photo",
		1,
		"Cuba",
		[],
		"",
		"p-flags/41",
		"Countries"
	],
	[
		"photo",
		2,
		"Cyprus",
		[],
		"",
		"p-flags/42",
		"Countries"
	],
	[
		"photo",
		2,
		"Czechia",
		["Czech Republic"],
		"",
		"p-flags/43",
		"Countries"
	],
	[
		"photo",
		2,
		"Côte d'Ivoire",
		["Ivory Coast"],
		"",
		"p-flags/39",
		"Countries"
	],
	[
		"photo",
		2,
		"DR Congo",
		["Democratic Republic of the Congo", "Congo-Kinshasa"],
		"",
		"p-flags/48",
		"Countries"
	],
	[
		"photo",
		1,
		"Denmark",
		[],
		"",
		"p-flags/44",
		"Countries"
	],
	[
		"photo",
		3,
		"Djibouti",
		[],
		"",
		"p-flags/45",
		"Countries"
	],
	[
		"photo",
		2,
		"Dominica",
		[],
		"",
		"p-flags/46",
		"Countries"
	],
	[
		"photo",
		2,
		"Dominican Republic",
		[],
		"",
		"p-flags/47",
		"Countries"
	],
	[
		"photo",
		2,
		"Ecuador",
		[],
		"",
		"p-flags/49",
		"Countries"
	],
	[
		"photo",
		1,
		"Egypt",
		[],
		"",
		"p-flags/50",
		"Countries"
	],
	[
		"photo",
		2,
		"El Salvador",
		[],
		"",
		"p-flags/51",
		"Countries"
	],
	[
		"photo",
		3,
		"Equatorial Guinea",
		[],
		"",
		"p-flags/52",
		"Countries"
	],
	[
		"photo",
		3,
		"Eritrea",
		[],
		"",
		"p-flags/53",
		"Countries"
	],
	[
		"photo",
		2,
		"Estonia",
		[],
		"",
		"p-flags/54",
		"Countries"
	],
	[
		"photo",
		3,
		"Eswatini",
		["Swaziland"],
		"",
		"p-flags/55",
		"Countries"
	],
	[
		"photo",
		2,
		"Ethiopia",
		[],
		"",
		"p-flags/56",
		"Countries"
	],
	[
		"photo",
		2,
		"Fiji",
		[],
		"",
		"p-flags/57",
		"Countries"
	],
	[
		"photo",
		1,
		"Finland",
		[],
		"",
		"p-flags/58",
		"Countries"
	],
	[
		"photo",
		1,
		"France",
		[],
		"",
		"p-flags/59",
		"Countries"
	],
	[
		"photo",
		3,
		"Gabon",
		[],
		"",
		"p-flags/60",
		"Countries"
	],
	[
		"photo",
		3,
		"Gambia",
		[],
		"",
		"p-flags/61",
		"Countries"
	],
	[
		"photo",
		2,
		"Georgia",
		[],
		"",
		"p-flags/62",
		"Countries"
	],
	[
		"photo",
		1,
		"Germany",
		[],
		"",
		"p-flags/63",
		"Countries"
	],
	[
		"photo",
		2,
		"Ghana",
		[],
		"",
		"p-flags/64",
		"Countries"
	],
	[
		"photo",
		1,
		"Greece",
		[],
		"",
		"p-flags/65",
		"Countries"
	],
	[
		"photo",
		2,
		"Grenada",
		[],
		"",
		"p-flags/66",
		"Countries"
	],
	[
		"photo",
		2,
		"Guatemala",
		[],
		"",
		"p-flags/67",
		"Countries"
	],
	[
		"photo",
		3,
		"Guinea",
		[],
		"",
		"p-flags/69",
		"Countries"
	],
	[
		"photo",
		3,
		"Guinea-Bissau",
		[],
		"",
		"p-flags/68",
		"Countries"
	],
	[
		"photo",
		2,
		"Guyana",
		[],
		"",
		"p-flags/70",
		"Countries"
	],
	[
		"photo",
		1,
		"Haiti",
		[],
		"",
		"p-flags/71",
		"Countries"
	],
	[
		"photo",
		2,
		"Honduras",
		[],
		"",
		"p-flags/72",
		"Countries"
	],
	[
		"photo",
		2,
		"Hungary",
		[],
		"",
		"p-flags/73",
		"Countries"
	],
	[
		"photo",
		2,
		"Iceland",
		[],
		"",
		"p-flags/74",
		"Countries"
	],
	[
		"photo",
		1,
		"India",
		[],
		"",
		"p-flags/75",
		"Countries"
	],
	[
		"photo",
		2,
		"Indonesia",
		[],
		"",
		"p-flags/76",
		"Countries"
	],
	[
		"photo",
		2,
		"Iran",
		[],
		"",
		"p-flags/77",
		"Countries"
	],
	[
		"photo",
		2,
		"Iraq",
		[],
		"",
		"p-flags/78",
		"Countries"
	],
	[
		"photo",
		1,
		"Ireland",
		[],
		"",
		"p-flags/79",
		"Countries"
	],
	[
		"photo",
		1,
		"Israel",
		[],
		"",
		"p-flags/80",
		"Countries"
	],
	[
		"photo",
		1,
		"Italy",
		[],
		"",
		"p-flags/81",
		"Countries"
	],
	[
		"photo",
		1,
		"Jamaica",
		[],
		"",
		"p-flags/82",
		"Countries"
	],
	[
		"photo",
		1,
		"Japan",
		[],
		"",
		"p-flags/83",
		"Countries"
	],
	[
		"photo",
		2,
		"Jordan",
		[],
		"",
		"p-flags/84",
		"Countries"
	],
	[
		"photo",
		2,
		"Kazakhstan",
		[],
		"",
		"p-flags/85",
		"Countries"
	],
	[
		"photo",
		1,
		"Kenya",
		[],
		"",
		"p-flags/86",
		"Countries"
	],
	[
		"photo",
		3,
		"Kiribati",
		[],
		"",
		"p-flags/87",
		"Countries"
	],
	[
		"photo",
		3,
		"Kosovo",
		[],
		"",
		"p-flags/88",
		"Countries"
	],
	[
		"photo",
		2,
		"Kuwait",
		[],
		"",
		"p-flags/89",
		"Countries"
	],
	[
		"photo",
		3,
		"Kyrgyzstan",
		[],
		"",
		"p-flags/90",
		"Countries"
	],
	[
		"photo",
		2,
		"Laos",
		[],
		"",
		"p-flags/91",
		"Countries"
	],
	[
		"photo",
		2,
		"Latvia",
		[],
		"",
		"p-flags/92",
		"Countries"
	],
	[
		"photo",
		1,
		"Lebanon",
		[],
		"",
		"p-flags/93",
		"Countries"
	],
	[
		"photo",
		3,
		"Lesotho",
		[],
		"",
		"p-flags/94",
		"Countries"
	],
	[
		"photo",
		2,
		"Liberia",
		[],
		"",
		"p-flags/95",
		"Countries"
	],
	[
		"photo",
		2,
		"Libya",
		[],
		"",
		"p-flags/96",
		"Countries"
	],
	[
		"photo",
		2,
		"Liechtenstein",
		[],
		"",
		"p-flags/97",
		"Countries"
	],
	[
		"photo",
		2,
		"Lithuania",
		[],
		"",
		"p-flags/98",
		"Countries"
	],
	[
		"photo",
		2,
		"Luxembourg",
		[],
		"",
		"p-flags/99",
		"Countries"
	],
	[
		"photo",
		2,
		"Madagascar",
		[],
		"",
		"p-flags/100",
		"Countries"
	],
	[
		"photo",
		3,
		"Malawi",
		[],
		"",
		"p-flags/101",
		"Countries"
	],
	[
		"photo",
		2,
		"Malaysia",
		[],
		"",
		"p-flags/102",
		"Countries"
	],
	[
		"photo",
		3,
		"Maldives",
		[],
		"",
		"p-flags/103",
		"Countries"
	],
	[
		"photo",
		2,
		"Mali",
		[],
		"",
		"p-flags/104",
		"Countries"
	],
	[
		"photo",
		2,
		"Malta",
		[],
		"",
		"p-flags/105",
		"Countries"
	],
	[
		"photo",
		3,
		"Marshall Islands",
		[],
		"",
		"p-flags/106",
		"Countries"
	],
	[
		"photo",
		3,
		"Mauritania",
		[],
		"",
		"p-flags/107",
		"Countries"
	],
	[
		"photo",
		3,
		"Mauritius",
		[],
		"",
		"p-flags/108",
		"Countries"
	],
	[
		"photo",
		1,
		"Mexico",
		[],
		"",
		"p-flags/109",
		"Countries"
	],
	[
		"photo",
		3,
		"Micronesia",
		["Federated States of Micronesia"],
		"",
		"p-flags/110",
		"Countries"
	],
	[
		"photo",
		3,
		"Moldova",
		[],
		"",
		"p-flags/111",
		"Countries"
	],
	[
		"photo",
		2,
		"Mongolia",
		[],
		"",
		"p-flags/113",
		"Countries"
	],
	[
		"photo",
		3,
		"Montenegro",
		[],
		"",
		"p-flags/114",
		"Countries"
	],
	[
		"photo",
		2,
		"Morocco",
		[],
		"",
		"p-flags/115",
		"Countries"
	],
	[
		"photo",
		2,
		"Mozambique",
		[],
		"",
		"p-flags/116",
		"Countries"
	],
	[
		"photo",
		2,
		"Myanmar",
		["Burma"],
		"",
		"p-flags/117",
		"Countries"
	],
	[
		"photo",
		2,
		"Namibia",
		[],
		"",
		"p-flags/118",
		"Countries"
	],
	[
		"photo",
		3,
		"Nauru",
		[],
		"",
		"p-flags/119",
		"Countries"
	],
	[
		"photo",
		2,
		"Nepal",
		[],
		"",
		"p-flags/120",
		"Countries"
	],
	[
		"photo",
		1,
		"Netherlands",
		[],
		"",
		"p-flags/121",
		"Countries"
	],
	[
		"photo",
		1,
		"New Zealand",
		[],
		"",
		"p-flags/122",
		"Countries"
	],
	[
		"photo",
		2,
		"Nicaragua",
		[],
		"",
		"p-flags/123",
		"Countries"
	],
	[
		"photo",
		3,
		"Niger",
		[],
		"",
		"p-flags/124",
		"Countries"
	],
	[
		"photo",
		1,
		"Nigeria",
		[],
		"",
		"p-flags/125",
		"Countries"
	],
	[
		"photo",
		2,
		"North Korea",
		[],
		"",
		"p-flags/126",
		"Countries"
	],
	[
		"photo",
		3,
		"North Macedonia",
		["Macedonia"],
		"",
		"p-flags/127",
		"Countries"
	],
	[
		"photo",
		1,
		"Norway",
		[],
		"",
		"p-flags/128",
		"Countries"
	],
	[
		"photo",
		3,
		"Oman",
		[],
		"",
		"p-flags/129",
		"Countries"
	],
	[
		"photo",
		1,
		"Pakistan",
		[],
		"",
		"p-flags/130",
		"Countries"
	],
	[
		"photo",
		3,
		"Palau",
		[],
		"",
		"p-flags/131",
		"Countries"
	],
	[
		"photo",
		3,
		"Palestine",
		[],
		"",
		"p-flags/132",
		"Countries"
	],
	[
		"photo",
		2,
		"Panama",
		[],
		"",
		"p-flags/133",
		"Countries"
	],
	[
		"photo",
		3,
		"Papua New Guinea",
		[],
		"",
		"p-flags/134",
		"Countries"
	],
	[
		"photo",
		2,
		"Paraguay",
		[],
		"",
		"p-flags/135",
		"Countries"
	],
	[
		"photo",
		1,
		"Peru",
		[],
		"",
		"p-flags/136",
		"Countries"
	],
	[
		"photo",
		1,
		"Philippines",
		[],
		"",
		"p-flags/137",
		"Countries"
	],
	[
		"photo",
		1,
		"Poland",
		[],
		"",
		"p-flags/138",
		"Countries"
	],
	[
		"photo",
		1,
		"Portugal",
		[],
		"",
		"p-flags/139",
		"Countries"
	],
	[
		"photo",
		2,
		"Qatar",
		[],
		"",
		"p-flags/140",
		"Countries"
	],
	[
		"photo",
		3,
		"Republic of the Congo",
		["Congo", "Congo-Brazzaville"],
		"",
		"p-flags/141",
		"Countries"
	],
	[
		"photo",
		2,
		"Romania",
		[],
		"",
		"p-flags/142",
		"Countries"
	],
	[
		"photo",
		1,
		"Russia",
		[],
		"",
		"p-flags/143",
		"Countries"
	],
	[
		"photo",
		2,
		"Rwanda",
		[],
		"",
		"p-flags/144",
		"Countries"
	],
	[
		"photo",
		3,
		"Saint Kitts and Nevis",
		[],
		"",
		"p-flags/146",
		"Countries"
	],
	[
		"photo",
		2,
		"Saint Lucia",
		[],
		"",
		"p-flags/147",
		"Countries"
	],
	[
		"photo",
		3,
		"Saint Vincent and the Grenadines",
		[],
		"",
		"p-flags/148",
		"Countries"
	],
	[
		"photo",
		3,
		"Samoa",
		[],
		"",
		"p-flags/149",
		"Countries"
	],
	[
		"photo",
		3,
		"San Marino",
		[],
		"",
		"p-flags/150",
		"Countries"
	],
	[
		"photo",
		1,
		"Saudi Arabia",
		[],
		"",
		"p-flags/152",
		"Countries"
	],
	[
		"photo",
		2,
		"Senegal",
		[],
		"",
		"p-flags/153",
		"Countries"
	],
	[
		"photo",
		2,
		"Serbia",
		[],
		"",
		"p-flags/154",
		"Countries"
	],
	[
		"photo",
		3,
		"Seychelles",
		[],
		"",
		"p-flags/155",
		"Countries"
	],
	[
		"photo",
		3,
		"Sierra Leone",
		[],
		"",
		"p-flags/156",
		"Countries"
	],
	[
		"photo",
		2,
		"Singapore",
		[],
		"",
		"p-flags/157",
		"Countries"
	],
	[
		"photo",
		2,
		"Slovakia",
		[],
		"",
		"p-flags/158",
		"Countries"
	],
	[
		"photo",
		2,
		"Slovenia",
		[],
		"",
		"p-flags/159",
		"Countries"
	],
	[
		"photo",
		3,
		"Solomon Islands",
		[],
		"",
		"p-flags/160",
		"Countries"
	],
	[
		"photo",
		2,
		"Somalia",
		[],
		"",
		"p-flags/161",
		"Countries"
	],
	[
		"photo",
		1,
		"South Africa",
		[],
		"",
		"p-flags/162",
		"Countries"
	],
	[
		"photo",
		1,
		"South Korea",
		[],
		"",
		"p-flags/163",
		"Countries"
	],
	[
		"photo",
		3,
		"South Sudan",
		[],
		"",
		"p-flags/164",
		"Countries"
	],
	[
		"photo",
		1,
		"Spain",
		[],
		"",
		"p-flags/165",
		"Countries"
	],
	[
		"photo",
		2,
		"Sri Lanka",
		[],
		"",
		"p-flags/166",
		"Countries"
	],
	[
		"photo",
		2,
		"Sudan",
		[],
		"",
		"p-flags/167",
		"Countries"
	],
	[
		"photo",
		3,
		"Suriname",
		[],
		"",
		"p-flags/168",
		"Countries"
	],
	[
		"photo",
		1,
		"Sweden",
		[],
		"",
		"p-flags/169",
		"Countries"
	],
	[
		"photo",
		1,
		"Switzerland",
		[],
		"",
		"p-flags/170",
		"Countries"
	],
	[
		"photo",
		2,
		"Syria",
		[],
		"",
		"p-flags/171",
		"Countries"
	],
	[
		"photo",
		3,
		"São Tomé and Príncipe",
		["Sao Tome and Principe"],
		"",
		"p-flags/151",
		"Countries"
	],
	[
		"photo",
		2,
		"Taiwan",
		[],
		"",
		"p-flags/172",
		"Countries"
	],
	[
		"photo",
		3,
		"Tajikistan",
		[],
		"",
		"p-flags/173",
		"Countries"
	],
	[
		"photo",
		2,
		"Tanzania",
		[],
		"",
		"p-flags/174",
		"Countries"
	],
	[
		"photo",
		1,
		"Thailand",
		[],
		"",
		"p-flags/175",
		"Countries"
	],
	[
		"photo",
		3,
		"Timor-Leste",
		["East Timor"],
		"",
		"p-flags/176",
		"Countries"
	],
	[
		"photo",
		3,
		"Togo",
		[],
		"",
		"p-flags/177",
		"Countries"
	],
	[
		"photo",
		3,
		"Tonga",
		[],
		"",
		"p-flags/178",
		"Countries"
	],
	[
		"photo",
		1,
		"Trinidad and Tobago",
		[],
		"",
		"p-flags/179",
		"Countries"
	],
	[
		"photo",
		2,
		"Tunisia",
		[],
		"",
		"p-flags/180",
		"Countries"
	],
	[
		"photo",
		1,
		"Turkey",
		["Türkiye"],
		"",
		"p-flags/181",
		"Countries"
	],
	[
		"photo",
		3,
		"Turkmenistan",
		[],
		"",
		"p-flags/182",
		"Countries"
	],
	[
		"photo",
		3,
		"Tuvalu",
		[],
		"",
		"p-flags/183",
		"Countries"
	],
	[
		"photo",
		2,
		"Uganda",
		[],
		"",
		"p-flags/184",
		"Countries"
	],
	[
		"photo",
		1,
		"Ukraine",
		[],
		"",
		"p-flags/185",
		"Countries"
	],
	[
		"photo",
		2,
		"United Arab Emirates",
		["UAE"],
		"",
		"p-flags/186",
		"Countries"
	],
	[
		"photo",
		1,
		"United Kingdom",
		[
			"UK",
			"Britain",
			"Great Britain"
		],
		"",
		"p-flags/187",
		"Countries"
	],
	[
		"photo",
		1,
		"United States",
		["USA", "America"],
		"",
		"p-flags/188",
		"Countries"
	],
	[
		"photo",
		2,
		"Uruguay",
		[],
		"",
		"p-flags/189",
		"Countries"
	],
	[
		"photo",
		3,
		"Uzbekistan",
		[],
		"",
		"p-flags/190",
		"Countries"
	],
	[
		"photo",
		3,
		"Vanuatu",
		[],
		"",
		"p-flags/191",
		"Countries"
	],
	[
		"photo",
		2,
		"Vatican City",
		["Holy See", "Vatican"],
		"",
		"p-flags/192",
		"Countries"
	],
	[
		"photo",
		2,
		"Venezuela",
		[],
		"",
		"p-flags/193",
		"Countries"
	],
	[
		"photo",
		1,
		"Vietnam",
		[],
		"",
		"p-flags/194",
		"Countries"
	],
	[
		"photo",
		3,
		"Yemen",
		[],
		"",
		"p-flags/195",
		"Countries"
	],
	[
		"photo",
		2,
		"Zambia",
		[],
		"",
		"p-flags/196",
		"Countries"
	],
	[
		"photo",
		2,
		"Zimbabwe",
		[],
		"",
		"p-flags/197",
		"Countries"
	],
	[
		"photo",
		1,
		"Rubik's Cube",
		["Rubik's"],
		"",
		"p-stuff/20",
		"Toys"
	],
	[
		"photo",
		1,
		"Stanley tumbler",
		[],
		"",
		"p-stuff/185",
		"Gen Alpha"
	],
	[
		"photo",
		1,
		"Skibidi Toilet",
		[],
		"",
		"p-stuff/186",
		"Gen Alpha"
	],
	[
		"photo",
		1,
		"VR headset",
		[],
		"",
		"p-stuff/187",
		"Gen Alpha"
	],
	[
		"photo",
		1,
		"Minecraft Steve",
		[],
		"",
		"p-stuff/188",
		"Gen Alpha"
	],
	[
		"photo",
		1,
		"Energy drink",
		[],
		"",
		"p-stuff/189",
		"Gen Alpha"
	],
	[
		"photo",
		1,
		"Wireless headphones",
		[],
		"",
		"p-stuff/190",
		"Gen Alpha"
	],
	[
		"photo",
		1,
		"Chunky sneakers",
		[],
		"",
		"p-stuff/191",
		"Gen Alpha"
	],
	[
		"photo",
		1,
		"Doge",
		[],
		"",
		"p-stuff/194",
		"Gen Alpha"
	],
	[
		"photo",
		1,
		"Chips",
		[],
		"",
		"p-stuff/195",
		"Gen Alpha"
	],
	[
		"photo",
		1,
		"The Dab",
		[],
		"",
		"p-stuff/196",
		"Gen Alpha"
	],
	[
		"photo",
		1,
		"Smartwatch",
		[],
		"",
		"p-stuff/197",
		"Gen Alpha"
	],
	[
		"photo",
		1,
		"Meme emojis",
		[],
		"",
		"p-stuff/198",
		"Gen Alpha"
	],
	[
		"photo",
		2,
		"Aardvark",
		[],
		"",
		"p-animals/0",
		"Animals"
	],
	[
		"photo",
		2,
		"African elephant",
		[],
		"",
		"p-animals/1",
		"Animals"
	],
	[
		"photo",
		2,
		"Albatross",
		[],
		"",
		"p-animals/2",
		"Animals"
	],
	[
		"photo",
		2,
		"Alligator",
		[],
		"",
		"p-animals/3",
		"Animals"
	],
	[
		"photo",
		2,
		"Alpaca",
		[],
		"",
		"p-animals/4",
		"Animals"
	],
	[
		"photo",
		2,
		"American mink",
		[],
		"",
		"p-animals/5",
		"Animals"
	],
	[
		"photo",
		2,
		"Anaconda",
		[],
		"",
		"p-animals/6",
		"Animals"
	],
	[
		"photo",
		2,
		"Armadillo",
		[],
		"",
		"p-animals/7",
		"Animals"
	],
	[
		"photo",
		2,
		"Axolotl",
		[],
		"",
		"p-animals/8",
		"Animals"
	],
	[
		"photo",
		2,
		"Aye-aye",
		[],
		"",
		"p-animals/9",
		"Animals"
	],
	[
		"photo",
		2,
		"Baboon",
		[],
		"",
		"p-animals/10",
		"Animals"
	],
	[
		"photo",
		2,
		"Bactrian camel",
		[],
		"",
		"p-animals/11",
		"Animals"
	],
	[
		"photo",
		2,
		"Bald eagle",
		[],
		"",
		"p-animals/12",
		"Animals"
	],
	[
		"photo",
		2,
		"Ball python",
		[],
		"",
		"p-animals/13",
		"Animals"
	],
	[
		"photo",
		2,
		"Beaver",
		[],
		"",
		"p-animals/14",
		"Animals"
	],
	[
		"photo",
		2,
		"Beluga whale",
		[],
		"",
		"p-animals/15",
		"Animals"
	],
	[
		"photo",
		2,
		"Bighorn sheep",
		[],
		"",
		"p-animals/16",
		"Animals"
	],
	[
		"photo",
		2,
		"Bison",
		[],
		"",
		"p-animals/17",
		"Animals"
	],
	[
		"photo",
		2,
		"Blue-ringed octopus",
		[],
		"",
		"p-animals/18",
		"Animals"
	],
	[
		"photo",
		2,
		"Brown bear",
		[],
		"",
		"p-animals/19",
		"Animals"
	],
	[
		"photo",
		2,
		"Bullfrog",
		[],
		"",
		"p-animals/20",
		"Animals"
	],
	[
		"photo",
		2,
		"Bumblebee",
		[],
		"",
		"p-animals/21",
		"Animals"
	],
	[
		"photo",
		2,
		"Camel",
		[],
		"",
		"p-animals/22",
		"Animals"
	],
	[
		"photo",
		2,
		"Canada goose",
		[],
		"",
		"p-animals/23",
		"Animals"
	],
	[
		"photo",
		2,
		"Capybara",
		[],
		"",
		"p-animals/24",
		"Animals"
	],
	[
		"photo",
		2,
		"Caribou",
		[],
		"",
		"p-animals/25",
		"Animals"
	],
	[
		"photo",
		2,
		"Chameleon",
		[],
		"",
		"p-animals/26",
		"Animals"
	],
	[
		"photo",
		2,
		"Cheetah",
		[],
		"",
		"p-animals/27",
		"Animals"
	],
	[
		"photo",
		2,
		"Chimpanzee",
		[],
		"",
		"p-animals/28",
		"Animals"
	],
	[
		"photo",
		2,
		"Chinchilla",
		[],
		"",
		"p-animals/29",
		"Animals"
	],
	[
		"photo",
		2,
		"Clownfish",
		[],
		"",
		"p-animals/30",
		"Animals"
	],
	[
		"photo",
		2,
		"Cockatoo",
		[],
		"",
		"p-animals/31",
		"Animals"
	],
	[
		"photo",
		2,
		"Cougar",
		[],
		"",
		"p-animals/32",
		"Animals"
	],
	[
		"photo",
		2,
		"Coyote",
		[],
		"",
		"p-animals/33",
		"Animals"
	],
	[
		"photo",
		2,
		"Crane",
		[],
		"",
		"p-animals/34",
		"Animals"
	],
	[
		"photo",
		2,
		"Crocodile",
		[],
		"",
		"p-animals/35",
		"Animals"
	],
	[
		"photo",
		2,
		"Cuttlefish",
		[],
		"",
		"p-animals/36",
		"Animals"
	],
	[
		"photo",
		2,
		"Dingo",
		[],
		"",
		"p-animals/37",
		"Animals"
	],
	[
		"photo",
		2,
		"Dragonfly",
		[],
		"",
		"p-animals/38",
		"Animals"
	],
	[
		"photo",
		2,
		"Dung beetle",
		[],
		"",
		"p-animals/39",
		"Animals"
	],
	[
		"photo",
		2,
		"Electric eel",
		[],
		"",
		"p-animals/40",
		"Animals"
	],
	[
		"photo",
		2,
		"Elk",
		[],
		"",
		"p-animals/41",
		"Animals"
	],
	[
		"photo",
		2,
		"Emperor penguin",
		[],
		"",
		"p-animals/42",
		"Animals"
	],
	[
		"photo",
		2,
		"Emu",
		[],
		"",
		"p-animals/43",
		"Animals"
	],
	[
		"photo",
		2,
		"Fennec fox",
		[],
		"",
		"p-animals/44",
		"Animals"
	],
	[
		"photo",
		2,
		"Fire salamander",
		[],
		"",
		"p-animals/45",
		"Animals"
	],
	[
		"photo",
		2,
		"Firefly",
		[],
		"",
		"p-animals/46",
		"Animals"
	],
	[
		"photo",
		2,
		"Flamingo",
		[],
		"",
		"p-animals/47",
		"Animals"
	],
	[
		"photo",
		2,
		"Flying squirrel",
		[],
		"",
		"p-animals/48",
		"Animals"
	],
	[
		"photo",
		2,
		"Frilled lizard",
		[],
		"",
		"p-animals/49",
		"Animals"
	],
	[
		"photo",
		2,
		"Gazelle",
		[],
		"",
		"p-animals/50",
		"Animals"
	],
	[
		"photo",
		2,
		"Gecko",
		[],
		"",
		"p-animals/51",
		"Animals"
	],
	[
		"photo",
		2,
		"Giant anteater",
		[],
		"",
		"p-animals/52",
		"Animals"
	],
	[
		"photo",
		2,
		"Giant panda",
		[],
		"",
		"p-animals/53",
		"Animals"
	],
	[
		"photo",
		2,
		"Gila monster",
		[],
		"",
		"p-animals/54",
		"Animals"
	],
	[
		"photo",
		2,
		"Giraffe",
		[],
		"",
		"p-animals/55",
		"Animals"
	],
	[
		"photo",
		2,
		"Gorilla",
		[],
		"",
		"p-animals/56",
		"Animals"
	],
	[
		"photo",
		2,
		"Grasshopper",
		[],
		"",
		"p-animals/57",
		"Animals"
	],
	[
		"photo",
		2,
		"Great horned owl",
		[],
		"",
		"p-animals/58",
		"Animals"
	],
	[
		"photo",
		2,
		"Great white shark",
		[],
		"",
		"p-animals/59",
		"Animals"
	],
	[
		"photo",
		2,
		"Guinea pig",
		[],
		"",
		"p-animals/60",
		"Animals"
	],
	[
		"photo",
		2,
		"Hammerhead shark",
		[],
		"",
		"p-animals/61",
		"Animals"
	],
	[
		"photo",
		2,
		"Hamster",
		[],
		"",
		"p-animals/62",
		"Animals"
	],
	[
		"photo",
		2,
		"Harbor seal",
		[],
		"",
		"p-animals/63",
		"Animals"
	],
	[
		"photo",
		2,
		"Hedgehog",
		[],
		"",
		"p-animals/64",
		"Animals"
	],
	[
		"photo",
		2,
		"Hippopotamus",
		[],
		"",
		"p-animals/65",
		"Animals"
	],
	[
		"photo",
		2,
		"Horseshoe crab",
		[],
		"",
		"p-animals/66",
		"Animals"
	],
	[
		"photo",
		2,
		"Humpback whale",
		[],
		"",
		"p-animals/67",
		"Animals"
	],
	[
		"photo",
		2,
		"Hyena",
		[],
		"",
		"p-animals/68",
		"Animals"
	],
	[
		"photo",
		2,
		"Iguana",
		[],
		"",
		"p-animals/69",
		"Animals"
	],
	[
		"photo",
		2,
		"Impala",
		[],
		"",
		"p-animals/70",
		"Animals"
	],
	[
		"photo",
		2,
		"Jellyfish",
		[],
		"",
		"p-animals/72",
		"Animals"
	],
	[
		"photo",
		2,
		"Kangaroo",
		[],
		"",
		"p-animals/73",
		"Animals"
	],
	[
		"photo",
		2,
		"King cobra",
		[],
		"",
		"p-animals/74",
		"Animals"
	],
	[
		"photo",
		2,
		"Kiwi",
		[],
		"",
		"p-animals/75",
		"Animals"
	],
	[
		"photo",
		2,
		"Koala",
		[],
		"",
		"p-animals/76",
		"Animals"
	],
	[
		"photo",
		2,
		"Komodo dragon",
		[],
		"",
		"p-animals/77",
		"Animals"
	],
	[
		"photo",
		2,
		"Ladybug",
		[],
		"",
		"p-animals/78",
		"Animals"
	],
	[
		"photo",
		2,
		"Leatherback sea turtle",
		[],
		"",
		"p-animals/79",
		"Animals"
	],
	[
		"photo",
		2,
		"Leopard",
		[],
		"",
		"p-animals/80",
		"Animals"
	],
	[
		"photo",
		2,
		"Lion",
		[],
		"",
		"p-animals/81",
		"Animals"
	],
	[
		"photo",
		2,
		"Lionfish",
		[],
		"",
		"p-animals/82",
		"Animals"
	],
	[
		"photo",
		2,
		"Llama",
		[],
		"",
		"p-animals/83",
		"Animals"
	],
	[
		"photo",
		2,
		"Lobster",
		[],
		"",
		"p-animals/84",
		"Animals"
	],
	[
		"photo",
		2,
		"Manatee",
		[],
		"",
		"p-animals/85",
		"Animals"
	],
	[
		"photo",
		2,
		"Mandarin duck",
		[],
		"",
		"p-animals/86",
		"Animals"
	],
	[
		"photo",
		2,
		"Manta ray",
		[],
		"",
		"p-animals/87",
		"Animals"
	],
	[
		"photo",
		2,
		"Meerkat",
		[],
		"",
		"p-animals/88",
		"Animals"
	],
	[
		"photo",
		2,
		"Monarch butterfly",
		[],
		"",
		"p-animals/89",
		"Animals"
	],
	[
		"photo",
		2,
		"Moose",
		[],
		"",
		"p-animals/90",
		"Animals"
	],
	[
		"photo",
		2,
		"Moray eel",
		[],
		"",
		"p-animals/91",
		"Animals"
	],
	[
		"photo",
		2,
		"Mountain goat",
		[],
		"",
		"p-animals/92",
		"Animals"
	],
	[
		"photo",
		2,
		"Muskox",
		[],
		"",
		"p-animals/93",
		"Animals"
	],
	[
		"photo",
		2,
		"Nautilus",
		[],
		"",
		"p-animals/94",
		"Animals"
	],
	[
		"photo",
		2,
		"Ocelot",
		[],
		"",
		"p-animals/95",
		"Animals"
	],
	[
		"photo",
		2,
		"Octopus",
		[],
		"",
		"p-animals/96",
		"Animals"
	],
	[
		"photo",
		2,
		"Okapi",
		[],
		"",
		"p-animals/97",
		"Animals"
	],
	[
		"photo",
		2,
		"Orangutan",
		[],
		"",
		"p-animals/98",
		"Animals"
	],
	[
		"photo",
		2,
		"Orca",
		[],
		"",
		"p-animals/99",
		"Animals"
	],
	[
		"photo",
		2,
		"Pallas's cat",
		[],
		"",
		"p-animals/100",
		"Animals"
	],
	[
		"photo",
		2,
		"Peacock",
		[],
		"",
		"p-animals/101",
		"Animals"
	],
	[
		"photo",
		2,
		"Pelican",
		[],
		"",
		"p-animals/102",
		"Animals"
	],
	[
		"photo",
		2,
		"Peregrine falcon",
		[],
		"",
		"p-animals/103",
		"Animals"
	],
	[
		"photo",
		2,
		"Piranha",
		[],
		"",
		"p-animals/104",
		"Animals"
	],
	[
		"photo",
		2,
		"Platypus",
		[],
		"",
		"p-animals/105",
		"Animals"
	],
	[
		"photo",
		2,
		"Polar bear",
		[],
		"",
		"p-animals/106",
		"Animals"
	],
	[
		"photo",
		2,
		"Porcupine",
		[],
		"",
		"p-animals/107",
		"Animals"
	],
	[
		"photo",
		2,
		"Praying mantis",
		[],
		"",
		"p-animals/108",
		"Animals"
	],
	[
		"photo",
		2,
		"Proboscis monkey",
		[],
		"",
		"p-animals/109",
		"Animals"
	],
	[
		"photo",
		2,
		"Puffin",
		[],
		"",
		"p-animals/110",
		"Animals"
	],
	[
		"photo",
		2,
		"Quokka",
		[],
		"",
		"p-animals/111",
		"Animals"
	],
	[
		"photo",
		2,
		"Raccoon",
		[],
		"",
		"p-animals/112",
		"Animals"
	],
	[
		"photo",
		2,
		"Rattlesnake",
		[],
		"",
		"p-animals/113",
		"Animals"
	],
	[
		"photo",
		2,
		"Red fox",
		[],
		"",
		"p-animals/114",
		"Animals"
	],
	[
		"photo",
		2,
		"Red panda",
		[],
		"",
		"p-animals/115",
		"Animals"
	],
	[
		"photo",
		2,
		"Rhinoceros",
		[],
		"",
		"p-animals/116",
		"Animals"
	],
	[
		"photo",
		2,
		"Ring-tailed lemur",
		[],
		"",
		"p-animals/117",
		"Animals"
	],
	[
		"photo",
		2,
		"Roadrunner",
		[],
		"",
		"p-animals/118",
		"Animals"
	],
	[
		"photo",
		2,
		"Scorpion",
		[],
		"",
		"p-animals/119",
		"Animals"
	],
	[
		"photo",
		2,
		"Sea otter",
		[],
		"",
		"p-animals/120",
		"Animals"
	],
	[
		"photo",
		2,
		"Sea turtle",
		[],
		"",
		"p-animals/121",
		"Animals"
	],
	[
		"photo",
		2,
		"Seahorse",
		[],
		"",
		"p-animals/122",
		"Animals"
	],
	[
		"photo",
		2,
		"Secretarybird",
		[],
		"",
		"p-animals/123",
		"Animals"
	],
	[
		"photo",
		2,
		"Serval",
		[],
		"",
		"p-animals/124",
		"Animals"
	],
	[
		"photo",
		2,
		"Shoebill",
		[],
		"",
		"p-animals/125",
		"Animals"
	],
	[
		"photo",
		2,
		"Skunk",
		[],
		"",
		"p-animals/126",
		"Animals"
	],
	[
		"photo",
		2,
		"Sloth",
		[],
		"",
		"p-animals/127",
		"Animals"
	],
	[
		"photo",
		2,
		"Snow leopard",
		[],
		"",
		"p-animals/128",
		"Animals"
	],
	[
		"photo",
		2,
		"Squid",
		[],
		"",
		"p-animals/129",
		"Animals"
	],
	[
		"photo",
		2,
		"Stag beetle",
		[],
		"",
		"p-animals/130",
		"Animals"
	],
	[
		"photo",
		2,
		"Stick insect",
		[],
		"",
		"p-animals/131",
		"Animals"
	],
	[
		"photo",
		2,
		"Swan",
		[],
		"",
		"p-animals/132",
		"Animals"
	],
	[
		"photo",
		2,
		"Tarantula",
		[],
		"",
		"p-animals/133",
		"Animals"
	],
	[
		"photo",
		2,
		"Tarsier",
		[],
		"",
		"p-animals/134",
		"Animals"
	],
	[
		"photo",
		2,
		"Tasmanian devil",
		[],
		"",
		"p-animals/135",
		"Animals"
	],
	[
		"photo",
		2,
		"Tiger",
		[],
		"",
		"p-animals/136",
		"Animals"
	],
	[
		"photo",
		2,
		"Tree frog",
		[],
		"",
		"p-animals/137",
		"Animals"
	],
	[
		"photo",
		2,
		"Walrus",
		[],
		"",
		"p-animals/138",
		"Animals"
	],
	[
		"photo",
		2,
		"Warthog",
		[],
		"",
		"p-animals/139",
		"Animals"
	],
	[
		"photo",
		2,
		"Whale shark",
		[],
		"",
		"p-animals/140",
		"Animals"
	],
	[
		"photo",
		2,
		"Wild boar",
		[],
		"",
		"p-animals/141",
		"Animals"
	],
	[
		"photo",
		2,
		"Wildebeest",
		[],
		"",
		"p-animals/142",
		"Animals"
	],
	[
		"photo",
		2,
		"Wolf",
		[],
		"",
		"p-animals/143",
		"Animals"
	],
	[
		"photo",
		2,
		"Wombat",
		[],
		"",
		"p-animals/144",
		"Animals"
	],
	[
		"photo",
		2,
		"Woodpecker",
		[],
		"",
		"p-animals/145",
		"Animals"
	],
	[
		"photo",
		2,
		"Zebra",
		[],
		"",
		"p-animals/146",
		"Animals"
	],
	[
		"photo",
		2,
		"Affogato",
		[],
		"",
		"p-food/0",
		"Desserts"
	],
	[
		"photo",
		2,
		"Alfajor",
		[],
		"",
		"p-food/1",
		"Desserts"
	],
	[
		"photo",
		2,
		"Ambrosia",
		[],
		"",
		"p-food/2",
		"Desserts"
	],
	[
		"photo",
		2,
		"Angel food cake",
		[],
		"",
		"p-food/3",
		"Desserts"
	],
	[
		"photo",
		2,
		"Anzac biscuit",
		[],
		"",
		"p-food/4",
		"Desserts"
	],
	[
		"photo",
		2,
		"Apple crumble",
		[],
		"",
		"p-food/5",
		"Desserts"
	],
	[
		"photo",
		2,
		"Baklava",
		[],
		"",
		"p-food/6",
		"Desserts"
	],
	[
		"photo",
		2,
		"Banana split",
		[],
		"",
		"p-food/7",
		"Desserts"
	],
	[
		"photo",
		2,
		"Banoffee pie",
		[],
		"",
		"p-food/8",
		"Desserts"
	],
	[
		"photo",
		2,
		"Beignet",
		[],
		"",
		"p-food/9",
		"Desserts"
	],
	[
		"photo",
		2,
		"Bibingka",
		[],
		"",
		"p-food/10",
		"Desserts"
	],
	[
		"photo",
		2,
		"Black Forest gateau",
		[],
		"",
		"p-food/11",
		"Desserts"
	],
	[
		"photo",
		2,
		"Bread and butter pudding",
		[],
		"",
		"p-food/12",
		"Desserts"
	],
	[
		"photo",
		2,
		"Bread pudding",
		[],
		"",
		"p-food/13",
		"Desserts"
	],
	[
		"photo",
		2,
		"Bundt cake",
		[],
		"",
		"p-food/14",
		"Desserts"
	],
	[
		"photo",
		2,
		"Cake pop",
		[],
		"",
		"p-food/15",
		"Desserts"
	],
	[
		"photo",
		2,
		"Canelé",
		[],
		"",
		"p-food/16",
		"Desserts"
	],
	[
		"photo",
		2,
		"Cannoli",
		[],
		"",
		"p-food/17",
		"Desserts"
	],
	[
		"photo",
		2,
		"Cheesecake",
		[],
		"",
		"p-food/18",
		"Desserts"
	],
	[
		"photo",
		2,
		"Chimney cake",
		[],
		"",
		"p-food/19",
		"Desserts"
	],
	[
		"photo",
		2,
		"Chocolate brownie",
		[],
		"",
		"p-food/20",
		"Desserts"
	],
	[
		"photo",
		2,
		"Chocolate chip cookie",
		[],
		"",
		"p-food/21",
		"Desserts"
	],
	[
		"photo",
		2,
		"Chocolate lava cake",
		[],
		"",
		"p-food/22",
		"Desserts"
	],
	[
		"photo",
		2,
		"Chocolate truffle",
		[],
		"",
		"p-food/23",
		"Desserts"
	],
	[
		"photo",
		2,
		"Chocotorta",
		[],
		"",
		"p-food/24",
		"Desserts"
	],
	[
		"photo",
		2,
		"Churro",
		[],
		"",
		"p-food/25",
		"Desserts"
	],
	[
		"photo",
		2,
		"Crème brûlée",
		[],
		"",
		"p-food/26",
		"Desserts"
	],
	[
		"photo",
		2,
		"Crêpe Suzette",
		[],
		"",
		"p-food/27",
		"Desserts"
	],
	[
		"photo",
		2,
		"Cupcake",
		[],
		"",
		"p-food/28",
		"Desserts"
	],
	[
		"photo",
		2,
		"Dango",
		[],
		"",
		"p-food/29",
		"Desserts"
	],
	[
		"photo",
		2,
		"Dobos torte",
		[],
		"",
		"p-food/30",
		"Desserts"
	],
	[
		"photo",
		2,
		"Dorayaki",
		[],
		"",
		"p-food/31",
		"Desserts"
	],
	[
		"photo",
		2,
		"Doughnut",
		[],
		"",
		"p-food/32",
		"Desserts"
	],
	[
		"photo",
		2,
		"Éclair",
		[],
		"",
		"p-food/33",
		"Desserts"
	],
	[
		"photo",
		2,
		"Egg tart",
		[],
		"",
		"p-food/34",
		"Desserts"
	],
	[
		"photo",
		2,
		"Eton mess",
		[],
		"",
		"p-food/35",
		"Desserts"
	],
	[
		"photo",
		2,
		"Flan",
		[],
		"",
		"p-food/36",
		"Desserts"
	],
	[
		"photo",
		2,
		"Fruit salad",
		[],
		"",
		"p-food/37",
		"Desserts"
	],
	[
		"photo",
		2,
		"Fruitcake",
		[],
		"",
		"p-food/38",
		"Desserts"
	],
	[
		"photo",
		2,
		"Fudge",
		[],
		"",
		"p-food/39",
		"Desserts"
	],
	[
		"photo",
		2,
		"Funnel cake",
		[],
		"",
		"p-food/40",
		"Desserts"
	],
	[
		"photo",
		2,
		"Gulab jamun",
		[],
		"",
		"p-food/41",
		"Desserts"
	],
	[
		"photo",
		2,
		"Ice cream sundae",
		[],
		"",
		"p-food/42",
		"Desserts"
	],
	[
		"photo",
		2,
		"Jalebi",
		[],
		"",
		"p-food/43",
		"Desserts"
	],
	[
		"photo",
		2,
		"Jell-O",
		[],
		"",
		"p-food/44",
		"Desserts"
	],
	[
		"photo",
		2,
		"Key lime pie",
		[],
		"",
		"p-food/45",
		"Desserts"
	],
	[
		"photo",
		2,
		"Knafeh",
		[],
		"",
		"p-food/46",
		"Desserts"
	],
	[
		"photo",
		2,
		"Kouign-amann",
		[],
		"",
		"p-food/47",
		"Desserts"
	],
	[
		"photo",
		2,
		"Kugelhopf",
		[],
		"",
		"p-food/48",
		"Desserts"
	],
	[
		"photo",
		2,
		"Lamington",
		[],
		"",
		"p-food/49",
		"Desserts"
	],
	[
		"photo",
		2,
		"Linzer torte",
		[],
		"",
		"p-food/50",
		"Desserts"
	],
	[
		"photo",
		2,
		"Macaron",
		[],
		"",
		"p-food/51",
		"Desserts"
	],
	[
		"photo",
		2,
		"Madeleine",
		[],
		"",
		"p-food/52",
		"Desserts"
	],
	[
		"photo",
		2,
		"Marshmallow",
		[],
		"",
		"p-food/53",
		"Desserts"
	],
	[
		"photo",
		2,
		"Mille-feuille",
		[],
		"",
		"p-food/54",
		"Desserts"
	],
	[
		"photo",
		2,
		"Mooncake",
		[],
		"",
		"p-food/55",
		"Desserts"
	],
	[
		"photo",
		2,
		"Panettone",
		[],
		"",
		"p-food/56",
		"Desserts"
	],
	[
		"photo",
		2,
		"Pastel de nata",
		[],
		"",
		"p-food/57",
		"Desserts"
	],
	[
		"photo",
		2,
		"Pavlova",
		[],
		"",
		"p-food/58",
		"Desserts"
	],
	[
		"photo",
		2,
		"Peach cobbler",
		[],
		"",
		"p-food/59",
		"Desserts"
	],
	[
		"photo",
		2,
		"Peanut brittle",
		[],
		"",
		"p-food/60",
		"Desserts"
	],
	[
		"photo",
		2,
		"Pecan pie",
		[],
		"",
		"p-food/61",
		"Desserts"
	],
	[
		"photo",
		2,
		"Pineapple upside-down cake",
		[],
		"",
		"p-food/62",
		"Desserts"
	],
	[
		"photo",
		2,
		"Pound cake",
		[],
		"",
		"p-food/63",
		"Desserts"
	],
	[
		"photo",
		2,
		"Profiterole",
		[],
		"",
		"p-food/64",
		"Desserts"
	],
	[
		"photo",
		2,
		"Pumpkin pie",
		[],
		"",
		"p-food/65",
		"Desserts"
	],
	[
		"photo",
		2,
		"Ras malai",
		[],
		"",
		"p-food/66",
		"Desserts"
	],
	[
		"photo",
		2,
		"Red velvet cake",
		[],
		"",
		"p-food/67",
		"Desserts"
	],
	[
		"photo",
		2,
		"S'more",
		[],
		"",
		"p-food/69",
		"Desserts"
	],
	[
		"photo",
		2,
		"Sachertorte",
		[],
		"",
		"p-food/70",
		"Desserts"
	],
	[
		"photo",
		2,
		"Semifreddo",
		[],
		"",
		"p-food/71",
		"Desserts"
	],
	[
		"photo",
		2,
		"Sesame ball",
		[],
		"",
		"p-food/72",
		"Desserts"
	],
	[
		"photo",
		2,
		"Sorbet",
		[],
		"",
		"p-food/73",
		"Desserts"
	],
	[
		"photo",
		2,
		"Sticky toffee pudding",
		[],
		"",
		"p-food/74",
		"Desserts"
	],
	[
		"photo",
		2,
		"Swiss roll",
		[],
		"",
		"p-food/75",
		"Desserts"
	],
	[
		"photo",
		2,
		"Taiyaki",
		[],
		"",
		"p-food/76",
		"Desserts"
	],
	[
		"photo",
		2,
		"Tangyuan",
		[],
		"",
		"p-food/77",
		"Desserts"
	],
	[
		"photo",
		2,
		"Tiramisu",
		[],
		"",
		"p-food/78",
		"Desserts"
	],
	[
		"photo",
		2,
		"Toffee",
		[],
		"",
		"p-food/79",
		"Desserts"
	],
	[
		"photo",
		2,
		"Trifle",
		[],
		"",
		"p-food/80",
		"Desserts"
	],
	[
		"photo",
		2,
		"Ube halaya",
		[],
		"",
		"p-food/81",
		"Desserts"
	],
	[
		"photo",
		2,
		"Whoopie pie",
		[],
		"",
		"p-food/82",
		"Desserts"
	],
	[
		"scramble",
		1,
		"Stitch",
		[],
		"ITCHTS",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Moana",
		[],
		"AAMON",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Rapunzel",
		[],
		"ZPEURLAN",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Shrek",
		[],
		"KHSRE",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Donkey",
		[],
		"ENKOYD",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Puss in Boots",
		[],
		"PSS N BTS",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Princess Fiona",
		[],
		"PRNCSS FN",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Lightning McQueen",
		[],
		"LGHTNNG MCQN",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Mater",
		[],
		"METAR",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Mike Wazowski",
		[],
		"MK WZWSK",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Lincoln Loud",
		[],
		"LNCLN LD",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Dipper Pines",
		[],
		"DPPR PNS",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Mabel Pines",
		[],
		"MBL PNS",
		"",
		"Cartoons"
	],
	[
		"vowels",
		3,
		"Grunkle Stan",
		[],
		"GR NKLSTN",
		"",
		"Cartoons"
	],
	[
		"vowels",
		3,
		"Amity Blight",
		[],
		"MTYBL GHT",
		"",
		"Cartoons"
	],
	[
		"vowels",
		3,
		"Anne Boonchuy",
		[],
		"NNBNC HY",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Perry the Platypus",
		[],
		"PRRY TH PLTYPS",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Phineas Flynn",
		[],
		"PHNS FLYNN",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Dr. Heinz Doofenshmirtz",
		[],
		"DR HNZ DFNSHMRTZ",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Carl Fredricksen",
		[],
		"CRL FRDRCKSN",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Mr. Incredible",
		[],
		"MR NCRDBL",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Tiana",
		[],
		"NIAAT",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Pikachu",
		[],
		"KHUCAPI",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Sonic the Hedgehog",
		[],
		"SNC TH HDGHG",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"SpongeBob SquarePants",
		[],
		"SPNGBB SQRPNTS",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Patrick Star",
		[],
		"PTRCK STR",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Squidward Tentacles",
		[],
		"SQDWRD TNTCLS",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Sandy Cheeks",
		[],
		"SNDY CHKS",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Pearl Krabs",
		[],
		"PRL KRBS",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Ben Tennyson",
		[],
		"BN TNNYSN",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Finn the Human",
		[],
		"FNN TH HMN",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Jake the Dog",
		[],
		"JK TH DG",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Steven Universe",
		[],
		"STVN NVRS",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Garnet",
		[],
		"NTREGA",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Pearl",
		[],
		"PARLE",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Amethyst",
		[],
		"AHEYTSMT",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Beast",
		[],
		"TSABE",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Gambit",
		[],
		"TIGBMA",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Scarlet Witch",
		[],
		"SCRLT WTCH",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Colossus",
		[],
		"SOOSLUSC",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"War Machine",
		[],
		"WR MCHN",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Captain America",
		[],
		"CPTN MRC",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Cyclops",
		[],
		"YCLPOSC",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Venom",
		[],
		"VNMOE",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Hawkeye",
		[],
		"HWKEAEY",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Doctor Strange",
		[],
		"DCTR STRNG",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Mysterio",
		[],
		"STRYIEOM",
		"",
		"Marvel"
	],
	[
		"scramble",
		3,
		"Wolverine",
		[],
		"WIREVONLE",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Jubilee",
		[],
		"ELIUBJE",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Ghost Rider",
		[],
		"GHST RDR",
		"",
		"Marvel"
	],
	[
		"scramble",
		3,
		"Nightcrawler",
		[],
		"RWALCTRIHENG",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Rogue",
		[],
		"GROEU",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Black Panther",
		[],
		"BLCK PNTHR",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Black Cat",
		[],
		"BLCK CT",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Moon Knight",
		[],
		"MN KNGHT",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Doctor Octopus",
		[],
		"DCTR CTPS",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Red Skull",
		[],
		"RD SKLL",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Magneto",
		[],
		"OGTMNAE",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Green Goblin",
		[],
		"GRN GBLN",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Punisher",
		[],
		"SUIHENPR",
		"",
		"Marvel"
	],
	[
		"scramble",
		3,
		"Daredevil",
		[],
		"LRDIVEADE",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Storm",
		[],
		"SOMTR",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Mystique",
		[],
		"QSYTEMIU",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Black Widow",
		[],
		"BLCK WDW",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Groot",
		[],
		"GTOOR",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Thanos",
		[],
		"HAOTNS",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Rocket Raccoon",
		[],
		"RCKT RCCN",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Thing",
		[],
		"IHNTG",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Human Torch",
		[],
		"HMN TRCH",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Silver Surfer",
		[],
		"SLVR SRFR",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Professor X",
		[],
		"PRFSSR X",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Nick Fury",
		[],
		"NCK FRY",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Falcon",
		[],
		"ANFCOL",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Doctor Doom",
		[],
		"DCTR DM",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Gamora",
		[],
		"GRAMOA",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Winter Soldier",
		[],
		"WNTR SLDR",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Ultron",
		[],
		"UOTLNR",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Mister Fantastic",
		[],
		"MSTR FNTSTC",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Invisible Woman",
		[],
		"NVSBL WMN",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Kingpin",
		[],
		"GNKNIPI",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Carnage",
		[],
		"RANCEAG",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Drax the Destroyer",
		[],
		"DRX TH DSTRYR",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Galactus",
		[],
		"SLTCGAAU",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Blade",
		[],
		"LBDAE",
		"",
		"Marvel"
	],
	[
		"scramble",
		3,
		"Juggernaut",
		[],
		"GTJUURENGA",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Iceman",
		[],
		"NEIACM",
		"",
		"Marvel"
	],
	[
		"scramble",
		3,
		"Quicksilver",
		[],
		"LVKUIRIQCSE",
		"",
		"Marvel"
	],
	[
		"scramble",
		3,
		"Sabretooth",
		[],
		"OAEOSBTTRH",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Elektra",
		[],
		"TKLRAEE",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Emma Frost",
		[],
		"MM FRST",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Nebula",
		[],
		"BUELNA",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Mantis",
		[],
		"NSAIMT",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Rhino",
		[],
		"IHRNO",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Sandman",
		[],
		"DASNAMN",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Electro",
		[],
		"ETCLERO",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Vulture",
		[],
		"TRUELUV",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Lizard",
		[],
		"DLRIAZ",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Psylocke",
		[],
		"ESPCOYLK",
		"",
		"Marvel"
	],
	[
		"scramble",
		3,
		"Shadowcat",
		[],
		"AWCTDOAHS",
		"",
		"Marvel"
	],
	[
		"scramble",
		3,
		"Apocalypse",
		[],
		"SALCYEPOPA",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Mister Sinister",
		[],
		"MSTR SNSTR",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Iron Monger",
		[],
		"RN MNGR",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Namor",
		[],
		"ONMRA",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Domino",
		[],
		"DOIMON",
		"",
		"Marvel"
	],
	[
		"scramble",
		3,
		"Taskmaster",
		[],
		"RTTSSKEAAM",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Medusa",
		[],
		"SMUADE",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Black Bolt",
		[],
		"BLCK BLT",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Havok",
		[],
		"KOHVA",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Mephisto",
		[],
		"POMETSHI",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Dormammu",
		[],
		"MDOMRUMA",
		"",
		"Marvel"
	],
	[
		"scramble",
		3,
		"Abomination",
		[],
		"OBAMIANNOTI",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"MODOK",
		[],
		"OKMOD",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Cloak",
		[],
		"AKCOL",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Dagger",
		[],
		"RGDEGA",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Shocker",
		[],
		"OSKHECR",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Warner Bros.",
		[],
		"WRNR BRS",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Target",
		[],
		"RGATET",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Adidas",
		[],
		"DIAADS",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"Mastercard",
		[],
		"CREMTDSRAA",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Barclays",
		[],
		"YALBCRAS",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"Mitsubishi",
		[],
		"BSMISTHIIU",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Ericsson",
		[],
		"SCNROSEI",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"Wikipedia",
		[],
		"DPKIEWAII",
		"",
		"Brands"
	],
	[
		"vowels",
		1,
		"Bank of America",
		[],
		"BNK F MRC",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"NVIDIA",
		[],
		"IVDNAI",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Shell",
		[],
		"HELSL",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Apple",
		[],
		"ELAPP",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Pepsi",
		[],
		"EPIPS",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Atari",
		[],
		"IRTAA",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"PlayStation",
		[],
		"OINTPATAYSL",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Amazon",
		[],
		"AOMNAZ",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Dolby",
		[],
		"LDBOY",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"Starbucks",
		[],
		"KCAUTSBRS",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Google",
		[],
		"OGEOGL",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Unilever",
		[],
		"EUERNLIV",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Kodak",
		[],
		"DKOAK",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Beats",
		[],
		"BETSA",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"YouTube",
		[],
		"EUOUBYT",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Adobe",
		[],
		"DBAOE",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"PayPal",
		[],
		"ALYAPP",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"Quiksilver",
		[],
		"IRLVQKSIUE",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Rolex",
		[],
		"XOERL",
		"",
		"Brands"
	],
	[
		"vowels",
		2,
		"Fruit of the Loom",
		[],
		"FRT F TH LM",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Motorola",
		[],
		"TOOLAROM",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Linux",
		[],
		"UNILX",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Chanel",
		[],
		"LNEAHC",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Pringles",
		[],
		"SPEGINLR",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Chipotle",
		[],
		"LOTEHPIC",
		"",
		"Brands"
	],
	[
		"vowels",
		2,
		"In-N-Out Burger",
		[],
		"NNT BRGR",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"Carrefour",
		[],
		"ROUFARERC",
		"",
		"Brands"
	],
	[
		"vowels",
		1,
		"Burger King",
		[],
		"BRGR KNG",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Quiznos",
		[],
		"NUIOSZQ",
		"",
		"Brands"
	],
	[
		"vowels",
		1,
		"Krispy Kreme",
		[],
		"KRSPY KRM",
		"",
		"Brands"
	],
	[
		"vowels",
		2,
		"Panera Bread",
		[],
		"PNR BRD",
		"",
		"Brands"
	],
	[
		"vowels",
		2,
		"Red Lobster",
		[],
		"RD LBSTR",
		"",
		"Brands"
	],
	[
		"vowels",
		1,
		"Little Caesars",
		[],
		"LTTL CSRS",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Doritos",
		[],
		"OIRSTDO",
		"",
		"Brands"
	],
	[
		"vowels",
		1,
		"Monster Energy",
		[],
		"MNSTR NRGY",
		"",
		"Brands"
	],
	[
		"vowels",
		1,
		"British Airways",
		[],
		"BRTSH RWYS",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Chase",
		[],
		"CAESH",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"Chevrolet",
		[],
		"VETOHRLEC",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Discord",
		[],
		"CDRSDIO",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Facebook",
		[],
		"OBFECAKO",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Gucci",
		[],
		"ICUGC",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"Microsoft",
		[],
		"ORCMOTIFS",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Mobil",
		[],
		"ILBOM",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"ChatGPT",
		[],
		"PTAHTGC",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Pampers",
		[],
		"ARMEPPS",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Reddit",
		[],
		"IEDTDR",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Roblox",
		[],
		"OXRBOL",
		"",
		"Brands"
	],
	[
		"vowels",
		2,
		"Rockstar Games",
		[],
		"RCKSTR GMS",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Snapchat",
		[],
		"PSCANHTA",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Steam",
		[],
		"AETSM",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"Tripadvisor",
		[],
		"VDTAOSPRRII",
		"",
		"Brands"
	],
	[
		"vowels",
		2,
		"Buffalo Wild Wings",
		[],
		"BFFL WLD WNGS",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Cinnabon",
		[],
		"ANBNONIC",
		"",
		"Brands"
	],
	[
		"vowels",
		2,
		"Cold Stone Creamery",
		[],
		"CLD STN CRMRY",
		"",
		"Brands"
	],
	[
		"vowels",
		2,
		"Jack in the Box",
		[],
		"JCK N TH BX",
		"",
		"Brands"
	],
	[
		"vowels",
		2,
		"LongHorn Steakhouse",
		[],
		"LNGHRN STKHS",
		"",
		"Brands"
	],
	[
		"vowels",
		2,
		"Olive Garden",
		[],
		"LV GRDN",
		"",
		"Brands"
	],
	[
		"vowels",
		1,
		"Panda Express",
		[],
		"PND XPRSS",
		"",
		"Brands"
	],
	[
		"vowels",
		1,
		"Shake Shack",
		[],
		"SHK SHCK",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Subway",
		[],
		"WBUYAS",
		"",
		"Brands"
	],
	[
		"vowels",
		2,
		"Texas Roadhouse",
		[],
		"TXS RDHS",
		"",
		"Brands"
	],
	[
		"vowels",
		2,
		"TGI Fridays",
		[],
		"TG FRDYS",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"Whataburger",
		[],
		"AGRUAHETRWB",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"ASICS",
		[],
		"SISAC",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Crocs",
		[],
		"RCSOC",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Guess",
		[],
		"SEUGS",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Hurley",
		[],
		"YEUHRL",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Lacoste",
		[],
		"STALOCE",
		"",
		"Brands"
	],
	[
		"vowels",
		2,
		"Louis Vuitton",
		[],
		"LS VTTN",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"Lululemon",
		[],
		"LUULOMLNE",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"Patagonia",
		[],
		"AOPAINGTA",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"Timberland",
		[],
		"RMTDAEBNIL",
		"",
		"Brands"
	],
	[
		"vowels",
		3,
		"Tory Burch",
		[],
		"TRYBR CH",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Versace",
		[],
		"ECAERSV",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Bentley",
		[],
		"LEYTBNE",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Buick",
		[],
		"UBIKC",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Cadillac",
		[],
		"ACDICLLA",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Honda",
		[],
		"DNHOA",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Hyundai",
		[],
		"UHYDINA",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Infiniti",
		[],
		"NNTFIIII",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Jaguar",
		[],
		"ARJGAU",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Lexus",
		[],
		"XLUES",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Maserati",
		[],
		"ASRATIEM",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Mazda",
		[],
		"AMAZD",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Peugeot",
		[],
		"TGOUPEE",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Pontiac",
		[],
		"ICAPONT",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Renault",
		[],
		"RULANET",
		"",
		"Brands"
	],
	[
		"scramble",
		2,
		"Saturn",
		[],
		"NAUTSR",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Subaru",
		[],
		"SAUURB",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Suzuki",
		[],
		"UISUZK",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Tesla",
		[],
		"ETLSA",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Toyota",
		[],
		"ATTYOO",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"Volkswagen",
		[],
		"NSWLKVGAOE",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Amblin",
		[],
		"BLNIAM",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"DreamWorks",
		[],
		"KSMRRWOEAD",
		"",
		"Brands"
	],
	[
		"vowels",
		3,
		"Touchstone Pictures",
		[],
		"TCHST NPCTRS",
		"",
		"Brands"
	],
	[
		"vowels",
		2,
		"TriStar Pictures",
		[],
		"TRSTR PCTRS",
		"",
		"Brands"
	],
	[
		"scramble",
		1,
		"Disney",
		[],
		"EDYINS",
		"",
		"Brands"
	],
	[
		"scramble",
		3,
		"BlackBerry",
		[],
		"RCAEYBLKBR",
		"",
		"Gadgets"
	],
	[
		"vowels",
		1,
		"Motorola Razr",
		[],
		"MTRL RZR",
		"",
		"Gadgets"
	],
	[
		"scramble",
		1,
		"iPhone",
		[],
		"EOPHNI",
		"",
		"Gadgets"
	],
	[
		"vowels",
		1,
		"Nintendo DS",
		[],
		"NNTND DS",
		"",
		"Gadgets"
	],
	[
		"vowels",
		2,
		"iPod Shuffle",
		[],
		"PD SHFFL",
		"",
		"Gadgets"
	],
	[
		"scramble",
		1,
		"Kinect",
		[],
		"NEKITC",
		"",
		"Gadgets"
	],
	[
		"scramble",
		1,
		"Kindle",
		[],
		"IKNLED",
		"",
		"Gadgets"
	],
	[
		"scramble",
		2,
		"Sidekick",
		[],
		"DIIKSKEC",
		"",
		"Gadgets"
	],
	[
		"scramble",
		2,
		"Netbook",
		[],
		"KENOTOB",
		"",
		"Gadgets"
	],
	[
		"scramble",
		1,
		"Fitbit",
		[],
		"FIBTTI",
		"",
		"Gadgets"
	],
	[
		"scramble",
		1,
		"GoPro",
		[],
		"OGORP",
		"",
		"Gadgets"
	],
	[
		"vowels",
		3,
		"Google Glass",
		[],
		"GGLGL SS",
		"",
		"Gadgets"
	],
	[
		"scramble",
		3,
		"Chromecast",
		[],
		"TCAMSREHCO",
		"",
		"Gadgets"
	],
	[
		"scramble",
		2,
		"AirPods",
		[],
		"IORSADP",
		"",
		"Gadgets"
	],
	[
		"vowels",
		1,
		"Nintendo Switch",
		[],
		"NNTND SWTCH",
		"",
		"Gadgets"
	],
	[
		"scramble",
		3,
		"Hoverboard",
		[],
		"RHDVEBORAO",
		"",
		"Gadgets"
	],
	[
		"vowels",
		1,
		"Apple Watch",
		[],
		"PPL WTCH",
		"",
		"Gadgets"
	],
	[
		"scramble",
		3,
		"Spectacles",
		[],
		"TSELCCASPE",
		"",
		"Gadgets"
	],
	[
		"scramble",
		1,
		"Oculus",
		[],
		"OCSUUL",
		"",
		"Gadgets"
	],
	[
		"scramble",
		2,
		"Skittles",
		[],
		"STLIKSTE",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		1,
		"Sour Patch Kids",
		[],
		"SR PTCH KDS",
		"",
		"Candy & snacks"
	],
	[
		"scramble",
		2,
		"Gushers",
		[],
		"HERGSUS",
		"",
		"Candy & snacks"
	],
	[
		"scramble",
		3,
		"Starburst",
		[],
		"BUSRSRTTA",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		1,
		"Pixy Stix",
		[],
		"PXY STX",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		1,
		"Kim Possible",
		[],
		"KM PSSBL",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Jimmy Neutron",
		[],
		"JMMY NTRN",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Stewie Griffin",
		[],
		"STW GRFFN",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Cookie Monster",
		[],
		"CK MNSTR",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		1,
		"Abby Cadabby",
		[],
		"BBY CDBBY",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		1,
		"Oscar the Grouch",
		[],
		"SCR TH GRCH",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Grover",
		[],
		"EVOGRR",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Ernie",
		[],
		"ENIRE",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		1,
		"Count von Count",
		[],
		"CNT VN CNT",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		1,
		"Kermit the Frog",
		[],
		"KRMT TH FRG",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Rosita",
		[],
		"IATOSR",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		2,
		"Telly Monster",
		[],
		"TLLY MNSTR",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Julia",
		[],
		"JALUI",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Snuffy",
		[],
		"UFSFNY",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Murray",
		[],
		"URYRMA",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		2,
		"Prairie Dawn",
		[],
		"PRR DWN",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		2,
		"Slimey the Worm",
		[],
		"SLMY TH WRM",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		2,
		"Little Bird",
		[],
		"LTTL BRD",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		3,
		"Herry Monster",
		[],
		"HRRY MNSTR",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		3,
		"Two-Headed Monster",
		[],
		"TWHD DMNSTR",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		2,
		"Tango",
		[],
		"GNOAT",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		2,
		"Gonger",
		[],
		"EORNGG",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		2,
		"Barkley",
		[],
		"ARBKYLE",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		3,
		"Gabrielle",
		[],
		"LGEBLEAIR",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		2,
		"Tamir",
		[],
		"RITMA",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		2,
		"Frazzle",
		[],
		"EALZZRF",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		3,
		"Goldilocks",
		[],
		"LOODCISGKL",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		3,
		"Roosevelt Franklin",
		[],
		"RSVLTF RNKLN",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		3,
		"Sherlock Hemlock",
		[],
		"SHRLC KHMLCK",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		3,
		"Lefty the Salesman",
		[],
		"LFTY THSL SMN",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		2,
		"MrBeast",
		[],
		"BETRSAM",
		"",
		"Social media"
	],
	[
		"vowels",
		1,
		"Khaby Lame",
		[],
		"KHBY LM",
		"",
		"Social media"
	],
	[
		"vowels",
		1,
		"Charli D'Amelio",
		[],
		"CHRL DML",
		"",
		"Social media"
	],
	[
		"scramble",
		3,
		"IShowSpeed",
		[],
		"DHWEOEIPSS",
		"",
		"Social media"
	],
	[
		"vowels",
		1,
		"Ms. Rachel",
		[],
		"MS RCHL",
		"",
		"Social media"
	],
	[
		"vowels",
		1,
		"Billie Eilish",
		[],
		"BLL LSH",
		"",
		"Social media"
	],
	[
		"vowels",
		1,
		"Millie Bobby Brown",
		[],
		"MLL BBBY BRWN",
		"",
		"Social media"
	],
	[
		"vowels",
		1,
		"Olivia Rodrigo",
		[],
		"LV RDRG",
		"",
		"Social media"
	],
	[
		"vowels",
		1,
		"Simone Biles",
		[],
		"SMN BLS",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Brent Rivera",
		[],
		"BRNT RVR",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Stokes Twins",
		[],
		"STKS TWNS",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Mark Rober",
		[],
		"MRK RBR",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Emma Chamberlain",
		[],
		"MM CHMBRLN",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Dhar Mann",
		[],
		"DHR MNN",
		"",
		"Social media"
	],
	[
		"scramble",
		1,
		"Dream",
		[],
		"RMDAE",
		"",
		"Social media"
	],
	[
		"scramble",
		3,
		"TommyInnit",
		[],
		"NITOMNTYMI",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Jenna Ortega",
		[],
		"JNN RTG",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Finn Wolfhard",
		[],
		"FNN WLFHRD",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Gaten Matarazzo",
		[],
		"GTN MTRZZ",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Noah Schnapp",
		[],
		"NH SCHNPP",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Shawn Mendes",
		[],
		"SHWN MNDS",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Kylie Jenner",
		[],
		"KYL JNNR",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Skai Jackson",
		[],
		"SK JCKSN",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Halle Bailey",
		[],
		"HLL BLY",
		"",
		"Social media"
	],
	[
		"scramble",
		2,
		"Jungkook",
		[],
		"OKJUNOKG",
		"",
		"Social media"
	],
	[
		"scramble",
		2,
		"Druski",
		[],
		"IUKRDS",
		"",
		"Social media"
	],
	[
		"vowels",
		3,
		"Marques Brownlee",
		[],
		"MRQSBR WNL",
		"",
		"Social media"
	],
	[
		"vowels",
		3,
		"Rhett & Link",
		[],
		"RH TTLNK",
		"",
		"Social media"
	],
	[
		"vowels",
		3,
		"Nick DiGiovanni",
		[],
		"NCKD GVNN",
		"",
		"Social media"
	],
	[
		"vowels",
		3,
		"Steven Bartlett",
		[],
		"STV NBRTLTT",
		"",
		"Social media"
	],
	[
		"vowels",
		3,
		"James Charles",
		[],
		"JMSCH RLS",
		"",
		"Social media"
	],
	[
		"vowels",
		3,
		"Camila Cabello",
		[],
		"CMLC BLL",
		"",
		"Social media"
	],
	[
		"vowels",
		3,
		"Bella Thorne",
		[],
		"BLL THRN",
		"",
		"Social media"
	],
	[
		"vowels",
		3,
		"Jaden Smith",
		[],
		"JDNS MTH",
		"",
		"Social media"
	],
	[
		"vowels",
		3,
		"Willow Smith",
		[],
		"WLLWS MTH",
		"",
		"Social media"
	],
	[
		"vowels",
		3,
		"Jack Harlow",
		[],
		"JC KHRLW",
		"",
		"Social media"
	],
	[
		"vowels",
		3,
		"Madison Beer",
		[],
		"MD SNBR",
		"",
		"Social media"
	],
	[
		"scramble",
		1,
		"Teddy",
		[],
		"YDDTE",
		"",
		"Bob's Burgers"
	],
	[
		"vowels",
		1,
		"Jimmy Pesto",
		[],
		"JMMY PST",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		1,
		"Tammy",
		[],
		"MYAMT",
		"",
		"Bob's Burgers"
	],
	[
		"vowels",
		1,
		"Mr. Fischoeder",
		[],
		"MR FSCHDR",
		"",
		"Bob's Burgers"
	],
	[
		"vowels",
		2,
		"Andy and Ollie",
		[],
		"NDY ND LL",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		2,
		"Jocelyn",
		[],
		"ECLYONJ",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		1,
		"Darryl",
		[],
		"LARYRD",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		2,
		"Courtney",
		[],
		"UORETCYN",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		1,
		"Logan",
		[],
		"LAGNO",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		1,
		"Millie",
		[],
		"IIMELL",
		"",
		"Bob's Burgers"
	],
	[
		"vowels",
		2,
		"Edith and Harold",
		[],
		"DTH ND HRLD",
		"",
		"Bob's Burgers"
	],
	[
		"vowels",
		2,
		"Ms. LaBonz",
		[],
		"MS LBNZ",
		"",
		"Bob's Burgers"
	],
	[
		"vowels",
		2,
		"Officer Bosco",
		[],
		"FFCR BSC",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		2,
		"Reggie",
		[],
		"EGGEIR",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		2,
		"Henry",
		[],
		"RNEYH",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		2,
		"Sasha",
		[],
		"ASASH",
		"",
		"Bob's Burgers"
	],
	[
		"vowels",
		3,
		"Mr. Branca",
		[],
		"MR BRNC",
		"",
		"Bob's Burgers"
	],
	[
		"vowels",
		3,
		"Mr. Ambrose",
		[],
		"MRMB RS",
		"",
		"Bob's Burgers"
	],
	[
		"vowels",
		3,
		"Ms. Schnur",
		[],
		"MS SCHNR",
		"",
		"Bob's Burgers"
	],
	[
		"vowels",
		3,
		"Ms. Merkin",
		[],
		"MSM RKN",
		"",
		"Bob's Burgers"
	],
	[
		"vowels",
		3,
		"Al and Gloria",
		[],
		"LND GLR",
		"",
		"Bob's Burgers"
	],
	[
		"vowels",
		3,
		"Mike the Mailman",
		[],
		"MK TH MLMN",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		2,
		"Gretchen",
		[],
		"ENRHCGET",
		"",
		"Bob's Burgers"
	],
	[
		"vowels",
		3,
		"Felix Fischoeder",
		[],
		"FLXFSCH DR",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		2,
		"Mickey",
		[],
		"EKCIMY",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		2,
		"Randy",
		[],
		"RDANY",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		2,
		"Critter",
		[],
		"RCRITET",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		3,
		"PalmPilot",
		[],
		"OLPMPTIAL",
		"",
		"Gadgets"
	],
	[
		"vowels",
		1,
		"Game Boy Color",
		[],
		"GM BY CLR",
		"",
		"Gadgets"
	],
	[
		"scramble",
		1,
		"Pager",
		[],
		"ARPEG",
		"",
		"Gadgets"
	],
	[
		"scramble",
		2,
		"Discman",
		[],
		"CSNMADI",
		"",
		"Gadgets"
	],
	[
		"vowels",
		2,
		"Dial-up modem",
		[],
		"DLP MDM",
		"",
		"Gadgets"
	],
	[
		"vowels",
		1,
		"USB flash drive",
		[],
		"SB FLSH DRV",
		"",
		"Gadgets"
	],
	[
		"vowels",
		2,
		"GPS navigator",
		[],
		"GPS NVGTR",
		"",
		"Gadgets"
	],
	[
		"vowels",
		2,
		"Bluetooth headset",
		[],
		"BLTTH HDST",
		"",
		"Gadgets"
	],
	[
		"scramble",
		3,
		"Dreamcast",
		[],
		"RATDSMAEC",
		"",
		"Gadgets"
	],
	[
		"scramble",
		1,
		"Segway",
		[],
		"YWSGEA",
		"",
		"Gadgets"
	],
	[
		"scramble",
		2,
		"Talkboy",
		[],
		"YBKTLAO",
		"",
		"Gadgets"
	],
	[
		"scramble",
		1,
		"Roomba",
		[],
		"OABOMR",
		"",
		"Gadgets"
	],
	[
		"vowels",
		2,
		"Wii Balance Board",
		[],
		"W BLNC BRD",
		"",
		"Gadgets"
	],
	[
		"vowels",
		3,
		"Apple Newton",
		[],
		"PPL NWTN",
		"",
		"Gadgets"
	],
	[
		"scramble",
		2,
		"MiniDisc",
		[],
		"ISMIDNIC",
		"",
		"Gadgets"
	],
	[
		"vowels",
		2,
		"Game Boy Advance",
		[],
		"GM BY DVNC",
		"",
		"Gadgets"
	],
	[
		"vowels",
		3,
		"Virtual Boy",
		[],
		"VRT LBY",
		"",
		"Gadgets"
	],
	[
		"vowels",
		1,
		"Sega Genesis",
		[],
		"SG GNSS",
		"",
		"Gadgets"
	],
	[
		"scramble",
		2,
		"Overalls",
		[],
		"VREALSOL",
		"",
		"Fashion"
	],
	[
		"vowels",
		2,
		"Tear-away pants",
		[],
		"TRWY PNTS",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"JNCO jeans",
		[],
		"JNC JNS",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Silly Bandz",
		[],
		"SLLY BNDZ",
		"",
		"Fashion"
	],
	[
		"scramble",
		1,
		"Heelys",
		[],
		"YHEESL",
		"",
		"Fashion"
	],
	[
		"vowels",
		2,
		"Butterfly clips",
		[],
		"BTTRFLY CLPS",
		"",
		"Fashion"
	],
	[
		"vowels",
		2,
		"The Rachel",
		[],
		"TH RCHL",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Frosted tips",
		[],
		"FRSTD TPS",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Dr. Martens",
		[],
		"DR MRTNS",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Platform sneakers",
		[],
		"PLTFRM SNKRS",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Bucket hat",
		[],
		"BCKT HT",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Jelly shoes",
		[],
		"JLLY SHS",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Fanny pack",
		[],
		"FNNY PCK",
		"",
		"Fashion"
	],
	[
		"scramble",
		3,
		"Hypercolor",
		[],
		"LYEOCRROPH",
		"",
		"Fashion"
	],
	[
		"vowels",
		2,
		"Starter jacket",
		[],
		"STRTR JCKT",
		"",
		"Fashion"
	],
	[
		"vowels",
		2,
		"Body glitter",
		[],
		"BDY GLTTR",
		"",
		"Fashion"
	],
	[
		"vowels",
		2,
		"Slip dress",
		[],
		"SLP DRSS",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Bandana",
		[],
		"NDANABA",
		"",
		"Fashion"
	],
	[
		"scramble",
		3,
		"Scrunchie",
		[],
		"UNRICHSCE",
		"",
		"Fashion"
	],
	[
		"vowels",
		2,
		"Reebok Pump",
		[],
		"RBK PMP",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Cargo shorts",
		[],
		"CRG SHRTS",
		"",
		"Fashion"
	],
	[
		"vowels",
		2,
		"Shutter shades",
		[],
		"SHTTR SHDS",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Hammer pants",
		[],
		"HMMR PNTS",
		"",
		"Fashion"
	],
	[
		"vowels",
		2,
		"Backwards clothes",
		[],
		"BCKWRDS CLTHS",
		"",
		"Fashion"
	],
	[
		"vowels",
		3,
		"Canadian tuxedo",
		[],
		"CND NTXD",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Curtains",
		[],
		"ATINSUCR",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Gauchos",
		[],
		"CHUGOAS",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Pashmina",
		[],
		"SAHIMPNA",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Timberland boots",
		[],
		"TMBRLND BTS",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Low-rise jeans",
		[],
		"LWRS JNS",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Flannel shirt",
		[],
		"FLNNL SHRT",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Slap bracelet",
		[],
		"SLP BRCLT",
		"",
		"Fashion"
	],
	[
		"vowels",
		2,
		"WWJD bracelet",
		[],
		"WWJD BRCLT",
		"",
		"Fashion"
	],
	[
		"vowels",
		2,
		"Big League Chew",
		[],
		"BG LG CHW",
		"",
		"Candy & snacks"
	],
	[
		"scramble",
		3,
		"Dunkaroos",
		[],
		"KNODARUOS",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		1,
		"Fruit by the Foot",
		[],
		"FRT BY TH FT",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		2,
		"Kinder Surprise",
		[],
		"KNDR SRPRS",
		"",
		"Candy & snacks"
	],
	[
		"scramble",
		2,
		"Airheads",
		[],
		"AAESDHRI",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		1,
		"Laffy Taffy",
		[],
		"LFFY TFFY",
		"",
		"Candy & snacks"
	],
	[
		"scramble",
		3,
		"Butterfinger",
		[],
		"IURETBETNRGF",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		2,
		"Everlasting Gobstopper",
		[],
		"VRLSTNG GBSTPPR",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		1,
		"Pop Rocks",
		[],
		"PP RCKS",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		1,
		"Candy necklace",
		[],
		"CNDY NCKLC",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		2,
		"Candy Buttons",
		[],
		"CNDY BTTNS",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		1,
		"Swedish Fish",
		[],
		"SWDSH FSH",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		2,
		"Bottle Caps",
		[],
		"BTTL CPS",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		1,
		"Fruit Roll-Ups",
		[],
		"FRT RLLPS",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		2,
		"Cookies 'n' Creme",
		[],
		"CKS N CRM",
		"",
		"Candy & snacks"
	],
	[
		"scramble",
		2,
		"Snickers",
		[],
		"KSCIERNS",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		1,
		"Jolly Rancher",
		[],
		"JLLY RNCHR",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		2,
		"Now and Later",
		[],
		"NW ND LTR",
		"",
		"Candy & snacks"
	],
	[
		"scramble",
		3,
		"Lemonheads",
		[],
		"ONMEESHDAL",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		3,
		"Chupa Chups",
		[],
		"CHP CHPS",
		"",
		"Candy & snacks"
	],
	[
		"scramble",
		1,
		"Runts",
		[],
		"NUSRT",
		"",
		"Candy & snacks"
	],
	[
		"scramble",
		2,
		"Bazooka",
		[],
		"KAOAOBZ",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		2,
		"Fruit Stripe",
		[],
		"FRT STRP",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		1,
		"Life Savers",
		[],
		"LF SVRS",
		"",
		"Candy & snacks"
	],
	[
		"scramble",
		2,
		"Razzles",
		[],
		"ELZZSRA",
		"",
		"Candy & snacks"
	],
	[
		"vowels",
		1,
		"Hershey's Kisses",
		[],
		"HRSHYS KSSS",
		"",
		"Candy & snacks"
	],
	[
		"scramble",
		1,
		"Furby",
		[],
		"RBYUF",
		"",
		"Toys"
	],
	[
		"scramble",
		3,
		"Tamagotchi",
		[],
		"HOMGCATITA",
		"",
		"Toys"
	],
	[
		"vowels",
		1,
		"Tickle Me Elmo",
		[],
		"TCKL M LM",
		"",
		"Toys"
	],
	[
		"vowels",
		1,
		"Super Soaker",
		[],
		"SPR SKR",
		"",
		"Toys"
	],
	[
		"vowels",
		2,
		"Koosh ball",
		[],
		"KSH BLL",
		"",
		"Toys"
	],
	[
		"vowels",
		2,
		"Treasure Trolls",
		[],
		"TRSR TRLLS",
		"",
		"Toys"
	],
	[
		"vowels",
		2,
		"Tech Deck",
		[],
		"TCH DCK",
		"",
		"Toys"
	],
	[
		"scramble",
		1,
		"Yomega",
		[],
		"OMGEYA",
		"",
		"Toys"
	],
	[
		"vowels",
		2,
		"Micro Machines",
		[],
		"MCR MCHNS",
		"",
		"Toys"
	],
	[
		"vowels",
		2,
		"Mall Madness",
		[],
		"MLL MDNSS",
		"",
		"Toys"
	],
	[
		"vowels",
		1,
		"Buzz Lightyear",
		[],
		"BZZ LGHTYR",
		"",
		"Toys"
	],
	[
		"vowels",
		2,
		"Crazy Bones",
		[],
		"CRZY BNS",
		"",
		"Toys"
	],
	[
		"vowels",
		2,
		"Street Sharks",
		[],
		"STRT SHRKS",
		"",
		"Toys"
	],
	[
		"vowels",
		1,
		"Hacky sack",
		[],
		"HCKY SCK",
		"",
		"Toys"
	],
	[
		"scramble",
		2,
		"Digimon",
		[],
		"GNIMIDO",
		"",
		"Toys"
	],
	[
		"scramble",
		1,
		"Barney",
		[],
		"EABYNR",
		"",
		"Toys"
	],
	[
		"scramble",
		3,
		"Rollerblades",
		[],
		"LAORRDELBELS",
		"",
		"Toys"
	],
	[
		"vowels",
		1,
		"Razor scooter",
		[],
		"RZR SCTR",
		"",
		"Toys"
	],
	[
		"vowels",
		2,
		"Mr. Bucket",
		[],
		"MR BCKT",
		"",
		"Toys"
	],
	[
		"vowels",
		1,
		"Woody doll",
		[],
		"WDY DLL",
		"",
		"Toys"
	],
	[
		"vowels",
		3,
		"Spice Girls dolls",
		[],
		"SP CGRLS DLLS",
		"",
		"Toys"
	],
	[
		"vowels",
		2,
		"Groovy Girls",
		[],
		"GRVY GRLS",
		"",
		"Toys"
	],
	[
		"scramble",
		2,
		"Beyblade",
		[],
		"EBABEYDL",
		"",
		"Toys"
	],
	[
		"vowels",
		1,
		"LEGO Star Wars",
		[],
		"LG STR WRS",
		"",
		"Toys"
	],
	[
		"vowels",
		3,
		"Super Scope",
		[],
		"SPRS CP",
		"",
		"Toys"
	],
	[
		"vowels",
		3,
		"Hoppity Hop",
		[],
		"HPPTY HP",
		"",
		"Toys"
	],
	[
		"vowels",
		2,
		"Street Fighter II",
		[],
		"STRT FGHTR",
		"",
		"Video games"
	],
	[
		"vowels",
		2,
		"Donkey Kong Country",
		[],
		"DNKY KNG CNTRY",
		"",
		"Video games"
	],
	[
		"vowels",
		1,
		"Tomb Raider",
		[],
		"TMB RDR",
		"",
		"Video games"
	],
	[
		"vowels",
		1,
		"Crash Bandicoot",
		[],
		"CRSH BNDCT",
		"",
		"Video games"
	],
	[
		"vowels",
		2,
		"Spyro the Dragon",
		[],
		"SPYR TH DRGN",
		"",
		"Video games"
	],
	[
		"vowels",
		3,
		"Tony Hawk's Pro Skater",
		[],
		"TNYHWKS PRS K TR",
		"",
		"Video games"
	],
	[
		"vowels",
		1,
		"Dance Dance Revolution",
		[],
		"DNC DNC RVLTN",
		"",
		"Video games"
	],
	[
		"scramble",
		3,
		"Minecraft",
		[],
		"CMRAINTEF",
		"",
		"Video games"
	],
	[
		"scramble",
		2,
		"Fortnite",
		[],
		"TNFETOIR",
		"",
		"Video games"
	],
	[
		"vowels",
		1,
		"Angry Birds",
		[],
		"NGRY BRDS",
		"",
		"Video games"
	],
	[
		"vowels",
		1,
		"Fruit Ninja",
		[],
		"FRT NNJ",
		"",
		"Video games"
	],
	[
		"vowels",
		1,
		"Super Smash Bros.",
		[],
		"SPR SMSH BRS",
		"",
		"Video games"
	],
	[
		"vowels",
		2,
		"Resident Evil",
		[],
		"RSDNT VL",
		"",
		"Video games"
	],
	[
		"vowels",
		1,
		"Wii Sports",
		[],
		"W SPRTS",
		"",
		"Video games"
	],
	[
		"vowels",
		2,
		"Final Fantasy VII",
		[],
		"FNL FNTSY V",
		"",
		"Video games"
	],
	[
		"vowels",
		2,
		"Metal Gear Solid",
		[],
		"MTL GR SLD",
		"",
		"Video games"
	],
	[
		"vowels",
		1,
		"Animal Crossing",
		[],
		"NML CRSSNG",
		"",
		"Video games"
	],
	[
		"vowels",
		2,
		"Earthworm Jim",
		[],
		"RTHWRM JM",
		"",
		"Video games"
	],
	[
		"scramble",
		2,
		"Kirby",
		[],
		"IKYRB",
		"",
		"Video games"
	],
	[
		"vowels",
		3,
		"Mario Party",
		[],
		"MR PRTY",
		"",
		"Video games"
	],
	[
		"vowels",
		2,
		"RollerCoaster Tycoon",
		[],
		"RLLRCSTR TYCN",
		"",
		"Video games"
	],
	[
		"scramble",
		3,
		"Uncharted",
		[],
		"RDTANECHU",
		"",
		"Video games"
	],
	[
		"scramble",
		1,
		"Portal",
		[],
		"POTRLA",
		"",
		"Video games"
	],
	[
		"vowels",
		1,
		"Candy Crush Saga",
		[],
		"CNDY CRSH SG",
		"",
		"Video games"
	],
	[
		"scramble",
		3,
		"FarmVille",
		[],
		"LILAEMVRF",
		"",
		"Video games"
	],
	[
		"vowels",
		2,
		"Super Mario Galaxy",
		[],
		"SPR MR GLXY",
		"",
		"Video games"
	],
	[
		"vowels",
		2,
		"Ratchet & Clank",
		[],
		"RTCHT CLNK",
		"",
		"Video games"
	],
	[
		"scramble",
		3,
		"Overwatch",
		[],
		"RVWAEHOTC",
		"",
		"Video games"
	],
	[
		"vowels",
		1,
		"Flappy Bird",
		[],
		"FLPPY BRD",
		"",
		"Video games"
	],
	[
		"scramble",
		1,
		"Simba",
		[],
		"BIMAS",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Aladdin",
		[],
		"NAALDID",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Genie",
		[],
		"ENGEI",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Bob Belcher",
		[],
		"BB BLCHR",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Tommy Pickles",
		[],
		"TMMY PCKLS",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Angelica Pickles",
		[],
		"NGLC PCKLS",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Daria",
		[],
		"AIRDA",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Hank Hill",
		[],
		"HNK HLL",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Arthur",
		[],
		"AHTRRU",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Rick Sanchez",
		[],
		"RCK SNCHZ",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Belle",
		[],
		"ELELB",
		"",
		"Cartoons"
	],
	[
		"scramble",
		3,
		"Archangel",
		[],
		"LAHACGREN",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Cable",
		[],
		"EALBC",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Bullseye",
		[],
		"USLBLYEE",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Bishop",
		[],
		"PSIOHB",
		"",
		"Marvel"
	],
	[
		"vowels",
		3,
		"Kraven the Hunter",
		[],
		"KR V NTHHNTR",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Sentinel",
		[],
		"NELSNIET",
		"",
		"Marvel"
	],
	[
		"scramble",
		3,
		"Macintosh",
		[],
		"HMANCSITO",
		"",
		"Apple"
	],
	[
		"scramble",
		3,
		"PowerBook",
		[],
		"EOKRWOBPO",
		"",
		"Apple"
	],
	[
		"scramble",
		2,
		"HomePod",
		[],
		"OEPMHOD",
		"",
		"Apple"
	],
	[
		"scramble",
		1,
		"AirTag",
		[],
		"GIRAAT",
		"",
		"Apple"
	],
	[
		"scramble",
		3,
		"Annihilus",
		[],
		"LIUHSNIAN",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Azazel",
		[],
		"LEAZAZ",
		"",
		"Marvel"
	],
	[
		"vowels",
		3,
		"Beta Ray Bill",
		[],
		"BTRY BLL",
		"",
		"Marvel"
	],
	[
		"vowels",
		3,
		"Absorbing Man",
		[],
		"BSRBNG MN",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Leader",
		[],
		"DRLEAE",
		"",
		"Marvel"
	],
	[
		"vowels",
		3,
		"Negasonic Teenage Warhead",
		[],
		"NGSNCT N GWRHD",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"Dazzler",
		[],
		"DZEZARL",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Rubik's Cube",
		[],
		"RBKS CB",
		"",
		"Toys"
	],
	[
		"vowels",
		1,
		"Stanley tumbler",
		[],
		"STNLY TMBLR",
		"",
		"Gen Alpha"
	],
	[
		"vowels",
		1,
		"Skibidi Toilet",
		[],
		"SKBD TLT",
		"",
		"Gen Alpha"
	],
	[
		"vowels",
		1,
		"VR headset",
		[],
		"VR HDST",
		"",
		"Gen Alpha"
	],
	[
		"vowels",
		1,
		"Minecraft Steve",
		[],
		"MNCRFT STV",
		"",
		"Gen Alpha"
	],
	[
		"vowels",
		1,
		"Energy drink",
		[],
		"NRGY DRNK",
		"",
		"Gen Alpha"
	],
	[
		"vowels",
		1,
		"Wireless headphones",
		[],
		"WRLSS HDPHNS",
		"",
		"Gen Alpha"
	],
	[
		"vowels",
		1,
		"Chunky sneakers",
		[],
		"CHNKY SNKRS",
		"",
		"Gen Alpha"
	],
	[
		"scramble",
		1,
		"Chips",
		[],
		"SICHP",
		"",
		"Gen Alpha"
	],
	[
		"scramble",
		3,
		"Smartwatch",
		[],
		"HTMWRSACAT",
		"",
		"Gen Alpha"
	],
	[
		"vowels",
		2,
		"Agent Smith",
		[],
		"GNT SMTH",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Bellatrix Lestrange",
		[],
		"BLLTRX LSTRNG",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Biff Tannen",
		[],
		"BFF TNNN",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Clubber Lang",
		[],
		"CLBBR LNG",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Cruella de Vil",
		[],
		"CRLL D VL",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Darth Maul",
		[],
		"DRTH ML",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Darth Vader",
		[],
		"DRTH VDR",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Davy Jones",
		[],
		"DVY JNS",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Dolores Umbridge",
		[],
		"DLRS MBRDG",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Draco Malfoy",
		[],
		"DRC MLFY",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Emperor Palpatine",
		[],
		"MPRR PLPTN",
		"",
		"Villains"
	],
	[
		"scramble",
		1,
		"Gaston",
		[],
		"GSONAT",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Grand Moff Tarkin",
		[],
		"GRND MFF TRKN",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Hector Barbossa",
		[],
		"HCTR BRBSS",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Jabba the Hutt",
		[],
		"JBB TH HTT",
		"",
		"Villains"
	],
	[
		"scramble",
		1,
		"Jafar",
		[],
		"RFJAA",
		"",
		"Villains"
	],
	[
		"scramble",
		1,
		"Joker",
		[],
		"ROEJK",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Lady Tremaine",
		[],
		"LDY TRMN",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Lucius Malfoy",
		[],
		"LCS MLFY",
		"",
		"Villains"
	],
	[
		"scramble",
		3,
		"Maleficent",
		[],
		"LCMETNAFEI",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Michael Corleone",
		[],
		"MCHL CRLN",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Miranda Priestly",
		[],
		"MRND PRSTLY",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Mother Gothel",
		[],
		"MTHR GTHL",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Norman Bates",
		[],
		"NRMN BTS",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Patrick Bateman",
		[],
		"PTRCK BTMN",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Regina George",
		[],
		"RGN GRG",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"The Grinch",
		[],
		"TH GRNCH",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Tony Montana",
		[],
		"TNY MNTN",
		"",
		"Villains"
	],
	[
		"scramble",
		1,
		"Ursula",
		[],
		"UULASR",
		"",
		"Villains"
	],
	[
		"vowels",
		2,
		"Wicked Witch of the West",
		[],
		"WCKD WTCH F TH WST",
		"",
		"Villains"
	],
	[
		"vowels",
		3,
		"Abraham Lincoln",
		[],
		"BRHMLN CLN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Alan Turing",
		[],
		"LN TRNG",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Albert Einstein",
		[],
		"LB RTNSTN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Alexander the Great",
		[],
		"LX NDRT HGRT",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Amelia Earhart",
		[],
		"MLRH RT",
		"",
		"History"
	],
	[
		"scramble",
		3,
		"Aristotle",
		[],
		"OESAITLRT",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Audrey Hepburn",
		[],
		"DRYHP BRN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Barack Obama",
		[],
		"BRC KBM",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Benjamin Franklin",
		[],
		"BNJMN FRNKLN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Bob Marley",
		[],
		"BBMR LY",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Booker T. Washington",
		[],
		"BKRTW SHN GTN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Buzz Aldrin",
		[],
		"BZZL DRN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Carl Sagan",
		[],
		"CRL SGN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Catherine the Great",
		[],
		"CTHRNTH G RT",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Charles Darwin",
		[],
		"CH RLSDRWN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Charles Dickens",
		[],
		"CHRLSDC KNS",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Charlie Chaplin",
		[],
		"CHR LCHPLN",
		"",
		"History"
	],
	[
		"scramble",
		3,
		"Cleopatra",
		[],
		"RAOATLPEC",
		"",
		"History"
	],
	[
		"scramble",
		3,
		"Confucius",
		[],
		"FCOUSIUNC",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Desmond Tutu",
		[],
		"DS MNDTT",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Eleanor Roosevelt",
		[],
		"LN RRSVLT",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Elvis Presley",
		[],
		"LV SPRSLY",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Emmeline Pankhurst",
		[],
		"MM LNPNKHRST",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Fidel Castro",
		[],
		"FDL CSTR",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Florence Nightingale",
		[],
		"FLRN CNGHTNGL",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Franklin D. Roosevelt",
		[],
		"FRNKLNDR S VLT",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Frederick Douglass",
		[],
		"FRDRCK DGLSS",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Frida Kahlo",
		[],
		"FR DKHL",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Galileo Galilei",
		[],
		"GL LGLL",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Genghis Khan",
		[],
		"GNG HSKHN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"George Washington",
		[],
		"GR GWSHNGTN",
		"",
		"History"
	],
	[
		"scramble",
		2,
		"Geronimo",
		[],
		"NMREIOGO",
		"",
		"History"
	],
	[
		"scramble",
		2,
		"Hannibal",
		[],
		"HIBALANN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Harriet Tubman",
		[],
		"HRRTT BMN",
		"",
		"History"
	],
	[
		"scramble",
		3,
		"Hatshepsut",
		[],
		"SUPHATHTSE",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Helen Keller",
		[],
		"HLNK LLR",
		"",
		"History"
	],
	[
		"scramble",
		2,
		"Homer",
		[],
		"HMORE",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Ida B. Wells",
		[],
		"DBWL LS",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Isaac Newton",
		[],
		"SCN WTN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Jackie Robinson",
		[],
		"JCKRBN SN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Jane Goodall",
		[],
		"JNGD LL",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Jesse Owens",
		[],
		"JSS WNS",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Johann Sebastian Bach",
		[],
		"JHNN SBS TNBCH",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"John Adams",
		[],
		"JHND MS",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"John F. Kennedy",
		[],
		"JH N FKNNDY",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Julius Caesar",
		[],
		"JLS CSR",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Katherine Johnson",
		[],
		"KTH RNJHNSN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Leonardo da Vinci",
		[],
		"LN R DDVNC",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Louis Armstrong",
		[],
		"LSR MSTRNG",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Ludwig van Beethoven",
		[],
		"LDWGV NB THVN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Mahatma Gandhi",
		[],
		"MHTM GNDH",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Malcolm X",
		[],
		"MLCL MX",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Marcus Garvey",
		[],
		"MRC SGRVY",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Marilyn Monroe",
		[],
		"MRLY NMNR",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Mark Twain",
		[],
		"MRK TWN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Martin Luther King Jr.",
		[],
		"MRT NL TH RKNGJR",
		"",
		"History"
	],
	[
		"scramble",
		3,
		"Michelangelo",
		[],
		"ENLAHCIGLEOM",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Mother Teresa",
		[],
		"MTHR TRS",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Muhammad Ali",
		[],
		"MHMM DL",
		"",
		"History"
	],
	[
		"scramble",
		2,
		"Napoleon",
		[],
		"OLNEPAON",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Neil Armstrong",
		[],
		"NLR MSTRNG",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Nelson Mandela",
		[],
		"NLSN MNDL",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Nikola Tesla",
		[],
		"NKLT SL",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Pablo Picasso",
		[],
		"PBLP CSS",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Peter the Great",
		[],
		"PTRT HG RT",
		"",
		"History"
	],
	[
		"scramble",
		2,
		"Plato",
		[],
		"LTPOA",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Pope John Paul II",
		[],
		"PPJHN PL",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Queen Elizabeth II",
		[],
		"QNLZ BTH",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Queen Victoria",
		[],
		"QN VCTR",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Rachel Carson",
		[],
		"RCH LCRSN",
		"",
		"History"
	],
	[
		"scramble",
		3,
		"Rembrandt",
		[],
		"NTRRABDME",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Richard Nixon",
		[],
		"RC HRDNXN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Ronald Reagan",
		[],
		"RN LDRGN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Rosa Parks",
		[],
		"RSP RKS",
		"",
		"History"
	],
	[
		"scramble",
		3,
		"Sacagawea",
		[],
		"EAGAAAWSC",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Sitting Bull",
		[],
		"STTNG BLL",
		"",
		"History"
	],
	[
		"scramble",
		2,
		"Socrates",
		[],
		"STCSAERO",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Sojourner Truth",
		[],
		"SJRNRTR TH",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Stephen Hawking",
		[],
		"STPHNH WKNG",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Susan B. Anthony",
		[],
		"SSNBN T HNY",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Theodore Roosevelt",
		[],
		"THDR RSVLT",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Thomas Edison",
		[],
		"TH MSDSN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Thomas Jefferson",
		[],
		"TH MSJFFRSN",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Toussaint Louverture",
		[],
		"TSSNT LVRTR",
		"",
		"History"
	],
	[
		"scramble",
		3,
		"Tutankhamun",
		[],
		"TKTHNMAUANU",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Ulysses S. Grant",
		[],
		"LYS SSSGR NT",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Vincent van Gogh",
		[],
		"VNC NTVN GGH",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"William Shakespeare",
		[],
		"WLLMSHK SPR",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Winston Churchill",
		[],
		"WNSTNCHRC HLL",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Wolfgang Amadeus Mozart",
		[],
		"WLF GNGM DSMZRT",
		"",
		"History"
	],
	[
		"vowels",
		3,
		"Yuri Gagarin",
		[],
		"YR GGRN",
		"",
		"History"
	],
	[
		"scramble",
		2,
		"Aardvark",
		[],
		"VRKARADA",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"African elephant",
		[],
		"FRCN LPHNT",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Albatross",
		[],
		"LSABATORS",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Alligator",
		[],
		"RGTLLAAOI",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Alpaca",
		[],
		"CAPLAA",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"American mink",
		[],
		"MRCN MNK",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Anaconda",
		[],
		"ANCAOAND",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Armadillo",
		[],
		"AIRLOMLDA",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Axolotl",
		[],
		"LAOOXLT",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Baboon",
		[],
		"BONBOA",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Bactrian camel",
		[],
		"BCTRN CML",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Ball python",
		[],
		"BLL PYTHN",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Beaver",
		[],
		"EVARBE",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Beluga whale",
		[],
		"BLG WHL",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Bighorn sheep",
		[],
		"BGHRN SHP",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Bison",
		[],
		"NBOIS",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Blue-ringed octopus",
		[],
		"BLRNGD CTPS",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Brown bear",
		[],
		"BRWN BR",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Bullfrog",
		[],
		"GOBRULLF",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Bumblebee",
		[],
		"EBEMUELBB",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Camel",
		[],
		"CLMEA",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Capybara",
		[],
		"RCAAYBAP",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Caribou",
		[],
		"CUROBIA",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Chameleon",
		[],
		"EOCLMEAHN",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Cheetah",
		[],
		"ETHCHEA",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Chimpanzee",
		[],
		"HPCMEEIAZN",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Chinchilla",
		[],
		"ILCHCNIHLA",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Clownfish",
		[],
		"HSLFNOCWI",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Cockatoo",
		[],
		"KOCOCTAO",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Cougar",
		[],
		"OCARGU",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Coyote",
		[],
		"OCYEOT",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Crane",
		[],
		"ACNER",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Crocodile",
		[],
		"OORICLDCE",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Cuttlefish",
		[],
		"EHSLTITFUC",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Dingo",
		[],
		"ODING",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Dragonfly",
		[],
		"GNAORYFLD",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Dung beetle",
		[],
		"DNG BTL",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Electric eel",
		[],
		"LCTRC L",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Emperor penguin",
		[],
		"MPRR PNGN",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Fennec fox",
		[],
		"FNNC FX",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Fire salamander",
		[],
		"FR SLMNDR",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Firefly",
		[],
		"YLRFEFI",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Flamingo",
		[],
		"FNIOMLGA",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Flying squirrel",
		[],
		"FLYNG SQRRL",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Frilled lizard",
		[],
		"FRLLD LZRD",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Gazelle",
		[],
		"GAELELZ",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Gecko",
		[],
		"OEKGC",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Giant anteater",
		[],
		"GNT NTTR",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Giant panda",
		[],
		"GNT PND",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Gila monster",
		[],
		"GL MNSTR",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Giraffe",
		[],
		"REFFAIG",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Gorilla",
		[],
		"IOGLRLA",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Grasshopper",
		[],
		"RASSPHOGPRE",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Great horned owl",
		[],
		"GRT HRND WL",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Great white shark",
		[],
		"GRT WHT SHRK",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Hammerhead shark",
		[],
		"HMMRHD SHRK",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Hamster",
		[],
		"EARTMSH",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Harbor seal",
		[],
		"HRBR SL",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Hedgehog",
		[],
		"DOGEGHHE",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Hippopotamus",
		[],
		"ITOHPOMUSAPP",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Horseshoe crab",
		[],
		"HRSSH CRB",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Humpback whale",
		[],
		"HMPBCK WHL",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Hyena",
		[],
		"NYEAH",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Iguana",
		[],
		"ANAUGI",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Impala",
		[],
		"MAPLIA",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Jellyfish",
		[],
		"LSYFHILJE",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Kangaroo",
		[],
		"AANOGKOR",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"King cobra",
		[],
		"KNG CBR",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Koala",
		[],
		"ALAOK",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Komodo dragon",
		[],
		"KMD DRGN",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Ladybug",
		[],
		"BYUDGLA",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Leatherback sea turtle",
		[],
		"LTHRBCK S TRTL",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Leopard",
		[],
		"REODPAL",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Lionfish",
		[],
		"HOFNSILI",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Llama",
		[],
		"ALLAM",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Lobster",
		[],
		"BOTERLS",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Manatee",
		[],
		"NATMAEE",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Mandarin duck",
		[],
		"MNDRN DCK",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Meerkat",
		[],
		"MAKEERT",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Monarch butterfly",
		[],
		"MNRCH BTTRFLY",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Moose",
		[],
		"MSOOE",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Mountain goat",
		[],
		"MNTN GT",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Muskox",
		[],
		"SKMUOX",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Nautilus",
		[],
		"LTNASUIU",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Ocelot",
		[],
		"ELOTOC",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Octopus",
		[],
		"TSUOPOC",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Okapi",
		[],
		"OIAKP",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Orangutan",
		[],
		"AGNRTOANU",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Pallas's cat",
		[],
		"PLLSS CT",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Peacock",
		[],
		"ECOPCAK",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Pelican",
		[],
		"NLIEACP",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Peregrine falcon",
		[],
		"PRGRN FLCN",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Piranha",
		[],
		"AANPRIH",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Platypus",
		[],
		"YTPULASP",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Porcupine",
		[],
		"CPEUNOPRI",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Praying mantis",
		[],
		"PRYNG MNTS",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Proboscis monkey",
		[],
		"PRBSCS MNKY",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Puffin",
		[],
		"UFFNIP",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Quokka",
		[],
		"QOKKUA",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Raccoon",
		[],
		"CORNACO",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Rattlesnake",
		[],
		"RELSTEKTANA",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Rhinoceros",
		[],
		"NEHRSOCROI",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Ring-tailed lemur",
		[],
		"RNGTLD LMR",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Roadrunner",
		[],
		"ANRONERRDU",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Scorpion",
		[],
		"SORNICOP",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Seahorse",
		[],
		"EASEHSOR",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Serval",
		[],
		"VALESR",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Shoebill",
		[],
		"ELHOLBIS",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Skunk",
		[],
		"USKKN",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Sloth",
		[],
		"THSLO",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Snow leopard",
		[],
		"SNW LPRD",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Squid",
		[],
		"DIUSQ",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Stag beetle",
		[],
		"STG BTL",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Stick insect",
		[],
		"STCK NSCT",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Tarantula",
		[],
		"ANATURLTA",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Tarsier",
		[],
		"TIAERRS",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Tasmanian devil",
		[],
		"TSMNN DVL",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Tiger",
		[],
		"EIGTR",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Walrus",
		[],
		"ARWLSU",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Warthog",
		[],
		"WOAGRTH",
		"",
		"Animals"
	],
	[
		"vowels",
		2,
		"Whale shark",
		[],
		"WHL SHRK",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Wildebeest",
		[],
		"EDLSETBWIE",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Wombat",
		[],
		"TMWOAB",
		"",
		"Animals"
	],
	[
		"scramble",
		3,
		"Woodpecker",
		[],
		"PKECEDOOWR",
		"",
		"Animals"
	],
	[
		"scramble",
		1,
		"Zebra",
		[],
		"BZAER",
		"",
		"Animals"
	],
	[
		"scramble",
		2,
		"Affogato",
		[],
		"TFOGFOAA",
		"",
		"Desserts"
	],
	[
		"scramble",
		2,
		"Alfajor",
		[],
		"FLJAOAR",
		"",
		"Desserts"
	],
	[
		"scramble",
		2,
		"Ambrosia",
		[],
		"BAOMASRI",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Angel food cake",
		[],
		"NGL FD CK",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Anzac biscuit",
		[],
		"NZC BSCT",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Apple crumble",
		[],
		"PPL CRMBL",
		"",
		"Desserts"
	],
	[
		"scramble",
		2,
		"Baklava",
		[],
		"VKALBAA",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Banana split",
		[],
		"BNN SPLT",
		"",
		"Desserts"
	],
	[
		"scramble",
		2,
		"Beignet",
		[],
		"BINEEGT",
		"",
		"Desserts"
	],
	[
		"scramble",
		2,
		"Bibingka",
		[],
		"AIBBGIKN",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Black Forest gateau",
		[],
		"BLCK FRST GT",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Boston cream pie",
		[],
		"BSTN CRM P",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Bread and butter pudding",
		[],
		"BRD ND BTTR PDDNG",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Bread pudding",
		[],
		"BRD PDDNG",
		"",
		"Desserts"
	],
	[
		"scramble",
		3,
		"Brigadeiro",
		[],
		"ROGIRBAIED",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Bundt cake",
		[],
		"BNDT CK",
		"",
		"Desserts"
	],
	[
		"scramble",
		2,
		"Cannoli",
		[],
		"OANLINC",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Carrot cake",
		[],
		"CRRT CK",
		"",
		"Desserts"
	],
	[
		"scramble",
		3,
		"Cheesecake",
		[],
		"EKSECCEEHA",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Chimney cake",
		[],
		"CHMNY CK",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Chocolate brownie",
		[],
		"CHCLT BRWN",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Chocolate chip cookie",
		[],
		"CHCLT CHP CK",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Chocolate lava cake",
		[],
		"CHCLT LV CK",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Chocolate mousse",
		[],
		"CHCLT MSS",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Chocolate truffle",
		[],
		"CHCLT TRFFL",
		"",
		"Desserts"
	],
	[
		"scramble",
		3,
		"Chocotorta",
		[],
		"OCTHCRTAOO",
		"",
		"Desserts"
	],
	[
		"scramble",
		1,
		"Churro",
		[],
		"CRURHO",
		"",
		"Desserts"
	],
	[
		"scramble",
		2,
		"Cupcake",
		[],
		"PAECKUC",
		"",
		"Desserts"
	],
	[
		"scramble",
		1,
		"Dango",
		[],
		"ODGAN",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Dobos torte",
		[],
		"DBS TRT",
		"",
		"Desserts"
	],
	[
		"scramble",
		2,
		"Dorayaki",
		[],
		"IADAYOKR",
		"",
		"Desserts"
	],
	[
		"scramble",
		2,
		"Doughnut",
		[],
		"HUUDNTOG",
		"",
		"Desserts"
	],
	[
		"scramble",
		1,
		"Dukunu",
		[],
		"UKDNUU",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Fruit salad",
		[],
		"FRT SLD",
		"",
		"Desserts"
	],
	[
		"scramble",
		3,
		"Fruitcake",
		[],
		"KERCTUAIF",
		"",
		"Desserts"
	],
	[
		"scramble",
		1,
		"Fudge",
		[],
		"UGFDE",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Funnel cake",
		[],
		"FNNL CK",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Gulab jamun",
		[],
		"GLB JMN",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Ice cream sundae",
		[],
		"C CRM SND",
		"",
		"Desserts"
	],
	[
		"scramble",
		1,
		"Jalebi",
		[],
		"JBILAE",
		"",
		"Desserts"
	],
	[
		"scramble",
		1,
		"Kheer",
		[],
		"HEKER",
		"",
		"Desserts"
	],
	[
		"scramble",
		1,
		"Knafeh",
		[],
		"EAFHNK",
		"",
		"Desserts"
	],
	[
		"scramble",
		3,
		"Kugelhopf",
		[],
		"UHFGOLEPK",
		"",
		"Desserts"
	],
	[
		"scramble",
		1,
		"Kulfi",
		[],
		"KFLUI",
		"",
		"Desserts"
	],
	[
		"scramble",
		3,
		"Lamington",
		[],
		"TILNOMGAN",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Lemon meringue pie",
		[],
		"LMN MRNG P",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Linzer torte",
		[],
		"LNZR TRT",
		"",
		"Desserts"
	],
	[
		"scramble",
		2,
		"Macaron",
		[],
		"CNMAORA",
		"",
		"Desserts"
	],
	[
		"scramble",
		3,
		"Madeleine",
		[],
		"LEAMEEDIN",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Mango sticky rice",
		[],
		"MNG STCKY RC",
		"",
		"Desserts"
	],
	[
		"scramble",
		3,
		"Marshmallow",
		[],
		"LRMASOLHWAM",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Mochi ice cream",
		[],
		"MCH C CRM",
		"",
		"Desserts"
	],
	[
		"scramble",
		2,
		"Mooncake",
		[],
		"ACMEONKO",
		"",
		"Desserts"
	],
	[
		"scramble",
		3,
		"Panettone",
		[],
		"NAEENTTPO",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Panna cotta",
		[],
		"PNN CTT",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Pastel de nata",
		[],
		"PSTL D NT",
		"",
		"Desserts"
	],
	[
		"scramble",
		2,
		"Pavlova",
		[],
		"AAVVOLP",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Peach cobbler",
		[],
		"PCH CBBLR",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Peanut brittle",
		[],
		"PNT BRTTL",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Pineapple upside-down cake",
		[],
		"PNPPL PSDDWN CK",
		"",
		"Desserts"
	],
	[
		"scramble",
		3,
		"Profiterole",
		[],
		"TFOREPOELRI",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Pumpkin pie",
		[],
		"PMPKN P",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Red velvet cake",
		[],
		"RD VLVT CK",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Rice pudding",
		[],
		"RC PDDNG",
		"",
		"Desserts"
	],
	[
		"scramble",
		3,
		"Sachertorte",
		[],
		"ASERCEOHTTR",
		"",
		"Desserts"
	],
	[
		"scramble",
		3,
		"Semifreddo",
		[],
		"DSEMFDIROE",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Sesame ball",
		[],
		"SSM BLL",
		"",
		"Desserts"
	],
	[
		"scramble",
		1,
		"Sorbet",
		[],
		"BSOTER",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Sticky toffee pudding",
		[],
		"STCKY TFF PDDNG",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Swiss roll",
		[],
		"SWSS RLL",
		"",
		"Desserts"
	],
	[
		"scramble",
		2,
		"Taiyaki",
		[],
		"IKYITAA",
		"",
		"Desserts"
	],
	[
		"scramble",
		2,
		"Tangyuan",
		[],
		"UNYANTAG",
		"",
		"Desserts"
	],
	[
		"scramble",
		2,
		"Tiramisu",
		[],
		"MTSAIUIR",
		"",
		"Desserts"
	],
	[
		"scramble",
		1,
		"Toffee",
		[],
		"EETFFO",
		"",
		"Desserts"
	],
	[
		"vowels",
		2,
		"Tres leches cake",
		[],
		"TRS LCHS CK",
		"",
		"Desserts"
	],
	[
		"scramble",
		1,
		"Trifle",
		[],
		"ILTEFR",
		"",
		"Desserts"
	],
	[
		"scramble",
		1,
		"Crumbs",
		[],
		"CUBRSM",
		"",
		"Slang"
	],
	[
		"scramble",
		1,
		"Lowkey",
		[],
		"LWEOYK",
		"",
		"Slang"
	],
	[
		"scramble",
		2,
		"Highkey",
		[],
		"HGIHYEK",
		"",
		"Slang"
	],
	[
		"scramble",
		1,
		"Salty",
		[],
		"LYSTA",
		"",
		"Slang"
	],
	[
		"scramble",
		1,
		"Bussin",
		[],
		"SUBSNI",
		"",
		"Slang"
	],
	[
		"scramble",
		1,
		"Sweat",
		[],
		"WTAES",
		"",
		"Slang"
	],
	[
		"scramble",
		3,
		"Suspicious",
		[],
		"ISUCSSIPUO",
		"",
		"Slang"
	],
	[
		"scramble",
		1,
		"Cringe",
		[],
		"INCGER",
		"",
		"Slang"
	],
	[
		"vowels",
		1,
		"Shaking my head",
		[],
		"SHKNG MY HD",
		"",
		"Slang"
	],
	[
		"vowels",
		1,
		"Be right back",
		[],
		"B RGHT BCK",
		"",
		"Slang"
	],
	[
		"scramble",
		2,
		"Periodt",
		[],
		"OIPRTED",
		"",
		"Slang"
	],
	[
		"vowels",
		2,
		"Not gonna lie",
		[],
		"NT GNN L",
		"",
		"Slang"
	],
	[
		"scramble",
		3,
		"Character",
		[],
		"ARTACHECR",
		"",
		"Slang"
	],
	[
		"scramble",
		3,
		"Amazingly",
		[],
		"GYNIMLZAA",
		"",
		"Slang"
	],
	[
		"vowels",
		2,
		"Win and loss",
		[],
		"WN ND LSS",
		"",
		"Slang"
	],
	[
		"scramble",
		1,
		"Ghost",
		[],
		"SGHTO",
		"",
		"Slang"
	],
	[
		"scramble",
		1,
		"Facts",
		[],
		"FTCSA",
		"",
		"Slang"
	],
	[
		"scramble",
		1,
		"Extra",
		[],
		"RAETX",
		"",
		"Slang"
	],
	[
		"vowels",
		2,
		"To be honest",
		[],
		"T B HNST",
		"",
		"Slang"
	],
	[
		"scramble",
		2,
		"Snatched",
		[],
		"NAHECDTS",
		"",
		"Slang"
	],
	[
		"scramble",
		2,
		"Delulu",
		[],
		"ELLUUD",
		"",
		"Slang"
	],
	[
		"vowels",
		3,
		"Look way better than you",
		[],
		"LKW YBTTR T HNY",
		"",
		"Slang"
	],
	[
		"scramble",
		2,
		"Brainrot",
		[],
		"IBANORRT",
		"",
		"Slang"
	],
	[
		"scramble",
		2,
		"Online",
		[],
		"INELNO",
		"",
		"Slang"
	],
	[
		"scramble",
		3,
		"Nonchalant",
		[],
		"CHAANLOTNN",
		"",
		"Slang"
	],
	[
		"vowels",
		3,
		"Did it perfectly",
		[],
		"DDTP RF CTLY",
		"",
		"Slang"
	],
	[
		"scramble",
		1,
		"Bestie",
		[],
		"SETEIB",
		"",
		"Slang"
	],
	[
		"vowels",
		1,
		"Dumb or disappointing",
		[],
		"DMB R DSPPNTNG",
		"",
		"Slang"
	],
	[
		"vowels",
		1,
		"Is always negative about you",
		[],
		"S LWYS NGTV BT Y",
		"",
		"Slang"
	],
	[
		"vowels",
		1,
		"Best friends forever",
		[],
		"BST FRNDS FRVR",
		"",
		"Slang"
	],
	[
		"vowels",
		1,
		"Throw something hard",
		[],
		"THRW SMTHNG HRD",
		"",
		"Slang"
	],
	[
		"vowels",
		1,
		"Mood or energy",
		[],
		"MD R NRGY",
		"",
		"Slang"
	],
	[
		"vowels",
		1,
		"Make fun of them",
		[],
		"MK FN F THM",
		"",
		"Slang"
	],
	[
		"vowels",
		1,
		"Exciting or amazing",
		[],
		"XCTNG R MZNG",
		"",
		"Slang"
	],
	[
		"scramble",
		2,
		"Shocked",
		[],
		"SDKCEOH",
		"",
		"Slang"
	],
	[
		"scramble",
		1,
		"Iconic",
		[],
		"IONCCI",
		"",
		"Slang"
	],
	[
		"vowels",
		2,
		"It feels extra special",
		[],
		"T FLS XTR SPCL",
		"",
		"Slang"
	],
	[
		"vowels",
		2,
		"Fancy or luxurious",
		[],
		"FNCY R LXRS",
		"",
		"Slang"
	],
	[
		"vowels",
		2,
		"A sharp comeback",
		[],
		"SHRP CMBCK",
		"",
		"Slang"
	],
	[
		"scramble",
		1,
		"Gossip",
		[],
		"SGSPOI",
		"",
		"Slang"
	],
	[
		"scramble",
		1,
		"Proof",
		[],
		"FOPRO",
		"",
		"Slang"
	],
	[
		"scramble",
		3,
		"Seriously",
		[],
		"YSUROLIES",
		"",
		"Slang"
	],
	[
		"vowels",
		2,
		"Upset or bothered",
		[],
		"PST R BTHRD",
		"",
		"Slang"
	],
	[
		"vowels",
		3,
		"Go outside and get offline",
		[],
		"GT SDN DGTF FLN",
		"",
		"Slang"
	],
	[
		"vowels",
		3,
		"A phase of your life",
		[],
		"PHS FYR LF",
		"",
		"Slang"
	],
	[
		"vowels",
		3,
		"Someone with lots of charm",
		[],
		"SMNWTHL TS FC HRM",
		"",
		"Slang"
	],
	[
		"scramble",
		1,
		"TikTok",
		[],
		"KOTTIK",
		"",
		"Social media"
	],
	[
		"scramble",
		3,
		"Instagram",
		[],
		"ATAMINSRG",
		"",
		"Social media"
	],
	[
		"scramble",
		1,
		"Twitch",
		[],
		"WTHICT",
		"",
		"Social media"
	],
	[
		"scramble",
		1,
		"Shorts",
		[],
		"TSHSOR",
		"",
		"Social media"
	],
	[
		"scramble",
		3,
		"Snapstreak",
		[],
		"NERKTASPSA",
		"",
		"Social media"
	],
	[
		"scramble",
		2,
		"Stories",
		[],
		"SRISOET",
		"",
		"Social media"
	],
	[
		"scramble",
		3,
		"Subscribe",
		[],
		"RBBSUSCIE",
		"",
		"Social media"
	],
	[
		"scramble",
		1,
		"Viral",
		[],
		"AVIRL",
		"",
		"Social media"
	],
	[
		"scramble",
		2,
		"Filters",
		[],
		"SFTLEIR",
		"",
		"Social media"
	],
	[
		"scramble",
		3,
		"Clickbait",
		[],
		"AICKCBTIL",
		"",
		"Social media"
	],
	[
		"scramble",
		3,
		"Feastables",
		[],
		"SFALEESBAT",
		"",
		"Social media"
	],
	[
		"scramble",
		1,
		"BeReal",
		[],
		"RLBEAE",
		"",
		"Social media"
	],
	[
		"scramble",
		1,
		"Ninja",
		[],
		"IJANN",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Point of view",
		[],
		"PNT F VW",
		"",
		"Social media"
	],
	[
		"scramble",
		1,
		"Reels",
		[],
		"ESREL",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Close Friends",
		[],
		"CLS FRNDS",
		"",
		"Social media"
	],
	[
		"scramble",
		1,
		"Merch",
		[],
		"ERMCH",
		"",
		"Social media"
	],
	[
		"scramble",
		2,
		"Twitter",
		[],
		"TEITRTW",
		"",
		"Social media"
	],
	[
		"scramble",
		3,
		"PewDiePie",
		[],
		"PDPEEIIEW",
		"",
		"Social media"
	],
	[
		"scramble",
		2,
		"Threads",
		[],
		"ASHTDRE",
		"",
		"Social media"
	],
	[
		"scramble",
		3,
		"ByteDance",
		[],
		"NEDYTBCAE",
		"",
		"Social media"
	],
	[
		"scramble",
		3,
		"Influencer",
		[],
		"NRILNCFEEU",
		"",
		"Social media"
	],
	[
		"scramble",
		1,
		"Views",
		[],
		"VESIW",
		"",
		"Social media"
	],
	[
		"scramble",
		2,
		"Bitmoji",
		[],
		"IIBOJTM",
		"",
		"Social media"
	],
	[
		"scramble",
		2,
		"Verified",
		[],
		"FIDVEIRE",
		"",
		"Social media"
	],
	[
		"scramble",
		1,
		"Story",
		[],
		"RSYOT",
		"",
		"Social media"
	],
	[
		"vowels",
		1,
		"When creators make content together",
		[],
		"WHN CRTRS MK CNTNT TGTHR",
		"",
		"Social media"
	],
	[
		"scramble",
		1,
		"Selfie",
		[],
		"FSLEEI",
		"",
		"Social media"
	],
	[
		"scramble",
		3,
		"Cocomelon",
		[],
		"ECLNMOOOC",
		"",
		"Social media"
	],
	[
		"scramble",
		1,
		"Trends",
		[],
		"NRSTED",
		"",
		"Social media"
	],
	[
		"vowels",
		1,
		"MrBeast Burger",
		[],
		"MRBST BRGR",
		"",
		"Social media"
	],
	[
		"vowels",
		1,
		"Direct message",
		[],
		"DRCT MSSG",
		"",
		"Social media"
	],
	[
		"scramble",
		1,
		"Later",
		[],
		"LTEAR",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Public short videos",
		[],
		"PBLC SHRT VDS",
		"",
		"Social media"
	],
	[
		"scramble",
		2,
		"Ireland",
		[],
		"RILENAD",
		"",
		"Social media"
	],
	[
		"scramble",
		2,
		"Sidemen",
		[],
		"ISMDEEN",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Get ready with me",
		[],
		"GT RDY WTH M",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"Outfit of the day",
		[],
		"TFT F TH DY",
		"",
		"Social media"
	],
	[
		"vowels",
		2,
		"A fake or private Instagram",
		[],
		"FK R PRVT NSTGRM",
		"",
		"Social media"
	],
	[
		"vowels",
		3,
		"Which videos you see",
		[],
		"WHCHVD S YS",
		"",
		"Social media"
	],
	[
		"vowels",
		3,
		"Your posts are secretly hidden",
		[],
		"YRPST SRSCR T LYHD DN",
		"",
		"Social media"
	],
	[
		"scramble",
		1,
		"Robux",
		[],
		"BRXOU",
		"",
		"Roblox"
	],
	[
		"scramble",
		3,
		"Brookhaven",
		[],
		"OANERVHOKB",
		"",
		"Roblox"
	],
	[
		"scramble",
		3,
		"Jailbreak",
		[],
		"ERALIJKAB",
		"",
		"Roblox"
	],
	[
		"vowels",
		1,
		"Dress to Impress",
		[],
		"DRSS T MPRSS",
		"",
		"Roblox"
	],
	[
		"scramble",
		1,
		"Doors",
		[],
		"DSORO",
		"",
		"Roblox"
	],
	[
		"vowels",
		1,
		"Grow a Garden",
		[],
		"GRW GRDN",
		"",
		"Roblox"
	],
	[
		"scramble",
		1,
		"Pizza",
		[],
		"IZAZP",
		"",
		"Roblox"
	],
	[
		"scramble",
		1,
		"Piggy",
		[],
		"PGYGI",
		"",
		"Roblox"
	],
	[
		"scramble",
		3,
		"Strongest",
		[],
		"OENRGSTST",
		"",
		"Roblox"
	],
	[
		"scramble",
		3,
		"Developers",
		[],
		"EPVLOEDRSE",
		"",
		"Roblox"
	],
	[
		"vowels",
		2,
		"Roblox Studio",
		[],
		"RBLX STD",
		"",
		"Roblox"
	],
	[
		"scramble",
		2,
		"Premium",
		[],
		"RPMUMEI",
		"",
		"Roblox"
	],
	[
		"vowels",
		2,
		"Natural Disaster Survival",
		[],
		"NTRL DSSTR SRVVL",
		"",
		"Roblox"
	],
	[
		"scramble",
		2,
		"Arsenal",
		[],
		"NSRAELA",
		"",
		"Roblox"
	],
	[
		"scramble",
		1,
		"Friday",
		[],
		"YDIARF",
		"",
		"Roblox"
	],
	[
		"vowels",
		2,
		"Blade Ball",
		[],
		"BLD BLL",
		"",
		"Roblox"
	],
	[
		"scramble",
		2,
		"Baszucki",
		[],
		"CBZSIAUK",
		"",
		"Roblox"
	],
	[
		"vowels",
		3,
		"User-generated content",
		[],
		"SRGNRTDCNT NT",
		"",
		"Roblox"
	],
	[
		"scramble",
		1,
		"Avatar",
		[],
		"ATRAVA",
		"",
		"Roblox"
	],
	[
		"scramble",
		1,
		"Tycoon",
		[],
		"TYONCO",
		"",
		"Roblox"
	],
	[
		"scramble",
		2,
		"Facility",
		[],
		"ALICFTYI",
		"",
		"Roblox"
	],
	[
		"scramble",
		1,
		"Swarm",
		[],
		"SWRAM",
		"",
		"Roblox"
	],
	[
		"scramble",
		1,
		"School",
		[],
		"OCOSHL",
		"",
		"Roblox"
	],
	[
		"scramble",
		2,
		"Friends",
		[],
		"ESNDRFI",
		"",
		"Roblox"
	],
	[
		"scramble",
		2,
		"Treasure",
		[],
		"EAURSERT",
		"",
		"Roblox"
	],
	[
		"scramble",
		1,
		"Forest",
		[],
		"OFRTES",
		"",
		"Roblox"
	],
	[
		"scramble",
		2,
		"Spacebar",
		[],
		"AEARPBCS",
		"",
		"Roblox"
	],
	[
		"vowels",
		1,
		"Avatar Shop",
		[],
		"VTR SHP",
		"",
		"Roblox"
	],
	[
		"scramble",
		1,
		"House",
		[],
		"UESOH",
		"",
		"Roblox"
	],
	[
		"vowels",
		1,
		"Drive them",
		[],
		"DRV THM",
		"",
		"Roblox"
	],
	[
		"scramble",
		1,
		"Fisch",
		[],
		"CISHF",
		"",
		"Roblox"
	],
	[
		"scramble",
		3,
		"Legendary",
		[],
		"RLADEYENG",
		"",
		"Roblox"
	],
	[
		"scramble",
		1,
		"Figure",
		[],
		"IREGUF",
		"",
		"Roblox"
	],
	[
		"vowels",
		2,
		"Blox Fruits",
		[],
		"BLX FRTS",
		"",
		"Roblox"
	],
	[
		"vowels",
		2,
		"Steal a Brainrot",
		[],
		"STL BRNRT",
		"",
		"Roblox"
	],
	[
		"scramble",
		2,
		"Square",
		[],
		"UQAERS",
		"",
		"Roblox"
	],
	[
		"vowels",
		1,
		"Battle Bus",
		[],
		"BTTL BS",
		"",
		"Fortnite"
	],
	[
		"vowels",
		1,
		"The Storm",
		[],
		"TH STRM",
		"",
		"Fortnite"
	],
	[
		"scramble",
		1,
		"Floss",
		[],
		"FSSLO",
		"",
		"Fortnite"
	],
	[
		"vowels",
		1,
		"Supply Llama",
		[],
		"SPPLY LLM",
		"",
		"Fortnite"
	],
	[
		"scramble",
		1,
		"Royale",
		[],
		"OYLERA",
		"",
		"Fortnite"
	],
	[
		"scramble",
		1,
		"Metal",
		[],
		"AELMT",
		"",
		"Fortnite"
	],
	[
		"scramble",
		1,
		"Peely",
		[],
		"LEPYE",
		"",
		"Fortnite"
	],
	[
		"scramble",
		2,
		"Pickaxe",
		[],
		"XIACKEP",
		"",
		"Fortnite"
	],
	[
		"vowels",
		1,
		"Small Shield Potion",
		[],
		"SMLL SHLD PTN",
		"",
		"Fortnite"
	],
	[
		"vowels",
		1,
		"Launch Pad",
		[],
		"LNCH PD",
		"",
		"Fortnite"
	],
	[
		"scramble",
		1,
		"Towers",
		[],
		"TROWSE",
		"",
		"Fortnite"
	],
	[
		"scramble",
		1,
		"Glider",
		[],
		"IEGRDL",
		"",
		"Fortnite"
	],
	[
		"scramble",
		3,
		"Fishstick",
		[],
		"IHTSFKCIS",
		"",
		"Fortnite"
	],
	[
		"vowels",
		2,
		"Default Dance",
		[],
		"DFLT DNC",
		"",
		"Fortnite"
	],
	[
		"vowels",
		2,
		"Travis Scott",
		[],
		"TRVS SCTT",
		"",
		"Fortnite"
	],
	[
		"scramble",
		2,
		"Pleasant",
		[],
		"LSANEAPT",
		"",
		"Fortnite"
	],
	[
		"scramble",
		1,
		"Midas",
		[],
		"DISMA",
		"",
		"Fortnite"
	],
	[
		"scramble",
		1,
		"Orange",
		[],
		"EANROG",
		"",
		"Fortnite"
	],
	[
		"scramble",
		1,
		"Purple",
		[],
		"PRPLUE",
		"",
		"Fortnite"
	],
	[
		"vowels",
		2,
		"Battle Pass",
		[],
		"BTTL PSS",
		"",
		"Fortnite"
	],
	[
		"vowels",
		3,
		"Save the World",
		[],
		"SVT HW RLD",
		"",
		"Fortnite"
	],
	[
		"scramble",
		2,
		"Bugha",
		[],
		"BAHGU",
		"",
		"Fortnite"
	],
	[
		"scramble",
		2,
		"Kevin",
		[],
		"EIVNK",
		"",
		"Fortnite"
	],
	[
		"scramble",
		2,
		"Eminem",
		[],
		"MEMNIE",
		"",
		"Fortnite"
	],
	[
		"scramble",
		2,
		"Green",
		[],
		"NEERG",
		"",
		"Fortnite"
	],
	[
		"scramble",
		2,
		"Unreal",
		[],
		"URAELN",
		"",
		"Fortnite"
	],
	[
		"scramble",
		1,
		"Jonesy",
		[],
		"ENSYJO",
		"",
		"Fortnite"
	],
	[
		"scramble",
		2,
		"Justice",
		[],
		"IETCUJS",
		"",
		"Fortnite"
	],
	[
		"scramble",
		1,
		"Revive",
		[],
		"IVVREE",
		"",
		"Fortnite"
	],
	[
		"scramble",
		1,
		"Emote",
		[],
		"OTMEE",
		"",
		"Fortnite"
	],
	[
		"scramble",
		1,
		"Chest",
		[],
		"EHTCS",
		"",
		"Fortnite"
	],
	[
		"vowels",
		1,
		"Fishing rod",
		[],
		"FSHNG RD",
		"",
		"Fortnite"
	],
	[
		"scramble",
		2,
		"Nothing",
		[],
		"IGNHONT",
		"",
		"Fortnite"
	],
	[
		"vowels",
		2,
		"Build your own islands",
		[],
		"BLD YR WN SLNDS",
		"",
		"Fortnite"
	],
	[
		"vowels",
		2,
		"Rocket Racing",
		[],
		"RCKT RCNG",
		"",
		"Fortnite"
	],
	[
		"vowels",
		2,
		"Fortnite Festival",
		[],
		"FRTNT FSTVL",
		"",
		"Fortnite"
	],
	[
		"vowels",
		2,
		"Peter Griffin",
		[],
		"PTR GRFFN",
		"",
		"Fortnite"
	],
	[
		"scramble",
		3,
		"Meowscles",
		[],
		"SSMLWEOCE",
		"",
		"Fortnite"
	],
	[
		"vowels",
		3,
		"Tim Sweeney",
		[],
		"TM SWNY",
		"",
		"Fortnite"
	],
	[
		"vowels",
		1,
		"Mr. Snuffleupagus",
		[],
		"MR SNFFLPGS",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		2,
		"Dorothy",
		[],
		"YOHODRT",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Slimey",
		[],
		"MILYES",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Number",
		[],
		"EMBRUN",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Yellow",
		[],
		"OLLYEW",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		1,
		"Trash can",
		[],
		"TRSH CN",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Louie",
		[],
		"IULEO",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		1,
		"Rubber Duckie",
		[],
		"RBBR DCK",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Cookie",
		[],
		"EOKCOI",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Radar",
		[],
		"RARAD",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"World",
		[],
		"DRWLO",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Noodle",
		[],
		"ENOOLD",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		2,
		"Jim Henson",
		[],
		"JM HNSN",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Waiter",
		[],
		"WARTEI",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		2,
		"Bernice",
		[],
		"IERBNEC",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		3,
		"Grundgetta",
		[],
		"GUNEGRDTAT",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		2,
		"The Martians",
		[],
		"TH MRTNS",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Rocco",
		[],
		"OCOCR",
		"",
		"Sesame Street"
	],
	[
		"vowels",
		2,
		"The Two-Headed Monster",
		[],
		"TH TWHDD MNSTR",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		3,
		"Sometimes",
		[],
		"ESTMEIOMS",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		2,
		"Clash",
		[],
		"LHSAC",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		3,
		"Everything",
		[],
		"HVYIRTENGE",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		2,
		"Pigeons",
		[],
		"ESOGPNI",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Duckie",
		[],
		"UKDICE",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		1,
		"Hooper",
		[],
		"OHREPO",
		"",
		"Sesame Street"
	],
	[
		"scramble",
		2,
		"Jibbitz",
		[],
		"IITZJBB",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Jordans",
		[],
		"JDRSONA",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Stanley cup",
		[],
		"STNLY CP",
		"",
		"Fashion"
	],
	[
		"scramble",
		1,
		"Fleece",
		[],
		"EFEELC",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Cargo pants",
		[],
		"CRG PNTS",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Claw clip",
		[],
		"CLW CLP",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"AirPods Max",
		[],
		"RPDS MX",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Converse",
		[],
		"REOVSNEC",
		"",
		"Fashion"
	],
	[
		"scramble",
		1,
		"Labubu",
		[],
		"ABLUUB",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Hello Kitty",
		[],
		"HLL KTTY",
		"",
		"Fashion"
	],
	[
		"scramble",
		1,
		"Yeezy",
		[],
		"YEZEY",
		"",
		"Fashion"
	],
	[
		"scramble",
		1,
		"Samba",
		[],
		"BSMAA",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Supreme",
		[],
		"UMRPESE",
		"",
		"Fashion"
	],
	[
		"scramble",
		1,
		"Skims",
		[],
		"SKSMI",
		"",
		"Fashion"
	],
	[
		"scramble",
		1,
		"Shein",
		[],
		"EISHN",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Gymshark",
		[],
		"KGAHSYRM",
		"",
		"Fashion"
	],
	[
		"scramble",
		1,
		"Nuptse",
		[],
		"NEUPST",
		"",
		"Fashion"
	],
	[
		"scramble",
		3,
		"Balenciaga",
		[],
		"BIGANALCAE",
		"",
		"Fashion"
	],
	[
		"vowels",
		2,
		"New Balance",
		[],
		"NW BLNC",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Corteiz",
		[],
		"TRZOCIE",
		"",
		"Fashion"
	],
	[
		"vowels",
		3,
		"Golden Goose",
		[],
		"GLD NGS",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Telfar",
		[],
		"ETAFRL",
		"",
		"Fashion"
	],
	[
		"vowels",
		3,
		"Chrome Hearts",
		[],
		"CH RMHRTS",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Boston",
		[],
		"BTNOOS",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Tasman",
		[],
		"ANTASM",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Moncler",
		[],
		"LORECMN",
		"",
		"Fashion"
	],
	[
		"vowels",
		3,
		"Quiet luxury",
		[],
		"QTL XRY",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Basketball shorts",
		[],
		"BSKTBLL SHRTS",
		"",
		"Fashion"
	],
	[
		"scramble",
		1,
		"Hoodie",
		[],
		"DIHOOE",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Joggers",
		[],
		"GSJEGOR",
		"",
		"Fashion"
	],
	[
		"scramble",
		1,
		"Slides",
		[],
		"ILSSED",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Crossbody bag",
		[],
		"CRSSBDY BG",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Baggy jeans",
		[],
		"BGGY JNS",
		"",
		"Fashion"
	],
	[
		"vowels",
		1,
		"Friendship bracelets",
		[],
		"FRNDSHP BRCLTS",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Snapback",
		[],
		"CKSPANAB",
		"",
		"Fashion"
	],
	[
		"scramble",
		1,
		"Beanie",
		[],
		"NBIEAE",
		"",
		"Fashion"
	],
	[
		"scramble",
		1,
		"Timbs",
		[],
		"ITBSM",
		"",
		"Fashion"
	],
	[
		"scramble",
		1,
		"Puffer",
		[],
		"UEFPFR",
		"",
		"Fashion"
	],
	[
		"scramble",
		1,
		"StockX",
		[],
		"COTXSK",
		"",
		"Fashion"
	],
	[
		"scramble",
		3,
		"Deadstock",
		[],
		"ASKCEODDT",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Champion",
		[],
		"NAHMIOCP",
		"",
		"Fashion"
	],
	[
		"vowels",
		2,
		"Rich and classy without logos",
		[],
		"RCH ND CLSSY WTHT LGS",
		"",
		"Fashion"
	],
	[
		"vowels",
		2,
		"Travis Scott Jordans",
		[],
		"TRVS SCTT JRDNS",
		"",
		"Fashion"
	],
	[
		"scramble",
		2,
		"Wakanda",
		[],
		"AWDAKAN",
		"",
		"Marvel"
	],
	[
		"scramble",
		3,
		"Vibranium",
		[],
		"BRUIANMVI",
		"",
		"Marvel"
	],
	[
		"vowels",
		1,
		"Tom Holland",
		[],
		"TM HLLND",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Rocket",
		[],
		"ERCOTK",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Shuri",
		[],
		"RSUIH",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Natasha Romanoff",
		[],
		"NTSH RMNFF",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Clint Barton",
		[],
		"CLNT BRTN",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Carol Danvers",
		[],
		"CRL DNVRS",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Mind Stone",
		[],
		"MND STN",
		"",
		"Marvel"
	],
	[
		"scramble",
		3,
		"Stormbreaker",
		[],
		"EBKRORARTMES",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Hydra",
		[],
		"RHYDA",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Infinity Gauntlet",
		[],
		"NFNTY GNTLT",
		"",
		"Marvel"
	],
	[
		"vowels",
		2,
		"Ms. Marvel",
		[],
		"MS MRVL",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Bucky",
		[],
		"KYCBU",
		"",
		"Marvel"
	],
	[
		"vowels",
		3,
		"Pym Particles",
		[],
		"PYM PRTCLS",
		"",
		"Marvel"
	],
	[
		"vowels",
		3,
		"Josh Brolin",
		[],
		"JSHBR LN",
		"",
		"Marvel"
	],
	[
		"vowels",
		3,
		"He Who Remains",
		[],
		"HWH RMNS",
		"",
		"Marvel"
	],
	[
		"vowels",
		3,
		"Heart-Shaped Herb",
		[],
		"HRTSH PDHRB",
		"",
		"Marvel"
	],
	[
		"scramble",
		2,
		"JARVIS",
		[],
		"RIVASJ",
		"",
		"Marvel"
	],
	[
		"scramble",
		1,
		"Bluey",
		[],
		"BULEY",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Bingo",
		[],
		"BIONG",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Ryder",
		[],
		"RREDY",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Plankton",
		[],
		"LNTOKPNA",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Candace",
		[],
		"CNCAEDA",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"George",
		[],
		"GEEROG",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Miles Morales",
		[],
		"MLS MRLS",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Mirabel",
		[],
		"BIMELRA",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Bruno",
		[],
		"ONRBU",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Judy Hopps",
		[],
		"JDY HPPS",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Nick Wilde",
		[],
		"NCK WLD",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Miguel",
		[],
		"LEIMUG",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Agnes",
		[],
		"SGAEN",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Minions",
		[],
		"IMISNNO",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Poppy",
		[],
		"YPPOP",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Hiccup",
		[],
		"CCIHPU",
		"",
		"Cartoons"
	],
	[
		"scramble",
		3,
		"Toothless",
		[],
		"TOHTSESOL",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Bowser",
		[],
		"EOBWRS",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Marshall",
		[],
		"AHRASMLL",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Bandit",
		[],
		"ADTBIN",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Chilli",
		[],
		"IILHLC",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Anxiety",
		[],
		"XAYTENI",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Ember",
		[],
		"EERMB",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Buster Moon",
		[],
		"BSTR MN",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Branch",
		[],
		"RABHCN",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Tigress",
		[],
		"SEGTISR",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Cricket",
		[],
		"RKTICCE",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Death",
		[],
		"AEHTD",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Vector",
		[],
		"OCTVRE",
		"",
		"Cartoons"
	],
	[
		"vowels",
		3,
		"Bill Cipher",
		[],
		"BL LCPHR",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Hilda",
		[],
		"AHLID",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Clyde",
		[],
		"EYDLC",
		"",
		"Cartoons"
	],
	[
		"vowels",
		3,
		"The Casagrandes",
		[],
		"THCS GRNDS",
		"",
		"Cartoons"
	],
	[
		"scramble",
		3,
		"Incorporated",
		[],
		"OPOAETNIRRCD",
		"",
		"Cartoons"
	],
	[
		"vowels",
		3,
		"Gravity Falls",
		[],
		"GRVT YFLLS",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Gumball Watterson",
		[],
		"GMBLL WTTRSN",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Darwin",
		[],
		"WAIDNR",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Regular Show",
		[],
		"RGLR SHW",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Mordecai",
		[],
		"EDIAMRCO",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Rigby",
		[],
		"RGIYB",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Adventure Time",
		[],
		"DVNTR TM",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Craig of the Creek",
		[],
		"CRG F TH CRK",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"The Powerpuff Girls",
		[],
		"TH PWRPFF GRLS",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Panda",
		[],
		"ANPAD",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Anais",
		[],
		"AIANS",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Richard Watterson",
		[],
		"RCHRD WTTRSN",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Princess Bubblegum",
		[],
		"PRNCSS BBBLGM",
		"",
		"Cartoons"
	],
	[
		"scramble",
		3,
		"Marceline",
		[],
		"LNEAEIRCM",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Cyborg",
		[],
		"RGCYBO",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Benson",
		[],
		"OESNNB",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Nicole Watterson",
		[],
		"NCL WTTRSN",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Grandpa Max",
		[],
		"GRNDP MX",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Over the Garden Wall",
		[],
		"VR TH GRDN WLL",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Onion",
		[],
		"OONIN",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Chowder",
		[],
		"WECHORD",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Greg Universe",
		[],
		"GRG NVRS",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Penny Fitzgerald",
		[],
		"PNNY FTZGRLD",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Omnitrix",
		[],
		"MTXNRIIO",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Elmore",
		[],
		"REMLEO",
		"",
		"Cartoons"
	],
	[
		"vowels",
		3,
		"Hi Five Ghost",
		[],
		"HF VGHST",
		"",
		"Cartoons"
	],
	[
		"vowels",
		3,
		"Rose Quartz",
		[],
		"RSQ RTZ",
		"",
		"Cartoons"
	],
	[
		"scramble",
		3,
		"Townsville",
		[],
		"LSEOWNVLIT",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Third",
		[],
		"HIRTD",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Macabre",
		[],
		"RABEMAC",
		"",
		"Cartoons"
	],
	[
		"vowels",
		3,
		"Muscle Man",
		[],
		"MS CLMN",
		"",
		"Cartoons"
	],
	[
		"vowels",
		3,
		"Beach City",
		[],
		"BCHC TY",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Grizzly",
		[],
		"ZIYZLGR",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Robin",
		[],
		"BONIR",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Starfire",
		[],
		"IFEARTRS",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Raven",
		[],
		"NEAVR",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Blossom",
		[],
		"MOSBLSO",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Bubbles",
		[],
		"SELBBUB",
		"",
		"Cartoons"
	],
	[
		"scramble",
		3,
		"Buttercup",
		[],
		"TEPUURCTB",
		"",
		"Cartoons"
	],
	[
		"vowels",
		1,
		"Lumpy Space Princess",
		[],
		"LMPY SPC PRNCSS",
		"",
		"Cartoons"
	],
	[
		"scramble",
		3,
		"Heatblast",
		[],
		"ESBLAATTH",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Island",
		[],
		"SIALDN",
		"",
		"Cartoons"
	],
	[
		"scramble",
		2,
		"Ninjago",
		[],
		"GNANIJO",
		"",
		"Cartoons"
	],
	[
		"vowels",
		2,
		"Lady Rainicorn",
		[],
		"LDY RNCRN",
		"",
		"Cartoons"
	],
	[
		"vowels",
		3,
		"Adult Swim",
		[],
		"DLT SWM",
		"",
		"Cartoons"
	],
	[
		"scramble",
		1,
		"Linda",
		[],
		"LNDAI",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		1,
		"Louise",
		[],
		"IELOSU",
		"",
		"Bob's Burgers"
	],
	[
		"vowels",
		2,
		"Jimmy Pesto's Pizzeria",
		[],
		"JMMY PSTS PZZR",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		1,
		"Gayle",
		[],
		"YELGA",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		2,
		"Wagstaff",
		[],
		"FGSATWFA",
		"",
		"Bob's Burgers"
	],
	[
		"vowels",
		3,
		"Wonder Wharf",
		[],
		"WN DRWHRF",
		"",
		"Bob's Burgers"
	],
	[
		"scramble",
		2,
		"Seinfeld",
		[],
		"SFENIEDL",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"The Fresh Prince of Bel-Air",
		[],
		"TH FRSH PRNC F BLR",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"Family Matters",
		[],
		"FMLY MTTRS",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"Boy Meets World",
		[],
		"BY MTS WRLD",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"Home Improvement",
		[],
		"HM MPRVMNT",
		"",
		"TV shows"
	],
	[
		"scramble",
		2,
		"Frasier",
		[],
		"AFREIRS",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"Sabrina the Teenage Witch",
		[],
		"SBRN TH TNG WTCH",
		"",
		"TV shows"
	],
	[
		"scramble",
		1,
		"Martin",
		[],
		"MRTANI",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"Living Single",
		[],
		"LVNG SNGL",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"Everybody Loves Raymond",
		[],
		"VRYBDY LVS RYMND",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"The Nanny",
		[],
		"TH NNNY",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"Will & Grace",
		[],
		"WLL GRC",
		"",
		"TV shows"
	],
	[
		"scramble",
		2,
		"Roseanne",
		[],
		"OAEERNNS",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"Married... with Children",
		[],
		"MRRD WTH CHLDRN",
		"",
		"TV shows"
	],
	[
		"scramble",
		1,
		"Moesha",
		[],
		"HSMOEA",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"The Drew Carey Show",
		[],
		"TH DRW CRY SHW",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"Step by Step",
		[],
		"STP BY STP",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"Saved by the Bell",
		[],
		"SVD BY TH BLL",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"The Wayans Bros.",
		[],
		"TH WYNS BRS",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"The Steve Harvey Show",
		[],
		"TH STV HRVY SHW",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"The Jamie Foxx Show",
		[],
		"TH JM FXX SHW",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"Hangin' with Mr. Cooper",
		[],
		"HNGN WTH MR CPR",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"Smart Guy",
		[],
		"SMRT GY",
		"",
		"TV shows"
	],
	[
		"scramble",
		1,
		"Ellen",
		[],
		"LENLE",
		"",
		"TV shows"
	],
	[
		"scramble",
		3,
		"NewsRadio",
		[],
		"NIDWSEOAR",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"Spin City",
		[],
		"SPN CTY",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"Dharma & Greg",
		[],
		"DHRM GRG",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"The King of Queens",
		[],
		"TH KNG F QNS",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"Clarissa Explains It All",
		[],
		"CLRSS XPLNS T LL",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"A Different World",
		[],
		"DFFRNT WRLD",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"Perfect Strangers",
		[],
		"PRFCT STRNGRS",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"Murphy Brown",
		[],
		"MRPHY BRWN",
		"",
		"TV shows"
	],
	[
		"scramble",
		1,
		"Coach",
		[],
		"OCHAC",
		"",
		"TV shows"
	],
	[
		"scramble",
		1,
		"Wings",
		[],
		"NGWSI",
		"",
		"TV shows"
	],
	[
		"scramble",
		1,
		"Cheers",
		[],
		"HRCESE",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"The Hughleys",
		[],
		"TH HGHLYS",
		"",
		"TV shows"
	],
	[
		"vowels",
		3,
		"Unhappily Ever After",
		[],
		"NHPP LYVR FTR",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"Growing Pains",
		[],
		"GRWNG PNS",
		"",
		"TV shows"
	],
	[
		"scramble",
		3,
		"Dinosaurs",
		[],
		"ANRUSISOD",
		"",
		"TV shows"
	],
	[
		"vowels",
		3,
		"The Parent 'Hood",
		[],
		"THPR N THD",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"The Parkers",
		[],
		"TH PRKRS",
		"",
		"TV shows"
	],
	[
		"vowels",
		3,
		"Malcolm & Eddie",
		[],
		"MLC LMDD",
		"",
		"TV shows"
	],
	[
		"vowels",
		3,
		"Caroline in the City",
		[],
		"CRL NN THCTY",
		"",
		"TV shows"
	],
	[
		"vowels",
		3,
		"Suddenly Susan",
		[],
		"SDDN LYSSN",
		"",
		"TV shows"
	],
	[
		"scramble",
		1,
		"Becker",
		[],
		"EBKCRE",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"The Golden Girls",
		[],
		"TH GLDN GRLS",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"Grace Under Fire",
		[],
		"GRC NDR FR",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"The Cosby Show",
		[],
		"TH CSBY SHW",
		"",
		"TV shows"
	],
	[
		"scramble",
		2,
		"Cosby",
		[],
		"SCBYO",
		"",
		"TV shows"
	],
	[
		"vowels",
		3,
		"Veronica's Closet",
		[],
		"VRNCSC LST",
		"",
		"TV shows"
	],
	[
		"scramble",
		3,
		"Afghanistan",
		[],
		"NGISAAHTNAF",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Albania",
		[],
		"ANILAAB",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Algeria",
		[],
		"GLIREAA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Andorra",
		[],
		"ARDNARO",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Angola",
		[],
		"OALGNA",
		"",
		"Countries"
	],
	[
		"vowels",
		3,
		"Antigua and Barbuda",
		[],
		"NT GND BRBD",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Argentina",
		[],
		"AAINGENRT",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Armenia",
		[],
		"AAERIMN",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Australia",
		[],
		"RULAASIAT",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Austria",
		[],
		"ASITAUR",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Azerbaijan",
		[],
		"AAJBIRENAZ",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Bahamas",
		[],
		"AMSHAAB",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Bahrain",
		[],
		"HIAABRN",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Bangladesh",
		[],
		"GSLAHEBNDA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Barbados",
		[],
		"RSAOABDB",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Belarus",
		[],
		"BESUALR",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Belgium",
		[],
		"EIBGLUM",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Belize",
		[],
		"LZBIEE",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Benin",
		[],
		"EIBNN",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Bhutan",
		[],
		"BNATUH",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Bolivia",
		[],
		"LBAOIVI",
		"",
		"Countries"
	],
	[
		"vowels",
		2,
		"Bosnia and Herzegovina",
		[],
		"BSN ND HRZGVN",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Botswana",
		[],
		"ASNOTAWB",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Brazil",
		[],
		"BAIZRL",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Brunei",
		[],
		"ERNUIB",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Bulgaria",
		[],
		"GURABLAI",
		"",
		"Countries"
	],
	[
		"vowels",
		3,
		"Burkina Faso",
		[],
		"BR KNFS",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Burundi",
		[],
		"BUIRUND",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Cambodia",
		[],
		"BDAOAIMC",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Cameroon",
		[],
		"ROEMONAC",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Canada",
		[],
		"CDNAAA",
		"",
		"Countries"
	],
	[
		"vowels",
		3,
		"Central African Republic",
		[],
		"CNTRLFRCNR PB LC",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Chile",
		[],
		"IHLEC",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"China",
		[],
		"CINHA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Colombia",
		[],
		"BCIAOLOM",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Comoros",
		[],
		"SOMROCO",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Croatia",
		[],
		"CRITOAA",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Cyprus",
		[],
		"SUCYPR",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Czechia",
		[],
		"ZIHCCEA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Denmark",
		[],
		"NREMDKA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Djibouti",
		[],
		"TBJDOIUI",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Dominica",
		[],
		"MDCNIAIO",
		"",
		"Countries"
	],
	[
		"vowels",
		2,
		"Dominican Republic",
		[],
		"DMNCN RPBLC",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Ecuador",
		[],
		"ERCUDAO",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Egypt",
		[],
		"PYTEG",
		"",
		"Countries"
	],
	[
		"vowels",
		2,
		"El Salvador",
		[],
		"L SLVDR",
		"",
		"Countries"
	],
	[
		"vowels",
		3,
		"Equatorial Guinea",
		[],
		"QT RLGN",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Eritrea",
		[],
		"REAEIRT",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Estonia",
		[],
		"ISTEAON",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Eswatini",
		[],
		"NTSWIEIA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Ethiopia",
		[],
		"EOITPHAI",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Finland",
		[],
		"NLDAFNI",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"France",
		[],
		"AECFRN",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Gabon",
		[],
		"BOAGN",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Gambia",
		[],
		"GIMABA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Georgia",
		[],
		"GGRAOEI",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Germany",
		[],
		"GYNMAER",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Ghana",
		[],
		"GNAHA",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Greece",
		[],
		"CEEGER",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Grenada",
		[],
		"DGAEANR",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Guatemala",
		[],
		"LEUGAMTAA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Guinea",
		[],
		"ANIEGU",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Guyana",
		[],
		"UGYNAA",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Haiti",
		[],
		"ITAIH",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Honduras",
		[],
		"URANHODS",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Hungary",
		[],
		"NAHURGY",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Iceland",
		[],
		"ELDNCAI",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"India",
		[],
		"NIDAI",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Indonesia",
		[],
		"NEISODNIA",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Israel",
		[],
		"RLEIAS",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Italy",
		[],
		"ITLYA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Jamaica",
		[],
		"JAAMIAC",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Japan",
		[],
		"NJAPA",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Jordan",
		[],
		"RDANJO",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Kazakhstan",
		[],
		"AASKKHZNAT",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Kenya",
		[],
		"ANKYE",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Kiribati",
		[],
		"TIKBIRIA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Kosovo",
		[],
		"OOOVSK",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Kuwait",
		[],
		"TAWKUI",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Kyrgyzstan",
		[],
		"ZYKSYANGRT",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Latvia",
		[],
		"LTIVAA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Lebanon",
		[],
		"OLNNAEB",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Lesotho",
		[],
		"EOTLHOS",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Liberia",
		[],
		"EIIBRAL",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Libya",
		[],
		"IYBAL",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Lithuania",
		[],
		"TUIAALNIH",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Luxembourg",
		[],
		"RXGELOMUBU",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Madagascar",
		[],
		"MGARACADAS",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Malawi",
		[],
		"MIAWLA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Malaysia",
		[],
		"YSAALMIA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Maldives",
		[],
		"LDMVEASI",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Malta",
		[],
		"TMLAA",
		"",
		"Countries"
	],
	[
		"vowels",
		3,
		"Marshall Islands",
		[],
		"MRSHLLS LNDS",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Mauritania",
		[],
		"RAIUIMATNA",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Mauritius",
		[],
		"ISUURMTAI",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Mexico",
		[],
		"OCXIEM",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Micronesia",
		[],
		"SOMIRIECNA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Moldova",
		[],
		"OAVLMOD",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Mongolia",
		[],
		"MOGNIOLA",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Montenegro",
		[],
		"GMRNNTEOEO",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Morocco",
		[],
		"ROOOCMC",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Mozambique",
		[],
		"MMAUIOZBQE",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Myanmar",
		[],
		"RNAMYMA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Namibia",
		[],
		"AMIABIN",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Nauru",
		[],
		"RUANU",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Nepal",
		[],
		"PANEL",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Netherlands",
		[],
		"ELHDARNTESN",
		"",
		"Countries"
	],
	[
		"vowels",
		1,
		"New Zealand",
		[],
		"NW ZLND",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Nicaragua",
		[],
		"RUCAIANAG",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Niger",
		[],
		"IRGEN",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Nigeria",
		[],
		"GINEARI",
		"",
		"Countries"
	],
	[
		"vowels",
		2,
		"North Korea",
		[],
		"NRTH KR",
		"",
		"Countries"
	],
	[
		"vowels",
		3,
		"North Macedonia",
		[],
		"NRTHM CDN",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Norway",
		[],
		"ARONYW",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Pakistan",
		[],
		"NTPASIKA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Palau",
		[],
		"PAUAL",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Palestine",
		[],
		"ANEIPTLES",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Panama",
		[],
		"ANPMAA",
		"",
		"Countries"
	],
	[
		"vowels",
		3,
		"Papua New Guinea",
		[],
		"PPN WGN",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Paraguay",
		[],
		"AYGPAURA",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Philippines",
		[],
		"INILEHPIPSP",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Poland",
		[],
		"DLOPNA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Portugal",
		[],
		"UGAOLTRP",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Qatar",
		[],
		"TRAQA",
		"",
		"Countries"
	],
	[
		"vowels",
		3,
		"Republic of the Congo",
		[],
		"RPB LC FTHCNG",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Romania",
		[],
		"IMANAOR",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Russia",
		[],
		"SRIUSA",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Rwanda",
		[],
		"RADAWN",
		"",
		"Countries"
	],
	[
		"vowels",
		3,
		"Saint Kitts and Nevis",
		[],
		"SNT K TTS NDNVS",
		"",
		"Countries"
	],
	[
		"vowels",
		3,
		"Saint Vincent and the Grenadines",
		[],
		"SN TV NCNTNDT HGR NDNS",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Samoa",
		[],
		"SOAMA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Senegal",
		[],
		"ELENAGS",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Serbia",
		[],
		"AIESRB",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Seychelles",
		[],
		"YEEELLSSHC",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Singapore",
		[],
		"ORGNAEIPS",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Slovakia",
		[],
		"KLIAAOSV",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Slovenia",
		[],
		"NISAOLEV",
		"",
		"Countries"
	],
	[
		"vowels",
		3,
		"Solomon Islands",
		[],
		"SLM NSLNDS",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Somalia",
		[],
		"OAMASLI",
		"",
		"Countries"
	],
	[
		"vowels",
		1,
		"South Africa",
		[],
		"STH FRC",
		"",
		"Countries"
	],
	[
		"vowels",
		3,
		"South Sudan",
		[],
		"ST HSDN",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Spain",
		[],
		"SPINA",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Sudan",
		[],
		"NAUDS",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Suriname",
		[],
		"MEASUNIR",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Sweden",
		[],
		"ESNWED",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Switzerland",
		[],
		"IERNZWTDSAL",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Syria",
		[],
		"ISRAY",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Taiwan",
		[],
		"TNIAWA",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Tajikistan",
		[],
		"INSTAIATKJ",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Tanzania",
		[],
		"NTNAZAIA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Thailand",
		[],
		"IAAHNLDT",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Tonga",
		[],
		"TGAON",
		"",
		"Countries"
	],
	[
		"vowels",
		1,
		"Trinidad and Tobago",
		[],
		"TRNDD ND TBG",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Tunisia",
		[],
		"UINITAS",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Turkey",
		[],
		"KEURYT",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Turkmenistan",
		[],
		"IMETAUNNRTKS",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Tuvalu",
		[],
		"VLUTAU",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Uganda",
		[],
		"DGNAAU",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Ukraine",
		[],
		"RINEAKU",
		"",
		"Countries"
	],
	[
		"vowels",
		2,
		"United Arab Emirates",
		[],
		"NTD RB MRTS",
		"",
		"Countries"
	],
	[
		"vowels",
		1,
		"United Kingdom",
		[],
		"NTD KNGDM",
		"",
		"Countries"
	],
	[
		"vowels",
		1,
		"United States",
		[],
		"NTD STTS",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Uruguay",
		[],
		"ARGUUUY",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Uzbekistan",
		[],
		"AZNIBSEKTU",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Vanuatu",
		[],
		"AUUTNVA",
		"",
		"Countries"
	],
	[
		"vowels",
		2,
		"Vatican City",
		[],
		"VTCN CTY",
		"",
		"Countries"
	],
	[
		"scramble",
		3,
		"Venezuela",
		[],
		"EVELEUAZN",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Vietnam",
		[],
		"IAEMTNV",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Yemen",
		[],
		"EENYM",
		"",
		"Countries"
	],
	[
		"scramble",
		1,
		"Zambia",
		[],
		"BZIMAA",
		"",
		"Countries"
	],
	[
		"scramble",
		2,
		"Zimbabwe",
		[],
		"MZABIWBE",
		"",
		"Countries"
	],
	[
		"vowels",
		1,
		"...Baby One More Time",
		[],
		"BBY N MR TM",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"I Want It That Way",
		[],
		"WNT T THT WY",
		"",
		"Songs"
	],
	[
		"vowels",
		2,
		"It's Gonna Be Me",
		[],
		"TS GNN B M",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"U Can't Touch This",
		[],
		"CNT TCH THS",
		"",
		"Songs"
	],
	[
		"scramble",
		2,
		"Macarena",
		[],
		"NACREMAA",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Barbie Girl",
		[],
		"BRB GRL",
		"",
		"Songs"
	],
	[
		"scramble",
		2,
		"Wannabe",
		[],
		"WNNEBAA",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Livin' la Vida Loca",
		[],
		"LVN L VD LC",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Gettin' Jiggy wit It",
		[],
		"GTTN JGGY WT T",
		"",
		"Songs"
	],
	[
		"scramble",
		3,
		"Waterfalls",
		[],
		"WTERLSFAAL",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"No Scrubs",
		[],
		"N SCRBS",
		"",
		"Songs"
	],
	[
		"scramble",
		2,
		"Survivor",
		[],
		"VSIOURVR",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Single Ladies",
		[],
		"SNGL LDS",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Crazy in Love",
		[],
		"CRZY N LV",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Baby Got Back",
		[],
		"BBY GT BCK",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Smells Like Teen Spirit",
		[],
		"SMLLS LK TN SPRT",
		"",
		"Songs"
	],
	[
		"scramble",
		3,
		"Wonderwall",
		[],
		"DLNARWWOEL",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Genie in a Bottle",
		[],
		"GN N BTTL",
		"",
		"Songs"
	],
	[
		"scramble",
		3,
		"Everybody",
		[],
		"EVOYDBRYE",
		"",
		"Songs"
	],
	[
		"vowels",
		2,
		"Hot in Herre",
		[],
		"HT N HRR",
		"",
		"Songs"
	],
	[
		"scramble",
		2,
		"Umbrella",
		[],
		"RELMLUBA",
		"",
		"Songs"
	],
	[
		"scramble",
		1,
		"Toxic",
		[],
		"XOTIC",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Since U Been Gone",
		[],
		"SNC BN GN",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Mr. Brightside",
		[],
		"MR BRGHTSD",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Hips Don't Lie",
		[],
		"HPS DNT L",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Party in the U.S.A.",
		[],
		"PRTY N TH S",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Rolling in the Deep",
		[],
		"RLLNG N TH DP",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Call Me Maybe",
		[],
		"CLL M MYB",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Uptown Funk",
		[],
		"PTWN FNK",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Shake It Off",
		[],
		"SHK T FF",
		"",
		"Songs"
	],
	[
		"scramble",
		1,
		"Happy",
		[],
		"PPYAH",
		"",
		"Songs"
	],
	[
		"vowels",
		2,
		"Hey There Delilah",
		[],
		"HY THR DLLH",
		"",
		"Songs"
	],
	[
		"vowels",
		2,
		"Quit Playing Games",
		[],
		"QT PLYNG GMS",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"My Heart Will Go On",
		[],
		"MY HRT WLL G N",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"I Will Always Love You",
		[],
		"WLL LWYS LV Y",
		"",
		"Songs"
	],
	[
		"scramble",
		1,
		"Vogue",
		[],
		"OUEGV",
		"",
		"Songs"
	],
	[
		"scramble",
		1,
		"Ironic",
		[],
		"CORINI",
		"",
		"Songs"
	],
	[
		"vowels",
		2,
		"Semi-Charmed Life",
		[],
		"SMCHRMD LF",
		"",
		"Songs"
	],
	[
		"vowels",
		2,
		"Mo Money Mo Problems",
		[],
		"M MNY M PRBLMS",
		"",
		"Songs"
	],
	[
		"vowels",
		2,
		"California Love",
		[],
		"CLFRN LV",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Lose Yourself",
		[],
		"LS YRSLF",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Bad Romance",
		[],
		"BD RMNC",
		"",
		"Songs"
	],
	[
		"scramble",
		3,
		"Complicated",
		[],
		"CMIPOLDTECA",
		"",
		"Songs"
	],
	[
		"scramble",
		3,
		"Tubthumping",
		[],
		"NPMITBUGUTH",
		"",
		"Songs"
	],
	[
		"vowels",
		2,
		"Gonna Make You Sweat",
		[],
		"GNN MK Y SWT",
		"",
		"Songs"
	],
	[
		"vowels",
		3,
		"What Is Love",
		[],
		"WHTS LV",
		"",
		"Songs"
	],
	[
		"vowels",
		2,
		"Ms. Jackson",
		[],
		"MS JCKSN",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Hollaback Girl",
		[],
		"HLLBCK GRL",
		"",
		"Songs"
	],
	[
		"scramble",
		2,
		"Dilemma",
		[],
		"LMDMIEA",
		"",
		"Songs"
	],
	[
		"scramble",
		3,
		"Bootylicious",
		[],
		"LBCSOTIOIUYO",
		"",
		"Songs"
	],
	[
		"scramble",
		2,
		"Rehab",
		[],
		"HBARE",
		"",
		"Songs"
	],
	[
		"scramble",
		2,
		"Crazy",
		[],
		"RYCAZ",
		"",
		"Songs"
	],
	[
		"scramble",
		1,
		"Royals",
		[],
		"RSLAOY",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Old Town Road",
		[],
		"LD TWN RD",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Bye Bye Bye",
		[],
		"BY BY BY",
		"",
		"Songs"
	],
	[
		"vowels",
		2,
		"The Bernie Mac Show",
		[],
		"TH BRN MC SHW",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"My Wife and Kids",
		[],
		"MY WF ND KDS",
		"",
		"TV shows"
	],
	[
		"scramble",
		3,
		"Girlfriends",
		[],
		"ELRNRGIDSFI",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"Malcolm in the Middle",
		[],
		"MLCLM N TH MDDL",
		"",
		"TV shows"
	],
	[
		"scramble",
		1,
		"Scrubs",
		[],
		"USRBSC",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"Arrested Development",
		[],
		"RRSTD DVLPMNT",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"Two and a Half Men",
		[],
		"TW ND HLF MN",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"Everybody Hates Chris",
		[],
		"VRYBDY HTS CHRS",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"How I Met Your Mother",
		[],
		"HW MT YR MTHR",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"That's So Raven",
		[],
		"THTS S RVN",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"The Wonder Years",
		[],
		"TH WNDR YRS",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"Lizzie McGuire",
		[],
		"LZZ MCGR",
		"",
		"TV shows"
	],
	[
		"vowels",
		2,
		"Half & Half",
		[],
		"HLF HLF",
		"",
		"TV shows"
	],
	[
		"vowels",
		3,
		"Grounded for Life",
		[],
		"GRNDD FR LF",
		"",
		"TV shows"
	],
	[
		"vowels",
		1,
		"Say My Name",
		[],
		"SY MY NM",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"No Diggity",
		[],
		"N DGGTY",
		"",
		"Songs"
	],
	[
		"scramble",
		1,
		"Creep",
		[],
		"CRPEE",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Lady Marmalade",
		[],
		"LDY MRMLD",
		"",
		"Songs"
	],
	[
		"vowels",
		2,
		"Larger than Life",
		[],
		"LRGR THN LF",
		"",
		"Songs"
	],
	[
		"vowels",
		2,
		"Tearin' Up My Heart",
		[],
		"TRN P MY HRT",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Kiss from a Rose",
		[],
		"KSS FRM RS",
		"",
		"Songs"
	],
	[
		"scramble",
		1,
		"Zombie",
		[],
		"OMEZBI",
		"",
		"Songs"
	],
	[
		"vowels",
		2,
		"Truly Madly Deeply",
		[],
		"TRLY MDLY DPLY",
		"",
		"Songs"
	],
	[
		"vowels",
		2,
		"Return of the Mack",
		[],
		"RTRN F TH MCK",
		"",
		"Songs"
	],
	[
		"vowels",
		1,
		"Killing Me Softly",
		[],
		"KLLNG M SFTLY",
		"",
		"Songs"
	],
	[
		"vowels",
		2,
		"Lose Control",
		[],
		"LS CNTRL",
		"",
		"Songs"
	]
];
var PICTURE_TYPES = ["photo", "rebus"];
var PUZZLES = TUG_PUZZLES.map(([t, lvl, a, alt, show, img, cat]) => ({
	t,
	lvl,
	a,
	alt,
	show,
	img: img ? `/pics/${img}.webp` : "",
	cat
}));
var atOf$1 = (s) => String(s.idx);
var puzzleOf = (s) => PUZZLES[s.deck[s.idx % s.deck.length]];
var toward = (seat) => seat === 0 ? -1 : 1;
/** Spelling, patterns and anagrams must be exact; names allow a small typo. */
function isRight(p, text) {
	const g = norm$1(text);
	if (!g) {
		const entered = text.trim();
		return entered.length > 0 && [p.a, ...p.alt].some((answer) => entered.replace(/\uFE0F/g, "") === answer.trim().replace(/\uFE0F/g, ""));
	}
	const targets = [p.a, ...p.alt].map(norm$1).filter(Boolean);
	const exact = p.t === "spell" || p.t === "pattern" || p.t === "scramble";
	return targets.some((t) => exact ? g === t || g.replace(/ /g, "") === t.replace(/ /g, "") : closeEnough(g, t));
}
function createState$12(players, options, rng) {
	if (players !== 2) throw new Error("Tug of War is for 2 players");
	const limit = TUG_LIMITS.includes(options.limit ?? 0) ? options.limit : 15;
	const level = TUG_LEVELS.includes(options.level) ? options.level : "mixed";
	const kinds = TUG_KINDS.includes(options.kinds) ? options.kinds : "all";
	const fits = (p) => (level === "mixed" || p.lvl === Number(level)) && (kinds === "all" || kinds === "pictures" === PICTURE_TYPES.includes(p.t));
	const ids = PUZZLES.map((_, i) => i).filter((i) => fits(PUZZLES[i]));
	const byType = TUG_TYPES.map(([t]) => shuffle$2(ids.filter((i) => PUZZLES[i].t === t), rng)).filter((l) => l.length);
	const deck = [];
	for (let k = 0; deck.length < Math.min(ids.length, 400); k++) for (const list of shuffle$2(byType, rng)) if (list[k] !== void 0) deck.push(list[k]);
	return {
		deck,
		limit,
		idx: 0,
		knot: 0,
		out: [],
		passed: [],
		misses: [],
		pulls: [0, 0],
		last: null,
		result: { kind: "playing" }
	};
}
var waiting = (s) => [0, 1].filter((i) => !s.out.includes(i) && !s.passed.includes(i));
/** The puzzle is over. Check for a winner, then move on. */
function next$2(s, winner, events) {
	const last = {
		puzzle: s.deck[s.idx % s.deck.length],
		winner,
		misses: s.misses
	};
	events.push({
		kind: "solved",
		seat: winner ?? void 0,
		answer: puzzleOf(s).a
	});
	const done = (w) => {
		events.push({
			kind: "win",
			winners: [w]
		});
		return {
			...s,
			last,
			result: {
				kind: "won",
				winners: [w]
			}
		};
	};
	if (s.knot <= -5) return done(0);
	if (s.knot >= 5) return done(1);
	const idx = s.idx + 1;
	if (idx >= s.limit && s.knot !== 0) return done(s.knot < 0 ? 0 : 1);
	if (idx >= s.deck.length) {
		events.push({
			kind: "win",
			winners: [0, 1]
		});
		return {
			...s,
			last,
			result: { kind: "draw" }
		};
	}
	if (idx === s.limit) events.push({ kind: "sudden" });
	return {
		...s,
		last,
		idx,
		out: [],
		passed: [],
		misses: []
	};
}
function canMove$4(s, seat) {
	return s.result.kind === "playing" && waiting(s).includes(seat);
}
function legalMoves$8(s, seat) {
	return canMove$4(s, seat) ? [{
		kind: "pass",
		at: atOf$1(s)
	}, {
		kind: "answer",
		text: puzzleOf(s).a,
		at: atOf$1(s)
	}] : [];
}
function applyMove$14(state, seat, move) {
	if (state.result.kind !== "playing") throw new Error("game over");
	if (!canMove$4(state, seat)) throw new Error("You are out of this puzzle.");
	if (move?.at !== void 0 && move.at !== atOf$1(state)) throw new Error("Too late: that one has moved on.");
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
			state: waiting(s).length === 0 ? next$2(s, null, events) : s,
			events
		};
	}
	if (move?.kind !== "answer" || typeof move.text !== "string" || !move.text.trim()) throw new Error("Type an answer.");
	const text = move.text.trim().slice(0, 60);
	if (isRight(puzzleOf(state), text)) {
		events.push({
			kind: "pull",
			seat
		});
		return {
			state: next$2({
				...state,
				knot: state.knot + toward(seat),
				pulls: state.pulls.map((n, i) => i === seat ? n + 1 : n)
			}, seat, events),
			events
		};
	}
	const other = 1 - seat;
	events.push({
		kind: "miss",
		seat,
		guess: text
	});
	const s = {
		...state,
		knot: state.knot + toward(other),
		out: [...state.out, seat],
		misses: [...state.misses, {
			seat,
			guess: text
		}]
	};
	if (s.knot <= -5 || s.knot >= 5 || waiting(s).length === 0) return {
		state: next$2(s, null, events),
		events
	};
	return {
		state: s,
		events
	};
}
function onTimeout$11(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	return {
		state: next$2(state, null, events),
		events
	};
}
function chooseMove$9(s, _seat, level, rng) {
	const odds = ACCURACY[level];
	const r = rng();
	if (r < odds) return {
		kind: "answer",
		text: puzzleOf(s).a,
		at: atOf$1(s)
	};
	if (r < odds + .1) return {
		kind: "answer",
		text: "not sure",
		at: atOf$1(s)
	};
	return {
		kind: "pass",
		at: atOf$1(s)
	};
}
var tugRules = {
	id: "tug",
	minPlayers: 2,
	maxPlayers: 2,
	setup: (players, options, rng) => createState$12(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? waiting(s)[0] ?? null : null,
	canMove: canMove$4,
	turnKey: atOf$1,
	legalMoves: legalMoves$8,
	applyMove: (s, seat, move) => applyMove$14(s, seat, move),
	onTimeout: (s) => onTimeout$11(s),
	status: (s) => s.result,
	chooseMove: chooseMove$9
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
			["Celtic cross", "Religious Symbols"],
			["Chai", "Religious Symbols"],
			["Chi Rho", "Religious Symbols"],
			["Christian cross", "Religious Symbols"],
			["Dharmachakra", "Religious Symbols"],
			["Druze star", "Religious Symbols"],
			["Eastern Orthodox cross", "Religious Symbols"],
			["Endless knot", "Religious Symbols"],
			["Eye of Horus", "Religious Symbols"],
			["Faravahar", "Religious Symbols"],
			["Flaming chalice", "Religious Symbols"],
			["Gye Nyame", "Religious Symbols"],
			["Hamsa", "Religious Symbols"],
			["Ichthys", "Religious Symbols"],
			["Ik Onkar", "Religious Symbols"],
			["Jain Ahimsa hand", "Religious Symbols"],
			["Jerusalem cross", "Religious Symbols"],
			["Khanda", "Religious Symbols"],
			["Menorah", "Religious Symbols"],
			["Mitsudomoe", "Religious Symbols"],
			["Nine-pointed star", "Religious Symbols"],
			["Nishan Sahib", "Religious Symbols"],
			["Om", "Religious Symbols"],
			["Patriarchal cross", "Religious Symbols"],
			["Pentacle", "Religious Symbols"],
			["Ringstone symbol", "Religious Symbols"],
			["Star and crescent", "Religious Symbols"],
			["Star of David", "Religious Symbols"],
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
			["Gateway Arch", "Iconic American Landmarks"],
			["Golden Gate Bridge", "Iconic American Landmarks"],
			["Graceland", "Iconic American Landmarks"],
			["Grand Canyon", "Iconic American Landmarks"],
			["Grand Central Terminal", "Iconic American Landmarks"],
			["Great Sand Dunes National Park", "Iconic American Landmarks"],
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
			["Lake Tahoe", "Iconic American Landmarks"],
			["Las Vegas Strip", "Iconic American Landmarks"],
			["Liberty Bell", "Iconic American Landmarks"],
			["Library of Congress", "Iconic American Landmarks"],
			["Lincoln Memorial", "Iconic American Landmarks"],
			["Little Rock Central High School", "Iconic American Landmarks"],
			["Lombard Street (San Francisco)", "Iconic American Landmarks"],
			["Luxor Las Vegas", "Iconic American Landmarks"],
			["Madison Square Garden", "Iconic American Landmarks"],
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
			["Baklava", "Desserts"],
			["Banana split", "Desserts"],
			["Banoffee pie", "Desserts"],
			["Beignet", "Desserts"],
			["Bibingka", "Desserts"],
			["Black Forest gateau", "Desserts"],
			["Bread and butter pudding", "Desserts"],
			["Bread pudding", "Desserts"],
			["Bundt cake", "Desserts"],
			["Cake pop", "Desserts"],
			["Canelé", "Desserts"],
			["Cannoli", "Desserts"],
			["Cheesecake", "Desserts"],
			["Chimney cake", "Desserts"],
			["Chocolate brownie", "Desserts"],
			["Chocolate chip cookie", "Desserts"],
			["Chocolate lava cake", "Desserts"],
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
			["Éclair", "Desserts"],
			["Egg tart", "Desserts"],
			["Eton mess", "Desserts"],
			["Flan", "Desserts"],
			["Fruit salad", "Desserts"],
			["Fruitcake", "Desserts"],
			["Fudge", "Desserts"],
			["Funnel cake", "Desserts"],
			["Gulab jamun", "Desserts"],
			["Ice cream sundae", "Desserts"],
			["Jalebi", "Desserts"],
			["Jell-O", "Desserts"],
			["Key lime pie", "Desserts"],
			["Knafeh", "Desserts"],
			["Kouign-amann", "Desserts"],
			["Kugelhopf", "Desserts"],
			["Lamington", "Desserts"],
			["Linzer torte", "Desserts"],
			["Macaron", "Desserts"],
			["Madeleine", "Desserts"],
			["Marshmallow", "Desserts"],
			["Mille-feuille", "Desserts"],
			["Mooncake", "Desserts"],
			["Panettone", "Desserts"],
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
			["Rum cake", "Desserts"],
			["S'more", "Desserts"],
			["Sachertorte", "Desserts"],
			["Semifreddo", "Desserts"],
			["Sesame ball", "Desserts"],
			["Sorbet", "Desserts"],
			["Sticky toffee pudding", "Desserts"],
			["Swiss roll", "Desserts"],
			["Taiyaki", "Desserts"],
			["Tangyuan", "Desserts"],
			["Tiramisu", "Desserts"],
			["Toffee", "Desserts"],
			["Trifle", "Desserts"],
			["Ube halaya", "Desserts"],
			["Whoopie pie", "Desserts"],
			["100 Grand", "Candy"],
			["Airheads", "Candy"],
			["Bottle Caps", "Candy"],
			["Butterfinger", "Candy"],
			["Cookies 'n' Creme", "Candy"],
			["Everlasting Gobstopper", "Candy"],
			["Fruit by the Foot", "Candy"],
			["Fruit Stripe", "Candy"],
			["Hershey's Kisses", "Candy"],
			["Jolly Rancher", "Candy"],
			["Kinder Surprise", "Candy"],
			["Lemonheads", "Candy"],
			["Life Savers", "Candy"],
			["M&M's", "Candy"],
			["Mike and Ike", "Candy"],
			["Now and Later", "Candy"],
			["Pez", "Candy"],
			["Pixy Stix", "Candy"],
			["Razzles", "Candy"],
			["Reese's Peanut Butter Cups", "Candy"],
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
			["Kit Kat", "Candy"]
		]
	],
	"p-style": [
		"Hair & Style",
		"Name it",
		[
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
			["Teasing Comb", "Hair Tools"],
			["Shower Comb", "Hair Tools"],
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
			["Mielle Organics", "Black Hair Products"],
			["Clarify", "Hair Routine"],
			["Condition", "Hair Routine"],
			["Deep Condition", "Hair Routine"],
			["Leave-In", "Hair Routine"],
			["Moisturize", "Hair Routine"],
			["Seal", "Hair Routine"],
			["Style", "Hair Routine"],
			["Protect", "Hair Routine"],
			["Air Force 1", "Fashion"],
			["Bandana", "Fashion"],
			["Butterfly clips", "Fashion"],
			["Canadian tuxedo", "Fashion"],
			["Cargo shorts", "Fashion"],
			["Fanny pack", "Fashion"],
			["Flannel shirt", "Fashion"],
			["Gauchos", "Fashion"],
			["Heelys", "Fashion"],
			["Jelly shoes", "Fashion"],
			["Mood ring", "Fashion"],
			["Reebok Pump", "Fashion"],
			["Scrunchie", "Fashion"],
			["Slap bracelet", "Fashion"],
			["Timberland boots", "Fashion"],
			["UGG boots", "Fashion"],
			["Starter jacket", "Fashion"]
		]
	],
	"p-stuff": [
		"Everyday Things",
		"Name it",
		[
			["Air Hogs", "Toys"],
			["Barney", "Toys"],
			["Beyblade", "Toys"],
			["Bop It", "Toys"],
			["Buzz Lightyear", "Toys"],
			["Giga Pets", "Toys"],
			["Groovy Girls", "Toys"],
			["Hacky sack", "Toys"],
			["K'NEX", "Toys"],
			["Koosh ball", "Toys"],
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
			["Super Scope", "Toys"],
			["Treasure Trolls", "Toys"],
			["Woody doll", "Toys"],
			["Yomega", "Toys"],
			["Crazy Bones", "Toys"],
			["Battleship", "Childhood Games"],
			["Bobbing for apples", "Childhood Games"],
			["Bouncy castle", "Childhood Games"],
			["Capture the flag", "Childhood Games"],
			["Cat's cradle", "Childhood Games"],
			["Connect Four", "Childhood Games"],
			["Cornhole", "Childhood Games"],
			["Dodgeball", "Childhood Games"],
			["Don't Break the Ice", "Childhood Games"],
			["Etch A Sketch", "Childhood Games"],
			["Four square", "Childhood Games"],
			["Guess Who?", "Childhood Games"],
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
			["Pick-up sticks", "Childhood Games"],
			["Pin the tail on the donkey", "Childhood Games"],
			["Piñata", "Childhood Games"],
			["Play-Doh", "Childhood Games"],
			["Red light, green light", "Childhood Games"],
			["Sack race", "Childhood Games"],
			["Slinky", "Childhood Games"],
			["Tetherball", "Childhood Games"],
			["Three-legged race", "Childhood Games"],
			["Twister", "Childhood Games"],
			["Wiffle ball", "Childhood Games"],
			["Yo-yo", "Childhood Games"],
			["AIBO", "Gadgets"],
			["AirPods", "Gadgets"],
			["Amazon Echo", "Gadgets"],
			["Apple Newton", "Gadgets"],
			["Apple Watch", "Gadgets"],
			["Beats", "Gadgets"],
			["BlackBerry", "Gadgets"],
			["Chromecast", "Gadgets"],
			["Discman", "Gadgets"],
			["Dreamcast", "Gadgets"],
			["Game Boy Advance", "Gadgets"],
			["Game Boy Color", "Gadgets"],
			["GoPro", "Gadgets"],
			["GPS navigator", "Gadgets"],
			["iMac G3", "Gadgets"],
			["iPad", "Gadgets"],
			["iPhone (original)", "Gadgets"],
			["iPod (Classic)", "Gadgets"],
			["iPod Nano", "Gadgets"],
			["iPod Shuffle", "Gadgets"],
			["Kindle", "Gadgets"],
			["Kinect", "Gadgets"],
			["MacBook Air", "Gadgets"],
			["MiniDisc", "Gadgets"],
			["Motorola Razr", "Gadgets"],
			["Netbook", "Gadgets"],
			["Nintendo 64", "Gadgets"],
			["Nintendo DS", "Gadgets"],
			["Nintendo Switch", "Gadgets"],
			["Nokia 3310", "Gadgets"],
			["Nokia 8110", "Gadgets"],
			["Oculus Rift", "Gadgets"],
			["PalmPilot", "Gadgets"],
			["PlayStation 2", "Gadgets"],
			["PlayStation Portable", "Gadgets"],
			["Roomba", "Gadgets"],
			["Sega Genesis", "Gadgets"],
			["Segway", "Gadgets"],
			["Self-balancing scooter", "Gadgets"],
			["Spectacles", "Gadgets"],
			["T-Mobile Sidekick", "Gadgets"],
			["Talkboy", "Gadgets"],
			["USB flash drive", "Gadgets"],
			["Virtual Boy", "Gadgets"],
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
			["Baby wrap carrier", "Baby Products"],
			["Balance bike", "Baby Products"],
			["Ball pit", "Baby Products"],
			["Bassinet", "Baby Products"],
			["Bath mitt", "Baby Products"],
			["Bath puzzle", "Baby Products"],
			["Bath rinse cup", "Baby Products"],
			["Bathtub spout cover", "Baby Products"],
			["Booster seat", "Baby Products"],
			["Bottle brush", "Baby Products"],
			["Bottle drying rack", "Baby Products"],
			["Burp cloth", "Baby Products"],
			["Catch-pocket bib", "Baby Products"],
			["Cradle cap brush", "Baby Products"],
			["Crib sheet", "Baby Products"],
			["Diaper bag", "Baby Products"],
			["Diaper caddy", "Baby Products"],
			["Diaper cream applicator", "Baby Products"],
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
			["Meme emojis", "Gen Alpha"]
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
			["Snoop Dogg", "Rebus"],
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
			["Ice Spice", "Rebus"],
			["Lil Baby", "Rebus"],
			["Future", "Rebus"],
			["Lil Yachty", "Rebus"],
			["Playboi Carti", "Rebus"],
			["Kendrick Lamar", "Rebus"],
			["Touch grass", "Rebus"],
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
	["Indian independence leader known for nonviolent protest.", "Mahatma Gandhi"],
	["British prime minister through most of World War II.", "Winston Churchill"],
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
/**
* Picture cards kept out of play as not suitable for every age. A card's picture is found by its
* place in the list, so these stay in the generated list and are skipped here.
*/
var PICTURE_SKIP = /* @__PURE__ */ new Set([
	"Rum cake",
	"Candy cigarettes",
	"Playboi Carti"
]);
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
		})).filter((c) => !PICTURE_SKIP.has(c.a))
	};
}
var PACKS = {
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
/**
* Clock Clash, 2–4 players. A chess clock for trivia.
*
* Every player starts each round with the same time bank. Only the player on
* the clock answers; everyone sees the card and four choices.
* - Right: one point, and the clock passes to the next player still in.
* - Wrong: three seconds off your bank, and a new card. Still your turn.
* - Your bank hits zero: you are out of the round.
* The last player standing wins the round. Each round is one pack. Most round
* wins takes the match; a tie goes to total right answers.
*/
var WRONG_MS = 3e3;
var atOf = (s) => `${s.round}:${s.pos}`;
var packOf = (s) => PACKS[s.packs[s.round]];
var cardOf$1 = (s) => packOf(s).cards[s.deck[s.pos % s.deck.length]];
/** Four choices: the answer plus three wrong ones that are not also right. */
function choicesFor(card, pool, rng) {
	const right = new Set([card.a, ...card.alt].map(norm$1));
	const taken = new Set(right);
	const wrong = [];
	const add = (w) => {
		const k = norm$1(w);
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
	const pack = PACKS[s.packs[round]];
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
function createState$11(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Clock Clash needs 2–4 players");
	const total = CLOCK_ROUNDS.includes(options.rounds ?? 0) ? options.rounds : 3;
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
function legalMoves$7(s, seat) {
	if (s.result.kind !== "playing" || seat !== s.turn) return [];
	return s.choices.map((_, choice) => ({
		kind: "pick",
		choice,
		at: atOf(s)
	}));
}
function applyMove$13(state, seat, move, rng, ctx) {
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
function onTimeout$10(state, seat) {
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
function chooseMove$8(s, _seat, level, rng) {
	const odds = ACCURACY[level] + .18;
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
	setup: (players, options, rng) => createState$11(players, options ?? {}, rng),
	currentSeat: (s) => s.result.kind === "playing" ? s.turn : null,
	turnKey: (s) => `${atOf(s)}:${s.turn}`,
	turnMs: (s) => s.clocks[s.turn] ?? 0,
	legalMoves: legalMoves$7,
	applyMove: applyMove$13,
	onTimeout: onTimeout$10,
	status: (s) => s.result,
	chooseMove: chooseMove$8
};
// src/games/adaptive.ts
var initialAdaptive = {
	level: 1,
	streak: 0
};
/** A run of three correct answers raises the level. Three misses lower it. */
function adapt(difficulty, correct) {
	const streak = correct ? Math.max(0, difficulty.streak) + 1 : Math.min(0, difficulty.streak) - 1;
	if (streak === 3) return {
		level: Math.min(3, difficulty.level + 1),
		streak: 0
	};
	if (streak === -3) return {
		level: Math.max(1, difficulty.level - 1),
		streak: 0
	};
	return {
		...difficulty,
		streak
	};
}
// src/games/lowbattery/phrases.ts
var LB_PHRASES = [
	{
		"id": "lb-the-fresh-prince-of-bel-air",
		"lv": "medium",
		"cat": "90s & 2000s TV",
		"p": "THE FRESH PRINCE OF BEL-AIR"
	},
	{
		"id": "lb-saved-by-the-bell",
		"lv": "medium",
		"cat": "90s & 2000s TV",
		"p": "SAVED BY THE BELL"
	},
	{
		"id": "lb-family-matters",
		"lv": "medium",
		"cat": "90s & 2000s TV",
		"p": "FAMILY MATTERS"
	},
	{
		"id": "lb-boy-meets-world",
		"lv": "medium",
		"cat": "90s & 2000s TV",
		"p": "BOY MEETS WORLD"
	},
	{
		"id": "lb-that-s-so-raven",
		"lv": "medium",
		"cat": "90s & 2000s TV",
		"p": "THAT'S SO RAVEN"
	},
	{
		"id": "lb-sister-sister",
		"lv": "challenging",
		"cat": "90s & 2000s TV",
		"p": "SISTER, SISTER"
	},
	{
		"id": "lb-moesha",
		"lv": "hard",
		"cat": "90s & 2000s TV",
		"p": "MOESHA"
	},
	{
		"id": "lb-martin",
		"lv": "challenging",
		"cat": "90s & 2000s TV",
		"p": "MARTIN"
	},
	{
		"id": "lb-living-single",
		"lv": "challenging",
		"cat": "90s & 2000s TV",
		"p": "LIVING SINGLE"
	},
	{
		"id": "lb-a-different-world",
		"lv": "challenging",
		"cat": "90s & 2000s TV",
		"p": "A DIFFERENT WORLD"
	},
	{
		"id": "lb-the-proud-family",
		"lv": "medium",
		"cat": "90s & 2000s TV",
		"p": "THE PROUD FAMILY"
	},
	{
		"id": "lb-kenan-kel",
		"lv": "challenging",
		"cat": "90s & 2000s TV",
		"p": "KENAN & KEL"
	},
	{
		"id": "lb-all-that",
		"lv": "hard",
		"cat": "90s & 2000s TV",
		"p": "ALL THAT"
	},
	{
		"id": "lb-are-you-afraid-of-the-dark",
		"lv": "challenging",
		"cat": "90s & 2000s TV",
		"p": "ARE YOU AFRAID OF THE DARK?"
	},
	{
		"id": "lb-even-stevens",
		"lv": "challenging",
		"cat": "90s & 2000s TV",
		"p": "EVEN STEVENS"
	},
	{
		"id": "lb-lizzie-mcguire",
		"lv": "challenging",
		"cat": "90s & 2000s TV",
		"p": "LIZZIE MCGUIRE"
	},
	{
		"id": "lb-drake-josh",
		"lv": "medium",
		"cat": "90s & 2000s TV",
		"p": "DRAKE & JOSH"
	},
	{
		"id": "lb-icarly",
		"lv": "hard",
		"cat": "90s & 2000s TV",
		"p": "ICARLY"
	},
	{
		"id": "lb-everybody-hates-chris",
		"lv": "challenging",
		"cat": "90s & 2000s TV",
		"p": "EVERYBODY HATES CHRIS"
	},
	{
		"id": "lb-my-wife-and-kids",
		"lv": "challenging",
		"cat": "90s & 2000s TV",
		"p": "MY WIFE AND KIDS"
	},
	{
		"id": "lb-the-bernie-mac-show",
		"lv": "challenging",
		"cat": "90s & 2000s TV",
		"p": "THE BERNIE MAC SHOW"
	},
	{
		"id": "lb-girlfriends",
		"lv": "challenging",
		"cat": "90s & 2000s TV",
		"p": "GIRLFRIENDS"
	},
	{
		"id": "lb-stranger-things",
		"lv": "medium",
		"cat": "TV Now",
		"p": "STRANGER THINGS"
	},
	{
		"id": "lb-wednesday",
		"lv": "challenging",
		"cat": "TV Now",
		"p": "WEDNESDAY"
	},
	{
		"id": "lb-parks-and-recreation",
		"lv": "challenging",
		"cat": "TV Now",
		"p": "PARKS AND RECREATION"
	},
	{
		"id": "lb-the-office",
		"lv": "medium",
		"cat": "TV Now",
		"p": "THE OFFICE"
	},
	{
		"id": "lb-abbott-elementary",
		"lv": "hard",
		"cat": "TV Now",
		"p": "ABBOTT ELEMENTARY"
	},
	{
		"id": "lb-all-american",
		"lv": "challenging",
		"cat": "TV Now",
		"p": "ALL AMERICAN"
	},
	{
		"id": "lb-avatar-the-last-airbender",
		"lv": "hard",
		"cat": "Cartoons",
		"p": "AVATAR: THE LAST AIRBENDER"
	},
	{
		"id": "lb-courage-the-cowardly-dog",
		"lv": "challenging",
		"cat": "Cartoons",
		"p": "COURAGE THE COWARDLY DOG"
	},
	{
		"id": "lb-dexter-s-laboratory",
		"lv": "challenging",
		"cat": "Cartoons",
		"p": "DEXTER'S LABORATORY"
	},
	{
		"id": "lb-ed-edd-n-eddy",
		"lv": "hard",
		"cat": "Cartoons",
		"p": "ED, EDD N EDDY"
	},
	{
		"id": "lb-hey-arnold",
		"lv": "challenging",
		"cat": "Cartoons",
		"p": "HEY ARNOLD!"
	},
	{
		"id": "lb-rocko-s-modern-life",
		"lv": "hard",
		"cat": "Cartoons",
		"p": "ROCKO'S MODERN LIFE"
	},
	{
		"id": "lb-the-wild-thornberrys",
		"lv": "hard",
		"cat": "Cartoons",
		"p": "THE WILD THORNBERRYS"
	},
	{
		"id": "lb-jimmy-neutron-boy-genius",
		"lv": "challenging",
		"cat": "Cartoons",
		"p": "JIMMY NEUTRON: BOY GENIUS"
	},
	{
		"id": "lb-the-fairly-oddparents",
		"lv": "challenging",
		"cat": "Cartoons",
		"p": "THE FAIRLY ODDPARENTS"
	},
	{
		"id": "lb-phineas-and-ferb",
		"lv": "challenging",
		"cat": "Cartoons",
		"p": "PHINEAS AND FERB"
	},
	{
		"id": "lb-gravity-falls",
		"lv": "challenging",
		"cat": "Cartoons",
		"p": "GRAVITY FALLS"
	},
	{
		"id": "lb-adventure-time",
		"lv": "medium",
		"cat": "Cartoons",
		"p": "ADVENTURE TIME"
	},
	{
		"id": "lb-the-amazing-world-of-gumball",
		"lv": "challenging",
		"cat": "Cartoons",
		"p": "THE AMAZING WORLD OF GUMBALL"
	},
	{
		"id": "lb-bluey",
		"lv": "hard",
		"cat": "Cartoons",
		"p": "BLUEY"
	},
	{
		"id": "lb-bob-s-burgers",
		"lv": "medium",
		"cat": "Cartoons",
		"p": "BOB'S BURGERS"
	},
	{
		"id": "lb-king-of-the-hill",
		"lv": "medium",
		"cat": "Cartoons",
		"p": "KING OF THE HILL"
	},
	{
		"id": "lb-spongebob-squarepants",
		"lv": "challenging",
		"cat": "Cartoons",
		"p": "SPONGEBOB SQUAREPANTS"
	},
	{
		"id": "lb-the-powerpuff-girls",
		"lv": "challenging",
		"cat": "Cartoons",
		"p": "THE POWERPUFF GIRLS"
	},
	{
		"id": "lb-home-alone",
		"lv": "medium",
		"cat": "Movies",
		"p": "HOME ALONE"
	},
	{
		"id": "lb-jurassic-park",
		"lv": "medium",
		"cat": "Movies",
		"p": "JURASSIC PARK"
	},
	{
		"id": "lb-the-lion-king",
		"lv": "medium",
		"cat": "Movies",
		"p": "THE LION KING"
	},
	{
		"id": "lb-toy-story",
		"lv": "medium",
		"cat": "Movies",
		"p": "TOY STORY"
	},
	{
		"id": "lb-space-jam",
		"lv": "medium",
		"cat": "Movies",
		"p": "SPACE JAM"
	},
	{
		"id": "lb-friday",
		"lv": "hard",
		"cat": "Movies",
		"p": "FRIDAY"
	},
	{
		"id": "lb-bad-boys",
		"lv": "challenging",
		"cat": "Movies",
		"p": "BAD BOYS"
	},
	{
		"id": "lb-men-in-black",
		"lv": "medium",
		"cat": "Movies",
		"p": "MEN IN BLACK"
	},
	{
		"id": "lb-independence-day",
		"lv": "medium",
		"cat": "Movies",
		"p": "INDEPENDENCE DAY"
	},
	{
		"id": "lb-the-matrix",
		"lv": "challenging",
		"cat": "Movies",
		"p": "THE MATRIX"
	},
	{
		"id": "lb-titanic",
		"lv": "challenging",
		"cat": "Movies",
		"p": "TITANIC"
	},
	{
		"id": "lb-mrs-doubtfire",
		"lv": "hard",
		"cat": "Movies",
		"p": "MRS. DOUBTFIRE"
	},
	{
		"id": "lb-the-sixth-sense",
		"lv": "challenging",
		"cat": "Movies",
		"p": "THE SIXTH SENSE"
	},
	{
		"id": "lb-cool-runnings",
		"lv": "challenging",
		"cat": "Movies",
		"p": "COOL RUNNINGS"
	},
	{
		"id": "lb-mean-girls",
		"lv": "medium",
		"cat": "Movies",
		"p": "MEAN GIRLS"
	},
	{
		"id": "lb-napoleon-dynamite",
		"lv": "challenging",
		"cat": "Movies",
		"p": "NAPOLEON DYNAMITE"
	},
	{
		"id": "lb-finding-nemo",
		"lv": "medium",
		"cat": "Movies",
		"p": "FINDING NEMO"
	},
	{
		"id": "lb-shrek",
		"lv": "hard",
		"cat": "Movies",
		"p": "SHREK"
	},
	{
		"id": "lb-the-incredibles",
		"lv": "medium",
		"cat": "Movies",
		"p": "THE INCREDIBLES"
	},
	{
		"id": "lb-high-school-musical",
		"lv": "medium",
		"cat": "Movies",
		"p": "HIGH SCHOOL MUSICAL"
	},
	{
		"id": "lb-black-panther",
		"lv": "medium",
		"cat": "Movies",
		"p": "BLACK PANTHER"
	},
	{
		"id": "lb-spider-man-into-the-spider-verse",
		"lv": "challenging",
		"cat": "Movies",
		"p": "SPIDER-MAN: INTO THE SPIDER-VERSE"
	},
	{
		"id": "lb-avengers-endgame",
		"lv": "challenging",
		"cat": "Movies",
		"p": "AVENGERS: ENDGAME"
	},
	{
		"id": "lb-get-out",
		"lv": "hard",
		"cat": "Movies",
		"p": "GET OUT"
	},
	{
		"id": "lb-frozen",
		"lv": "hard",
		"cat": "Movies",
		"p": "FROZEN"
	},
	{
		"id": "lb-encanto",
		"lv": "challenging",
		"cat": "Movies",
		"p": "ENCANTO"
	},
	{
		"id": "lb-oppenheimer",
		"lv": "challenging",
		"cat": "Movies",
		"p": "OPPENHEIMER"
	},
	{
		"id": "lb-boomerang",
		"lv": "challenging",
		"cat": "Movies",
		"p": "BOOMERANG"
	},
	{
		"id": "lb-clueless",
		"lv": "challenging",
		"cat": "Movies",
		"p": "CLUELESS"
	},
	{
		"id": "lb-the-nutty-professor",
		"lv": "challenging",
		"cat": "Movies",
		"p": "THE NUTTY PROFESSOR"
	},
	{
		"id": "lb-drumline",
		"lv": "challenging",
		"cat": "Movies",
		"p": "DRUMLINE"
	},
	{
		"id": "lb-paid-in-full",
		"lv": "challenging",
		"cat": "Movies",
		"p": "PAID IN FULL"
	},
	{
		"id": "lb-coming-to-america",
		"lv": "challenging",
		"cat": "Movies",
		"p": "COMING TO AMERICA"
	},
	{
		"id": "lb-house-party",
		"lv": "challenging",
		"cat": "Movies",
		"p": "HOUSE PARTY"
	},
	{
		"id": "lb-did-i-do-that",
		"lv": "medium",
		"cat": "Catchphrases",
		"p": "DID I DO THAT?"
	},
	{
		"id": "lb-how-you-doin",
		"lv": "medium",
		"cat": "Catchphrases",
		"p": "HOW YOU DOIN'?"
	},
	{
		"id": "lb-whatchu-talkin-bout-willis",
		"lv": "hard",
		"cat": "Catchphrases",
		"p": "WHATCHU TALKIN' 'BOUT, WILLIS?"
	},
	{
		"id": "lb-boomshakalaka",
		"lv": "hard",
		"cat": "Catchphrases",
		"p": "BOOMSHAKALAKA!"
	},
	{
		"id": "lb-show-me-the-money",
		"lv": "medium",
		"cat": "Catchphrases",
		"p": "SHOW ME THE MONEY!"
	},
	{
		"id": "lb-talk-to-the-hand",
		"lv": "medium",
		"cat": "Catchphrases",
		"p": "TALK TO THE HAND"
	},
	{
		"id": "lb-you-got-it-dude",
		"lv": "challenging",
		"cat": "Catchphrases",
		"p": "YOU GOT IT, DUDE!"
	},
	{
		"id": "lb-where-s-the-beef",
		"lv": "challenging",
		"cat": "Catchphrases",
		"p": "WHERE'S THE BEEF?"
	},
	{
		"id": "lb-i-m-the-king-of-the-world",
		"lv": "challenging",
		"cat": "Catchphrases",
		"p": "I'M THE KING OF THE WORLD!"
	},
	{
		"id": "lb-to-infinity-and-beyond",
		"lv": "medium",
		"cat": "Catchphrases",
		"p": "TO INFINITY AND BEYOND!"
	},
	{
		"id": "lb-hakuna-matata",
		"lv": "challenging",
		"cat": "Catchphrases",
		"p": "HAKUNA MATATA"
	},
	{
		"id": "lb-bazinga",
		"lv": "hard",
		"cat": "Catchphrases",
		"p": "BAZINGA!"
	},
	{
		"id": "lb-cash-me-ousside-how-bow-dah",
		"lv": "hard",
		"cat": "Catchphrases",
		"p": "CASH ME OUSSIDE, HOW BOW DAH?"
	},
	{
		"id": "lb-wazzup",
		"lv": "challenging",
		"cat": "Catchphrases",
		"p": "WAZZUP!"
	},
	{
		"id": "lb-no-cap",
		"lv": "hard",
		"cat": "Gen Z Slang",
		"p": "NO CAP"
	},
	{
		"id": "lb-it-s-giving",
		"lv": "challenging",
		"cat": "Gen Z Slang",
		"p": "IT'S GIVING"
	},
	{
		"id": "lb-main-character-energy",
		"lv": "challenging",
		"cat": "Gen Z Slang",
		"p": "MAIN CHARACTER ENERGY"
	},
	{
		"id": "lb-understood-the-assignment",
		"lv": "challenging",
		"cat": "Gen Z Slang",
		"p": "UNDERSTOOD THE ASSIGNMENT"
	},
	{
		"id": "lb-living-rent-free",
		"lv": "challenging",
		"cat": "Gen Z Slang",
		"p": "LIVING RENT FREE"
	},
	{
		"id": "lb-go-touch-grass",
		"lv": "challenging",
		"cat": "Gen Z Slang",
		"p": "GO TOUCH GRASS"
	},
	{
		"id": "lb-let-him-cook",
		"lv": "challenging",
		"cat": "Gen Z Slang",
		"p": "LET HIM COOK"
	},
	{
		"id": "lb-skibidi-toilet",
		"lv": "challenging",
		"cat": "Gen Z Slang",
		"p": "SKIBIDI TOILET"
	},
	{
		"id": "lb-the-ick",
		"lv": "hard",
		"cat": "Gen Z Slang",
		"p": "THE ICK"
	},
	{
		"id": "lb-delulu-is-the-solulu",
		"lv": "hard",
		"cat": "Gen Z Slang",
		"p": "DELULU IS THE SOLULU"
	},
	{
		"id": "lb-bussin",
		"lv": "hard",
		"cat": "Gen Z Slang",
		"p": "BUSSIN"
	},
	{
		"id": "lb-glow-up",
		"lv": "challenging",
		"cat": "Gen Z Slang",
		"p": "GLOW UP"
	},
	{
		"id": "lb-spill-the-tea",
		"lv": "medium",
		"cat": "Gen Z Slang",
		"p": "SPILL THE TEA"
	},
	{
		"id": "lb-low-key",
		"lv": "challenging",
		"cat": "Gen Z Slang",
		"p": "LOW-KEY"
	},
	{
		"id": "lb-doing-it-for-the-plot",
		"lv": "challenging",
		"cat": "Gen Z Slang",
		"p": "DOING IT FOR THE PLOT"
	},
	{
		"id": "lb-rizz",
		"lv": "hard",
		"cat": "Gen Z Slang",
		"p": "RIZZ"
	},
	{
		"id": "lb-road-work-ahead",
		"lv": "challenging",
		"cat": "Gen Z Slang",
		"p": "ROAD WORK AHEAD"
	},
	{
		"id": "lb-super-mario-bros",
		"lv": "medium",
		"cat": "Video Games",
		"p": "SUPER MARIO BROS."
	},
	{
		"id": "lb-the-legend-of-zelda",
		"lv": "medium",
		"cat": "Video Games",
		"p": "THE LEGEND OF ZELDA"
	},
	{
		"id": "lb-street-fighter",
		"lv": "medium",
		"cat": "Video Games",
		"p": "STREET FIGHTER"
	},
	{
		"id": "lb-sonic-the-hedgehog",
		"lv": "medium",
		"cat": "Video Games",
		"p": "SONIC THE HEDGEHOG"
	},
	{
		"id": "lb-crash-bandicoot",
		"lv": "challenging",
		"cat": "Video Games",
		"p": "CRASH BANDICOOT"
	},
	{
		"id": "lb-donkey-kong-country",
		"lv": "challenging",
		"cat": "Video Games",
		"p": "DONKEY KONG COUNTRY"
	},
	{
		"id": "lb-goldeneye-007",
		"lv": "hard",
		"cat": "Video Games",
		"p": "GOLDENEYE 007"
	},
	{
		"id": "lb-animal-crossing",
		"lv": "challenging",
		"cat": "Video Games",
		"p": "ANIMAL CROSSING"
	},
	{
		"id": "lb-among-us",
		"lv": "challenging",
		"cat": "Video Games",
		"p": "AMONG US"
	},
	{
		"id": "lb-rocket-league",
		"lv": "challenging",
		"cat": "Video Games",
		"p": "ROCKET LEAGUE"
	},
	{
		"id": "lb-minecraft",
		"lv": "challenging",
		"cat": "Video Games",
		"p": "MINECRAFT"
	},
	{
		"id": "lb-flappy-bird",
		"lv": "challenging",
		"cat": "Video Games",
		"p": "FLAPPY BIRD"
	},
	{
		"id": "lb-dance-dance-revolution",
		"lv": "challenging",
		"cat": "Video Games",
		"p": "DANCE DANCE REVOLUTION"
	},
	{
		"id": "lb-tony-hawk-s-pro-skater",
		"lv": "challenging",
		"cat": "Video Games",
		"p": "TONY HAWK'S PRO SKATER"
	},
	{
		"id": "lb-halo-combat-evolved",
		"lv": "hard",
		"cat": "Video Games",
		"p": "HALO: COMBAT EVOLVED"
	},
	{
		"id": "lb-pokemon-red-and-blue",
		"lv": "challenging",
		"cat": "Video Games",
		"p": "POKEMON RED AND BLUE"
	},
	{
		"id": "lb-roblox",
		"lv": "challenging",
		"cat": "Video Games",
		"p": "ROBLOX"
	},
	{
		"id": "lb-dunkaroos",
		"lv": "hard",
		"cat": "Snacks",
		"p": "DUNKAROOS"
	},
	{
		"id": "lb-fruit-by-the-foot",
		"lv": "medium",
		"cat": "Snacks",
		"p": "FRUIT BY THE FOOT"
	},
	{
		"id": "lb-lunchables",
		"lv": "challenging",
		"cat": "Snacks",
		"p": "LUNCHABLES"
	},
	{
		"id": "lb-bagel-bites",
		"lv": "challenging",
		"cat": "Snacks",
		"p": "BAGEL BITES"
	},
	{
		"id": "lb-takis",
		"lv": "hard",
		"cat": "Snacks",
		"p": "TAKIS"
	},
	{
		"id": "lb-flamin-hot-cheetos",
		"lv": "challenging",
		"cat": "Snacks",
		"p": "FLAMIN' HOT CHEETOS"
	},
	{
		"id": "lb-crunchwrap-supreme",
		"lv": "challenging",
		"cat": "Snacks",
		"p": "CRUNCHWRAP SUPREME"
	},
	{
		"id": "lb-pizza-rolls",
		"lv": "challenging",
		"cat": "Snacks",
		"p": "PIZZA ROLLS"
	},
	{
		"id": "lb-capri-sun",
		"lv": "challenging",
		"cat": "Snacks",
		"p": "CAPRI SUN"
	},
	{
		"id": "lb-sunny-d",
		"lv": "hard",
		"cat": "Snacks",
		"p": "SUNNY D"
	},
	{
		"id": "lb-gushers",
		"lv": "challenging",
		"cat": "Snacks",
		"p": "GUSHERS"
	},
	{
		"id": "lb-michael-jordan",
		"lv": "medium",
		"cat": "Famous People",
		"p": "MICHAEL JORDAN"
	},
	{
		"id": "lb-shaquille-o-neal",
		"lv": "challenging",
		"cat": "Famous People",
		"p": "SHAQUILLE O'NEAL"
	},
	{
		"id": "lb-serena-williams",
		"lv": "medium",
		"cat": "Famous People",
		"p": "SERENA WILLIAMS"
	},
	{
		"id": "lb-usain-bolt",
		"lv": "challenging",
		"cat": "Famous People",
		"p": "USAIN BOLT"
	},
	{
		"id": "lb-bob-marley",
		"lv": "medium",
		"cat": "Famous People",
		"p": "BOB MARLEY"
	},
	{
		"id": "lb-sean-paul",
		"lv": "challenging",
		"cat": "Famous People",
		"p": "SEAN PAUL"
	},
	{
		"id": "lb-beyonce-knowles",
		"lv": "challenging",
		"cat": "Famous People",
		"p": "BEYONCE KNOWLES"
	},
	{
		"id": "lb-will-smith",
		"lv": "medium",
		"cat": "Famous People",
		"p": "WILL SMITH"
	},
	{
		"id": "lb-denzel-washington",
		"lv": "challenging",
		"cat": "Famous People",
		"p": "DENZEL WASHINGTON"
	},
	{
		"id": "lb-oprah-winfrey",
		"lv": "challenging",
		"cat": "Famous People",
		"p": "OPRAH WINFREY"
	},
	{
		"id": "lb-steve-harvey",
		"lv": "challenging",
		"cat": "Famous People",
		"p": "STEVE HARVEY"
	},
	{
		"id": "lb-kevin-hart",
		"lv": "challenging",
		"cat": "Famous People",
		"p": "KEVIN HART"
	},
	{
		"id": "lb-mrbeast",
		"lv": "hard",
		"cat": "Famous People",
		"p": "MRBEAST"
	},
	{
		"id": "lb-taylor-swift",
		"lv": "medium",
		"cat": "Famous People",
		"p": "TAYLOR SWIFT"
	},
	{
		"id": "lb-lebron-james",
		"lv": "medium",
		"cat": "Famous People",
		"p": "LEBRON JAMES"
	},
	{
		"id": "lb-michael-jackson",
		"lv": "medium",
		"cat": "Famous People",
		"p": "MICHAEL JACKSON"
	},
	{
		"id": "lb-whitney-houston",
		"lv": "challenging",
		"cat": "Famous People",
		"p": "WHITNEY HOUSTON"
	},
	{
		"id": "lb-missy-elliott",
		"lv": "challenging",
		"cat": "Famous People",
		"p": "MISSY ELLIOTT"
	},
	{
		"id": "lb-tupac-shakur",
		"lv": "challenging",
		"cat": "Famous People",
		"p": "TUPAC SHAKUR"
	},
	{
		"id": "lb-ice-spice",
		"lv": "hard",
		"cat": "Famous People",
		"p": "ICE SPICE"
	},
	{
		"id": "lb-kai-cenat",
		"lv": "hard",
		"cat": "Famous People",
		"p": "KAI CENAT"
	},
	{
		"id": "lb-dwayne-the-rock-johnson",
		"lv": "challenging",
		"cat": "Famous People",
		"p": "DWAYNE \"THE ROCK\" JOHNSON"
	},
	{
		"id": "lb-barack-obama",
		"lv": "medium",
		"cat": "Famous People",
		"p": "BARACK OBAMA"
	},
	{
		"id": "lb-shelly-ann-fraser-pryce",
		"lv": "hard",
		"cat": "Famous People",
		"p": "SHELLY-ANN FRASER-PRYCE"
	},
	{
		"id": "lb-the-tv-remote",
		"lv": "challenging",
		"cat": "Around the House",
		"p": "THE TV REMOTE"
	},
	{
		"id": "lb-the-junk-drawer",
		"lv": "challenging",
		"cat": "Around the House",
		"p": "THE JUNK DRAWER"
	},
	{
		"id": "lb-a-bag-full-of-plastic-bags",
		"lv": "hard",
		"cat": "Around the House",
		"p": "A BAG FULL OF PLASTIC BAGS"
	},
	{
		"id": "lb-the-good-scissors",
		"lv": "challenging",
		"cat": "Around the House",
		"p": "THE GOOD SCISSORS"
	},
	{
		"id": "lb-a-phone-on-one-percent",
		"lv": "challenging",
		"cat": "Around the House",
		"p": "A PHONE ON ONE PERCENT"
	},
	{
		"id": "lb-the-thermostat",
		"lv": "challenging",
		"cat": "Around the House",
		"p": "THE THERMOSTAT"
	},
	{
		"id": "lb-a-butter-tub-full-of-leftovers",
		"lv": "hard",
		"cat": "Around the House",
		"p": "A BUTTER TUB FULL OF LEFTOVERS"
	},
	{
		"id": "lb-the-family-group-chat",
		"lv": "challenging",
		"cat": "Around the House",
		"p": "THE FAMILY GROUP CHAT"
	},
	{
		"id": "lb-say-my-name",
		"lv": "challenging",
		"cat": "Song Titles",
		"p": "SAY MY NAME"
	},
	{
		"id": "lb-no-scrubs",
		"lv": "medium",
		"cat": "Song Titles",
		"p": "NO SCRUBS"
	},
	{
		"id": "lb-waterfalls",
		"lv": "hard",
		"cat": "Song Titles",
		"p": "WATERFALLS"
	},
	{
		"id": "lb-crazy-in-love",
		"lv": "medium",
		"cat": "Song Titles",
		"p": "CRAZY IN LOVE"
	},
	{
		"id": "lb-hotline-bling",
		"lv": "challenging",
		"cat": "Song Titles",
		"p": "HOTLINE BLING"
	},
	{
		"id": "lb-old-town-road",
		"lv": "medium",
		"cat": "Song Titles",
		"p": "OLD TOWN ROAD"
	},
	{
		"id": "lb-uptown-funk",
		"lv": "challenging",
		"cat": "Song Titles",
		"p": "UPTOWN FUNK"
	},
	{
		"id": "lb-gangnam-style",
		"lv": "challenging",
		"cat": "Song Titles",
		"p": "GANGNAM STYLE"
	},
	{
		"id": "lb-bad-and-boujee",
		"lv": "hard",
		"cat": "Song Titles",
		"p": "BAD AND BOUJEE"
	},
	{
		"id": "lb-gin-and-juice",
		"lv": "challenging",
		"cat": "Song Titles",
		"p": "GIN AND JUICE"
	},
	{
		"id": "lb-regulate",
		"lv": "hard",
		"cat": "Song Titles",
		"p": "REGULATE"
	},
	{
		"id": "lb-it-wasn-t-me",
		"lv": "medium",
		"cat": "Song Titles",
		"p": "IT WASN'T ME"
	},
	{
		"id": "lb-one-love",
		"lv": "challenging",
		"cat": "Song Titles",
		"p": "ONE LOVE"
	},
	{
		"id": "lb-buffalo-soldier",
		"lv": "challenging",
		"cat": "Song Titles",
		"p": "BUFFALO SOLDIER"
	},
	{
		"id": "lb-temperature",
		"lv": "challenging",
		"cat": "Song Titles",
		"p": "TEMPERATURE"
	},
	{
		"id": "lb-boombastic",
		"lv": "hard",
		"cat": "Song Titles",
		"p": "BOOMBASTIC"
	},
	{
		"id": "lb-promiscuous",
		"lv": "hard",
		"cat": "Song Titles",
		"p": "PROMISCUOUS"
	},
	{
		"id": "lb-umbrella",
		"lv": "hard",
		"cat": "Song Titles",
		"p": "UMBRELLA"
	},
	{
		"id": "lb-single-ladies",
		"lv": "challenging",
		"cat": "Song Titles",
		"p": "SINGLE LADIES"
	},
	{
		"id": "lb-air-force-ones",
		"lv": "challenging",
		"cat": "Brands",
		"p": "AIR FORCE ONES"
	},
	{
		"id": "lb-juicy-couture",
		"lv": "challenging",
		"cat": "Brands",
		"p": "JUICY COUTURE"
	},
	{
		"id": "lb-abercrombie-fitch",
		"lv": "challenging",
		"cat": "Brands",
		"p": "ABERCROMBIE & FITCH"
	},
	{
		"id": "lb-tommy-hilfiger",
		"lv": "challenging",
		"cat": "Brands",
		"p": "TOMMY HILFIGER"
	},
	{
		"id": "lb-fubu",
		"lv": "hard",
		"cat": "Brands",
		"p": "FUBU"
	},
	{
		"id": "lb-baby-phat",
		"lv": "hard",
		"cat": "Brands",
		"p": "BABY PHAT"
	},
	{
		"id": "lb-rocawear",
		"lv": "hard",
		"cat": "Brands",
		"p": "ROCAWEAR"
	},
	{
		"id": "lb-playstation",
		"lv": "challenging",
		"cat": "Brands",
		"p": "PLAYSTATION"
	},
	{
		"id": "lb-chuck-e-cheese",
		"lv": "challenging",
		"cat": "Brands",
		"p": "CHUCK E. CHEESE"
	}
];
// src/games/lowbattery/rules.ts
var LB_CFG = {
	medium: {
		bars: 7,
		per: 25,
		v: 200,
		label: "Medium"
	},
	challenging: {
		bars: 6,
		per: 50,
		v: 400,
		label: "Challenging"
	},
	hard: {
		bars: 5,
		per: 75,
		v: 600,
		label: "Hard"
	}
};
/** Which banks a level draws from, in order of preference. */
var LEVELS = [
	"medium",
	"challenging",
	"hard"
];
var ORDER = {
	medium: [
		"medium",
		"challenging",
		"hard"
	],
	challenging: [
		"challenging",
		"medium",
		"hard"
	],
	hard: [
		"hard",
		"challenging",
		"medium"
	]
};
var VOWELS = "AEIOU";
var ABC = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
var isLetter = (ch) => ch >= "A" && ch <= "Z";
var normPhrase = (p) => p.toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
var tMake = (ms) => ({
	total: ms,
	left: ms,
	at: null
});
var tLeft = (t, now) => t.at !== null ? Math.max(0, t.left - (now - t.at)) : t.left;
var tStart = (t, now) => t.at === null ? {
	...t,
	at: now
} : t;
var tStop = (t, now) => t.at !== null ? {
	...t,
	left: tLeft(t, now),
	at: null
} : t;
var cfgOf = (s) => LB_CFG[s.level];
var hiddenCount$1 = (s) => [...s.p].filter((ch) => isLetter(ch) && !s.called.includes(ch)).length;
var solveValue = (s) => cfgOf(s).v + 100 * s.bars;
var vowelCost = (s) => cfgOf(s).per * 2;
/** House rule: at −100 or below a player may not buy a vowel, only call consonants. */
var LB_VOWEL_FLOOR = -100;
var canBuyVowel = (s, seat) => (s.scores[seat] ?? 0) > LB_VOWEL_FLOOR;
var after$1 = (s, i) => (i + 1) % s.scores.length;
var falses = (s) => s.scores.map(() => false);
var phraseKey = (p) => normPhrase(p).replace(/[^A-Z0-9]/g, "");
var phraseById = new Map(LB_PHRASES.map((card) => [card.id, card]));
function pick$1(s, ctx) {
	const usedCards = s.used.flatMap((id) => phraseById.get(id) ?? []);
	const used = new Set(usedCards.map((card) => phraseKey(card.p)));
	const history = [...ctx.seen ?? []].flatMap((id) => phraseById.get(id)?.p ?? []).map(phraseKey);
	const seen = new Set(history);
	const recent = new Set(history.slice(-24));
	const bank = LB_PHRASES.filter((card) => !used.has(phraseKey(card.p)));
	const fresh = bank.filter((card) => !seen.has(phraseKey(card.p)));
	const older = bank.filter((card) => !recent.has(phraseKey(card.p)));
	const available = fresh.length ? fresh : older.length ? older : bank.length ? bank : LB_PHRASES;
	const recentCategories = usedCards.slice(-2).map((card) => card.cat);
	const varied = available.filter((card) => !recentCategories.includes(card.cat));
	const pool = varied.length ? varied : available;
	const levelPool = ORDER[s.level].map((level) => pool.filter((card) => card.lv === level)).find((group) => group.length);
	const categories = [...new Set(levelPool.map((card) => card.cat))];
	const category = categories[Math.floor(ctx.rng() * categories.length)];
	const phrases = [...new Map(levelPool.filter((card) => card.cat === category).map((card) => [phraseKey(card.p), card])).values()];
	return phrases[Math.floor(ctx.rng() * phrases.length)];
}
function newPuzzle(s, ctx, custom) {
	if (s.adaptive) s = {
		...s,
		level: LEVELS[s.adaptive.level - 1]
	};
	let p, cat, used = s.used;
	if (custom) {
		p = normPhrase(custom.p);
		cat = custom.cat?.trim() || "Game Master’s pick";
	} else {
		const c = pick$1(s, ctx);
		p = normPhrase(c.p);
		cat = c.cat;
		used = [...used, c.id];
	}
	return {
		...s,
		used,
		p,
		cat,
		custom: !!custom,
		called: [],
		missed: [],
		bars: cfgOf(s).bars,
		turn: s.starter,
		locked: falses(s),
		solver: null,
		res: null,
		lastHit: null,
		timer: tMake(s.sec * 1e3),
		phase: "ready"
	};
}
function createState$10(players, opts, ctx) {
	if (players < 2 || players > 6) throw new Error("Low Battery needs 2–6 players");
	const adaptive = opts.level === "adaptive" ? initialAdaptive : void 0;
	const level = opts.level && opts.level !== "adaptive" && LB_CFG[opts.level] ? opts.level : "medium";
	return newPuzzle({
		level,
		adaptive,
		rounds: opts.rounds ?? 8,
		sec: opts.sec ?? 15,
		r: 0,
		starter: 0,
		sudden: false,
		scores: Array.from({ length: players }, () => 0),
		log: [],
		used: [],
		phase: "ready",
		p: "",
		cat: "",
		custom: false,
		called: [],
		missed: [],
		bars: LB_CFG[level].bars,
		turn: 0,
		locked: Array.from({ length: players }, () => false),
		solver: null,
		res: null,
		lastHit: null,
		timer: tMake((opts.sec ?? 15) * 1e3),
		winner: null,
		notice: ""
	}, ctx);
}
var hasLetters = (p) => /[A-Za-z]/.test(normPhrase(p));
/** Applies one Game Master action. ok is false when the action does nothing in this phase. */
function act$2(state, a, ctx) {
	const now = ctx.now;
	const sounds = [];
	let s = {
		...state,
		notice: a.kind === "tick" ? state.notice : ""
	};
	const name = (i) => ctx.names[i] ?? `Player ${i + 1}`;
	const award = (i, n, label) => {
		if (!n) return;
		s = {
			...s,
			scores: s.scores.map((x, j) => j === i ? x + n : x),
			log: [...s.log, {
				who: i,
				n,
				label
			}]
		};
	};
	const track = (seat, correct) => {
		if (s.adaptive && !ctx.computerSeats?.includes(seat)) s = {
			...s,
			adaptive: adapt(s.adaptive, correct)
		};
	};
	const die = () => {
		s = {
			...s,
			timer: tStop(s.timer, now),
			res: { who: null },
			called: ABC.split(""),
			phase: "dead"
		};
		sounds.push("phonedead");
	};
	const drain = (why) => {
		s = {
			...s,
			bars: Math.max(0, s.bars - 1)
		};
		if (s.bars <= 0) return die();
		sounds.push(s.bars <= 2 ? "lowbatt" : "drain");
		if (why) s = {
			...s,
			notice: why
		};
	};
	const freshTimer = (run) => {
		const t = tMake(s.sec * 1e3);
		s = {
			...s,
			timer: run ? tStart(t, now) : t
		};
	};
	const live = s.phase === "play" || s.phase === "paused";
	const done = (ok = true) => ({
		state: ok ? s : state,
		ok,
		sounds: ok ? sounds : []
	});
	switch (a.kind) {
		case "tick":
			if (s.phase !== "play" || tLeft(s.timer, now) > 0) return done(false);
			sounds.push("lockout");
			track(s.turn, false);
			drain(`${name(s.turn)} ran out of time.`);
			if (s.phase === "play") {
				s = {
					...s,
					turn: after$1(s, s.turn)
				};
				freshTimer(true);
			}
			return done();
		case "space":
		case "next":
			if (s.phase === "ready") {
				s = {
					...s,
					timer: tStart(s.timer, now),
					phase: "play"
				};
				sounds.push("startup");
				return done();
			}
			if (s.phase === "play" && a.kind === "space") {
				s = {
					...s,
					timer: tStop(s.timer, now),
					phase: "paused"
				};
				return done();
			}
			if (s.phase === "paused") {
				s = {
					...s,
					timer: tStart(s.timer, now),
					phase: "play"
				};
				return done();
			}
			if ((s.phase === "solved" || s.phase === "dead") && a.kind === "next") {
				const custom = a.custom && a.custom.p.trim() ? a.custom : void 0;
				if (custom && !hasLetters(custom.p)) {
					s = {
						...state,
						notice: "Your phrase needs letters."
					};
					return {
						state: s,
						ok: false,
						sounds: []
					};
				}
				if (s.sudden || s.r + 1 >= s.rounds) {
					const best = Math.max(...s.scores);
					const top = s.scores.flatMap((v, i) => v === best ? [i] : []);
					if (top.length === 1) {
						s = {
							...s,
							phase: "done",
							winner: top[0]
						};
						return done();
					}
					s = {
						...s,
						sudden: true,
						notice: "Tied! Sudden-death puzzle."
					};
					sounds.push("drumroll");
				}
				const notice = s.notice;
				s = newPuzzle({
					...s,
					r: s.r + 1,
					starter: after$1(s, s.starter)
				}, ctx, custom);
				s = {
					...s,
					notice
				};
				return done();
			}
			return done(false);
		case "custom":
			if (s.phase !== "ready") return done(false);
			if (!a.p.trim() || !hasLetters(a.p)) return {
				state: {
					...state,
					notice: "Type a phrase with letters first."
				},
				ok: false,
				sounds: []
			};
			s = newPuzzle(s, ctx, {
				p: a.p.trim(),
				cat: a.cat
			});
			s = {
				...s,
				notice: "Your phrase is loaded. Tap Power on to start."
			};
			sounds.push("stamp");
			return done();
		case "letter": {
			if (!live) return done(false);
			const ch = String(a.ch).toUpperCase();
			if (!isLetter(ch) || ch.length !== 1) return done(false);
			if (s.called.includes(ch)) return {
				state: {
					...state,
					notice: `${ch} was already called.`
				},
				ok: false,
				sounds: []
			};
			const i = s.turn;
			if ("AEIOU".includes(ch) && !canBuyVowel(s, i)) return {
				state: {
					...state,
					notice: "At −100 or below you can’t buy a vowel. Call a consonant."
				},
				ok: false,
				sounds: []
			};
			s = {
				...s,
				called: [...s.called, ch]
			};
			const n = [...s.p].filter((c) => c === ch).length;
			if ("AEIOU".includes(ch)) award(i, -vowelCost(s), `bought vowel ${ch}`);
			track(i, n > 0);
			if (n) {
				award(i, n * cfgOf(s).per, `${n}× ${ch}`);
				s = {
					...s,
					lastHit: ch,
					locked: falses(s)
				};
				sounds.push("letter");
				if (!hiddenCount$1(s)) {
					s = {
						...s,
						notice: "Every letter is lit. Say the phrase to take the solve.",
						solver: i,
						timer: tStop(s.timer, now),
						phase: "solve"
					};
					return done();
				}
				freshTimer(s.phase === "play");
			} else {
				s = {
					...s,
					missed: [...s.missed, ch]
				};
				drain(`No ${ch}.`);
				if (s.phase === "dead") return done();
				s = {
					...s,
					turn: after$1(s, s.turn)
				};
				freshTimer(s.phase === "play");
			}
			return done();
		}
		case "buzz":
			if (!live || s.locked[a.seat] || a.seat < 0 || a.seat >= s.scores.length) return done(false);
			s = {
				...s,
				timer: tStop(s.timer, now),
				solver: a.seat,
				phase: "solve"
			};
			sounds.push("buzz");
			return done();
		case "correct": {
			if (s.phase !== "solve" || s.solver === null) return done(false);
			const who = s.solver;
			const v = solveValue(s);
			award(who, v, `solved ${s.cat}`);
			track(who, true);
			s = {
				...s,
				timer: tStop(s.timer, now),
				res: {
					who,
					v
				},
				called: ABC.split(""),
				phase: "solved"
			};
			sounds.push("chime");
			return done();
		}
		case "wrong": {
			if (s.phase !== "solve" || s.solver === null) return done(false);
			const i = s.solver;
			award(i, -cfgOf(s).v / 2, "wrong solve");
			track(i, false);
			sounds.push("wrong");
			s = {
				...s,
				locked: s.locked.map((l, j) => l || j === i),
				solver: null
			};
			drain(`${name(i)} is locked out until the next letter lights up.`);
			if (s.phase === "dead") return done();
			if (!hiddenCount$1(s)) {
				die();
				return done();
			}
			if (s.locked.every(Boolean)) s = {
				...s,
				locked: falses(s)
			};
			if (s.turn === i) s = {
				...s,
				turn: after$1(s, i)
			};
			s = {
				...s,
				phase: "play"
			};
			freshTimer(true);
			return done();
		}
		case "charge":
			if (!(live || s.phase === "ready")) return done(false);
			s = {
				...s,
				bars: Math.min(cfgOf(s).bars + 2, s.bars + 1),
				notice: "The Game Master plugged in the charger: +1 bar."
			};
			sounds.push("charge");
			return done();
		case "hint": {
			if (!live) return done(false);
			const open = [...new Set([...s.p].filter((c) => isLetter(c) && !s.called.includes(c)))];
			const consonants = open.filter((c) => !VOWELS.includes(c));
			const pool = consonants.length ? consonants : open;
			if (!pool.length) return done(false);
			const ch = pool[Math.floor(ctx.rng() * pool.length)];
			s = {
				...s,
				called: [...s.called, ch],
				lastHit: ch,
				notice: `Hint from the Game Master: ${ch} (no points).`
			};
			sounds.push("letter");
			if (!hiddenCount$1(s)) s = {
				...s,
				solver: s.turn,
				timer: tStop(s.timer, now),
				phase: "solve"
			};
			return done();
		}
		case "skip":
			if (!(live || s.phase === "ready")) return done(false);
			s = {
				...s,
				timer: tStop(s.timer, now),
				res: {
					who: null,
					skipped: true
				},
				called: ABC.split(""),
				phase: "dead"
			};
			sounds.push("whoosh");
			return done();
	}
}
// src/games/lowbattery/room.ts
var LBR_READY_MS = 4e3;
var LBR_SOLVE_MS = 3e4;
var LBR_REVEAL_MS = 5e3;
var letters$1 = (p) => normPhrase(p).replace(/[^A-Z]/g, "");
/** The whole phrase, letters only; one slip forgiven every 12 letters. */
function isSolve(phrase, text) {
	const a = letters$1(phrase);
	const g = letters$1(text);
	if (!g) return false;
	return g === a || editDistance$1(g, a) <= Math.floor(a.length / 12);
}
var ctxOf = (s, rng) => ({
	rng,
	now: 0,
	names: s.names,
	seen: s.seen ? new Set(s.seen) : void 0,
	computerSeats: s.computerSeats
});
function step$2(s, a, rng, events) {
	const r = act$2(s.g, a, ctxOf(s, rng));
	if (!r.ok) throw new Error(r.state.notice || "Not now.");
	for (const sound of r.sounds) events.push({ kind: sound });
	const g = r.state;
	const result = g.phase === "done" && g.winner !== null ? {
		kind: "won",
		winners: [g.winner]
	} : { kind: "playing" };
	if (result.kind === "won") events.push({
		kind: "win",
		winners: result.winners
	});
	return {
		...s,
		g,
		result
	};
}
function setupRoom$2(players, o, rng) {
	const names = Array.from({ length: players }, (_, i) => o.names?.[i] ?? `Player ${i + 1}`);
	return {
		g: createState$10(players, {
			level: o.level,
			rounds: o.rounds,
			sec: o.seconds ?? 15
		}, {
			rng,
			now: 0,
			names,
			seen: new Set(o.seen)
		}),
		names,
		computerSeats: o.computerSeats,
		seen: o.seen,
		tried: null,
		result: { kind: "playing" }
	};
}
var live = (s) => s.g.phase === "play";
function canMove$3(s, seat) {
	if (s.result.kind !== "playing") return false;
	if (s.g.phase === "solve") return s.g.solver === seat;
	return live(s) && (s.g.turn === seat || !s.g.locked[seat]);
}
function applyMove$12(state, seat, move, rng) {
	if (!canMove$3(state, seat)) throw new Error("Not now.");
	const events = [];
	let s = { ...state };
	switch (move?.kind) {
		case "letter": {
			if (!live(s) || s.g.turn !== seat) throw new Error("Wait for your turn to call a letter.");
			const ch = String(move.ch ?? "").toUpperCase();
			if (ch.length !== 1 || !isLetter(ch)) throw new Error("Pick a letter.");
			s = step$2(s, {
				kind: "letter",
				ch
			}, rng, events);
			break;
		}
		case "buzz":
			if (!live(s) || s.g.locked[seat]) throw new Error("You are locked out until the next letter lights up.");
			s = {
				...step$2(s, {
					kind: "buzz",
					seat
				}, rng, events),
				tried: null
			};
			break;
		case "solve": {
			if (s.g.phase !== "solve" || s.g.solver !== seat) throw new Error("Buzz first.");
			const text = String(move.text ?? "").slice(0, 90);
			const ok = isSolve(s.g.p, text);
			s = {
				...step$2(s, { kind: ok ? "correct" : "wrong" }, rng, events),
				tried: {
					seat,
					text,
					ok
				}
			};
			break;
		}
		default: throw new Error("Unknown move.");
	}
	return {
		state: s,
		events
	};
}
/** The clock is the Game Master. */
function onTimeout$9(state) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	const g = state.g;
	const rng = Math.random;
	switch (g.phase) {
		case "ready": return {
			state: step$2(state, { kind: "space" }, rng, events),
			events
		};
		case "play": return {
			state: step$2({
				...state,
				g: {
					...g,
					timer: {
						...g.timer,
						left: 0,
						at: null
					}
				}
			}, { kind: "tick" }, rng, events),
			events
		};
		case "solve": return {
			state: {
				...step$2(state, { kind: "wrong" }, rng, events),
				tried: {
					seat: g.solver,
					text: "",
					ok: false
				}
			},
			events
		};
		case "solved":
		case "dead": return next$1(state);
		default: return {
			state,
			events
		};
	}
}
/** After the reveal, the next phrase. */
function next$1(state, rng = Math.random) {
	const events = [];
	return {
		state: {
			...step$2(state, { kind: "next" }, rng, events),
			tried: null
		},
		events
	};
}
var turnKey$2 = (s) => `${s.g.r}:${s.g.phase}:${s.g.called.length}:${s.g.turn}:${s.g.bars}:${s.g.solver}`;
function turnMs$2(s) {
	switch (s.g.phase) {
		case "ready": return LBR_READY_MS;
		case "play": return s.g.sec * 1e3;
		case "solve": return s.g.sec === 86400 ? s.g.sec * 1e3 : LBR_SOLVE_MS;
		default: return LBR_REVEAL_MS;
	}
}
function currentSeat$2(s) {
	if (s.result.kind !== "playing") return null;
	if (s.g.phase === "solve") return s.g.solver;
	if (s.g.phase === "play" || !s.computerSeats?.includes(s.g.turn)) return s.g.turn;
	const human = s.names.findIndex((_, seat) => !s.computerSeats?.includes(seat));
	return human < 0 ? null : human;
}
/** What a seat may see: unlit letters stay on the server until the phrase is over. */
function redactLowBattery(s) {
	const p = s.g.phase === "solved" || s.g.phase === "dead" || s.g.phase === "done" ? s.g.p : redactPhrase(s.g);
	const { seen: _seen, ...view } = s;
	return {
		...view,
		g: {
			...s.g,
			p,
			used: [],
			log: []
		}
	};
}
/** Match only the public category, lit letters and known misses. */
function botCandidates(g, pattern) {
	const cards = LB_PHRASES.filter((card) => card.cat === g.cat).map((card) => normPhrase(card.p));
	return [...new Set(cards.filter((phrase) => phrase.length === pattern.length && [...phrase].every((ch, i) => pattern[i] === "_" ? isLetter(ch) && !g.called.includes(ch) : ch === pattern[i])))];
}
function redactPhrase(g) {
	return [...g.p].map((ch) => isLetter(ch) && !g.called.includes(ch) ? "_" : ch).join("");
}
function chooseComputer(s, seat, rng) {
	const g = s.g;
	const pattern = redactPhrase(g);
	const candidates = botCandidates(g, pattern);
	const lit = [...pattern].filter(isLetter).length;
	const total = lit + [...pattern].filter((ch) => ch === "_").length;
	const vet = !g.adaptive && g.level === "hard";
	const skill = g.adaptive?.level ?? (vet ? 3 : 2);
	if (g.phase === "solve") {
		const limit = skill === 3 ? 1 : skill === 2 ? .83 : .7;
		return {
			kind: "solve",
			text: (lit === total || rng() < limit ? candidates[Math.floor(rng() * candidates.length)] : void 0) ?? ""
		};
	}
	const legal = [...ABC].filter((ch) => !g.called.includes(ch) && (!"AEIOU".includes(ch) || canBuyVowel(g, seat)));
	if (!g.locked[seat] && (lit / total >= .84 || candidates.length > 0 && candidates.length <= skill - 1 && lit / total >= (skill === 3 ? .43 : .61))) return { kind: "buzz" };
	const frequency = "RSTLNDCHMPBGFYWVKXJQZAEIOU";
	const ranked = legal.map((ch) => ({
		ch,
		weight: candidates.filter((phrase) => phrase.includes(ch)).length / Math.max(1, candidates.length) * skill + (26 - frequency.indexOf(ch)) / 26 - ("AEIOU".includes(ch) ? .4 : 0)
	})).sort((a, b) => b.weight - a.weight);
	return !ranked.length ? { kind: "buzz" } : {
		kind: "letter",
		ch: ranked[Math.floor(rng() * Math.min(ranked.length, 4 - skill))].ch
	};
}
var lowBatteryRoomRules = {
	id: "lowbattery",
	minPlayers: 2,
	maxPlayers: 6,
	setup: (players, options, rng) => setupRoom$2(players, options ?? {}, rng),
	currentSeat: currentSeat$2,
	canMove: canMove$3,
	turnKey: turnKey$2,
	turnMs: turnMs$2,
	legalMoves: (s, seat) => {
		if (!canMove$3(s, seat)) return [];
		if (s.g.phase === "solve") return [{
			kind: "solve",
			text: ""
		}];
		if (s.g.turn !== seat) return [{ kind: "buzz" }];
		return [...ABC].filter((ch) => !s.g.called.includes(ch) && (!"AEIOU".includes(ch) || canBuyVowel(s.g, seat))).map((ch) => ({
			kind: "letter",
			ch
		}));
	},
	applyMove: (s, seat, move, rng) => applyMove$12(s, seat, move, rng),
	onTimeout: (s) => onTimeout$9(s),
	status: (s) => s.result,
	computerDelayMs: (s) => s.g.phase === "solve" ? 2300 : s.g.adaptive?.level === 3 || s.g.level === "hard" ? 1050 : 1650,
	chooseMove: (s, seat, _level, rng) => chooseComputer(s, seat, rng)
};
// src/games/grammar/judge.ts
/**
* The computer as Game Master for Grammar & Spelling: judges what a player taps and types.
*
* - Fix the sentence / Spot the mistake: type the corrected sentence. Capitals and punctuation are
*   forgiven, and so is a small typo in a word the fix did not touch. The words the fix changes must
*   be exact (apostrophes count: "its" is not "it's").
* - Spot the mistake also accepts just the right fact ("three"), when the fix is a word swap.
* - Fix the paragraph: tap each wrong word (neighbouring taps join into one phrase) and type what it
*   should be. The edited paragraph is compared with the answer, punctuation included; each mistake
*   left fixed scores, and a right word made wrong costs one.
* - Fix the spelling: exact letters. Finish the phrase and the one-misspelled-word lists: tap.
*/
var straight = (s) => s.replace(/[‘’ʼ`]/g, "'").replace(/[“”]/g, "\"");
/** Words without punctuation or capitals; apostrophes kept. */
var words = (s) => straight(s).toLowerCase().replace(/[^a-z0-9'×=+\-\s]/g, " ").replace(/(^|\s)'+|'+(?=\s|$)/g, " ").split(/\s+/).filter(Boolean);
/** Paragraph tokens: words with their punctuation, capitals forgiven. */
var tokens = (s) => straight(s).trim().split(/\s+/).filter(Boolean);
var tnorm = (t) => straight(t).toLowerCase();
var letters = (s) => straight(s).toLowerCase().replace(/[^a-z0-9]/g, "");
/** Longest common subsequence: which positions of a and b match. */
function lcs(a, b, eq) {
	const m = a.length;
	const n = b.length;
	const d = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
	for (let i = m - 1; i >= 0; i--) for (let j = n - 1; j >= 0; j--) d[i][j] = eq(a[i], b[j]) ? d[i + 1][j + 1] + 1 : Math.max(d[i + 1][j], d[i][j + 1]);
	const ia = Array(m).fill(false);
	const ib = Array(n).fill(false);
	let i = 0;
	let j = 0;
	while (i < m && j < n) if (eq(a[i], b[j])) {
		ia[i] = ib[j] = true;
		i++;
		j++;
	} else if (d[i + 1][j] >= d[i][j + 1]) i++;
	else j++;
	return {
		ia,
		ib
	};
}
/** How many separate changed stretches turn a into b. */
function regions(a, b, eq) {
	const { ia, ib } = lcs(a, b, eq);
	let n = 0;
	let i = 0;
	let j = 0;
	while (i < a.length || j < b.length) {
		if (i < a.length && j < b.length && ia[i] && ib[j]) {
			i++;
			j++;
			continue;
		}
		const i0 = i;
		const j0 = j;
		while (i < a.length && !ia[i]) i++;
		while (j < b.length && !ib[j]) j++;
		if (i - i0 === j - j0) for (let k = 0; k < i - i0; k++) n += eq(a[i0 + k], b[j0 + k]) ? 0 : 1;
		else n++;
	}
	return n;
}
/** The answer's words that the fix put there (not in the wrong version). */
function changed(show, a) {
	const aw = words(a);
	const { ib } = lcs(words(show), aw, (x, y) => x === y);
	return new Set(aw.map((_, i) => i).filter((i) => !ib[i]));
}
/** A typed sentence matches the answer: every word lines up; an untouched long word may have one slip. */
function sentenceMatches(typed, show, a) {
	const tw = words(typed);
	const aw = words(a);
	if (!tw.length) return false;
	const crit = changed(show, a);
	if (!crit.size && words(show).join(" ") === aw.join(" ")) return regions(tokens(typed), tokens(a), (x, y) => tnorm(x) === tnorm(y)) === 0;
	if (tw.length !== aw.length) return false;
	return aw.every((w, i) => tw[i] === w || !crit.has(i) && w.length >= 4 && editDistance$1(tw[i], w) <= 1);
}
/** Spot the mistake: the corrected sentence, or just the corrected fact ("three"). */
function spotMatches(typed, show, a) {
	if (sentenceMatches(typed, show, a)) return true;
	const aw = words(a);
	const crit = [...changed(show, a)].map((i) => aw[i]);
	if (!crit.length) return false;
	let sw = words(show);
	const { ia } = lcs(sw, aw, (x, y) => x === y);
	let wrong = sw.filter((_, i) => !ia[i]);
	if (/^(says|said|thinks|claims)$/.test(sw[1] ?? "")) {
		sw = sw.slice(2);
		wrong = wrong.filter((w) => w !== words(show)[0] && w !== words(show)[1]);
	}
	const tw = words(typed);
	return crit.every((w) => tw.includes(w)) && !wrong.some((w) => tw.includes(w));
}
/** The paragraph after a player's edits: tapped words replaced by what they typed. */
function applyEdits(show, edits) {
	const t = tokens(show);
	const out = [];
	const start = /* @__PURE__ */ new Map();
	const gone = /* @__PURE__ */ new Set();
	for (const e of edits) {
		const at = [...new Set(e.at)].filter((i) => Number.isInteger(i) && i >= 0 && i < t.length).sort((x, y) => x - y);
		if (!at.length) continue;
		start.set(at[0], String(e.text ?? "").slice(0, 600));
		for (const i of at) gone.add(i);
	}
	t.forEach((w, i) => {
		if (start.has(i)) out.push(...tokens(start.get(i)));
		else if (!gone.has(i)) out.push(w);
	});
	return out;
}
/** Word-level edit distance. */
function wordDistance(a, b) {
	let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		const cur = [i];
		for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
		prev = cur;
	}
	return prev[b.length];
}
/**
* Fix the paragraph: how many of its mistakes the edits fixed. The edited paragraph is compared with
* the answer word by word, punctuation and capitals included (a capital can be the mistake). Progress
* is how much closer it got, as a share of the card's mistakes; any real progress finds at least one.
*/
function paragraphScore(q, edits) {
	const answer = tokens(q.a).map(straight);
	const of = Math.max(1, q.fixes?.length ?? 0);
	const d0 = Math.max(1, wordDistance(tokens(q.show ?? "").map(straight), answer));
	const d1 = wordDistance(applyEdits(q.show ?? "", edits).map(straight), answer);
	if (d1 === 0) return {
		found: of,
		of
	};
	if (d1 >= d0) return {
		found: 0,
		of
	};
	return {
		found: Math.min(of - 1, Math.max(1, Math.round((d0 - d1) * of / d0))),
		of
	};
}
/** A "tap the misspelled word" card whose answer is only an explanation (the misquoted lines). */
var TAP_PROMPT = "One part of this famous line is wrong. Tap it.";
var tapOnly = (q) => q.prompt === TAP_PROMPT || /\(/.test(q.a);
function judge(q, ans) {
	const text = ans.kind === "text" ? ans.text : ans.kind === "pick" ? ans.text ?? "" : "";
	switch (q.kind) {
		case "rw":
			if (ans.kind === "right") return { kind: q.show === q.a ? "right" : "wrong" };
			return { kind: ans.kind === "text" && sentenceMatches(text, q.show ?? "", q.a) ? "right" : "wrong" };
		case "para": {
			if (ans.kind !== "edits") return { kind: "wrong" };
			const { found, of } = paragraphScore(q, ans.edits);
			return found >= of ? { kind: "right" } : found > 0 ? {
				kind: "partial",
				found,
				of
			} : { kind: "wrong" };
		}
		case "find":
			if (ans.kind !== "pick" || q.options?.[ans.i] !== q.wrong) return { kind: "wrong" };
			return { kind: words(text).join(" ") === words(q.a).join(" ") ? "right" : "wrong" };
	}
	if (q.t === "colloc") return { kind: ans.kind === "pick" && q.options?.[ans.i] === q.a ? "right" : "wrong" };
	if (q.t === "spot") return { kind: ans.kind === "text" && spotMatches(text, q.show ?? "", q.a) ? "right" : "wrong" };
	if (q.options) {
		if (ans.kind !== "pick" || q.options[ans.i] !== q.wrong) return { kind: "wrong" };
		return { kind: tapOnly(q) || letters(text) === letters(q.a) ? "right" : "wrong" };
	}
	if (ans.kind !== "text" || !letters(text)) return { kind: "wrong" };
	const strict = letters(q.show ?? "") === letters(q.a);
	const exact = (x) => straight(x).replace(/\s+/g, " ").trim().replace(/[.!?]$/, "");
	return { kind: (strict ? exact(text) === exact(q.a) : letters(text) === letters(q.a)) ? "right" : "wrong" };
}
/** What a phone may see of a card before the answer is revealed. */
function openCard(q) {
	const prompt = q.options && q.t === "spell" && tapOnly(q) ? TAP_PROMPT : q.prompt;
	return {
		id: "",
		t: q.t,
		kind: q.kind,
		lvl: q.lvl,
		a: "",
		prompt,
		show: q.show,
		options: q.options,
		title: q.title
	};
}
// src/engine/pauseClock.ts
var pcMake = (ms) => ({
	total: ms,
	left: ms,
	at: null
});
var pcLeft = (c, now) => c.at !== null ? Math.max(0, c.left - (now - c.at)) : c.left;
var pcStart = (c, now) => c.at === null ? {
	...c,
	at: now
} : c;
var pcStop = (c, now) => c.at !== null ? {
	...c,
	left: pcLeft(c, now),
	at: null
} : c;
var pcRunning = (c) => c.at !== null;
var pcDone = (c, now) => pcLeft(c, now) <= 0;
// src/games/grammar/questions.ts
var GS_QUESTIONS = [
	{
		"id": "tw-spell-000",
		"t": "spell",
		"lvl": 1,
		"a": "because",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "becuase"
	},
	{
		"id": "tw-spell-001",
		"t": "spell",
		"lvl": 1,
		"a": "friend",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "freind"
	},
	{
		"id": "tw-spell-002",
		"t": "spell",
		"lvl": 1,
		"a": "weird",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "wierd"
	},
	{
		"id": "tw-spell-003",
		"t": "spell",
		"lvl": 1,
		"a": "believe",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "beleive"
	},
	{
		"id": "tw-spell-004",
		"t": "spell",
		"lvl": 1,
		"a": "tomorrow",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "tommorow"
	},
	{
		"id": "tw-spell-005",
		"t": "spell",
		"lvl": 1,
		"a": "until",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "untill"
	},
	{
		"id": "tw-spell-006",
		"t": "spell",
		"lvl": 1,
		"a": "receive",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "recieve"
	},
	{
		"id": "tw-spell-007",
		"t": "spell",
		"lvl": 1,
		"a": "truly",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "truely"
	},
	{
		"id": "tw-spell-008",
		"t": "spell",
		"lvl": 1,
		"a": "finally",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "finaly"
	},
	{
		"id": "tw-spell-009",
		"t": "spell",
		"lvl": 1,
		"a": "different",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "diffrent"
	},
	{
		"id": "tw-spell-010",
		"t": "spell",
		"lvl": 1,
		"a": "probably",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "probaly"
	},
	{
		"id": "tw-spell-011",
		"t": "spell",
		"lvl": 1,
		"a": "library",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "libary"
	},
	{
		"id": "tw-spell-012",
		"t": "spell",
		"lvl": 1,
		"a": "surprise",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "suprise"
	},
	{
		"id": "tw-spell-013",
		"t": "spell",
		"lvl": 1,
		"a": "February",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Febuary"
	},
	{
		"id": "tw-spell-014",
		"t": "spell",
		"lvl": 1,
		"a": "Wednesday",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Wensday"
	},
	{
		"id": "tw-spell-015",
		"t": "spell",
		"lvl": 1,
		"a": "interesting",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "interresting"
	},
	{
		"id": "tw-spell-016",
		"t": "spell",
		"lvl": 1,
		"a": "favorite",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "favrite"
	},
	{
		"id": "tw-spell-017",
		"t": "spell",
		"lvl": 1,
		"a": "chocolate",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "choclate"
	},
	{
		"id": "tw-spell-018",
		"t": "spell",
		"lvl": 1,
		"a": "sandwich",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "sandwhich"
	},
	{
		"id": "tw-spell-019",
		"t": "spell",
		"lvl": 1,
		"a": "piece",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "peice"
	},
	{
		"id": "tw-spell-020",
		"t": "spell",
		"lvl": 1,
		"a": "basically",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "basicly"
	},
	{
		"id": "tw-spell-021",
		"t": "spell",
		"lvl": 1,
		"a": "beautiful",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "beutiful"
	},
	{
		"id": "tw-spell-022",
		"t": "spell",
		"lvl": 1,
		"a": "chief",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "cheif"
	},
	{
		"id": "tw-spell-023",
		"t": "spell",
		"lvl": 1,
		"a": "exercise",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "excercise"
	},
	{
		"id": "tw-spell-024",
		"t": "spell",
		"lvl": 1,
		"a": "guard",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "gaurd"
	},
	{
		"id": "tw-spell-025",
		"t": "spell",
		"lvl": 1,
		"a": "happened",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "happend"
	},
	{
		"id": "tw-spell-026",
		"t": "spell",
		"lvl": 1,
		"a": "neighbor",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "nieghbor"
	},
	{
		"id": "tw-spell-027",
		"t": "spell",
		"lvl": 1,
		"a": "really",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "realy"
	},
	{
		"id": "tw-spell-028",
		"t": "spell",
		"lvl": 1,
		"a": "scissors",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "scisors"
	},
	{
		"id": "tw-spell-029",
		"t": "spell",
		"lvl": 1,
		"a": "tongue",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "tounge"
	},
	{
		"id": "tw-spell-030",
		"t": "spell",
		"lvl": 1,
		"a": "writing",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "writting"
	},
	{
		"id": "tw-spell-031",
		"t": "spell",
		"lvl": 1,
		"a": "calendar",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "calender"
	},
	{
		"id": "tw-spell-032",
		"t": "spell",
		"lvl": 1,
		"a": "column",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "colum"
	},
	{
		"id": "tw-spell-033",
		"t": "spell",
		"lvl": 1,
		"a": "argument",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "arguement"
	},
	{
		"id": "tw-spell-034",
		"t": "spell",
		"lvl": 1,
		"a": "TikTok",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Tik Tock"
	},
	{
		"id": "tw-spell-035",
		"t": "spell",
		"lvl": 1,
		"a": "Cheetos",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Cheetoes"
	},
	{
		"id": "tw-spell-036",
		"t": "spell",
		"lvl": 1,
		"a": "Skittles",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Skittels"
	},
	{
		"id": "tw-spell-037",
		"t": "spell",
		"lvl": 1,
		"a": "Roblox",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Roblocks"
	},
	{
		"id": "tw-spell-038",
		"t": "spell",
		"lvl": 1,
		"a": "SpongeBob SquarePants",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Spongebob Squarepance"
	},
	{
		"id": "tw-spell-039",
		"t": "spell",
		"lvl": 1,
		"a": "vacuum",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "vacume"
	},
	{
		"id": "tw-spell-040",
		"t": "spell",
		"lvl": 1,
		"a": "business",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "buisness"
	},
	{
		"id": "tw-spell-041",
		"t": "spell",
		"lvl": 1,
		"a": "knowledge",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "knowlege"
	},
	{
		"id": "tw-spell-042",
		"t": "spell",
		"lvl": 1,
		"a": "opinion",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "opinon"
	},
	{
		"id": "tw-spell-044",
		"t": "spell",
		"lvl": 2,
		"a": "accommodate",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "accomodate"
	},
	{
		"id": "tw-spell-045",
		"t": "spell",
		"lvl": 2,
		"a": "embarrass",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "embarass"
	},
	{
		"id": "tw-spell-046",
		"t": "spell",
		"lvl": 2,
		"a": "occurred",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "occured"
	},
	{
		"id": "tw-spell-047",
		"t": "spell",
		"lvl": 2,
		"a": "separate",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "seperate"
	},
	{
		"id": "tw-spell-048",
		"t": "spell",
		"lvl": 2,
		"a": "definitely",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "definately"
	},
	{
		"id": "tw-spell-049",
		"t": "spell",
		"lvl": 2,
		"a": "necessary",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "neccessary"
	},
	{
		"id": "tw-spell-050",
		"t": "spell",
		"lvl": 2,
		"a": "rhythm",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "rythm"
	},
	{
		"id": "tw-spell-051",
		"t": "spell",
		"lvl": 2,
		"a": "millennium",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "millenium"
	},
	{
		"id": "tw-spell-052",
		"t": "spell",
		"lvl": 2,
		"a": "privilege",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "priviledge"
	},
	{
		"id": "tw-spell-053",
		"t": "spell",
		"lvl": 2,
		"a": "conscious",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "concious"
	},
	{
		"id": "tw-spell-054",
		"t": "spell",
		"lvl": 2,
		"a": "environment",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "enviroment"
	},
	{
		"id": "tw-spell-055",
		"t": "spell",
		"lvl": 2,
		"a": "government",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "goverment"
	},
	{
		"id": "tw-spell-056",
		"t": "spell",
		"lvl": 2,
		"a": "independent",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "independant"
	},
	{
		"id": "tw-spell-057",
		"t": "spell",
		"lvl": 2,
		"a": "occasion",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "occassion"
	},
	{
		"id": "tw-spell-058",
		"t": "spell",
		"lvl": 2,
		"a": "persistent",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "persistant"
	},
	{
		"id": "tw-spell-059",
		"t": "spell",
		"lvl": 2,
		"a": "publicly",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "publically"
	},
	{
		"id": "tw-spell-060",
		"t": "spell",
		"lvl": 2,
		"a": "recommend",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "recomend"
	},
	{
		"id": "tw-spell-061",
		"t": "spell",
		"lvl": 2,
		"a": "restaurant",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "restaraunt"
	},
	{
		"id": "tw-spell-062",
		"t": "spell",
		"lvl": 2,
		"a": "successful",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "sucessful"
	},
	{
		"id": "tw-spell-063",
		"t": "spell",
		"lvl": 2,
		"a": "jewelry",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "jewelery"
	},
	{
		"id": "tw-spell-064",
		"t": "spell",
		"lvl": 2,
		"a": "mischievous",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "mischievious"
	},
	{
		"id": "tw-spell-065",
		"t": "spell",
		"lvl": 2,
		"a": "noticeable",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "noticable"
	},
	{
		"id": "tw-spell-066",
		"t": "spell",
		"lvl": 2,
		"a": "pronunciation",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "pronounciation"
	},
	{
		"id": "tw-spell-067",
		"t": "spell",
		"lvl": 2,
		"a": "existence",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "existance"
	},
	{
		"id": "tw-spell-068",
		"t": "spell",
		"lvl": 2,
		"a": "foreign",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "foriegn"
	},
	{
		"id": "tw-spell-069",
		"t": "spell",
		"lvl": 2,
		"a": "guarantee",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "gaurantee"
	},
	{
		"id": "tw-spell-070",
		"t": "spell",
		"lvl": 2,
		"a": "harass",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "harrass"
	},
	{
		"id": "tw-spell-071",
		"t": "spell",
		"lvl": 2,
		"a": "humorous",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "humerous"
	},
	{
		"id": "tw-spell-072",
		"t": "spell",
		"lvl": 2,
		"a": "knowledgeable",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "knowledgable"
	},
	{
		"id": "tw-spell-073",
		"t": "spell",
		"lvl": 2,
		"a": "medieval",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "medeval"
	},
	{
		"id": "tw-spell-074",
		"t": "spell",
		"lvl": 2,
		"a": "niece",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "neice"
	},
	{
		"id": "tw-spell-075",
		"t": "spell",
		"lvl": 2,
		"a": "possession",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "posession"
	},
	{
		"id": "tw-spell-076",
		"t": "spell",
		"lvl": 2,
		"a": "referred",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "refered"
	},
	{
		"id": "tw-spell-077",
		"t": "spell",
		"lvl": 2,
		"a": "seize",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "sieze"
	},
	{
		"id": "tw-spell-078",
		"t": "spell",
		"lvl": 2,
		"a": "tendency",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "tendancy"
	},
	{
		"id": "tw-spell-079",
		"t": "spell",
		"lvl": 2,
		"a": "achieve",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "acheive"
	},
	{
		"id": "tw-spell-080",
		"t": "spell",
		"lvl": 2,
		"a": "colleague",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "collegue"
	},
	{
		"id": "tw-spell-081",
		"t": "spell",
		"lvl": 2,
		"a": "Caribbean",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Carribean"
	},
	{
		"id": "tw-spell-082",
		"t": "spell",
		"lvl": 2,
		"a": "cemetery",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "cemetary"
	},
	{
		"id": "tw-spell-083",
		"t": "spell",
		"lvl": 2,
		"a": "committee",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "commitee"
	},
	{
		"id": "tw-spell-084",
		"t": "spell",
		"lvl": 2,
		"a": "apparently",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "apparantly"
	},
	{
		"id": "tw-spell-085",
		"t": "spell",
		"lvl": 2,
		"a": "Fortnite",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Fortnight"
	},
	{
		"id": "tw-spell-086",
		"t": "spell",
		"lvl": 2,
		"a": "Skechers",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Sketchers"
	},
	{
		"id": "tw-spell-087",
		"t": "spell",
		"lvl": 2,
		"a": "Nickelodeon",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Nickelodian"
	},
	{
		"id": "tw-spell-088",
		"t": "spell",
		"lvl": 2,
		"a": "Chick-fil-A",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Chik-fil-A"
	},
	{
		"id": "tw-spell-089",
		"t": "spell",
		"lvl": 2,
		"a": "Crocs",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Crocks"
	},
	{
		"id": "tw-spell-090",
		"t": "spell",
		"lvl": 2,
		"a": "McDonald's",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Mcdonalds"
	},
	{
		"id": "tw-spell-091",
		"t": "spell",
		"lvl": 2,
		"a": "Porsche",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Porche"
	},
	{
		"id": "tw-spell-092",
		"t": "spell",
		"lvl": 3,
		"a": "onomatopoeia",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "onomatopeia"
	},
	{
		"id": "tw-spell-093",
		"t": "spell",
		"lvl": 3,
		"a": "conscientious",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "conscientous"
	},
	{
		"id": "tw-spell-094",
		"t": "spell",
		"lvl": 3,
		"a": "entrepreneur",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "entrepeneur"
	},
	{
		"id": "tw-spell-095",
		"t": "spell",
		"lvl": 3,
		"a": "Massachusetts",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Massachusets"
	},
	{
		"id": "tw-spell-096",
		"t": "spell",
		"lvl": 3,
		"a": "Mississippi",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Mississipi"
	},
	{
		"id": "tw-spell-097",
		"t": "spell",
		"lvl": 3,
		"a": "Cincinnati",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Cincinatti"
	},
	{
		"id": "tw-spell-098",
		"t": "spell",
		"lvl": 3,
		"a": "mayonnaise",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "mayonaise"
	},
	{
		"id": "tw-spell-099",
		"t": "spell",
		"lvl": 3,
		"a": "hemorrhage",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "hemorrage"
	},
	{
		"id": "tw-spell-100",
		"t": "spell",
		"lvl": 3,
		"a": "ecstasy",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "ecstacy"
	},
	{
		"id": "tw-spell-101",
		"t": "spell",
		"lvl": 3,
		"a": "idiosyncrasy",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "idiosyncracy"
	},
	{
		"id": "tw-spell-102",
		"t": "spell",
		"lvl": 3,
		"a": "supersede",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "supercede"
	},
	{
		"id": "tw-spell-103",
		"t": "spell",
		"lvl": 3,
		"a": "bureaucracy",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "bureacracy"
	},
	{
		"id": "tw-spell-104",
		"t": "spell",
		"lvl": 3,
		"a": "connoisseur",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "conoisseur"
	},
	{
		"id": "tw-spell-105",
		"t": "spell",
		"lvl": 3,
		"a": "dilemma",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "dilemna"
	},
	{
		"id": "tw-spell-106",
		"t": "spell",
		"lvl": 3,
		"a": "fluorescent",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "flourescent"
	},
	{
		"id": "tw-spell-107",
		"t": "spell",
		"lvl": 3,
		"a": "handkerchief",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "hankerchief"
	},
	{
		"id": "tw-spell-108",
		"t": "spell",
		"lvl": 3,
		"a": "hierarchy",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "heirarchy"
	},
	{
		"id": "tw-spell-109",
		"t": "spell",
		"lvl": 3,
		"a": "inoculate",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "innoculate"
	},
	{
		"id": "tw-spell-110",
		"t": "spell",
		"lvl": 3,
		"a": "indispensable",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "indispensible"
	},
	{
		"id": "tw-spell-111",
		"t": "spell",
		"lvl": 3,
		"a": "liquefy",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "liquify"
	},
	{
		"id": "tw-spell-112",
		"t": "spell",
		"lvl": 3,
		"a": "minuscule",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "miniscule"
	},
	{
		"id": "tw-spell-113",
		"t": "spell",
		"lvl": 3,
		"a": "playwright",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "playwrite"
	},
	{
		"id": "tw-spell-114",
		"t": "spell",
		"lvl": 3,
		"a": "pharaoh",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "pharoah"
	},
	{
		"id": "tw-spell-115",
		"t": "spell",
		"lvl": 3,
		"a": "sacrilegious",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "sacreligious"
	},
	{
		"id": "tw-spell-116",
		"t": "spell",
		"lvl": 3,
		"a": "silhouette",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "silouette"
	},
	{
		"id": "tw-spell-117",
		"t": "spell",
		"lvl": 3,
		"a": "Fahrenheit",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Farenheit"
	},
	{
		"id": "tw-spell-118",
		"t": "spell",
		"lvl": 3,
		"a": "camouflage",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "camoflauge"
	},
	{
		"id": "tw-spell-119",
		"t": "spell",
		"lvl": 3,
		"a": "chauffeur",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "chauffer"
	},
	{
		"id": "tw-spell-120",
		"t": "spell",
		"lvl": 3,
		"a": "desiccate",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "dessicate"
	},
	{
		"id": "tw-spell-121",
		"t": "spell",
		"lvl": 3,
		"a": "fuchsia",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "fuschia"
	},
	{
		"id": "tw-spell-122",
		"t": "spell",
		"lvl": 3,
		"a": "gauge",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "guage"
	},
	{
		"id": "tw-spell-123",
		"t": "spell",
		"lvl": 3,
		"a": "mnemonic",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "mneumonic"
	},
	{
		"id": "tw-spell-124",
		"t": "spell",
		"lvl": 3,
		"a": "paraphernalia",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "paraphenalia"
	},
	{
		"id": "tw-spell-125",
		"t": "spell",
		"lvl": 3,
		"a": "pneumonia",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "pnuemonia"
	},
	{
		"id": "tw-spell-126",
		"t": "spell",
		"lvl": 3,
		"a": "rendezvous",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "rendevous"
	},
	{
		"id": "tw-spell-127",
		"t": "spell",
		"lvl": 3,
		"a": "restaurateur",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "restauranteur"
	},
	{
		"id": "tw-spell-128",
		"t": "spell",
		"lvl": 3,
		"a": "Worcestershire",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Worchestershire"
	},
	{
		"id": "tw-spell-129",
		"t": "spell",
		"lvl": 3,
		"a": "acquiesce",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "aquiesce"
	},
	{
		"id": "tw-spell-130",
		"t": "spell",
		"lvl": 3,
		"a": "unnecessary",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "unneccessary"
	},
	{
		"id": "tw-spell-131",
		"t": "spell",
		"lvl": 3,
		"a": "Philippines",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Phillipines"
	},
	{
		"id": "tw-spell-132",
		"t": "spell",
		"lvl": 3,
		"a": "Albuquerque",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Albequerque"
	},
	{
		"id": "tw-spell-133",
		"t": "spell",
		"lvl": 3,
		"a": "Connecticut",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Conneticut"
	},
	{
		"id": "tw-spell-134",
		"t": "spell",
		"lvl": 3,
		"a": "Lamborghini",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Lamborgini"
	},
	{
		"id": "tw-spell-135",
		"t": "spell",
		"lvl": 3,
		"a": "Balenciaga",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "Balenciega"
	},
	{
		"id": "tw-spell-136",
		"t": "spell",
		"lvl": 3,
		"a": "vinaigrette",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "vinagrette"
	},
	{
		"id": "tw-spell-137",
		"t": "spell",
		"lvl": 3,
		"a": "surveillance",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "surveilance"
	},
	{
		"id": "tw-spell-138",
		"t": "spell",
		"lvl": 3,
		"a": "questionnaire",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "questionaire"
	},
	{
		"id": "tw-spell-139",
		"t": "spell",
		"lvl": 3,
		"a": "maintenance",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "maintainance"
	},
	{
		"id": "tw-spell-140",
		"t": "spell",
		"lvl": 3,
		"a": "liaison",
		"prompt": "Fix the spelling: spell it correctly, out loud",
		"show": "liason"
	},
	{
		"id": "tw-wrongword-00",
		"t": "spell",
		"lvl": 1,
		"a": "definitely",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"accommodate",
			"embarrass",
			"occurrence",
			"millennium",
			"definately"
		],
		"wrong": "definately"
	},
	{
		"id": "tw-wrongword-01",
		"t": "spell",
		"lvl": 1,
		"a": "rhythm",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"separate",
			"necessary",
			"rythm",
			"conscience",
			"privilege"
		],
		"wrong": "rythm"
	},
	{
		"id": "tw-wrongword-02",
		"t": "spell",
		"lvl": 1,
		"a": "February",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"Febuary",
			"Wednesday",
			"receive",
			"believe",
			"calendar"
		],
		"wrong": "Febuary"
	},
	{
		"id": "tw-wrongword-03",
		"t": "spell",
		"lvl": 2,
		"a": "occasion",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"occassion",
			"harass",
			"cemetery",
			"liaison",
			"maintenance"
		],
		"wrong": "occassion"
	},
	{
		"id": "tw-wrongword-04",
		"t": "spell",
		"lvl": 2,
		"a": "pharaoh",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"pharoah",
			"questionnaire",
			"mischievous",
			"playwright",
			"guarantee"
		],
		"wrong": "pharoah"
	},
	{
		"id": "tw-wrongword-05",
		"t": "spell",
		"lvl": 2,
		"a": "supersede",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"supercede",
			"threshold",
			"weird",
			"foreign",
			"fluorescent"
		],
		"wrong": "supercede"
	},
	{
		"id": "tw-wrongword-06",
		"t": "spell",
		"lvl": 1,
		"a": "accidentally",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"accidently",
			"acquire",
			"argument",
			"publicly",
			"recommend"
		],
		"wrong": "accidently"
	},
	{
		"id": "tw-wrongword-07",
		"t": "spell",
		"lvl": 2,
		"a": "consensus",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"concensus",
			"existence",
			"independent",
			"gauge",
			"humorous"
		],
		"wrong": "concensus"
	},
	{
		"id": "tw-wrongword-08",
		"t": "spell",
		"lvl": 2,
		"a": "siege",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"seige",
			"reign",
			"leisure",
			"seize",
			"neighbor"
		],
		"wrong": "seige"
	},
	{
		"id": "tw-wrongword-09",
		"t": "spell",
		"lvl": 2,
		"a": "Caribbean",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"Carribean",
			"Mediterranean",
			"Philippines",
			"Cincinnati",
			"Massachusetts"
		],
		"wrong": "Carribean"
	},
	{
		"id": "tw-wrongword-10",
		"t": "spell",
		"lvl": 1,
		"a": "restaurant",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"restaraunt",
			"bureaucracy",
			"entrepreneur",
			"connoisseur",
			"silhouette"
		],
		"wrong": "restaraunt"
	},
	{
		"id": "tw-wrongword-11",
		"t": "spell",
		"lvl": 1,
		"a": "noticeable",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"noticable",
			"manageable",
			"changeable",
			"knowledgeable",
			"peaceable"
		],
		"wrong": "noticable"
	},
	{
		"id": "tw-wrongword-12",
		"t": "spell",
		"lvl": 2,
		"a": "pursue",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"persue",
			"sergeant",
			"lieutenant",
			"colonel",
			"pastime"
		],
		"wrong": "persue"
	},
	{
		"id": "tw-wrongword-13",
		"t": "spell",
		"lvl": 1,
		"a": "tomorrow",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"tommorrow",
			"address",
			"possession",
			"success",
			"committee"
		],
		"wrong": "tommorrow"
	},
	{
		"id": "tw-wrongword-14",
		"t": "spell",
		"lvl": 2,
		"a": "vacuum",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"vaccuum",
			"broccoli",
			"cappuccino",
			"zucchini",
			"spaghetti"
		],
		"wrong": "vaccuum"
	},
	{
		"id": "tw-wrongword-15",
		"t": "spell",
		"lvl": 3,
		"a": "drunkenness",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"drunkeness",
			"suddenness",
			"stubbornness",
			"evenness",
			"openness"
		],
		"wrong": "drunkeness"
	},
	{
		"id": "tw-wrongword-16",
		"t": "spell",
		"lvl": 3,
		"a": "inoculate",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"innoculate",
			"ecstasy",
			"idiosyncrasy",
			"hierarchy",
			"hemorrhage"
		],
		"wrong": "innoculate"
	},
	{
		"id": "tw-wrongword-17",
		"t": "spell",
		"lvl": 3,
		"a": "Albuquerque",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"Albequerque",
			"Tucson",
			"Sacramento",
			"Pittsburgh",
			"Louisville"
		],
		"wrong": "Albequerque"
	},
	{
		"id": "tw-wrongword-18",
		"t": "spell",
		"lvl": 1,
		"a": "Schwarzenegger",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"Schwarzeneger",
			"Stallone",
			"DiCaprio",
			"Zellweger",
			"McConaughey"
		],
		"wrong": "Schwarzeneger"
	},
	{
		"id": "tw-wrongword-19",
		"t": "spell",
		"lvl": 1,
		"a": "Tamagotchi",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"Tamagochi",
			"Pokémon",
			"Teletubbies",
			"Furby",
			"Yu-Gi-Oh!"
		],
		"wrong": "Tamagochi"
	},
	{
		"id": "tw-wrongword-20",
		"t": "spell",
		"lvl": 2,
		"a": "Febreze",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"Berenstain Bears",
			"Froot Loops",
			"Febreeze",
			"Skechers",
			"Looney Tunes"
		],
		"wrong": "Febreeze"
	},
	{
		"id": "tw-wrongword-21",
		"t": "spell",
		"lvl": 2,
		"a": "Berenstain Bears",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"Berenstein Bears",
			"Febreze",
			"Jif",
			"Oscar Mayer",
			"Chick-fil-A"
		],
		"wrong": "Berenstein Bears"
	},
	{
		"id": "tw-wrongword-22",
		"t": "spell",
		"lvl": 1,
		"a": "Looney Tunes",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"Looney Toons",
			"Froot Loops",
			"Jif",
			"Skechers",
			"Cheez-It"
		],
		"wrong": "Looney Toons"
	},
	{
		"id": "tw-wrongword-23",
		"t": "spell",
		"lvl": 2,
		"a": "Oscar Mayer",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"Kool-Aid",
			"Reese's",
			"Oscar Meyer",
			"Doritos",
			"Häagen-Dazs"
		],
		"wrong": "Oscar Meyer"
	},
	{
		"id": "tw-wrongword-24",
		"t": "spell",
		"lvl": 1,
		"a": "Jif",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"Skippy",
			"Smucker's",
			"Jiffy",
			"Nutella",
			"Welch's"
		],
		"wrong": "Jiffy"
	},
	{
		"id": "tw-wrongword-25",
		"t": "spell",
		"lvl": 2,
		"a": "No, (Darth Vader never says 'Luke')",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"Luke,",
			"I",
			"am",
			"your",
			"father."
		],
		"wrong": "Luke,"
	},
	{
		"id": "tw-wrongword-26",
		"t": "spell",
		"lvl": 2,
		"a": "Magic (it's 'Magic mirror on the wall')",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"Mirror,",
			"mirror",
			"on",
			"the",
			"wall"
		],
		"wrong": "Mirror,"
	},
	{
		"id": "tw-wrongword-27",
		"t": "spell",
		"lvl": 1,
		"a": "was ('Life was like a box of chocolates')",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"Life",
			"is",
			"like",
			"a box of chocolates"
		],
		"wrong": "is"
	},
	{
		"id": "tw-wrongword-28",
		"t": "spell",
		"lvl": 2,
		"a": "Good evening ('Good evening, Clarice')",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": ["Hello,", "Clarice."],
		"wrong": "Hello,"
	},
	{
		"id": "tw-wrongword-29",
		"t": "spell",
		"lvl": 3,
		"a": "No 'again' ('Play it, Sam')",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"Play",
			"it",
			"again,",
			"Sam."
		],
		"wrong": "again,"
	},
	{
		"id": "tw-wrongword-30",
		"t": "spell",
		"lvl": 3,
		"a": "You're ('You're gonna need a bigger boat')",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"We're",
			"gonna",
			"need",
			"a bigger boat."
		],
		"wrong": "We're"
	},
	{
		"id": "tw-wrongword-31",
		"t": "spell",
		"lvl": 2,
		"a": "he ('If you build it, he will come')",
		"prompt": "One word is misspelled. Name it and spell it right",
		"options": [
			"If",
			"you",
			"build it,",
			"they",
			"will come."
		],
		"wrong": "they"
	},
	{
		"id": "tw-gr-000",
		"t": "fixit",
		"lvl": 1,
		"a": "Marcus plays Fortnite every night after dinner.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Marcus play Fortnite every night after dinner.",
		"why": "play → plays"
	},
	{
		"id": "tw-gr-001",
		"t": "fixit",
		"lvl": 1,
		"a": "Maya and I went to the mall.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Me and Maya went to the mall.",
		"why": "Me and Maya → Maya and I"
	},
	{
		"id": "tw-gr-002",
		"t": "fixit",
		"lvl": 1,
		"a": "They're going to the movies on Saturday.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Their going to the movies on Saturday.",
		"why": "Their → They're"
	},
	{
		"id": "tw-gr-003",
		"t": "fixit",
		"lvl": 1,
		"a": "She doesn't like pineapple on pizza.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "She don't like pineapple on pizza.",
		"why": "don't → doesn't"
	},
	{
		"id": "tw-gr-004",
		"t": "fixit",
		"lvl": 1,
		"a": "The dog wagged its tail.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "The dog wagged it's tail.",
		"why": "it's → its"
	},
	{
		"id": "tw-gr-005",
		"t": "fixit",
		"lvl": 1,
		"a": "We were late for school today.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "We was late for school today.",
		"why": "was → were"
	},
	{
		"id": "tw-gr-006",
		"t": "fixit",
		"lvl": 1,
		"a": "Do you want to play Roblox?",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Does you want to play Roblox?",
		"why": "Does → Do"
	},
	{
		"id": "tw-gr-007",
		"t": "fixit",
		"lvl": 1,
		"a": "I saw that video yesterday.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "I seen that video yesterday.",
		"why": "seen → saw"
	},
	{
		"id": "tw-gr-008",
		"t": "fixit",
		"lvl": 1,
		"a": "He ran to the bus stop.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "He runned to the bus stop.",
		"why": "runned → ran"
	},
	{
		"id": "tw-gr-009",
		"t": "fixit",
		"lvl": 1,
		"a": "The kids are playing outside.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "The kids is playing outside.",
		"why": "is → are"
	},
	{
		"id": "tw-gr-010",
		"t": "fixit",
		"lvl": 1,
		"a": "✓ RIGHT as written",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "She has two cats and three dogs."
	},
	{
		"id": "tw-gr-011",
		"t": "fixit",
		"lvl": 1,
		"a": "You're the best player on the team.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Your the best player on the team.",
		"why": "Your → You're"
	},
	{
		"id": "tw-gr-012",
		"t": "fixit",
		"lvl": 1,
		"a": "I have gone there before.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "I have went there before.",
		"why": "went → gone"
	},
	{
		"id": "tw-gr-013",
		"t": "fixit",
		"lvl": 1,
		"a": "Mom bought snacks for the trip.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Mom buyed snacks for the trip.",
		"why": "buyed → bought"
	},
	{
		"id": "tw-gr-014",
		"t": "fixit",
		"lvl": 1,
		"a": "He doesn't have any homework tonight.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "He doesn't have no homework tonight.",
		"why": "no → any (or: He has no homework tonight.)"
	},
	{
		"id": "tw-gr-015",
		"t": "fixit",
		"lvl": 1,
		"a": "My sister is taller than me.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "My sister is more taller than me.",
		"why": "drop \"more\""
	},
	{
		"id": "tw-gr-016",
		"t": "fixit",
		"lvl": 1,
		"a": "✓ RIGHT as written",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "We are going to the park tomorrow."
	},
	{
		"id": "tw-gr-017",
		"t": "fixit",
		"lvl": 1,
		"a": "Whose backpack is this?",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Who's backpack is this?",
		"why": "Who's → Whose"
	},
	{
		"id": "tw-gr-018",
		"t": "fixit",
		"lvl": 1,
		"a": "It's going to rain later.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Its going to rain later.",
		"why": "Its → It's"
	},
	{
		"id": "tw-gr-019",
		"t": "fixit",
		"lvl": 1,
		"a": "She is smarter than her brother.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "She is smarter then her brother.",
		"why": "then → than"
	},
	{
		"id": "tw-gr-020",
		"t": "fixit",
		"lvl": 1,
		"a": "Don't lose your phone at the game.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Don't loose your phone at the game.",
		"why": "loose → lose"
	},
	{
		"id": "tw-gr-021",
		"t": "fixit",
		"lvl": 1,
		"a": "✓ RIGHT as written",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "They're going to their friend's house over there."
	},
	{
		"id": "tw-gr-022",
		"t": "fixit",
		"lvl": 1,
		"a": "The bell has rung.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "The bell has rang.",
		"why": "rang → rung"
	},
	{
		"id": "tw-gr-023",
		"t": "fixit",
		"lvl": 1,
		"a": "Are they playing basketball today?",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Are they play basketball today?",
		"why": "play → playing (or: Do they play basketball today?)"
	},
	{
		"id": "tw-gr-024",
		"t": "fixit",
		"lvl": 1,
		"a": "✓ RIGHT as written",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "My grandma cooks the best pot roast."
	},
	{
		"id": "tw-gr-025",
		"t": "fixit",
		"lvl": 1,
		"a": "Who's going to drive us to practice?",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Whose going to drive us to practice?",
		"why": "Whose → Who's"
	},
	{
		"id": "tw-gr-026",
		"t": "fixit",
		"lvl": 2,
		"a": "Each of the players has a jersey.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Each of the players have a jersey.",
		"why": "have → has"
	},
	{
		"id": "tw-gr-027",
		"t": "fixit",
		"lvl": 2,
		"a": "There are too many people in this line.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "There's too many people in this line.",
		"why": "There's → There are"
	},
	{
		"id": "tw-gr-028",
		"t": "fixit",
		"lvl": 2,
		"a": "The teacher gave the test to Marcus and me.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "The teacher gave the test to Marcus and I.",
		"why": "I → me"
	},
	{
		"id": "tw-gr-029",
		"t": "fixit",
		"lvl": 2,
		"a": "Neither of the twins wants to go first.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Neither of the twins want to go first.",
		"why": "want → wants"
	},
	{
		"id": "tw-gr-030",
		"t": "fixit",
		"lvl": 2,
		"a": "I could have won that game.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "I could of won that game.",
		"why": "could of → could have"
	},
	{
		"id": "tw-gr-031",
		"t": "fixit",
		"lvl": 2,
		"a": "Between you and me, this movie is boring.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Between you and I, this movie is boring.",
		"why": "I → me"
	},
	{
		"id": "tw-gr-032",
		"t": "fixit",
		"lvl": 2,
		"a": "She did well on her test.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "She did good on her test.",
		"why": "good → well"
	},
	{
		"id": "tw-gr-033",
		"t": "fixit",
		"lvl": 2,
		"a": "There are fewer cookies in the jar today.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "There are less cookies in the jar today.",
		"why": "less → fewer"
	},
	{
		"id": "tw-gr-034",
		"t": "fixit",
		"lvl": 2,
		"a": "The new rule will affect everyone.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "The new rule will effect everyone.",
		"why": "effect → affect"
	},
	{
		"id": "tw-gr-035",
		"t": "fixit",
		"lvl": 2,
		"a": "✓ RIGHT as written",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "The effect of the new rule was huge."
	},
	{
		"id": "tw-gr-036",
		"t": "fixit",
		"lvl": 2,
		"a": "I'm lying down for a nap.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "I'm laying down for a nap.",
		"why": "laying → lying"
	},
	{
		"id": "tw-gr-037",
		"t": "fixit",
		"lvl": 2,
		"a": "He and his friends stream every Friday.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Him and his friends stream every Friday.",
		"why": "Him → He"
	},
	{
		"id": "tw-gr-038",
		"t": "fixit",
		"lvl": 2,
		"a": "Regardless of the score, we had fun.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Irregardless of the score, we had fun.",
		"why": "Irregardless → Regardless"
	},
	{
		"id": "tw-gr-039",
		"t": "fixit",
		"lvl": 2,
		"a": "Supposedly the test is cancelled.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Supposably the test is cancelled.",
		"why": "Supposably → Supposedly"
	},
	{
		"id": "tw-gr-040",
		"t": "fixit",
		"lvl": 2,
		"a": "He gave him and me a ride home.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "He gave him and I a ride home.",
		"why": "I → me"
	},
	{
		"id": "tw-gr-041",
		"t": "fixit",
		"lvl": 2,
		"a": "✓ RIGHT as written",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "My friend and I are going to the concert."
	},
	{
		"id": "tw-gr-042",
		"t": "fixit",
		"lvl": 2,
		"a": "She and I have been friends since kindergarten.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Her and I have been friends since kindergarten.",
		"why": "Her → She"
	},
	{
		"id": "tw-gr-043",
		"t": "fixit",
		"lvl": 2,
		"a": "The medicine had no effect on him.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "The medicine had no affect on him.",
		"why": "affect → effect"
	},
	{
		"id": "tw-gr-044",
		"t": "fixit",
		"lvl": 2,
		"a": "The school principal gave a long speech.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "The school principle gave a long speech.",
		"why": "principle → principal"
	},
	{
		"id": "tw-gr-045",
		"t": "fixit",
		"lvl": 2,
		"a": "Everyone came to the party except Marcus.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Everyone came to the party accept Marcus.",
		"why": "accept → except"
	},
	{
		"id": "tw-gr-046",
		"t": "fixit",
		"lvl": 2,
		"a": "Take a sneak peek at the new trailer.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Take a sneak peak at the new trailer.",
		"why": "peak → peek"
	},
	{
		"id": "tw-gr-047",
		"t": "fixit",
		"lvl": 2,
		"a": "✓ RIGHT as written",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "We should have left earlier."
	},
	{
		"id": "tw-gr-048",
		"t": "fixit",
		"lvl": 2,
		"a": "He and I are going to the game.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Me and him are going to the game.",
		"why": "Me and him → He and I"
	},
	{
		"id": "tw-gr-049",
		"t": "fixit",
		"lvl": 2,
		"a": "The cookies were baked by Grandma.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "The cookies was baked by Grandma.",
		"why": "was → were"
	},
	{
		"id": "tw-gr-050",
		"t": "fixit",
		"lvl": 3,
		"a": "If I were you, I would apologize.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "If I was you, I would apologize.",
		"why": "was → were"
	},
	{
		"id": "tw-gr-051",
		"t": "fixit",
		"lvl": 3,
		"a": "Who is going to the party?",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Whom is going to the party?",
		"why": "Whom → Who"
	},
	{
		"id": "tw-gr-052",
		"t": "fixit",
		"lvl": 3,
		"a": "To whom it may concern.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "To who it may concern.",
		"why": "who → whom"
	},
	{
		"id": "tw-gr-053",
		"t": "fixit",
		"lvl": 3,
		"a": "Walking into the room, I saw the lights flicker.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Walking into the room, the lights flickered.",
		"why": "dangling modifier: the lights weren't walking"
	},
	{
		"id": "tw-gr-054",
		"t": "fixit",
		"lvl": 3,
		"a": "The reason is that the store was closed.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "The reason is because the store was closed.",
		"why": "because → that"
	},
	{
		"id": "tw-gr-055",
		"t": "fixit",
		"lvl": 3,
		"a": "Neither the coach nor the players were ready.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Neither the coach nor the players was ready.",
		"why": "was → were (verb agrees with the nearer noun)"
	},
	{
		"id": "tw-gr-056",
		"t": "fixit",
		"lvl": 3,
		"a": "The number of fans has doubled.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "The number of fans have doubled.",
		"why": "have → has"
	},
	{
		"id": "tw-gr-057",
		"t": "fixit",
		"lvl": 3,
		"a": "A number of fans have left early.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "A number of fans has left early.",
		"why": "has → have"
	},
	{
		"id": "tw-gr-058",
		"t": "fixit",
		"lvl": 3,
		"a": "I feel bad about missing your call.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "I feel badly about missing your call.",
		"why": "badly → bad"
	},
	{
		"id": "tw-gr-059",
		"t": "fixit",
		"lvl": 3,
		"a": "Yesterday she lay in bed all day.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Yesterday she laid in bed all day.",
		"why": "laid → lay"
	},
	{
		"id": "tw-gr-060",
		"t": "fixit",
		"lvl": 3,
		"a": "✓ RIGHT as written",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "The jury has reached its verdict."
	},
	{
		"id": "tw-gr-061",
		"t": "fixit",
		"lvl": 3,
		"a": "She insisted that he go home.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "She insisted that he goes home.",
		"why": "goes → go (subjunctive)"
	},
	{
		"id": "tw-gr-062",
		"t": "fixit",
		"lvl": 3,
		"a": "Since it was late, we left.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Being that it was late, we left.",
		"why": "Being that → Since"
	},
	{
		"id": "tw-gr-063",
		"t": "fixit",
		"lvl": 3,
		"a": "Less than ten percent of the cake was left.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Fewer than ten percent of the cake was left.",
		"why": "Fewer → Less"
	},
	{
		"id": "tw-gr-064",
		"t": "fixit",
		"lvl": 3,
		"a": "She is one of those players who always win.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "She is one of those players who always wins.",
		"why": "wins → win (\"who\" means the players)"
	},
	{
		"id": "tw-gr-065",
		"t": "fixit",
		"lvl": 3,
		"a": "The principal, along with the teachers, was at the game.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "The principal, along with the teachers, were at the game.",
		"why": "were → was"
	},
	{
		"id": "tw-gr-066",
		"t": "fixit",
		"lvl": 3,
		"a": "Every one of the students passed.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Everyone of the students passed.",
		"why": "Everyone → Every one"
	},
	{
		"id": "tw-gr-067",
		"t": "fixit",
		"lvl": 3,
		"a": "If I had known, I would have come.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "If I would have known, I would have come.",
		"why": "would have known → had known"
	},
	{
		"id": "tw-gr-068",
		"t": "fixit",
		"lvl": 3,
		"a": "She gave me a nice compliment on my shoes.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "She gave me a nice complement on my shoes.",
		"why": "complement → compliment"
	},
	{
		"id": "tw-gr-069",
		"t": "fixit",
		"lvl": 3,
		"a": "I bought new stationery for thank-you notes.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "I bought new stationary for thank-you notes.",
		"why": "stationary → stationery"
	},
	{
		"id": "tw-gr-070",
		"t": "fixit",
		"lvl": 3,
		"a": "Please be discreet about the surprise party.",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Please be discrete about the surprise party.",
		"why": "discrete → discreet"
	},
	{
		"id": "tw-gr-071",
		"t": "fixit",
		"lvl": 3,
		"a": "✓ RIGHT as written",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "Lay the book on the table, please."
	},
	{
		"id": "tw-gr-072",
		"t": "fixit",
		"lvl": 3,
		"a": "✓ RIGHT as written",
		"prompt": "Right or wrong? If it is wrong, say it correctly",
		"kind": "rw",
		"show": "The team is wearing their new uniforms tonight."
	},
	{
		"id": "tw-gr-073",
		"t": "fixit",
		"lvl": 1,
		"a": "Yesterday my sister and I went to the mall. We bought new shoes and a hoodie. It was the best day ever.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "Yesterday me and my sister goes to the mall. We buyed new shoes and a hoodie. It was the best day ever.",
		"fixes": [
			"me and my sister → my sister and I",
			"goes → went",
			"buyed → bought"
		]
	},
	{
		"id": "tw-gr-074",
		"t": "fixit",
		"lvl": 1,
		"a": "My dog loves the snow. Every morning he runs outside and rolls around. Then he comes inside and shakes water all over the kitchen.",
		"prompt": "Fix the paragraph: find all 4 mistakes",
		"kind": "para",
		"show": "My dog loves the snow. Every morning he run outside and roll around. Then he come inside and shake water all over the kitchen.",
		"fixes": [
			"run → runs",
			"roll → rolls",
			"come → comes",
			"shake → shakes"
		]
	},
	{
		"id": "tw-gr-075",
		"t": "fixit",
		"lvl": 1,
		"a": "There is a new game on Roblox that everyone is playing. You have to build a tower before the lava rises. It's really hard but it's so fun.",
		"prompt": "Fix the paragraph: find all 4 mistakes",
		"kind": "para",
		"show": "Their is a new game on Roblox that everyone is playing. You has to build a tower before the lava rises. Its really hard but its so fun.",
		"fixes": [
			"Their → There",
			"has → have",
			"Its → It's",
			"its → it's"
		]
	},
	{
		"id": "tw-gr-076",
		"t": "fixit",
		"lvl": 1,
		"a": "On Saturday we went to the beach. The water was too cold, so we built a sandcastle instead.",
		"prompt": "Fix the paragraph: find all 4 mistakes",
		"kind": "para",
		"show": "On saturday we goed to the beach. The water was to cold, so we builded a sandcastle instead.",
		"fixes": [
			"saturday → Saturday",
			"goed → went",
			"to → too",
			"builded → built"
		]
	},
	{
		"id": "tw-gr-077",
		"t": "fixit",
		"lvl": 2,
		"a": "Each of the players has to choose a team. Between you and me, the blue team is better. They could have won last week if their coach was there.",
		"prompt": "Fix the paragraph: find all 4 mistakes",
		"kind": "para",
		"show": "Each of the players have to choose a team. Between you and I, the blue team is better. They could of won last week if there coach was there.",
		"fixes": [
			"have → has",
			"I → me",
			"could of → could have",
			"there → their"
		]
	},
	{
		"id": "tw-gr-078",
		"t": "fixit",
		"lvl": 2,
		"a": "There are too many cookies on the plate, and Marcus has eaten three already. Mom said we should share them well, but nobody listens.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "There's too many cookies on the plate, and Marcus has ate three already. Mom said we should share them good, but nobody listens.",
		"fixes": [
			"There's → There are",
			"has ate → has eaten",
			"good → well"
		]
	},
	{
		"id": "tw-gr-079",
		"t": "fixit",
		"lvl": 2,
		"a": "The new phone rule will affect everyone in the house. Fewer people will be on screens at dinner, and we will talk more than we used to.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "The new phone rule will effect everyone in the house. Less people will be on screens at dinner, and we will talk more then we used to.",
		"fixes": [
			"effect → affect",
			"Less → Fewer",
			"then → than"
		]
	},
	{
		"id": "tw-gr-080",
		"t": "fixit",
		"lvl": 2,
		"a": "Jada and I were supposed to clean the kitchen. Instead we were lying on the couch watching TikTok.",
		"prompt": "Fix the paragraph: find all 4 mistakes",
		"kind": "para",
		"show": "Me and Jada was supposed to clean the kitchen. Instead we was laying on the couch watching tik tok.",
		"fixes": [
			"Me and Jada → Jada and I",
			"was → were",
			"was laying → were lying",
			"tik tok → TikTok"
		]
	},
	{
		"id": "tw-gr-081",
		"t": "fixit",
		"lvl": 3,
		"a": "If I were the coach, I would have benched him. The number of fouls he commits has doubled, and neither the fans nor the owner is happy about it.",
		"prompt": "Fix the paragraph: how many mistakes? Find every one",
		"kind": "para",
		"show": "If I was the coach, I would of benched him. The number of fouls he commits have doubled, and neither the fans nor the owner are happy about it.",
		"fixes": [
			"was → were",
			"would of → would have",
			"have doubled → has doubled",
			"are → is"
		]
	},
	{
		"id": "tw-gr-082",
		"t": "fixit",
		"lvl": 3,
		"a": "Walking into the kitchen, we smelled the pot roast. Whoever cooked it deserves an award. Dad and I lay on the couch for an hour after.",
		"prompt": "Fix the paragraph: how many mistakes? Find every one",
		"kind": "para",
		"show": "Walking into the kitchen, the smell of pot roast hit us. Whomever cooked it deserves an award. Me and Dad laid on the couch for an hour after.",
		"fixes": [
			"dangling modifier (the smell wasn't walking)",
			"Whomever → Whoever",
			"Me and Dad → Dad and I",
			"laid → lay"
		]
	},
	{
		"id": "tw-gr-083",
		"t": "fixit",
		"lvl": 3,
		"a": "The principal, along with the teachers, was proud of the results. Less than half the budget was spent, and the school plans to buy new stationery.",
		"prompt": "Fix the paragraph: how many mistakes? Find every one",
		"kind": "para",
		"show": "The principle, along with the teachers, were proud of the results. Fewer than half the budget was spent, and the school plans to buy new stationary.",
		"fixes": [
			"principle → principal",
			"were → was",
			"Fewer → Less",
			"stationary → stationery"
		]
	},
	{
		"id": "tw-gr-084",
		"t": "fixit",
		"lvl": 3,
		"a": "Regardless of what you heard, the reason we lost is that our defense was terrible. Between you and me, the refs weren't great either.",
		"prompt": "Fix the paragraph: how many mistakes? Find every one",
		"kind": "para",
		"show": "Irregardless of what you heard, the reason we lost is because our defense was terrible. Between you and I, the refs wasn't great either.",
		"fixes": [
			"Irregardless → Regardless",
			"is because → is that",
			"I → me",
			"wasn't → weren't"
		]
	},
	{
		"id": "tw-gr-085",
		"t": "colloc",
		"lvl": 1,
		"a": "do",
		"prompt": "Which word belongs?",
		"show": "I need to ___ my homework before I play.",
		"options": [
			"make",
			"do",
			"take",
			"give"
		]
	},
	{
		"id": "tw-gr-086",
		"t": "colloc",
		"lvl": 1,
		"a": "do",
		"prompt": "Which word belongs?",
		"show": "Can you ___ me a favor?",
		"options": [
			"make",
			"take",
			"do",
			"give"
		]
	},
	{
		"id": "tw-gr-087",
		"t": "colloc",
		"lvl": 1,
		"a": "take",
		"prompt": "Which word belongs?",
		"show": "Let's ___ a photo for Mom.",
		"options": [
			"make",
			"take",
			"do",
			"catch"
		]
	},
	{
		"id": "tw-gr-088",
		"t": "colloc",
		"lvl": 1,
		"a": "made",
		"prompt": "Which word belongs?",
		"show": "She ___ a mistake on the test.",
		"options": [
			"did",
			"made",
			"took",
			"had"
		]
	},
	{
		"id": "tw-gr-089",
		"t": "colloc",
		"lvl": 1,
		"a": "threw",
		"prompt": "Which word belongs?",
		"show": "We ___ a surprise party for Maya.",
		"options": [
			"threw",
			"made",
			"did",
			"built"
		]
	},
	{
		"id": "tw-gr-090",
		"t": "colloc",
		"lvl": 1,
		"a": "pay",
		"prompt": "Which word belongs?",
		"show": "Please ___ attention in class.",
		"options": [
			"give",
			"pay",
			"take",
			"make"
		]
	},
	{
		"id": "tw-gr-091",
		"t": "colloc",
		"lvl": 1,
		"a": "dogs",
		"prompt": "Which word belongs?",
		"show": "It's raining cats and ___.",
		"options": [
			"mice",
			"dogs",
			"birds",
			"frogs"
		]
	},
	{
		"id": "tw-gr-092",
		"t": "colloc",
		"lvl": 1,
		"a": "tip",
		"prompt": "Which word belongs?",
		"show": "That's just the ___ of the iceberg.",
		"options": [
			"top",
			"tip",
			"end",
			"peak"
		]
	},
	{
		"id": "tw-gr-093",
		"t": "colloc",
		"lvl": 1,
		"a": "weather",
		"prompt": "Which word belongs?",
		"show": "I'm feeling a little under the ___ today.",
		"options": [
			"rain",
			"cover",
			"weather",
			"clouds"
		]
	},
	{
		"id": "tw-gr-094",
		"t": "colloc",
		"lvl": 1,
		"a": "walk",
		"prompt": "Which word belongs?",
		"show": "That test was a ___ in the park.",
		"options": [
			"run",
			"walk",
			"day",
			"picnic"
		]
	},
	{
		"id": "tw-gr-095",
		"t": "colloc",
		"lvl": 1,
		"a": "leg",
		"prompt": "Which word belongs?",
		"show": "Those sneakers cost an arm and a ___.",
		"options": [
			"hand",
			"foot",
			"leg",
			"finger"
		]
	},
	{
		"id": "tw-gr-096",
		"t": "colloc",
		"lvl": 1,
		"a": "bag",
		"prompt": "Which word belongs?",
		"show": "Don't let the cat out of the ___!",
		"options": [
			"box",
			"bag",
			"house",
			"room"
		]
	},
	{
		"id": "tw-gr-097",
		"t": "colloc",
		"lvl": 1,
		"a": "pack",
		"prompt": "Which word belongs?",
		"show": "A ___ of wolves",
		"options": [
			"herd",
			"pack",
			"flock",
			"team"
		]
	},
	{
		"id": "tw-gr-098",
		"t": "colloc",
		"lvl": 1,
		"a": "school",
		"prompt": "Which word belongs?",
		"show": "A ___ of fish",
		"options": [
			"class",
			"school",
			"group",
			"crowd"
		]
	},
	{
		"id": "tw-gr-099",
		"t": "colloc",
		"lvl": 1,
		"a": "ice",
		"prompt": "Which word belongs?",
		"show": "Let's play a game to break the ___.",
		"options": [
			"ice",
			"glass",
			"silence",
			"news"
		]
	},
	{
		"id": "tw-gr-100",
		"t": "colloc",
		"lvl": 1,
		"a": "tea",
		"prompt": "Which word belongs?",
		"show": "Okay, spill the ___. What happened?",
		"options": [
			"beans",
			"tea",
			"juice",
			"coffee"
		]
	},
	{
		"id": "tw-gr-101",
		"t": "colloc",
		"lvl": 1,
		"a": "moon",
		"prompt": "Which word belongs?",
		"show": "We only go there once in a blue ___.",
		"options": [
			"sky",
			"moon",
			"day",
			"year"
		]
	},
	{
		"id": "tw-gr-102",
		"t": "colloc",
		"lvl": 1,
		"a": "make",
		"prompt": "Which word belongs?",
		"show": "Can you ___ your bed before school?",
		"options": [
			"do",
			"make",
			"fix",
			"clean"
		]
	},
	{
		"id": "tw-gr-103",
		"t": "colloc",
		"lvl": 2,
		"a": "handed",
		"prompt": "Which word belongs?",
		"show": "The thief was caught red-___.",
		"options": [
			"faced",
			"handed",
			"eyed",
			"footed"
		]
	},
	{
		"id": "tw-gr-104",
		"t": "colloc",
		"lvl": 2,
		"a": "heavy",
		"prompt": "Which word belongs?",
		"show": "There was ___ rain all night.",
		"options": [
			"strong",
			"big",
			"heavy",
			"hard"
		]
	},
	{
		"id": "tw-gr-105",
		"t": "colloc",
		"lvl": 2,
		"a": "strong",
		"prompt": "Which word belongs?",
		"show": "Dad drinks his coffee really ___.",
		"options": [
			"heavy",
			"powerful",
			"strong",
			"thick"
		]
	},
	{
		"id": "tw-gr-106",
		"t": "colloc",
		"lvl": 2,
		"a": "stroke",
		"prompt": "Which word belongs?",
		"show": "Finding that twenty-dollar bill was a ___ of luck.",
		"options": [
			"hit",
			"stroke",
			"punch",
			"kick"
		]
	},
	{
		"id": "tw-gr-107",
		"t": "colloc",
		"lvl": 2,
		"a": "keeps",
		"prompt": "Which word belongs?",
		"show": "She always ___ her promises.",
		"options": [
			"holds",
			"keeps",
			"makes",
			"saves"
		]
	},
	{
		"id": "tw-gr-108",
		"t": "colloc",
		"lvl": 2,
		"a": "sack",
		"prompt": "Which word belongs?",
		"show": "I'm tired. Time to hit the ___.",
		"options": [
			"bed",
			"sack",
			"pillow",
			"road"
		]
	},
	{
		"id": "tw-gr-109",
		"t": "colloc",
		"lvl": 2,
		"a": "bush",
		"prompt": "Which word belongs?",
		"show": "Stop beating around the ___ and tell me.",
		"options": [
			"tree",
			"bush",
			"field",
			"block"
		]
	},
	{
		"id": "tw-gr-110",
		"t": "colloc",
		"lvl": 2,
		"a": "court",
		"prompt": "Which word belongs?",
		"show": "The ball is in your ___ now.",
		"options": [
			"hands",
			"court",
			"field",
			"yard"
		]
	},
	{
		"id": "tw-gr-111",
		"t": "colloc",
		"lvl": 2,
		"a": "herring",
		"prompt": "Which word belongs?",
		"show": "That clue was a red ___. It led nowhere.",
		"options": [
			"flag",
			"herring",
			"line",
			"card"
		]
	},
	{
		"id": "tw-gr-112",
		"t": "colloc",
		"lvl": 2,
		"a": "pride",
		"prompt": "Which word belongs?",
		"show": "A ___ of lions",
		"options": [
			"pack",
			"pride",
			"herd",
			"family"
		]
	},
	{
		"id": "tw-gr-113",
		"t": "colloc",
		"lvl": 2,
		"a": "bullet",
		"prompt": "Which word belongs?",
		"show": "Just bite the ___ and do it.",
		"options": [
			"bullet",
			"dust",
			"hand",
			"lip"
		]
	},
	{
		"id": "tw-gr-114",
		"t": "colloc",
		"lvl": 2,
		"a": "bud",
		"prompt": "Which word belongs?",
		"show": "Nip it in the ___ before it gets worse.",
		"options": [
			"bud",
			"root",
			"stem",
			"leaf"
		]
	},
	{
		"id": "tw-gr-115",
		"t": "colloc",
		"lvl": 2,
		"a": "committing",
		"prompt": "Which word belongs?",
		"show": "He was arrested for ___ a crime.",
		"options": [
			"making",
			"doing",
			"committing",
			"taking"
		]
	},
	{
		"id": "tw-gr-116",
		"t": "colloc",
		"lvl": 2,
		"a": "take",
		"prompt": "Which word belongs?",
		"show": "Let's ___ a break after this round.",
		"options": [
			"make",
			"take",
			"do",
			"give"
		]
	},
	{
		"id": "tw-gr-117",
		"t": "colloc",
		"lvl": 2,
		"a": "edge",
		"prompt": "Which word belongs?",
		"show": "I'm on the ___ of my seat!",
		"options": [
			"end",
			"edge",
			"side",
			"top"
		]
	},
	{
		"id": "tw-gr-118",
		"t": "colloc",
		"lvl": 3,
		"a": "murder",
		"prompt": "Which word belongs?",
		"show": "A ___ of crows",
		"options": [
			"flock",
			"murder",
			"mob",
			"gang"
		]
	},
	{
		"id": "tw-gr-119",
		"t": "colloc",
		"lvl": 3,
		"a": "parliament",
		"prompt": "Which word belongs?",
		"show": "A ___ of owls",
		"options": [
			"council",
			"parliament",
			"court",
			"senate"
		]
	},
	{
		"id": "tw-gr-120",
		"t": "colloc",
		"lvl": 3,
		"a": "highly",
		"prompt": "Which word belongs?",
		"show": "It is ___ unlikely that school will close.",
		"options": [
			"very much",
			"highly",
			"deeply",
			"strongly"
		]
	},
	{
		"id": "tw-gr-121",
		"t": "colloc",
		"lvl": 3,
		"a": "elephant",
		"prompt": "Which word belongs?",
		"show": "The old stadium has become a white ___.",
		"options": [
			"whale",
			"elephant",
			"horse",
			"tiger"
		]
	},
	{
		"id": "tw-gr-122",
		"t": "colloc",
		"lvl": 3,
		"a": "heel",
		"prompt": "Which word belongs?",
		"show": "Math has always been my Achilles' ___.",
		"options": [
			"heel",
			"knee",
			"toe",
			"elbow"
		]
	},
	{
		"id": "tw-gr-123",
		"t": "colloc",
		"lvl": 3,
		"a": "victory",
		"prompt": "Which word belongs?",
		"show": "They won, but it was a Pyrrhic ___.",
		"options": [
			"defeat",
			"victory",
			"battle",
			"trophy"
		]
	},
	{
		"id": "tw-gr-124",
		"t": "colloc",
		"lvl": 3,
		"a": "moot",
		"prompt": "Which word belongs?",
		"show": "The game is cancelled, so the question is ___.",
		"options": [
			"mute",
			"moot",
			"mood",
			"moat"
		]
	},
	{
		"id": "tw-gr-125",
		"t": "colloc",
		"lvl": 3,
		"a": "mustard",
		"prompt": "Which word belongs?",
		"show": "His excuse just doesn't cut the ___.",
		"options": [
			"cheese",
			"mustard",
			"cake",
			"line"
		]
	},
	{
		"id": "tw-gr-126",
		"t": "colloc",
		"lvl": 3,
		"a": "purposes",
		"prompt": "Which word belongs?",
		"show": "For all intents and ___, the game is over.",
		"options": [
			"reasons",
			"purposes",
			"goals",
			"causes"
		]
	},
	{
		"id": "tw-gr-127",
		"t": "colloc",
		"lvl": 3,
		"a": "line",
		"prompt": "Which word belongs?",
		"show": "You need to toe the ___ at this school.",
		"options": [
			"line",
			"mark",
			"rule",
			"lane"
		]
	},
	{
		"id": "tw-gr-128",
		"t": "colloc",
		"lvl": 3,
		"a": "rousing",
		"prompt": "Which word belongs?",
		"show": "The coach gave a ___ speech at halftime.",
		"options": [
			"rising",
			"rousing",
			"raising",
			"roaring"
		]
	},
	{
		"id": "tw-gr-129",
		"t": "colloc",
		"lvl": 3,
		"a": "burst",
		"prompt": "Which word belongs?",
		"show": "She ___ into tears when she lost.",
		"options": [
			"broke",
			"burst",
			"fell",
			"ran"
		]
	},
	{
		"id": "tw-gr-130",
		"t": "spot",
		"lvl": 1,
		"a": "A triangle has three sides.",
		"prompt": "Spot the mistake and fix it",
		"show": "Jay says a triangle has four sides."
	},
	{
		"id": "tw-gr-131",
		"t": "spot",
		"lvl": 1,
		"a": "7 × 8 = 56.",
		"prompt": "Spot the mistake and fix it",
		"show": "Mia says 7 × 8 = 54."
	},
	{
		"id": "tw-gr-132",
		"t": "spot",
		"lvl": 1,
		"a": "The Earth goes around the Sun.",
		"prompt": "Spot the mistake and fix it",
		"show": "Leo says the Sun goes around the Earth."
	},
	{
		"id": "tw-gr-133",
		"t": "spot",
		"lvl": 1,
		"a": "There are 60 minutes in an hour (1,440 in a day).",
		"prompt": "Spot the mistake and fix it",
		"show": "Ava says there are 60 minutes in a day."
	},
	{
		"id": "tw-gr-134",
		"t": "spot",
		"lvl": 1,
		"a": "Water freezes at 0 °C. It boils at 100 °C.",
		"prompt": "Spot the mistake and fix it",
		"show": "Sam says water freezes at 100 °C."
	},
	{
		"id": "tw-gr-135",
		"t": "spot",
		"lvl": 1,
		"a": "Half of 50 is 25.",
		"prompt": "Spot the mistake and fix it",
		"show": "Zoe says half of 50 is 20."
	},
	{
		"id": "tw-gr-136",
		"t": "spot",
		"lvl": 1,
		"a": "Spiders have eight legs. They are arachnids, not insects.",
		"prompt": "Spot the mistake and fix it",
		"show": "Max says spiders are insects because they have six legs."
	},
	{
		"id": "tw-gr-137",
		"t": "spot",
		"lvl": 1,
		"a": "February has 29 days in a leap year.",
		"prompt": "Spot the mistake and fix it",
		"show": "Kai says February always has 28 days."
	},
	{
		"id": "tw-gr-138",
		"t": "spot",
		"lvl": 1,
		"a": "A dozen is twelve.",
		"prompt": "Spot the mistake and fix it",
		"show": "Nia says a dozen eggs is ten eggs."
	},
	{
		"id": "tw-gr-139",
		"t": "spot",
		"lvl": 2,
		"a": "The digits move one place to the left.",
		"prompt": "Spot the mistake and fix it",
		"show": "Nia says to multiply by 10 you move the digits one place to the right."
	},
	{
		"id": "tw-gr-140",
		"t": "spot",
		"lvl": 2,
		"a": "0.5 is bigger than 0.25 (0.50 vs 0.25).",
		"prompt": "Spot the mistake and fix it",
		"show": "Eli says 0.5 is smaller than 0.25 because 5 is less than 25."
	},
	{
		"id": "tw-gr-141",
		"t": "spot",
		"lvl": 2,
		"a": "A square is a special kind of rectangle.",
		"prompt": "Spot the mistake and fix it",
		"show": "Ruby says a square is not a rectangle."
	},
	{
		"id": "tw-gr-142",
		"t": "spot",
		"lvl": 2,
		"a": "It was a gift from France.",
		"prompt": "Spot the mistake and fix it",
		"show": "Ben says the Statue of Liberty was a gift from England."
	},
	{
		"id": "tw-gr-143",
		"t": "spot",
		"lvl": 2,
		"a": "Bats are mammals.",
		"prompt": "Spot the mistake and fix it",
		"show": "Jade says bats are birds because they fly."
	},
	{
		"id": "tw-gr-144",
		"t": "spot",
		"lvl": 2,
		"a": "1/2 is bigger than 1/3.",
		"prompt": "Spot the mistake and fix it",
		"show": "Theo says 1/3 is bigger than 1/2 because 3 is bigger than 2."
	},
	{
		"id": "tw-gr-145",
		"t": "spot",
		"lvl": 2,
		"a": "George Washington was the first.",
		"prompt": "Spot the mistake and fix it",
		"show": "Ivy says Abraham Lincoln was the first U.S. president."
	},
	{
		"id": "tw-gr-146",
		"t": "spot",
		"lvl": 2,
		"a": "The Pacific is the largest ocean.",
		"prompt": "Spot the mistake and fix it",
		"show": "Noah says the Pacific is the smallest ocean."
	},
	{
		"id": "tw-gr-147",
		"t": "spot",
		"lvl": 2,
		"a": "It can. The Empire State Building is hit about 20 times a year.",
		"prompt": "Spot the mistake and fix it",
		"show": "Lily says lightning never strikes the same place twice."
	},
	{
		"id": "tw-gr-148",
		"t": "spot",
		"lvl": 3,
		"a": "Every flip is still 50/50.",
		"prompt": "Spot the mistake and fix it",
		"show": "Jon says after five heads in a row, tails is now more likely."
	},
	{
		"id": "tw-gr-149",
		"t": "spot",
		"lvl": 3,
		"a": "That is 75% off in total. It still costs a quarter.",
		"prompt": "Spot the mistake and fix it",
		"show": "Ana says 50% off, then another 50% off, makes it free."
	},
	{
		"id": "tw-gr-150",
		"t": "spot",
		"lvl": 3,
		"a": "0.999… repeating is exactly 1.",
		"prompt": "Spot the mistake and fix it",
		"show": "Ben says 0.999… repeating is slightly less than 1."
	},
	{
		"id": "tw-gr-151",
		"t": "spot",
		"lvl": 3,
		"a": "It ends 1% lower (100 → 110 → 99).",
		"prompt": "Spot the mistake and fix it",
		"show": "Cara says a price that goes up 10% then down 10% ends where it started."
	},
	{
		"id": "tw-gr-152",
		"t": "spot",
		"lvl": 3,
		"a": "Seasons come from Earth's tilt, not its distance.",
		"prompt": "Spot the mistake and fix it",
		"show": "Dev says we have summer because Earth is closer to the Sun."
	},
	{
		"id": "tw-gr-153",
		"t": "spot",
		"lvl": 3,
		"a": "Pluto has been a dwarf planet since 2006.",
		"prompt": "Spot the mistake and fix it",
		"show": "Finn says Pluto is still the ninth planet."
	},
	{
		"id": "tw-gr-154",
		"t": "spot",
		"lvl": 3,
		"a": "Goldfish remember things for months.",
		"prompt": "Spot the mistake and fix it",
		"show": "Gia says goldfish only have a three-second memory."
	},
	{
		"id": "tw-gr-155",
		"t": "spot",
		"lvl": 3,
		"a": "You can't see it from the Moon with the naked eye.",
		"prompt": "Spot the mistake and fix it",
		"show": "Hugo says you can see the Great Wall of China from the Moon."
	},
	{
		"id": "tw-gr-156",
		"t": "spot",
		"lvl": 3,
		"a": "We use virtually all of our brain.",
		"prompt": "Spot the mistake and fix it",
		"show": "Isla says humans only use 10% of their brains."
	},
	{
		"id": "tw-gr-157",
		"t": "fixit",
		"lvl": 1,
		"a": "The new bistro on Main Street has become a neighborhood favorite, largely due to its warm ambiance and attentive staff. Every detail, from the dim lighting to the pacing of the courses, reflected genuine pride from the restaurateur running the kitchen.",
		"prompt": "Fix the paragraph: find all 2 mistakes",
		"kind": "para",
		"show": "The new bistro on Main Street has become a nieghborhood favorite, largely due to its warm ambiance and attentive staff. Every detail, from the dim lighting to the pacing of the courses, reflected genuine pride from the restrauteur running the kitchen.",
		"fixes": ["nieghborhood → neighborhood", "restrauteur → restaurateur"],
		"title": "The Bistro Review"
	},
	{
		"id": "tw-gr-158",
		"t": "fixit",
		"lvl": 1,
		"a": "Checking the transit app before leaving the apartment is an essential part of my daily routine. Yesterday, an unexpected maintenance delay halted the express train for twenty minutes and left the platform completely packed.",
		"prompt": "Fix the paragraph: find all 2 mistakes",
		"kind": "para",
		"show": "Checking the transit app before leaving the apartment is an essentail part of my daily routine. Yesterday, an unexpected maintenence delay halted the express train for twenty minutes and left the platform completely packed.",
		"fixes": ["essentail → essential", "maintenence → maintenance"],
		"title": "The Morning Commute"
	},
	{
		"id": "tw-gr-159",
		"t": "fixit",
		"lvl": 1,
		"a": "Visitors entering the west gallery are greeted by a towering marble sculpture restored over three millennia. Curators spent months analyzing historical records to ensure the new lighting would accommodate the artist's original vision.",
		"prompt": "Fix the paragraph: find all 2 mistakes",
		"kind": "para",
		"show": "Visitors entering the west gallery are greeted by a towering marble sculpture restored over three milleniums. Curators spent months analyzing historical records to ensure the new lighting would accomodate the artist's original vision.",
		"fixes": ["milleniums → millennia", "accomodate → accommodate"],
		"title": "The Museum Exhibit"
	},
	{
		"id": "tw-gr-160",
		"t": "fixit",
		"lvl": 1,
		"a": "Converting the unfinished attic into a home office required far more planning than we initially anticipated. Having a quiet, sunlit room away from the living area has made working from home noticeably more productive.",
		"prompt": "Fix the paragraph: find all 2 mistakes",
		"kind": "para",
		"show": "Converting the unfinished attic into a home office required far more planning than we initally anticipated. Having a quiet, sunlit room away from the living area has made working from home noticably more productive.",
		"fixes": ["initally → initially", "noticably → noticeably"],
		"title": "The Home Renovation"
	},
	{
		"id": "tw-gr-161",
		"t": "fixit",
		"lvl": 1,
		"a": "With less than forty seconds remaining on the clock, the arena fell silent as the visiting team lined up for a final possession. Nobody expected the backup guard to sink the buzzer-beater over two defenders.",
		"prompt": "Fix the paragraph: find all 2 mistakes",
		"kind": "para",
		"show": "With less than forty seconds remaining on the clock, the arena fell silent as the visiting team lined up for a final posession. Nobody expected the backup guard to sink the buzzer-beater over two defendents.",
		"fixes": ["posession → possession", "defendents → defenders"],
		"title": "The Championship Game"
	},
	{
		"id": "tw-gr-162",
		"t": "fixit",
		"lvl": 1,
		"a": "Independent directors from thirty countries gathered downtown this weekend to premiere projects shot on shoestring budgets. Several streaming platforms have definitely entered bidding wars to secure distribution rights before Sunday.",
		"prompt": "Fix the paragraph: find all 2 mistakes",
		"kind": "para",
		"show": "Independent directors from thirty countries gathered downtown this weekend to premiere projects shot on shoestring bugets. Several streaming platforms have definately entered bidding wars to secure distribution rights before Sunday.",
		"fixes": ["bugets → budgets", "definately → definitely"],
		"title": "The Film Festival"
	},
	{
		"id": "tw-gr-163",
		"t": "fixit",
		"lvl": 1,
		"a": "Driving north along the Pacific coastline offers some of the most breathtaking scenery in the country. Every few miles, small wooden overlooks invite travelers to take separate detours toward the cliffs below.",
		"prompt": "Fix the paragraph: find all 2 mistakes",
		"kind": "para",
		"show": "Driving north along the Pacific coastline offers some of the most breathtakeing scenery in the country. Every few miles, small wooden overlooks invite travelers to take seperate detours toward the cliffs below.",
		"fixes": ["breathtakeing → breathtaking", "seperate → separate"],
		"title": "The Coastal Road Trip"
	},
	{
		"id": "tw-gr-164",
		"t": "fixit",
		"lvl": 1,
		"a": "Months of leaked renders and online speculation ended when the company unveiled its flagship tablet on Wednesday. Early reviews noted that the steep price hike makes the device a luxury privilege rather than an everyday upgrade.",
		"prompt": "Fix the paragraph: find all 2 mistakes",
		"kind": "para",
		"show": "Months of leaked renders and online speculation ended when the company unveiled its flagship tablet on Wensday. Early reviews noted that the steep price hike makes the device a luxury privelege rather than an everyday upgrade.",
		"fixes": ["Wensday → Wednesday", "privelege → privilege"],
		"title": "The Tech Launch"
	},
	{
		"id": "tw-gr-165",
		"t": "fixit",
		"lvl": 1,
		"a": "Competitive speed chess demands total concentration, since a single lapse can erase twenty moves of careful preparation. In a bold maneuver, the younger challenger sacrificed his queen to seal a stunning checkmate.",
		"prompt": "Fix the paragraph: find all 2 mistakes",
		"kind": "para",
		"show": "Competitive speed chess demands total concentration, since a single lapse can erase twenty moves of careful preperation. In a bold manuever, the younger challenger sacrificed his queen to seal a stunning checkmate.",
		"fixes": ["preperation → preparation", "manuever → maneuver"],
		"title": "The Chess Tournament"
	},
	{
		"id": "tw-gr-166",
		"t": "fixit",
		"lvl": 1,
		"a": "In the final round of the pastry showdown, contestants had ninety minutes to construct a multi-tiered dessert from scratch. One finalist recovered from a jammed oven door with a spiced berry reduction that impressed every culinary connoisseur at the table.",
		"prompt": "Fix the paragraph: find all 2 mistakes",
		"kind": "para",
		"show": "In the final round of the pastry showdown, contestants had ninety minutes to construct a multi-tiered desert from scratch. One finalist recovered from a jammed oven door with a spiced berry reduction that impressed every culinary connoiseur at the table.",
		"fixes": ["desert → dessert", "connoiseur → connoisseur"],
		"title": "The Culinary Competition"
	},
	{
		"id": "tw-gr-167",
		"t": "fixit",
		"lvl": 3,
		"a": "Please review the attached agenda before tomorrow morning's occurrence. Make sure to confirm your attendance on the shared calendar by noon.",
		"prompt": "Fix the paragraph: how many mistakes? Find every one",
		"kind": "para",
		"show": "Please review the attached agenda, before tomorrow mornings occurence. Make sure to confirm your attendance on the shared calender by noon?",
		"fixes": [
			"no comma after agenda",
			"mornings → morning's",
			"occurence → occurrence",
			"calender → calendar",
			"noon? → noon."
		],
		"title": "The Office Memo (punctuation + spelling)"
	},
	{
		"id": "tw-gr-168",
		"t": "fixit",
		"lvl": 3,
		"a": "We arrived at the stadium early to receive better parking spaces. Even from the upper balcony, the stage lighting and acoustics were phenomenal.",
		"prompt": "Fix the paragraph: how many mistakes? Find every one",
		"kind": "para",
		"show": "We arrived at the stadium early, to recieve better parking spaces! Even from the upper balcony the stage lighting and accoustics were phenomenal.",
		"fixes": [
			"no comma after early",
			"recieve → receive",
			"! → .",
			"comma after balcony",
			"accoustics → acoustics"
		],
		"title": "The Concert Night (punctuation + spelling)"
	},
	{
		"id": "tw-gr-169",
		"t": "fixit",
		"lvl": 3,
		"a": "Start by preheating the oven to four hundred degrees on a separate rack before greasing the pan. Next, whisk the melted butter, brown sugar, and ground cinnamon in a bowl.",
		"prompt": "Fix the paragraph: how many mistakes? Find every one",
		"kind": "para",
		"show": "Start by preheating the oven to four hundred degrees on a seperate rack; before greasing the pan. Next, whisk the melted butter brown sugar and ground cinnammon in a bowl.",
		"fixes": [
			"seperate → separate",
			"no semicolon before \"before\"",
			"commas: butter, brown sugar, and",
			"cinnammon → cinnamon"
		],
		"title": "The Weekend Recipe (punctuation + spelling)"
	},
	{
		"id": "tw-gr-170",
		"t": "fixit",
		"lvl": 3,
		"a": "Our afternoon flight was grounded due to severe weather along the eastern corridor. Thankfully, the crew found a replacement aircraft that could accommodate everyone aboard.",
		"prompt": "Fix the paragraph: how many mistakes? Find every one",
		"kind": "para",
		"show": "Our afternoon flight was grounded due to severe weather along the eastern coridor? Thankfully the crew found a replacement aircraft that could accomodate everyone aboard!",
		"fixes": [
			"coridor → corridor",
			"? → .",
			"comma after Thankfully",
			"accomodate → accommodate",
			"! → ."
		],
		"title": "The Flight Delay (punctuation + spelling)"
	},
	{
		"id": "tw-gr-171",
		"t": "fixit",
		"lvl": 3,
		"a": "Every member finished reading the mystery novel ahead of Wednesday's discussion; however, nobody guessed the ending. We spent over an hour debating the author's subtle use of foreshadowing and dialogue.",
		"prompt": "Fix the paragraph: how many mistakes? Find every one",
		"kind": "para",
		"show": "Every member finished reading the mystery novel ahead of Wensday's discussion, however nobody guessed the ending. We spent over an hour debating the authors subtle use of foreshadowing and dialouge.",
		"fixes": [
			"Wensday's → Wednesday's",
			"comma splice → \"",
			"however,\"",
			"authors → author's",
			"dialouge → dialogue"
		],
		"title": "The Book Club (punctuation + spelling)"
	},
	{
		"id": "tw-gr-172",
		"t": "fixit",
		"lvl": 3,
		"a": "Warming up for ten minutes helps prevent unnecessary muscle strain during workouts, especially on leg day. Always maintain proper posture when lifting heavy weights to protect your spine.",
		"prompt": "Fix the paragraph: how many mistakes? Find every one",
		"kind": "para",
		"show": "Warming up for ten minutes helps prevent unecessary muscle strain during workouts; especially on leg day. Always maintian proper posture, when lifting heavy weights to protect your spine.",
		"fixes": [
			"unecessary → unnecessary",
			"semicolon → comma before \"especially\"",
			"maintian → maintain",
			"no comma after posture"
		],
		"title": "The Gym Routine (punctuation + spelling)"
	},
	{
		"id": "tw-gr-173",
		"t": "fixit",
		"lvl": 3,
		"a": "The downtown loft featured high ceilings, exposed brick, and a spacious balcony. However, the monthly rent did not include utilities or underground garage parking.",
		"prompt": "Fix the paragraph: how many mistakes? Find every one",
		"kind": "para",
		"show": "The downtown loft featured high ceilings exposed brick and a spatious balcony. However the monthly rent did not include utilities, or underground gaurage parking.",
		"fixes": [
			"commas: ceilings, exposed brick, and",
			"spatious → spacious",
			"comma after However",
			"no comma after utilities",
			"gaurage → garage"
		],
		"title": "The Apartment Hunt (punctuation + spelling)"
	},
	{
		"id": "tw-gr-174",
		"t": "fixit",
		"lvl": 3,
		"a": "Students spent all semester building working prototypes for the regional competition. One team designed a solar-powered filter capable of purifying muddy water.",
		"prompt": "Fix the paragraph: how many mistakes? Find every one",
		"kind": "para",
		"show": "Students spent all semester building working prototypes for the regional competiton? One team designed a solar-powered filter, capable of purifing muddy water.",
		"fixes": [
			"competiton → competition",
			"? → .",
			"no comma after filter",
			"purifing → purifying"
		],
		"title": "The Science Fair (punctuation + spelling)"
	},
	{
		"id": "tw-gr-175",
		"t": "fixit",
		"lvl": 3,
		"a": "Crews closed two lanes on the highway to repave the crumbling asphalt overnight. Flashing warnings told drivers to reduce their speed through the narrow work zone.",
		"prompt": "Fix the paragraph: how many mistakes? Find every one",
		"kind": "para",
		"show": "Crews closed two lanes on the highway to repave the crumbling asphault, overnight. Flashing warnnings told drivers to reduce their speed through the narrow work zone!",
		"fixes": [
			"asphault → asphalt",
			"no comma before overnight",
			"warnnings → warnings",
			"! → ."
		],
		"title": "The Road Construction (punctuation + spelling)"
	},
	{
		"id": "tw-gr-176",
		"t": "fixit",
		"lvl": 3,
		"a": "Collectors gathered in the main hall to bid on rare nineteenth-century paintings, which sold quickly. Security guards carefully escorted the winning buyer to complete the private transaction.",
		"prompt": "Fix the paragraph: how many mistakes? Find every one",
		"kind": "para",
		"show": "Collectors gathered in the main hall to bid on rare ninteenth-century paintings; which sold quickly. Security guards carefully escorted the winning buyer, to complete the privite transaction.",
		"fixes": [
			"ninteenth → nineteenth",
			"semicolon → comma before \"which\"",
			"no comma after buyer",
			"privite → private"
		],
		"title": "The Art Auction (punctuation + spelling)"
	},
	{
		"id": "tw-gr-177",
		"t": "fixit",
		"lvl": 2,
		"a": "Please review the attached agenda before tomorrow morning's occurrence. Make sure to confirm your attendance on the shared calendar by noon. Anyone who misses the deadline will forfeit their voting privilege for the quarter.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "Please review the attached agenda before tomorrow morning's occurence. Make sure to confirm your attendance on the shared calender by noon. Anyone who misses the deadline will forfeit their voting privelege for the quarter.",
		"fixes": [
			"occurence → occurrence",
			"calender → calendar",
			"privelege → privilege"
		],
		"title": "The Office Memo"
	},
	{
		"id": "tw-gr-178",
		"t": "fixit",
		"lvl": 2,
		"a": "We arrived at the stadium early to receive better parking spaces. Even from the upper balcony, the stage lighting and acoustics were phenomenal. By the encore, the entire crowd was singing along in complete rhythm.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "We arrived at the stadium early to recieve better parking spaces. Even from the upper balcony, the stage lighting and accoustics were phenomenal. By the encore, the entire crowd was singing along in complete rythm.",
		"fixes": [
			"recieve → receive",
			"accoustics → acoustics",
			"rythm → rhythm"
		],
		"title": "The Concert Night"
	},
	{
		"id": "tw-gr-179",
		"t": "fixit",
		"lvl": 2,
		"a": "Start by preheating the oven to four hundred degrees on a separate rack. Next, whisk the melted butter, brown sugar, and ground cinnamon in a bowl. Bake the batter for twenty minutes until the edges turn a crisp, irresistible brown.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "Start by preheating the oven to four hundred degrees on a seperate rack. Next, whisk the melted butter, brown sugar, and ground cinnammon in a bowl. Bake the batter for twenty minutes until the edges turn a crisp, irrisistible brown.",
		"fixes": [
			"seperate → separate",
			"cinnammon → cinnamon",
			"irrisistible → irresistible"
		],
		"title": "The Weekend Recipe"
	},
	{
		"id": "tw-gr-180",
		"t": "fixit",
		"lvl": 2,
		"a": "Our afternoon flight was grounded due to severe weather along the eastern corridor. Passengers waited patiently at the gate while airline agents checked every itinerary. Thankfully, the crew found a replacement aircraft that could accommodate everyone aboard.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "Our afternoon flight was grounded due to severe weather along the eastern coridor. Passengers waited patiently at the gate while airline agents checked every itinery. Thankfully, the crew found a replacement aircraft that could accomodate everyone aboard.",
		"fixes": [
			"coridor → corridor",
			"itinery → itinerary",
			"accomodate → accommodate"
		],
		"title": "The Flight Delay"
	},
	{
		"id": "tw-gr-181",
		"t": "fixit",
		"lvl": 2,
		"a": "Every member finished reading the mystery novel ahead of Wednesday's discussion. We spent over an hour debating the author's subtle use of foreshadowing and dialogue. Nobody predicted the final twist until the protagonist suffered a guilty conscience.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "Every member finished reading the mystery novel ahead of Wensday's discussion. We spent over an hour debating the author's subtle use of foreshadowing and dialouge. Nobody predicted the final twist until the protagonist suffered a guilty consience.",
		"fixes": [
			"Wensday's → Wednesday's",
			"dialouge → dialogue",
			"consience → conscience"
		],
		"title": "The Book Club"
	},
	{
		"id": "tw-gr-182",
		"t": "fixit",
		"lvl": 2,
		"a": "Warming up for ten minutes helps prevent unnecessary muscle strain during workouts. Always maintain proper posture when lifting heavy weights to protect your spine. Drinking plenty of water afterward is essential for a smooth physical recovery.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "Warming up for ten minutes helps prevent unecessary muscle strain during workouts. Always maintian proper posture when lifting heavy weights to protect your spine. Drinking plenty of water afterward is essentail for a smooth physical recovery.",
		"fixes": [
			"unecessary → unnecessary",
			"maintian → maintain",
			"essentail → essential"
		],
		"title": "The Gym Routine"
	},
	{
		"id": "tw-gr-183",
		"t": "fixit",
		"lvl": 2,
		"a": "The downtown loft featured high ceilings, exposed brick, and a spacious balcony. However, the monthly rent did not include utilities or underground garage parking. We decided to keep searching until we found a more affordable neighborhood.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "The downtown loft featured high ceilings, exposed brick, and a spatious balcony. However, the monthly rent did not include utilities or underground gaurage parking. We decided to keep searching until we found a more affordable nieghborhood.",
		"fixes": [
			"spatious → spacious",
			"gaurage → garage",
			"nieghborhood → neighborhood"
		],
		"title": "The Apartment Hunt"
	},
	{
		"id": "tw-gr-184",
		"t": "fixit",
		"lvl": 2,
		"a": "Students spent all semester building working prototypes for the regional competition. One team designed a solar-powered filter capable of purifying muddy water. Judges awarded them first place for their practical and ingenious engineering.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "Students spent all semester building working prototypes for the regional competiton. One team designed a solar-powered filter capable of purifing muddy water. Judges awarded them first place for their practical and ingenuous engineering.",
		"fixes": [
			"competiton → competition",
			"purifing → purifying",
			"ingenuous → ingenious"
		],
		"title": "The Science Fair"
	},
	{
		"id": "tw-gr-185",
		"t": "fixit",
		"lvl": 2,
		"a": "Crews closed two lanes on the highway to repave the crumbling asphalt. Flashing warnings told drivers to reduce their speed through the narrow work zone. Traffic should return to normal once the new barriers are permanently installed.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "Crews closed two lanes on the highway to repave the crumbling asphault. Flashing warnnings told drivers to reduce their speed through the narrow work zone. Traffic should return to normal once the new barriers are permanantly installed.",
		"fixes": [
			"asphault → asphalt",
			"warnnings → warnings",
			"permanantly → permanently"
		],
		"title": "The Road Construction"
	},
	{
		"id": "tw-gr-186",
		"t": "fixit",
		"lvl": 2,
		"a": "Collectors gathered in the main hall to bid on rare nineteenth-century paintings. The centerpiece canvas exceeded expectations after a fierce five-minute bidding war. Security guards carefully escorted the winning buyer to complete the private transaction.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "Collectors gathered in the main hall to bid on rare ninteenth-century paintings. The centerpiece canvas exceeded expectations after a feirce five-minute bidding war. Security guards carefully escorted the winning buyer to complete the privite transaction.",
		"fixes": [
			"ninteenth → nineteenth",
			"feirce → fierce",
			"privite → private"
		],
		"title": "The Art Auction"
	},
	{
		"id": "tw-gr-187",
		"t": "fixit",
		"lvl": 1,
		"a": "Maya invited three friends over for a sleepover. They stayed up until midnight watching scary movies. Nobody wanted to turn off the lights because of the clown.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "Maya invited three freinds over for a sleepover. They stayed up untill midnight watching scary movies. Nobody wanted to turn off the lights becuase of the clown.",
		"fixes": [
			"freinds → friends",
			"untill → until",
			"becuase → because"
		],
		"title": "The Sleepover"
	},
	{
		"id": "tw-gr-188",
		"t": "fixit",
		"lvl": 1,
		"a": "Marcus and his squad dropped into Tilted Towers. He got eleven eliminations before the storm closed in. His sister said it was luck, but he said it was skill.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "Marcus and his squad droped into Tilted Towers. He got eleven elimanations before the storm closed in. His sister said it was luck, but he said it was skil.",
		"fixes": [
			"droped → dropped",
			"elimanations → eliminations",
			"skil → skill"
		],
		"title": "The Fortnite Squad"
	},
	{
		"id": "tw-gr-189",
		"t": "fixit",
		"lvl": 1,
		"a": "School was canceled because of a huge snowstorm. We built a snowman and gave him a carrot nose. Mom made hot chocolate with tiny marshmallows.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "School was canceled becuase of a huge snowstorm. We built a snowman and gave him a carrot nose. Mom made hot choclate with tiny marshmellows.",
		"fixes": [
			"becuase → because",
			"choclate → chocolate",
			"marshmellows → marshmallows"
		],
		"title": "Snow Day"
	},
	{
		"id": "tw-gr-190",
		"t": "fixit",
		"lvl": 2,
		"a": "Jada left the family group chat on read for three hours straight. When she finally replied, she only sent a skull emoji. Mom said that was disrespectful, but Dad thought it was hilarious.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "Jada left the family group chat on read for three hours stright. When she finally replied, she only sent a skull emoji. Mom said that was disrespectfull, but Dad thought it was hilarius.",
		"fixes": [
			"stright → straight",
			"disrespectfull → disrespectful",
			"hilarius → hilarious"
		],
		"title": "The Group Chat"
	},
	{
		"id": "tw-gr-191",
		"t": "fixit",
		"lvl": 2,
		"a": "Our class raised money with a bake sale on Wednesday. The brownies sold out first, followed by the lemon bars and the chocolate-chip cookies. Next year we will definitely bake twice as much.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "Our class raised money with a bake sale on Wendsday. The brownies sold out first, followed by the lemon bars and the chocolate-chip cookys. Next year we will definatly bake twice as much.",
		"fixes": [
			"Wendsday → Wednesday",
			"cookys → cookies",
			"definatly → definitely"
		],
		"title": "The Bake Sale"
	},
	{
		"id": "tw-gr-192",
		"t": "fixit",
		"lvl": 2,
		"a": "Starting Monday, phones are not allowed at the dinner table. Anyone caught scrolling has to wash the dishes for a whole week. Marcus already lost his phone twice, and it's only Tuesday.",
		"prompt": "Fix the paragraph: find all 3 mistakes",
		"kind": "para",
		"show": "Starting Monday, phones are not aloud at the dinner table. Anyone caught scrolling has to wash the dishes for a hole week. Marcus already lost his phone twice, and its only Tuesday.",
		"fixes": [
			"aloud → allowed",
			"hole → whole",
			"its → it's"
		],
		"title": "The Phone Ban"
	},
	{
		"id": "tw-grammar-00",
		"t": "fixit",
		"lvl": 1,
		"a": "He and I",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "Me and him → He and I",
		"options": [
			"Me and him",
			"went",
			"to the store",
			"yesterday."
		],
		"wrong": "Me and him"
	},
	{
		"id": "tw-grammar-01",
		"t": "fixit",
		"lvl": 1,
		"a": "has",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "have → has",
		"options": [
			"Each of the students",
			"have",
			"finished",
			"the test."
		],
		"wrong": "have"
	},
	{
		"id": "tw-grammar-02",
		"t": "fixit",
		"lvl": 1,
		"a": "could have",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "could of → could have",
		"options": [
			"She",
			"could of",
			"won",
			"the race."
		],
		"wrong": "could of"
	},
	{
		"id": "tw-grammar-03",
		"t": "fixit",
		"lvl": 1,
		"a": "They're",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "Their → They're",
		"options": [
			"Their",
			"going",
			"to the park",
			"later."
		],
		"wrong": "Their"
	},
	{
		"id": "tw-grammar-04",
		"t": "fixit",
		"lvl": 1,
		"a": "its",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "it's → its",
		"options": [
			"The dog",
			"wagged",
			"it's",
			"tail."
		],
		"wrong": "it's"
	},
	{
		"id": "tw-grammar-05",
		"t": "fixit",
		"lvl": 2,
		"a": "were",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "was → were",
		"options": [
			"Neither the coach nor the players",
			"was",
			"happy",
			"with the call."
		],
		"wrong": "was"
	},
	{
		"id": "tw-grammar-06",
		"t": "fixit",
		"lvl": 2,
		"a": "are",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "is → are",
		"options": [
			"There",
			"is",
			"many reasons",
			"to stay."
		],
		"wrong": "is"
	},
	{
		"id": "tw-grammar-07",
		"t": "fixit",
		"lvl": 1,
		"a": "has gone",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "has went → has gone",
		"options": [
			"He",
			"has went",
			"home",
			"already."
		],
		"wrong": "has went"
	},
	{
		"id": "tw-grammar-08",
		"t": "fixit",
		"lvl": 1,
		"a": "me,",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "I, → me,",
		"options": [
			"Between you and",
			"I,",
			"this plan",
			"won't work."
		],
		"wrong": "I,"
	},
	{
		"id": "tw-grammar-09",
		"t": "fixit",
		"lvl": 1,
		"a": "saw",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "seen → saw",
		"options": [
			"I",
			"seen",
			"that movie",
			"last week."
		],
		"wrong": "seen"
	},
	{
		"id": "tw-grammar-10",
		"t": "fixit",
		"lvl": 1,
		"a": "faster",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "more faster → faster",
		"options": [
			"She",
			"runs",
			"more faster",
			"than her brother."
		],
		"wrong": "more faster"
	},
	{
		"id": "tw-grammar-11",
		"t": "fixit",
		"lvl": 1,
		"a": "fewer games",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "less games → fewer games",
		"options": [
			"The team",
			"lost",
			"less games",
			"this season."
		],
		"wrong": "less games"
	},
	{
		"id": "tw-grammar-12",
		"t": "fixit",
		"lvl": 2,
		"a": "were",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "was → were",
		"options": [
			"If I",
			"was",
			"you,",
			"I'd call her."
		],
		"wrong": "was"
	},
	{
		"id": "tw-grammar-13",
		"t": "fixit",
		"lvl": 1,
		"a": "You're",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "Your → You're",
		"options": [
			"Your",
			"the best",
			"cook",
			"in the family."
		],
		"wrong": "Your"
	},
	{
		"id": "tw-grammar-14",
		"t": "fixit",
		"lvl": 2,
		"a": "were",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "was → were",
		"options": [
			"The children",
			"was",
			"playing",
			"outside."
		],
		"wrong": "was"
	},
	{
		"id": "tw-grammar-15",
		"t": "fixit",
		"lvl": 3,
		"a": "anything.",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "nothing. → anything.",
		"options": [
			"He",
			"doesn't",
			"know",
			"nothing."
		],
		"wrong": "nothing."
	},
	{
		"id": "tw-grammar-16",
		"t": "fixit",
		"lvl": 2,
		"a": "lie",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "lay → lie",
		"options": [
			"Please",
			"lay",
			"down",
			"and rest."
		],
		"wrong": "lay"
	},
	{
		"id": "tw-grammar-17",
		"t": "fixit",
		"lvl": 2,
		"a": "is",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "are → is",
		"options": [
			"The news",
			"are",
			"on",
			"at six."
		],
		"wrong": "are"
	},
	{
		"id": "tw-grammar-18",
		"t": "fixit",
		"lvl": 1,
		"a": "gone",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "went → gone",
		"options": [
			"She",
			"should have",
			"went",
			"to bed."
		],
		"wrong": "went"
	},
	{
		"id": "tw-grammar-19",
		"t": "fixit",
		"lvl": 2,
		"a": "were",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "was → were",
		"options": [
			"We",
			"was",
			"late",
			"for church."
		],
		"wrong": "was"
	},
	{
		"id": "tw-grammar-20",
		"t": "fixit",
		"lvl": 2,
		"a": "than the cake.",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "then the cake. → than the cake.",
		"options": [
			"These cookies",
			"taste",
			"better",
			"then the cake."
		],
		"wrong": "then the cake."
	},
	{
		"id": "tw-grammar-21",
		"t": "fixit",
		"lvl": 1,
		"a": "drove",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "drived → drove",
		"options": [
			"They",
			"drived",
			"to Florida",
			"last summer."
		],
		"wrong": "drived"
	},
	{
		"id": "tw-grammar-22",
		"t": "fixit",
		"lvl": 2,
		"a": "is lying",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "is laying → is lying",
		"options": [
			"The book",
			"is laying",
			"on",
			"the table."
		],
		"wrong": "is laying"
	},
	{
		"id": "tw-grammar-23",
		"t": "fixit",
		"lvl": 1,
		"a": "well",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "good → well",
		"options": [
			"He",
			"did",
			"good",
			"on the test."
		],
		"wrong": "good"
	},
	{
		"id": "tw-grammar-24",
		"t": "fixit",
		"lvl": 2,
		"a": "Whose",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "Who's → Whose",
		"options": [
			"Who's",
			"car",
			"is parked",
			"outside?"
		],
		"wrong": "Who's"
	},
	{
		"id": "tw-grammar-25",
		"t": "fixit",
		"lvl": 1,
		"a": "It's",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "Its → It's",
		"options": [
			"Its",
			"raining",
			"again",
			"today."
		],
		"wrong": "Its"
	},
	{
		"id": "tw-grammar-26",
		"t": "fixit",
		"lvl": 2,
		"a": "was",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "were → was",
		"options": [
			"A herd of cows",
			"were",
			"blocking",
			"the road."
		],
		"wrong": "were"
	},
	{
		"id": "tw-grammar-27",
		"t": "fixit",
		"lvl": 1,
		"a": "brought",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "brung → brought",
		"options": [
			"I",
			"brung",
			"snacks",
			"for everyone."
		],
		"wrong": "brung"
	},
	{
		"id": "tw-grammar-28",
		"t": "fixit",
		"lvl": 3,
		"a": "has",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "have → has",
		"options": [
			"The price",
			"of the tickets",
			"have",
			"gone up."
		],
		"wrong": "have"
	},
	{
		"id": "tw-grammar-29",
		"t": "fixit",
		"lvl": 2,
		"a": "were",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "was → were",
		"options": [
			"You",
			"was",
			"right",
			"all along."
		],
		"wrong": "was"
	},
	{
		"id": "tw-grammar-30",
		"t": "fixit",
		"lvl": 3,
		"a": "Regardless",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "Irregardless → Regardless",
		"options": [
			"Irregardless",
			"of the rain,",
			"we",
			"played."
		],
		"wrong": "Irregardless"
	},
	{
		"id": "tw-grammar-31",
		"t": "fixit",
		"lvl": 2,
		"a": "lend",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "borrow → lend",
		"options": [
			"Could you",
			"borrow",
			"me",
			"a pencil?"
		],
		"wrong": "borrow"
	},
	{
		"id": "tw-grammar-32",
		"t": "fixit",
		"lvl": 1,
		"a": "My wife and I",
		"prompt": "Find the grammar mistake and fix it",
		"kind": "find",
		"why": "Me and my wife → My wife and I",
		"options": [
			"Me and my wife",
			"are going",
			"to Florida",
			"this summer."
		],
		"wrong": "Me and my wife"
	},
	{
		"id": "tp-wild-00",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "You're",
		"prompt": "Spotted on a birthday cake. Tap the mistake and fix it",
		"options": [
			"Happy Birthday!",
			"Your",
			"the best,",
			"Grandma!"
		],
		"wrong": "Your",
		"why": "Your → You're (you are)"
	},
	{
		"id": "tp-wild-01",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "lobsters",
		"prompt": "Spotted on a seafood sign. Tap the mistake and fix it",
		"options": [
			"Fresh",
			"lobster's",
			"served",
			"daily"
		],
		"wrong": "lobster's",
		"why": "No apostrophe for plurals"
	},
	{
		"id": "tp-wild-02",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "be there",
		"prompt": "Spotted in the family group chat. Tap the mistake and fix it",
		"options": [
			"Running late,",
			"be their",
			"in 10",
			"minutes"
		],
		"wrong": "be their",
		"why": "their → there"
	},
	{
		"id": "tp-wild-03",
		"t": "fixit",
		"kind": "find",
		"lvl": 3,
		"a": "or fewer",
		"prompt": "Spotted over the express lane. Tap the mistake and fix it",
		"options": [
			"10 items",
			"or less",
			"in this",
			"lane"
		],
		"wrong": "or less",
		"why": "Items can be counted, so fewer"
	},
	{
		"id": "tp-wild-04",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "towed",
		"prompt": "Spotted on a parking sign. Tap the mistake and fix it",
		"options": [
			"Violators",
			"will be",
			"toad",
			"at owner's expense"
		],
		"wrong": "toad",
		"why": "toad → towed"
	},
	{
		"id": "tp-wild-05",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "Have a great",
		"prompt": "Spotted outside the school. Tap the mistake and fix it",
		"options": [
			"Welcome back",
			"students!",
			"Have a grate",
			"year!"
		],
		"wrong": "Have a grate",
		"why": "grate → great"
	},
	{
		"id": "tp-wild-06",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "bread",
		"prompt": "Spotted in the bakery window. Tap the mistake and fix it",
		"options": [
			"Fresh",
			"bred",
			"baked",
			"every morning"
		],
		"wrong": "bred",
		"why": "bred → bread"
	},
	{
		"id": "tp-wild-07",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "Don't",
		"prompt": "Spotted in a text from Mom. Tap the mistake and fix it",
		"options": [
			"Dont",
			"forget",
			"to take",
			"the chicken out"
		],
		"wrong": "Dont",
		"why": "Don't needs its apostrophe"
	},
	{
		"id": "tp-wild-08",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "dessert",
		"prompt": "Spotted on a diner menu. Tap the mistake and fix it",
		"options": [
			"Free",
			"desert",
			"with",
			"every meal"
		],
		"wrong": "desert",
		"why": "A desert is sand; dessert is sweet"
	},
	{
		"id": "tp-wild-09",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "half off!",
		"prompt": "Spotted on a yard sale sign. Tap the mistake and fix it",
		"options": [
			"Yard sale",
			"Saturday.",
			"Everything",
			"half of!"
		],
		"wrong": "half of!",
		"why": "of → off"
	},
	{
		"id": "tp-wild-10",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "appointment needed",
		"prompt": "Spotted in the barbershop window. Tap the mistake and fix it",
		"options": [
			"Walk-ins",
			"welcome.",
			"No",
			"apointment needed"
		],
		"wrong": "apointment needed",
		"why": "appointment has two p's"
	},
	{
		"id": "tp-wild-11",
		"t": "fixit",
		"kind": "find",
		"lvl": 2,
		"a": "February 1",
		"prompt": "Spotted on a wedding invitation. Tap the mistake and fix it",
		"options": [
			"Please",
			"RSVP",
			"by",
			"Febuary 1"
		],
		"wrong": "Febuary 1",
		"why": "February has an r after the b"
	},
	{
		"id": "tp-wild-12",
		"t": "fixit",
		"kind": "find",
		"lvl": 2,
		"a": "within.",
		"prompt": "Spotted on a help-wanted sign. Tap the mistake and fix it",
		"options": [
			"Now hiring.",
			"Apply",
			"with in.",
			"Ask for Tina."
		],
		"wrong": "with in.",
		"why": "within is one word"
	},
	{
		"id": "tp-wild-13",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "leftovers?",
		"prompt": "Spotted on a note on the fridge. Tap the mistake and fix it",
		"options": [
			"Who",
			"ate",
			"my",
			"leftover's?"
		],
		"wrong": "leftover's?",
		"why": "No apostrophe for plurals"
	},
	{
		"id": "tp-wild-14",
		"t": "fixit",
		"kind": "find",
		"lvl": 2,
		"a": "equipment",
		"prompt": "Spotted on the gym wall. Tap the mistake and fix it",
		"options": [
			"Please",
			"wipe down",
			"equiptment",
			"after use"
		],
		"wrong": "equiptment",
		"why": "There's no t in the middle of equipment"
	},
	{
		"id": "tp-wild-15",
		"t": "fixit",
		"kind": "find",
		"lvl": 2,
		"a": "prescriptions",
		"prompt": "Spotted at the pharmacy counter. Tap the mistake and fix it",
		"options": [
			"Drop off",
			"perscriptions",
			"at the",
			"back counter"
		],
		"wrong": "perscriptions",
		"why": "pre-, not per-"
	},
	{
		"id": "tp-wild-16",
		"t": "fixit",
		"kind": "find",
		"lvl": 2,
		"a": "Could have",
		"prompt": "Spotted in a Facebook post. Tap the mistake and fix it",
		"options": [
			"Could of",
			"been",
			"worse,",
			"honestly."
		],
		"wrong": "Could of",
		"why": "could have (could've), never could of"
	},
	{
		"id": "tp-wild-17",
		"t": "fixit",
		"kind": "find",
		"lvl": 2,
		"a": "embarrassed",
		"prompt": "Spotted in a text. Tap the mistake and fix it",
		"options": [
			"Lol",
			"I'm",
			"so",
			"embarassed"
		],
		"wrong": "embarassed",
		"why": "Two r's and two s's"
	},
	{
		"id": "tp-wild-18",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "friendly.",
		"prompt": "Spotted on a lost-cat flyer. Tap the mistake and fix it",
		"options": [
			"Lost cat.",
			"Very",
			"freindly.",
			"Call 555-0101."
		],
		"wrong": "freindly.",
		"why": "i before e in friend"
	},
	{
		"id": "tp-wild-19",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "diving",
		"prompt": "Spotted at the pool. Tap the mistake and fix it",
		"options": [
			"No",
			"diveing",
			"in the",
			"shallow end"
		],
		"wrong": "diveing",
		"why": "Drop the e before -ing"
	},
	{
		"id": "tp-wild-20",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "sandwich",
		"prompt": "Spotted on a sandwich shop sign. Tap the mistake and fix it",
		"options": [
			"Try our",
			"famous",
			"chicken",
			"sandwhich"
		],
		"wrong": "sandwhich",
		"why": "sandwich has one h"
	},
	{
		"id": "tp-wild-21",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "Congratulations,",
		"prompt": "Spotted on a graduation banner. Tap the mistake and fix it",
		"options": [
			"Congradulations,",
			"Class of",
			"2026!",
			"We're proud"
		],
		"wrong": "Congradulations,",
		"why": "Congratulations has a t, not a d"
	},
	{
		"id": "tp-wild-22",
		"t": "fixit",
		"kind": "find",
		"lvl": 2,
		"a": "receipt",
		"prompt": "Spotted in a work email. Tap the mistake and fix it",
		"options": [
			"Please",
			"see",
			"attached",
			"recipt"
		],
		"wrong": "recipt",
		"why": "receipt keeps its silent p"
	},
	{
		"id": "tp-wild-23",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "your new place!",
		"prompt": "Spotted in a text. Tap the mistake and fix it",
		"options": [
			"Can't",
			"wait",
			"to see",
			"you're new place!"
		],
		"wrong": "you're new place!",
		"why": "you're → your"
	},
	{
		"id": "tp-wild-24",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "the holidays.",
		"prompt": "Spotted on a shop door. Tap the mistake and fix it",
		"options": [
			"Closed",
			"for",
			"the holiday's.",
			"See you Monday."
		],
		"wrong": "the holiday's.",
		"why": "No apostrophe for plurals"
	},
	{
		"id": "tp-wild-25",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "Quiet",
		"prompt": "Spotted in the library. Tap the mistake and fix it",
		"options": [
			"Quite",
			"please,",
			"people",
			"are reading"
		],
		"wrong": "Quite",
		"why": "quite → quiet"
	},
	{
		"id": "tp-wild-26",
		"t": "fixit",
		"kind": "find",
		"lvl": 2,
		"a": "locs",
		"prompt": "Spotted on a salon menu. Tap the mistake and fix it",
		"options": [
			"Braids,",
			"twists",
			"and",
			"loc's"
		],
		"wrong": "loc's",
		"why": "No apostrophe for plurals"
	},
	{
		"id": "tp-wild-27",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "your",
		"prompt": "Spotted on a cookout invite. Tap the mistake and fix it",
		"options": [
			"Bring",
			"you're",
			"own",
			"chairs!"
		],
		"wrong": "you're",
		"why": "you're → your"
	},
	{
		"id": "tp-wild-28",
		"t": "fixit",
		"kind": "find",
		"lvl": 2,
		"a": "accepted!",
		"prompt": "Spotted on a car lot banner. Tap the mistake and fix it",
		"options": [
			"No credit?",
			"No problem!",
			"Everyone",
			"excepted!"
		],
		"wrong": "excepted!",
		"why": "except leaves out; accept takes in"
	},
	{
		"id": "tp-wild-29",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "on Tuesdays",
		"prompt": "Spotted on a restaurant board. Tap the mistake and fix it",
		"options": [
			"Kids",
			"eat",
			"free",
			"on Tuesday's"
		],
		"wrong": "on Tuesday's",
		"why": "No apostrophe for plurals"
	},
	{
		"id": "tp-wild-30",
		"t": "fixit",
		"kind": "find",
		"lvl": 1,
		"a": "There",
		"prompt": "Spotted on a school flyer. Tap the mistake and fix it",
		"options": [
			"Their",
			"is no",
			"school",
			"on Friday"
		],
		"wrong": "Their",
		"why": "Their → There"
	},
	{
		"id": "tp-wild-31",
		"t": "fixit",
		"kind": "find",
		"lvl": 2,
		"a": "lose",
		"prompt": "Spotted at the ticket booth. Tap the mistake and fix it",
		"options": [
			"Please",
			"do not",
			"loose",
			"your ticket"
		],
		"wrong": "loose",
		"why": "loose means not tight; lose means misplace"
	}
];
// src/games/grammar/rules.ts
var GS_TYPES = [
	{
		id: "fixit",
		title: "Grammar Fix",
		icon: "📝"
	},
	{
		id: "colloc",
		title: "Finish the Phrase",
		icon: "🧷"
	},
	{
		id: "spot",
		title: "Spot the Mistake",
		icon: "🔎"
	},
	{
		id: "spell",
		title: "Fix the Spelling",
		icon: "✏️"
	}
];
var byId = new Map(GS_QUESTIONS.map((q) => [q.id, q]));
var norm = (a) => a.toLowerCase().replace(/[^a-z0-9]/g, "");
var half = (v) => Math.round(v / 2 / 50) * 50;
var cardOf = (s) => byId.get(s.card);
var val = (s) => cardOf(s).lvl * 200 * (s.final ? 2 : 1);
var ids = (s) => Array.from({ length: s.n }, (_, i) => i);
var eligible = (s) => ids(s).filter((i) => !s.locked[i] && (!s.lead || s.lead.includes(i)));
var inHead = (s, now) => s.aim !== null && s.hs > 0 && s.timer.total - pcLeft(s.timer, now) < s.hs * 1e3;
/** Points for a partial paragraph answer that found k of the mistakes. */
var partialValue = (s, k, seat) => {
	const c = cardOf(s);
	const base = s.stealing ? half(val(s)) : val(s);
	return Math.round(base * k / (c.fixes?.length ?? 1) / 50) * 50 * (s.powerNow[seat] ? 2 : 1);
};
function pickLevel(s) {
	if (s.mode === "matched") {
		const lv = s.sideLvl;
		if (lv.every((v) => v === lv[0])) return {
			lvl: lv[0],
			aim: null,
			rot: s.rot
		};
		const aim = s.rot % s.n;
		return {
			lvl: lv[aim],
			aim,
			rot: s.rot + 1
		};
	}
	if (s.mode === "adaptive") return {
		lvl: s.adaptive?.level ?? 1,
		aim: null,
		rot: s.rot
	};
	if (s.mode === "climb") {
		const f = s.q / Math.max(1, s.cap);
		return {
			lvl: f < 1 / 3 ? 1 : f < 2 / 3 ? 2 : 3,
			aim: null,
			rot: s.rot
		};
	}
	return {
		lvl: Number(s.mode) || 2,
		aim: null,
		rot: s.rot
	};
}
/** The original draw: rotate through the chosen types, at the level (or one either side), never an answer twice. */
function drawCard(s, lvl, rng) {
	let typeQ = [...s.typeQ];
	const ok = (x, t, L) => x.t === t && x.lvl === L && !s.usedAns.includes(norm(x.a));
	for (let tries = 0; tries < s.types.length * 2; tries++) {
		if (!typeQ.length) typeQ = shuffle$2([...s.types], rng);
		const t = typeQ.shift();
		for (const L of [
			lvl,
			lvl - 1,
			lvl + 1
		].filter((v) => v >= 1 && v <= 3)) {
			const pool = GS_QUESTIONS.filter((x) => ok(x, t, L));
			if (pool.length) return {
				q: pool[Math.floor(rng() * pool.length)],
				typeQ
			};
		}
	}
	const any = GS_QUESTIONS.filter((x) => s.types.includes(x.t));
	return {
		q: any[Math.floor(rng() * any.length)],
		typeQ
	};
}
function load$1(s, rng) {
	const L = pickLevel(s);
	const aim = s.lead ? null : L.aim;
	const { q, typeQ } = drawCard(s, L.lvl, rng);
	const nq = s.q + 1;
	return {
		...s,
		rot: L.rot,
		typeQ,
		usedAns: [...s.usedAns, norm(q.a)],
		card: q.id,
		aim,
		buzzer: null,
		stealing: false,
		result: null,
		locked: s.scores.map(() => false),
		powerNow: s.scores.map(() => false),
		timer: pcMake(s.shot * 1e3),
		steal: pcMake(s.stealSec * 1e3),
		atimer: pcMake(Math.max(1, s.ans) * 1e3),
		q: nq,
		final: !s.sudden && nq === s.cap && s.cap > 3,
		phase: "ready",
		hsDone: false
	};
}
function createState$9(n, opts, ctx) {
	const players = Math.max(2, Math.min(3, n));
	const types = opts.types?.length ? opts.types : GS_TYPES.map((t) => t.id);
	return load$1({
		n: players,
		cap: opts.cap ?? 16,
		shot: opts.shot ?? 25,
		hs: opts.hs ?? 3,
		ans: opts.ans ?? 15,
		stealSec: opts.stealSec ?? 10,
		mode: opts.mode ?? "matched",
		adaptive: opts.mode === "adaptive" ? initialAdaptive : void 0,
		types,
		sideLvl: Array.from({ length: players }, (_, i) => opts.levels?.[i] ?? 3),
		rot: Math.floor(ctx.rng() * players),
		scores: Array(players).fill(0),
		log: [],
		power: Array(players).fill(opts.power ?? 1),
		powerNow: Array(players).fill(false),
		q: 0,
		typeQ: [],
		usedAns: [],
		sudden: false,
		lead: null,
		card: GS_QUESTIONS[0].id,
		aim: null,
		final: false,
		phase: "ready",
		buzzer: null,
		stealing: false,
		locked: Array(players).fill(false),
		result: null,
		hsDone: false,
		timer: pcMake(1),
		steal: pcMake(1),
		atimer: pcMake(1),
		winner: null,
		notice: ""
	}, ctx.rng);
}
function act$1(state, a, ctx) {
	const { now, rng } = ctx;
	let s = {
		...state,
		notice: a.kind === "tick" ? state.notice : ""
	};
	const sounds = [];
	const done = (ok = true) => ({
		state: ok ? s : state,
		ok,
		sounds: ok ? sounds : []
	});
	const nm = (i) => ctx.names?.[i] ?? `Player ${i + 1}`;
	const c = cardOf(s);
	const track = (seat, correct) => {
		if (s.adaptive && !ctx.computerSeats?.includes(seat)) s = {
			...s,
			adaptive: adapt(s.adaptive, correct)
		};
	};
	const award = (i, n, label) => {
		s = {
			...s,
			scores: s.scores.map((v, j) => j === i ? v + n : v),
			log: [...s.log, {
				who: i,
				n,
				label
			}]
		};
	};
	const settle = (who, text) => {
		s = {
			...s,
			timer: pcStop(s.timer, now),
			steal: pcStop(s.steal, now),
			atimer: pcStop(s.atimer, now),
			result: {
				who,
				text
			},
			phase: "result"
		};
	};
	/** Right (+1) or wrong (-1) for player i, in the points mode. */
	const pull = (i, dir, label) => {
		const v = val(s);
		const n = (dir > 0 ? s.stealing ? half(v) : v : -half(v)) * (s.powerNow[i] ? 2 : 1);
		award(i, n, (s.powerNow[i] ? "double down · " : "") + label);
		if (s.sudden && dir > 0) s = {
			...s,
			winner: i
		};
	};
	const afterMiss = () => {
		if (s.winner !== null) return settle(null, "Sudden death decided.");
		if (eligible(s).length) {
			s = {
				...s,
				stealing: true,
				buzzer: null,
				steal: pcStart(pcMake(s.stealSec * 1e3), now),
				phase: "steal"
			};
			return;
		}
		settle(null, "Nobody got it.");
	};
	switch (a.kind) {
		case "tick":
			if (s.phase === "live" && pcRunning(s.timer)) {
				if (s.aim !== null && s.hs > 0 && !s.hsDone && !inHead(s, now)) {
					s = {
						...s,
						hsDone: true
					};
					sounds.push("level");
					return done();
				}
				if (pcDone(s.timer, now)) {
					sounds.push("lockout");
					settle(null, "Time's up. Nobody buzzed.");
					return done();
				}
			}
			if (s.phase === "steal" && pcRunning(s.steal) && pcDone(s.steal, now)) {
				sounds.push("lockout");
				settle(null, "No steal.");
				return done();
			}
			if (s.phase === "answer" && s.ans > 0 && pcRunning(s.atimer) && pcDone(s.atimer, now)) {
				const r = act$1(s, {
					kind: "wrong",
					auto: true
				}, ctx);
				return {
					...r,
					state: {
						...r.state,
						notice: "Out of time to answer: counted as wrong."
					}
				};
			}
			return done(false);
		case "setLevel":
			if (s.mode !== "matched" || s.q !== 1 || s.phase !== "ready" || a.seat >= s.n || a.lvl < 1 || a.lvl > 3) return done(false);
			s = load$1({
				...s,
				sideLvl: s.sideLvl.map((v, j) => j === a.seat ? a.lvl : v),
				q: 0,
				usedAns: [],
				rot: s.aim !== null ? s.rot - 1 : s.rot,
				power: s.power.map((p, j) => p + (s.powerNow[j] ? 1 : 0))
			}, rng);
			return done();
		case "power": {
			const i = a.seat;
			if (s.phase !== "ready" || s.powerNow[i] || (s.power[i] ?? 0) <= 0 || s.lead) return done(false);
			s = {
				...s,
				powerNow: s.powerNow.map((v, j) => j === i ? true : v),
				power: s.power.map((v, j) => j === i ? v - 1 : v)
			};
			sounds.push("cash");
			return done();
		}
		case "unpower": {
			const i = a.seat;
			if (s.phase !== "ready" || !s.powerNow[i]) return done(false);
			s = {
				...s,
				powerNow: s.powerNow.map((v, j) => j === i ? false : v),
				power: s.power.map((v, j) => j === i ? v + 1 : v)
			};
			return done();
		}
		case "space":
		case "next":
			if (s.phase === "ready") {
				s = {
					...s,
					hsDone: false,
					timer: pcStart(s.timer, now),
					phase: "live"
				};
				sounds.push("reveal");
				return done();
			}
			if (s.phase === "live" && a.kind === "space") {
				s = {
					...s,
					timer: pcStop(s.timer, now),
					phase: "paused"
				};
				return done();
			}
			if (s.phase === "paused") {
				s = {
					...s,
					timer: pcStart(s.timer, now),
					phase: "live"
				};
				return done();
			}
			if (s.phase === "steal" && a.kind === "space") {
				s = {
					...s,
					steal: pcRunning(s.steal) ? pcStop(s.steal, now) : pcStart(s.steal, now)
				};
				return done();
			}
			if (s.phase === "answer" && a.kind === "space" && s.ans > 0) {
				s = {
					...s,
					atimer: pcRunning(s.atimer) ? pcStop(s.atimer, now) : pcStart(s.atimer, now)
				};
				return done();
			}
			if (s.phase === "result") {
				if (s.winner !== null) {
					s = {
						...s,
						phase: "done"
					};
					sounds.push("fanfare");
					return done();
				}
				if (!s.sudden && s.q >= s.cap) {
					const best = Math.max(...s.scores);
					const lead = ids(s).filter((i) => s.scores[i] === best);
					if (lead.length === 1) {
						s = {
							...s,
							phase: "done",
							winner: lead[0]
						};
						sounds.push("fanfare");
						return done();
					}
					s = {
						...s,
						sudden: true,
						lead
					};
					sounds.push("drumroll");
					s = load$1(s, rng);
					s = {
						...s,
						notice: "Tied at the top! Sudden death: first right answer wins."
					};
					return done();
				}
				s = load$1(s, rng);
				return done();
			}
			return done(false);
		case "buzz": {
			const i = a.seat;
			if (i >= s.n) return done(false);
			if (!eligible(s).includes(i)) {
				if (/^(live|paused|steal)$/.test(s.phase)) s = {
					...s,
					notice: `${nm(i)} is locked out of this one.`
				};
				return {
					state: s,
					ok: false,
					sounds: []
				};
			}
			if (s.phase === "live" || s.phase === "paused") {
				if (s.phase === "live" && inHead(s, now) && i !== s.aim) {
					s = {
						...s,
						notice: `${nm(i)} buzzed during ${nm(s.aim)}'s head start. Not counted: wait for the GO.`
					};
					return {
						state: s,
						ok: false,
						sounds: []
					};
				}
				s = {
					...s,
					timer: pcStop(s.timer, now)
				};
			} else if (s.phase === "steal") s = {
				...s,
				steal: pcStop(s.steal, now)
			};
			else return done(false);
			s = {
				...s,
				buzzer: i,
				phase: "answer",
				atimer: s.ans > 0 ? pcStart(pcMake(s.ans * 1e3), now) : s.atimer
			};
			sounds.push("buzz");
			return done();
		}
		case "correct": {
			if (s.phase !== "answer" || s.buzzer === null) return done(false);
			const i = s.buzzer;
			s = {
				...s,
				atimer: pcStop(s.atimer, now)
			};
			track(i, true);
			pull(i, 1, (s.stealing ? "steal · " : "") + c.a);
			sounds.push(s.winner === i ? "fanfare" : s.stealing ? "cash" : "correct");
			settle(i, s.stealing ? "steals it!" : "got it!");
			return done();
		}
		case "wrong": {
			if (s.phase !== "answer" || s.buzzer === null) return done(false);
			const i = s.buzzer;
			s = {
				...s,
				atimer: pcStop(s.atimer, now)
			};
			track(i, false);
			if (!s.sudden) pull(i, -1, s.stealing ? "wrong steal" : "wrong answer" + (a.auto ? " (time)" : ""));
			sounds.push("wrong");
			s = {
				...s,
				locked: s.locked.map((v, j) => j === i ? true : v),
				buzzer: null
			};
			afterMiss();
			return done();
		}
		case "partial": {
			if (s.phase !== "answer" || s.buzzer === null || !c.fixes) return done(false);
			const i = s.buzzer;
			const k = Math.max(1, Math.min(c.fixes.length - 1, Math.floor(a.found)));
			const n = partialValue(s, k, i);
			s = {
				...s,
				atimer: pcStop(s.atimer, now)
			};
			award(i, n, `found ${k} of ${c.fixes.length}${s.powerNow[i] ? " · double down" : ""}`);
			sounds.push("correct");
			settle(i, `found ${k} of ${c.fixes.length}`);
			return done();
		}
		case "giveup":
			if (!/^(live|paused|steal)$/.test(s.phase)) return done(false);
			settle(null, "Answer revealed. Nobody scores.");
			return done();
		case "skip":
			if (s.phase !== "ready") return done(false);
			s = {
				...load$1({
					...s,
					rot: s.mode === "matched" && s.aim !== null ? s.rot - 1 : s.rot,
					q: s.q - 1,
					usedAns: s.usedAns.slice(0, -1),
					power: s.power.map((p, j) => p + (s.powerNow[j] ? 1 : 0))
				}, rng),
				notice: "Swapped for a new question."
			};
			return done();
	}
}
// src/games/grammar/room.ts
var GSR_READY_MS = 6e3;
var GSR_LEVELS_MS = 2e4;
var GSR_RESULT_MS = 7e3;
/**
* Time to answer once buzzed: typing a paragraph takes longer than tapping a word. A paragraph gets
* 40 seconds plus 3 a word (90 to 180 seconds), from its length only: the number of mistakes stays
* hidden, as the card intends.
*/
function answerMs(q) {
	if (q.kind === "para") return Math.min(18e4, Math.max(9e4, 4e4 + 3e3 * (q.show ?? "").trim().split(/\s+/).length));
	if (q.kind === "rw" || q.t === "spot") return 45e3;
	if (q.t === "colloc") return 15e3;
	return 3e4;
}
function step$1(s, a, rng, events) {
	const r = act$1(s.g, a, {
		rng,
		now: 0,
		names: s.names,
		computerSeats: s.computerSeats
	});
	if (!r.ok) throw new Error(r.state.notice || "Not now.");
	for (const sound of r.sounds) events.push({ kind: sound });
	const g = r.state;
	const result = g.phase === "done" && g.winner !== null ? {
		kind: "won",
		winners: [g.winner]
	} : { kind: "playing" };
	if (result.kind === "won") events.push({
		kind: "win",
		winners: result.winners
	});
	return {
		...s,
		g,
		result
	};
}
var headStart = (g) => g.phase === "live" && g.aim !== null && g.hs > 0 && !g.hsDone;
function setupRoom$1(players, o, rng) {
	const names = Array.from({ length: players }, (_, i) => o.names?.[i] ?? `Player ${i + 1}`);
	return {
		g: createState$9(players, {
			cap: o.cap,
			mode: o.mode,
			shot: o.timerOn === false ? 86400 : 25,
			hs: 3,
			ans: 0,
			stealSec: o.timerOn === false ? 86400 : 10
		}, {
			rng,
			now: 0,
			names
		}),
		names,
		computerSeats: o.computerSeats,
		tried: null,
		result: { kind: "playing" }
	};
}
function canMove$2(s, seat) {
	if (s.result.kind !== "playing" || seat >= s.g.n) return false;
	const g = s.g;
	if (g.phase === "ready") return true;
	if (g.phase === "answer") return g.buzzer === seat;
	if (g.phase === "live") return eligible(g).includes(seat) && (!headStart(g) || g.aim === seat);
	if (g.phase === "steal") return eligible(g).includes(seat);
	return false;
}
/** A short line of what the player answered, for everyone to see at the result. */
function said(q, a) {
	if (a.kind === "right") return "“It’s right”";
	if (a.kind === "text") return a.text.slice(0, 140);
	if (a.kind === "pick") return [q.options?.[a.i], a.text].filter(Boolean).join(" → ").slice(0, 140);
	return a.edits.length ? `${a.edits.length} fix${a.edits.length === 1 ? "" : "es"}` : "no fixes";
}
function applyMove$11(state, seat, move, rng) {
	if (!canMove$2(state, seat)) throw new Error(state.g.locked[seat] ? "You are locked out of this one." : "Not now.");
	const events = [];
	const g = state.g;
	switch (move?.kind) {
		case "power":
		case "unpower":
			if (g.phase !== "ready") throw new Error("Double Down is chosen before the question shows.");
			return {
				state: step$1(state, {
					kind: move.kind,
					seat
				}, rng, events),
				events
			};
		case "level":
			if (g.phase !== "ready") throw new Error("Levels are set before the first question.");
			return {
				state: step$1(state, {
					kind: "setLevel",
					seat,
					lvl: Number(move.lvl)
				}, rng, events),
				events
			};
		case "buzz":
			if (g.phase !== "live" && g.phase !== "steal") throw new Error("Not now.");
			return {
				state: {
					...step$1(state, {
						kind: "buzz",
						seat
					}, rng, events),
					tried: null
				},
				events
			};
		case "answer": {
			if (g.phase !== "answer" || g.buzzer !== seat) throw new Error("Buzz first.");
			const q = cardOf(g);
			const answer = move.answer;
			if (!answer || typeof answer !== "object") throw new Error("Answer missing.");
			const verdict = judge(q, answer);
			return {
				state: {
					...step$1(state, verdict.kind === "right" ? { kind: "correct" } : verdict.kind === "partial" ? {
						kind: "partial",
						found: verdict.found
					} : { kind: "wrong" }, rng, events),
					tried: {
						seat,
						verdict,
						said: said(q, answer)
					}
				},
				events
			};
		}
	}
	throw new Error("Unknown move.");
}
function onTimeout$8(state, rng = Math.random) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	const g = state.g;
	switch (g.phase) {
		case "ready": return {
			state: step$1(state, { kind: "space" }, rng, events),
			events
		};
		case "live":
			if (headStart(g)) {
				events.push({ kind: "level" });
				return {
					state: {
						...state,
						g: {
							...g,
							hsDone: true,
							timer: {
								...g.timer,
								left: g.timer.total - g.hs * 1e3
							}
						}
					},
					events
				};
			}
			return {
				state: step$1({
					...state,
					g: {
						...g,
						timer: {
							...g.timer,
							left: 0
						}
					}
				}, { kind: "tick" }, rng, events),
				events
			};
		case "steal": return {
			state: step$1({
				...state,
				g: {
					...g,
					steal: {
						...g.steal,
						left: 0
					}
				}
			}, { kind: "tick" }, rng, events),
			events
		};
		case "answer": {
			const seat = g.buzzer;
			return {
				state: {
					...step$1(state, {
						kind: "wrong",
						auto: true
					}, rng, events),
					tried: {
						seat,
						verdict: { kind: "wrong" },
						said: ""
					}
				},
				events
			};
		}
		case "result": return {
			state: {
				...step$1(state, { kind: "next" }, rng, events),
				tried: null
			},
			events
		};
		default: return {
			state,
			events
		};
	}
}
var turnKey$1 = (s) => `${s.g.q}:${s.g.sudden}:${s.g.phase}:${s.g.hsDone}:${s.g.buzzer}:${s.g.locked.filter(Boolean).length}`;
function turnMs$1(s) {
	const g = s.g;
	switch (g.phase) {
		case "ready": return g.mode === "matched" && g.q === 1 && !g.sudden ? GSR_LEVELS_MS : GSR_READY_MS;
		case "live":
			if (headStart(g)) return g.hs * 1e3;
			return (g.shot - (g.aim !== null ? g.hs : 0)) * 1e3;
		case "steal": return g.stealSec * 1e3;
		case "answer": return g.shot === 86400 ? g.shot * 1e3 : answerMs(s.q ?? cardOf(g));
		default: return GSR_RESULT_MS;
	}
}
function currentSeat$1(s) {
	if (s.result.kind !== "playing") return null;
	const g = s.g;
	if (g.phase === "answer") return g.buzzer;
	if (headStart(g)) return g.aim;
	if (g.phase === "live" || g.phase === "steal") {
		const computer = s.computerSeats?.find((seat) => canMove$2(s, seat));
		if (computer !== void 0) return computer;
	}
	if (g.aim !== null && g.phase === "ready" && !s.computerSeats?.includes(g.aim)) return g.aim;
	const human = s.names.findIndex((_, seat) => !s.computerSeats?.includes(seat));
	return human < 0 ? null : human;
}
/**
* Phones never get the answer before the result: the card is sent as openCard shows it, and the
* engine's card id and used-answer list stay on the server. The whole card comes back at the result.
*/
function redactGrammar(s) {
	const g = s.g;
	const q = cardOf(g);
	const open = g.phase === "result" || g.phase === "done";
	const tried = !open && s.tried ? {
		...s.tried,
		said: ""
	} : s.tried;
	return {
		...s,
		tried,
		q: open ? q : openCard(q),
		g: {
			...g,
			card: "",
			usedAns: []
		}
	};
}
function botAnswer(q, correct) {
	if (q.kind === "para") return {
		kind: "edits",
		edits: correct ? [{
			at: tokens(q.show ?? "").map((_, i) => i),
			text: q.a
		}] : []
	};
	if (q.options) {
		const right = q.options.indexOf(q.t === "colloc" ? q.a : q.wrong ?? "");
		return {
			kind: "pick",
			i: correct ? right : (right + 1) % q.options.length,
			text: correct && q.t !== "colloc" ? q.a : void 0
		};
	}
	if (q.kind === "rw" && (correct ? q.show === q.a : q.show !== q.a)) return { kind: "right" };
	return {
		kind: "text",
		text: correct ? q.a : q.show === q.a || q.t === "spot" ? "" : q.show ?? ""
	};
}
var grammarRoomRules = {
	id: "grammar",
	minPlayers: 2,
	maxPlayers: 6,
	setup: (players, options, rng) => setupRoom$1(players, options ?? {}, rng),
	currentSeat: currentSeat$1,
	canMove: canMove$2,
	turnKey: turnKey$1,
	turnMs: turnMs$1,
	legalMoves: (s, seat) => {
		if (!canMove$2(s, seat)) return [];
		if (s.g.phase === "ready") return !s.g.lead && s.g.power[seat] > 0 && !s.g.powerNow[seat] ? [{ kind: "power" }] : [];
		if (s.g.phase === "answer") return [{
			kind: "answer",
			answer: {
				kind: "text",
				text: ""
			}
		}];
		return [{ kind: "buzz" }];
	},
	applyMove: (s, seat, move, rng) => applyMove$11(s, seat, move, rng),
	onTimeout: (s) => onTimeout$8(s),
	status: (s) => s.result,
	computerDelayMs: (s) => s.g.phase === "answer" ? 2600 : headStart(s.g) ? 2300 : s.g.mode === "3" ? 5500 : 8200,
	chooseMove: (s, _seat, _level, rng) => {
		if (s.g.phase !== "answer") return { kind: "buzz" };
		const q = cardOf(s.g);
		const accuracy = s.g.mode === "3" ? .82 : s.g.mode === "adaptive" ? .48 + (s.g.adaptive?.level ?? 1) * .1 : .65;
		return {
			kind: "answer",
			answer: botAnswer(q, rng() < accuracy - .08 * (q.lvl - 1))
		};
	}
};
// src/games/memoryvault/library.ts
var categories = [
	{
		id: "animals",
		title: "Animals",
		icon: "🐘",
		pack: "p-animals"
	},
	{
		id: "landmarks",
		title: "Landmarks",
		icon: "🏛",
		pack: "p-landmarks"
	},
	{
		id: "food",
		title: "Food",
		icon: "🍎",
		pack: "p-food"
	},
	{
		id: "everyday",
		title: "Everyday things",
		icon: "🧩",
		pack: "p-stuff"
	},
	{
		id: "flags",
		title: "Flags",
		icon: "🚩",
		pack: "p-flags"
	}
];
var MV_CATS = categories.map(({ id, title, icon, pack }) => ({
	id,
	title,
	icon,
	n: PICTURE_PACKS[pack][2].length
}));
/** [category, picture ref, name] */
var MV_CARDS = categories.flatMap(({ id, pack }) => PICTURE_PACKS[pack][2].map(([name], index) => [
	id,
	`${pack}/${index}`,
	name
]));
// src/games/memoryvault/rules.ts
var MV_TYPES = {
	missing: {
		v: 200,
		title: "What's missing?",
		ask: "One picture is gone and the rest moved. Name the missing one."
	},
	square: {
		v: 400,
		title: "What was in the glowing square?",
		ask: "Name the picture that was in the glowing square."
	},
	swap: {
		v: 600,
		title: "Two pictures swapped!",
		ask: "Two pictures traded places. Name both."
	}
};
var CATS = MV_CATS.filter((c) => c.n >= 12).map((c) => c.id);
function draw(pool, k, rng) {
	return shuffle$2([...pool], rng).slice(0, k);
}
function makeCard$1(type, rng) {
	const cat = CATS[Math.floor(rng() * CATS.length)];
	let pics = draw(MV_CARDS.filter((c) => c[0] === cat), 9, rng);
	if (pics.length < 9) pics = pics.concat(draw(MV_CARDS.filter((c) => c[0] !== "flags" && !pics.includes(c)), 9 - pics.length, rng));
	const k = Math.floor(rng() * 9);
	const k2 = (k + 1 + Math.floor(rng() * 8)) % 9;
	const card = {
		type,
		cat,
		pics,
		k,
		k2
	};
	if (type === "missing") card.perm = shuffle$2(Array.from({ length: 9 }, (_, i) => i).filter((i) => i !== k), rng);
	return card;
}
var valueOf = (s) => MV_TYPES[s.cur.type].v;
function load(s, rng) {
	const cur = makeCard$1(s.sudden ? "square" : s.types[s.idx], rng);
	return {
		...s,
		cur,
		timer: pcMake(s.study * 1e3),
		buzz: null,
		locked: s.scores.map((_, i) => s.sudden && s.lead ? !s.lead.includes(i) : false),
		steal: false,
		won: null,
		resumeTo: null,
		phase: "ready"
	};
}
function createState$8(n, opts, ctx) {
	const players = Math.max(2, Math.min(3, n));
	const count = opts.cards ?? 9;
	const order = [
		"missing",
		"square",
		"swap"
	];
	return load({
		n: players,
		types: Array.from({ length: count }, (_, i) => order[Math.min(2, Math.floor(i * 3 / count))]),
		idx: 0,
		study: opts.study ?? 15,
		sec: opts.sec ?? 20,
		sudden: false,
		lead: null,
		scores: Array(players).fill(0),
		log: [],
		cur: makeCard$1("missing", ctx.rng),
		phase: "ready",
		resumeTo: null,
		timer: pcMake(1),
		buzz: null,
		locked: Array(players).fill(false),
		steal: false,
		won: null,
		winner: null,
		notice: ""
	}, ctx.rng);
}
function act(state, a, ctx) {
	const { now, rng } = ctx;
	let s = {
		...state,
		notice: a.kind === "tick" ? state.notice : ""
	};
	const sounds = [];
	const done = (ok = true) => ({
		state: ok ? s : state,
		ok,
		sounds: ok ? sounds : []
	});
	const v = valueOf(s);
	const award = (i, n, label) => {
		s = {
			...s,
			scores: s.scores.map((x, j) => j === i ? x + n : x),
			log: [...s.log, {
				who: i,
				n,
				label
			}]
		};
	};
	const toReveal = (msg) => {
		s = {
			...s,
			timer: pcStop(s.timer, now),
			phase: "reveal",
			notice: msg ?? s.notice
		};
	};
	switch (a.kind) {
		case "tick":
			if (s.phase === "study" && pcDone(s.timer, now)) {
				s = {
					...s,
					timer: pcStart(pcMake(s.sec * 1e3), now),
					phase: "quiz"
				};
				sounds.push("rewind");
				return done();
			}
			if (s.phase === "quiz" && pcRunning(s.timer) && pcDone(s.timer, now)) {
				toReveal("Time! Nobody got it.");
				sounds.push("buzz");
				return done();
			}
			return done(false);
		case "space":
		case "next":
			if (s.phase === "ready") {
				s = {
					...s,
					timer: pcStart(s.timer, now),
					phase: "study"
				};
				sounds.push("whoosh");
				return done();
			}
			if ((s.phase === "study" || s.phase === "quiz") && a.kind === "space") {
				s = {
					...s,
					timer: pcStop(s.timer, now),
					resumeTo: s.phase,
					phase: "paused"
				};
				return done();
			}
			if (s.phase === "paused") {
				s = {
					...s,
					timer: pcStart(s.timer, now),
					phase: s.resumeTo ?? "quiz"
				};
				return done();
			}
			if (s.phase === "reveal" && a.kind === "next") {
				if (s.sudden) {
					if (s.won !== null) {
						s = {
							...s,
							phase: "done",
							winner: s.won
						};
						return done();
					}
					s = load(s, rng);
					return done();
				}
				const idx = s.idx + 1;
				s = {
					...s,
					idx
				};
				if (idx >= s.types.length) {
					const best = Math.max(...s.scores);
					const lead = s.scores.map((_, i) => i).filter((i) => s.scores[i] === best);
					if (lead.length === 1) {
						s = {
							...s,
							phase: "done",
							winner: lead[0]
						};
						sounds.push("fanfare");
						return done();
					}
					s = {
						...s,
						sudden: true,
						lead
					};
					sounds.push("drumroll");
					s = {
						...load(s, rng),
						notice: "Tied! Sudden death: first right answer wins the match."
					};
					return done();
				}
				s = load(s, rng);
				return done();
			}
			return done(false);
		case "buzz": {
			const i = a.seat;
			if (i >= s.n || !(s.phase === "quiz" || s.phase === "paused" && s.resumeTo === "quiz") || s.locked[i]) return done(false);
			s = {
				...s,
				timer: pcStop(s.timer, now),
				buzz: i,
				phase: "buzz"
			};
			sounds.push("buzz");
			return done();
		}
		case "correct":
			if (s.phase !== "buzz" || s.buzz === null) return done(false);
			award(s.buzz, s.steal ? v / 2 : v, `${s.steal ? "steal" : "right"} · ${MV_TYPES[s.cur.type].title}`);
			s = {
				...s,
				won: s.buzz
			};
			toReveal();
			sounds.push("correct");
			if (s.sudden) {
				s = {
					...s,
					phase: "done",
					winner: s.won
				};
				sounds.push("fanfare");
			}
			return done();
		case "wrong": {
			if (s.phase !== "buzz" || s.buzz === null) return done(false);
			award(s.buzz, -v / 2, s.steal ? "wrong steal" : "wrong");
			const locked = s.locked.map((x, j) => j === s.buzz ? true : x);
			s = {
				...s,
				locked
			};
			sounds.push("wrong");
			if (locked.every(Boolean)) {
				s = {
					...s,
					buzz: null
				};
				toReveal("Everyone missed it.");
				return done();
			}
			s = {
				...s,
				steal: true,
				buzz: null,
				timer: pcStart(s.timer, now),
				phase: "quiz"
			};
			return done();
		}
	}
}
// src/games/memoryvault/room.ts
var MVR_READY_MS = 4e3;
var MVR_ANSWER_MS = 25e3;
var MVR_REVEAL_MS = 6e3;
function oneName(guess, name, others) {
	const g = norm$1(guess);
	const a = norm$1(name);
	if (!g || !a) return false;
	if (g === a || g.replace(/ /g, "") === a.replace(/ /g, "")) return true;
	if (a.length >= 5 && editDistance$1(g, a) <= (a.length >= 10 ? 2 : 1)) return true;
	const words = a.split(" ").filter((w) => w.length >= 4);
	return [words[0], words[words.length - 1]].filter(Boolean).some((w) => (g === w || w.length >= 6 && editDistance$1(g, w) <= 1) && !others.some((o) => norm$1(o).split(" ").includes(w)));
}
/** Is the typed answer right for this card? For a swap, both names in any order. */
function isRightAnswer(c, text) {
	const names = c.pics.map((p) => p[2]);
	const others = (i) => names.filter((_, j) => j !== i);
	if (c.type !== "swap") return oneName(text, names[c.k], others(c.k));
	const parts = String(text).split(/\s*(?:,|&|\+|\band\b|\/)\s*/i).map((x) => x.trim()).filter(Boolean);
	if (parts.length < 2) return false;
	const hit = (i) => parts.some((p) => oneName(p, names[i], others(i)));
	return hit(c.k) && hit(c.k2);
}
function step(s, a, rng, events) {
	const r = act(s.g, a, {
		rng,
		now: 0
	});
	if (!r.ok) throw new Error("Not now.");
	for (const sound of r.sounds) events.push({ kind: sound });
	const g = r.state;
	const result = g.phase === "done" && g.winner !== null ? {
		kind: "won",
		winners: [g.winner]
	} : { kind: "playing" };
	if (result.kind === "won") events.push({
		kind: "win",
		winners: result.winners
	});
	return {
		...s,
		g,
		result
	};
}
/** The engine's own clock is not used in a room: the server's is. A run-out is forced through it. */
var expire = (g) => ({
	...g,
	timer: {
		...g.timer,
		left: 0
	}
});
var restart = (g, ms) => ({
	...g,
	timer: {
		total: ms,
		left: ms,
		at: 0
	}
});
function setupRoom(players, o, rng) {
	const sec = 20;
	return {
		g: createState$8(players, {
			cards: o.cards,
			study: o.study,
			sec
		}, {
			rng,
			now: 0
		}),
		sec,
		tried: null,
		result: { kind: "playing" }
	};
}
function canMove$1(s, seat) {
	if (s.result.kind !== "playing") return false;
	if (s.g.phase === "buzz") return s.g.buzz === seat;
	return s.g.phase === "quiz" && !s.g.locked[seat];
}
function applyMove$10(state, seat, move, rng) {
	if (!canMove$1(state, seat)) throw new Error(state.g.locked[seat] ? "You are out for this card." : "Not now.");
	const events = [];
	if (move?.kind === "buzz") {
		if (state.g.phase !== "quiz") throw new Error("Not now.");
		return {
			state: {
				...step(state, {
					kind: "buzz",
					seat
				}, rng, events),
				tried: null
			},
			events
		};
	}
	if (move?.kind === "answer") {
		if (state.g.phase !== "buzz" || state.g.buzz !== seat) throw new Error("Buzz first.");
		const text = String(move.text ?? "").slice(0, 80);
		const right = isRightAnswer(state.g.cur, text);
		let s = {
			...step(state, { kind: right ? "correct" : "wrong" }, rng, events),
			tried: {
				seat,
				text,
				ok: right
			}
		};
		if (s.g.phase === "quiz") s = {
			...s,
			g: restart(s.g, s.sec * 1e3)
		};
		return {
			state: s,
			events
		};
	}
	throw new Error("Unknown move.");
}
function onTimeout$7(state, rng = Math.random) {
	if (state.result.kind !== "playing") return {
		state,
		events: []
	};
	const events = [];
	const g = state.g;
	switch (g.phase) {
		case "ready": return {
			state: step(state, { kind: "space" }, rng, events),
			events
		};
		case "study":
		case "quiz": return {
			state: {
				...step({
					...state,
					g: expire(g)
				}, { kind: "tick" }, rng, events),
				tried: null
			},
			events
		};
		case "buzz": {
			let s = {
				...step(state, { kind: "wrong" }, rng, events),
				tried: {
					seat: g.buzz,
					text: "",
					ok: false
				}
			};
			if (s.g.phase === "quiz") s = {
				...s,
				g: restart(s.g, s.sec * 1e3)
			};
			return {
				state: s,
				events
			};
		}
		case "reveal": return {
			state: {
				...step(state, { kind: "next" }, rng, events),
				tried: null
			},
			events
		};
		default: return {
			state,
			events
		};
	}
}
var turnKey = (s) => `${s.g.idx}:${s.g.sudden}:${s.g.phase}:${s.g.buzz}:${s.g.locked.filter(Boolean).length}`;
function turnMs(s) {
	switch (s.g.phase) {
		case "ready": return MVR_READY_MS;
		case "study": return s.g.study * 1e3;
		case "quiz": return s.sec * 1e3;
		case "buzz": return MVR_ANSWER_MS;
		default: return MVR_REVEAL_MS;
	}
}
function currentSeat(s) {
	if (s.result.kind !== "playing") return null;
	if (s.g.phase === "buzz") return s.g.buzz;
	return Math.max(0, s.g.locked.findIndex((l) => !l));
}
/** What the closed vault shows. */
function cellsOf$1(c) {
	if (c.type === "missing") return [...c.perm.map((i) => ({ pic: c.pics[i] })), {
		blank: "?",
		ask: true
	}];
	if (c.type === "square") return c.pics.map((_, i) => i === c.k ? {
		blank: "?",
		ask: true
	} : { blank: String(i + 1) });
	const pos = [...c.pics];
	[pos[c.k], pos[c.k2]] = [pos[c.k2], pos[c.k]];
	return pos.map((pic) => ({ pic }));
}
/**
* Phones never learn the answer early. Before the vault closes they get the nine pictures only (not
* which square will be asked about). While it is closed they get only what the test shows. The whole card comes back at the reveal.
*/
function redactMemoryVault(s) {
	const c = s.g.cur;
	if (s.g.phase === "ready" || s.g.phase === "study") return {
		...s,
		g: {
			...s.g,
			cur: {
				...c,
				k: -1,
				k2: -1,
				perm: void 0
			}
		}
	};
	if (s.g.phase !== "quiz" && s.g.phase !== "buzz") return s;
	return {
		...s,
		cells: cellsOf$1(c),
		g: {
			...s.g,
			cur: {
				...c,
				pics: [],
				k: -1,
				k2: -1,
				perm: void 0
			}
		}
	};
}
var memoryVaultRoomRules = {
	id: "memoryvault",
	minPlayers: 2,
	maxPlayers: 6,
	setup: (players, options, rng) => setupRoom(players, options ?? {}, rng),
	currentSeat,
	canMove: canMove$1,
	turnKey,
	turnMs,
	legalMoves: (s, seat) => canMove$1(s, seat) ? [s.g.phase === "buzz" ? {
		kind: "answer",
		text: ""
	} : { kind: "buzz" }] : [],
	applyMove: (s, seat, move, rng) => applyMove$10(s, seat, move, rng),
	onTimeout: (s) => onTimeout$7(s),
	status: (s) => s.result,
	chooseMove: () => {
		throw new Error("Memory Vault rooms are people only.");
	}
};
// src/games/hangman/words.ts
/** Balloon Pop words: single words, A–Z only, family friendly. */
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
	if (players < 2 || players > 4) throw new Error("Balloon Pop needs 2–4 players");
	const rounds = HANGMAN_ROUNDS.includes(options.rounds) ? options.rounds : 3;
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
	if (players < 2 || players > 8) throw new Error("Bingo needs 2–8 players");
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
	maxPlayers: 8,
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
var pips = (t) => t.split("-").map(Number);
var total$1 = (h) => h.reduce((n, t) => n + pips(t)[0] + pips(t)[1], 0);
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
	return out;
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
	const counts = s.hands.map(total$1);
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
		leftPlays: 0,
		mustOpen: null,
		lastHand,
		turn: lead
	}, lead, events, rng);
}
function createState$5(players, options, rng) {
	if (players < 2 || players > 4) throw new Error("Dominoes needs 2–4 players");
	const target = DOMINO_TARGETS.includes(options.target) ? options.target : 6;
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
		leftPlays: 0,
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
	const leftPlays = (state.leftPlays ?? 0) + (e && move.end === "L" ? 1 : 0);
	const s = {
		...state,
		hands,
		line,
		slams,
		mustOpen: null,
		passes: 0,
		leftPlays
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
		const otherEnd = e ? e[m.end === "L" ? 1 : 0] : x;
		const future = level === "expert" ? 2 * holds(open, m.tile) + 3 * holds(otherEnd, m.tile) : 0;
		return x + y + (isDouble(m.tile) ? 4 : 0) + holds(open, m.tile) * 3 + future;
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
/**
* How long a room waits after a tie: three face-down cards per tied player
* land, then a short beat. The computer and the turn clock wait this long.
*/
function warDealPause(tied) {
	return 600 + tied * 3 * 450;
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
	if (sure.length && level !== "expert") return sure[randomInt(rng, sure.length)];
	const pool = sure.length ? sure : moves;
	const count = (r) => s.hands[seat].filter((c) => rankOf$1(c) === r).length;
	const score = (m) => {
		const lastAsk = [...s.log].reverse().find((entry) => entry.target === m.target && entry.rank === m.rank);
		const stale = level === "expert" && !sure.length && lastAsk && s.log.indexOf(lastAsk) >= s.log.length - s.hands.length;
		return count(m.rank) * 10 + s.hands[m.target].length - (stale ? 25 : 0);
	};
	const best = Math.max(...pool.map(score));
	const top = pool.filter((m) => score(m) === best);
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
function moveValue(s, seat, p, expert = false) {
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
	if (expert) {
		const contacts = neighbours(s.size, p).filter((n) => s.board[n] === seat).length;
		v += mine.liberties.size === 2 ? -6 : Math.min(mine.liberties.size, 7);
		if (contacts > 1 && mine.liberties.size > 2) v += 4;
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
		const v = moveValue(s, seat, p, level === "expert") + rng() * .5;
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
function evaluate(s, colour, m, expert = false) {
	const cells = cellsOf(m);
	const board = s.board.slice();
	for (const i of cells) board[i] = colour;
	const after = {
		...s,
		board,
		remaining: s.remaining.map((r, c) => c === colour ? r.map((v, p) => p === m.piece ? false : v) : r)
	};
	const mine = anchors(after, colour).length - anchors(s, colour).length;
	let blocked = 0;
	for (let c = 0; c < s.colours; c++) {
		if (c === colour || s.out[c] || s.seatOf[c] === s.seatOf[colour]) continue;
		const set = new Set(anchors(s, c));
		blocked += cells.filter((i) => set.has(i)).length;
		if (expert) blocked += Math.max(0, set.size - anchors(after, c).length);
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
			const v = evaluate(s, colour, m, level === "expert") + rng() * .3;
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
	if (level !== "simple" && ok.nil && nilSafe(hand)) return {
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
function planCard(s, seat, expert = false) {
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
		const trumpsLeft = expert ? [...unseen(s, seat)].filter(isTrump).length : 0;
		if (expert && need > 1 && trumpsLeft > 0) {
			const boss = legal.find((c) => isTrump(c) && isBoss(s, seat, c));
			if (boss) return {
				card: boss,
				why: "Draw outstanding trumps before cashing your strongest side suits."
			};
		}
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
	if (level !== "simple") return {
		kind: "play",
		card: planCard(s, seat, level === "expert").card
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
function wordPool(packId) {
	if (packId === "art") return ART_WORDS;
	if (packId === "mix") return [.../* @__PURE__ */ new Set([...ART_WORDS, ...PACKS$1.flatMap((p) => p.words)])];
	return PACKS$1.find((p) => p.id === packId)?.words ?? ART_WORDS;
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
/** The 3-2-1 before the clock starts; nobody draws or guesses during it. */
var COUNTDOWN_MS = 3e3;
/** Round counts players can pick. */
var ROUND_CHOICES = [
	10,
	12,
	15
];
/** The default: 10 rounds for two players, 12 for more. */
function defaultRounds(players) {
	return players <= 2 ? 10 : 12;
}
/** The difficulty a round aims for: easy in the first third, medium in the middle, hard at the end, one step easier after two misses. */
function targetTier(round, totalRounds, misses = 0) {
	const part = round / Math.max(1, totalRounds);
	return Math.max(1, (part <= 1 / 3 ? 1 : part <= 2 / 3 ? 2 : 3) - (misses >= 2 ? 1 : 0));
}
/** Moves the best word for this round to the front: the target tier, else the closest easier one, else anything. Order is otherwise kept. */
function pickFor(deck, tier, seen = []) {
	const old = new Set(seen);
	const fresh = deck.some((w) => !old.has(promptKey(w)));
	for (const t of [
		tier,
		tier - 1,
		tier - 2,
		tier + 1,
		tier + 2
	]) {
		const i = deck.findIndex((w) => tierOf(w) === t && (!fresh || !old.has(promptKey(w))));
		if (i >= 0) return [
			deck[i],
			...deck.slice(0, i),
			...deck.slice(i + 1)
		];
	}
	return deck.slice();
}
function issuedPrompts(s) {
	return s.promptHistory ?? [promptKey(s.word)];
}
function recordPrompt(history, word) {
	const key = promptKey(word);
	return [...history.filter((seen) => seen !== key), key];
}
function createGame(players, words, rng, turnsEach = 2, history = [], rounds) {
	const unique = uniquePrompts(words);
	const totalRounds = rounds ?? players * turnsEach;
	if (unique.length < totalRounds) throw new Error(`Need at least ${totalRounds} words`);
	const lastIssued = new Map(history.map((key, index) => [key, index]));
	const order = (word) => lastIssued.get(promptKey(word)) ?? -1;
	const deck = pickFor(shuffle$2(unique, rng).sort((a, b) => order(a) - order(b)), targetTier(1, totalRounds), history);
	return {
		players,
		deck: deck.slice(1),
		promptHistory: recordPrompt(history, deck[0]),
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
/** Same word, allowing a simple plural either way: kite/kites, box/boxes, ladybug/ladybugs, puppy/puppies. */
function samePlural(a, b) {
	const forms = (w) => [
		w,
		w + "s",
		w + "es",
		w.endsWith("y") ? w.slice(0, -1) + "ies" : w
	];
	return forms(a).includes(b) || forms(b).includes(a);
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
	if (samePlural(g, w)) return "yes";
	if ((ALIASES[word.trim()] ?? []).some((a) => samePlural(g, normalize(a)))) return "yes";
	const dist = editDistance(g, w);
	if (w.length >= 6 && dist === 1) return "yes";
	if (dist <= 2 && w.length >= 4) return "close";
	return "no";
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
	if (s.correct.length > 0) return s;
	const quick = typeof s.startedAt === "number" && now - s.startedAt <= 15e3;
	const points = 10 + (quick ? 5 : 0);
	const drawer = 5 + (quick ? 5 : 0);
	const scores = s.scores.slice();
	scores[seat] += points;
	scores[s.drawer] += drawer;
	return endRound({
		...s,
		scores,
		correct: [{
			seat,
			at: now,
			points,
			drawer,
			quick
		}]
	}, "first-guess");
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
	const misses = s.correct.length > 0 ? 0 : (s.misses ?? 0) + 1;
	const deck = pickFor(s.deck, targetTier(s.round + 1, s.totalRounds, misses), issuedPrompts(s));
	return {
		...s,
		misses,
		round: s.round + 1,
		drawer: (s.drawer + 1) % s.players,
		word: deck[0],
		promptHistory: recordPrompt(issuedPrompts(s), deck[0]),
		deck: deck.slice(1),
		phase: "reveal",
		correct: [],
		startedAt: null,
		ended: null
	};
}
function canSkipWord(s) {
	return s.phase === "reveal" && s.deck.length > s.totalRounds - s.round;
}
/** Issued prompts, including skips, stay out of the deck for the rest of the match. */
function skipWord(s) {
	if (!canSkipWord(s)) return s;
	const [word, ...deck] = pickFor(s.deck, tierOf(s.word), issuedPrompts(s));
	return {
		...s,
		word,
		deck,
		promptHistory: recordPrompt(issuedPrompts(s), word)
	};
}
function winners(s) {
	const best = Math.max(...s.scores);
	return s.scores.flatMap((v, i) => v === best ? [i] : []);
}
var INK_IDS = INKS.map((i) => i.id);
var BRUSH_WIDTHS = BRUSHES.map((b) => b.width);
/** Custom words stay on one screen. Use the default pack for unsupported room selections. */
function sketchRoomOptions(variant, promptHistory, rounds) {
	const pack = sketchPackId(variant);
	const validPack = pack !== void 0 && (pack === "mix" || SKETCH_PACKS.some((p) => p.id === pack));
	const n = Number(rounds);
	return {
		pack: validPack ? pack : EVERYDAY_ID,
		...promptHistory ? { promptHistory } : {},
		...ROUND_CHOICES.includes(n) ? { rounds: n } : {}
	};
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
			...createGame(players, wordsFor(sketchRoomOptions(options.pack).pack), rng, void 0, options.promptHistory, options.rounds ?? defaultRounds(players)),
			...newRound()
		};
	},
	currentSeat(s) {
		return s.phase === "over" ? null : s.drawer;
	},
	canMove(s, seat) {
		if (s.phase === "over" || seat < 0 || seat >= s.players) return false;
		return s.phase === "drawing" || s.phase === "roundEnd" || seat === s.drawer;
	},
	turnKey(s) {
		return `${s.round}:${s.phase}`;
	},
	legalMoves(s, seat) {
		if (s.phase === "reveal" && seat === s.drawer) return s.skipped || !canSkipWord(s) ? [{ type: "start" }] : [{ type: "start" }, { type: "skip" }];
		if (s.phase === "drawing") return seat === s.drawer ? [
			{ type: "undo" },
			{ type: "clear" },
			{ type: "giveUp" }
		] : [{
			type: "guess",
			text: ""
		}];
		if (s.phase === "roundEnd") return [{ type: "next" }];
		return [];
	},
	applyMove(s, seat, move, _rng, ctx) {
		const now = ctx?.now ?? 0;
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
						endsAt: null,
						startedAt: now + COUNTDOWN_MS
					},
					events: [{
						kind: "start",
						seat
					}]
				};
			case "skip":
				if (!drawer || s.skipped || !canSkipWord(s)) bad();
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
				const r = guess(s, seat, text, ctx?.now ?? (s.startedAt ?? 0) + 6e4);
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
				const events = [{
					kind: item.kind,
					seat
				}];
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
				if (s.phase !== "roundEnd") bad();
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
	onTimeout(s, _seat, now) {
		if (s.phase === "reveal") return {
			state: {
				...s,
				phase: "drawing",
				endsAt: null,
				startedAt: (now ?? 0) + COUNTDOWN_MS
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
	const { promptHistory: _history, ...visible } = s;
	return {
		...visible,
		deck: [],
		word: open ? s.word : "",
		shape: blanks(s.word),
		skipAvailable: seat === s.drawer && canSkipWord(s)
	};
}
var ITEMS = [
	"P",
	"C",
	"N",
	"B"
];
var emptyCounts = () => ({
	P: 0,
	C: 0,
	N: 0,
	B: 0
});
var total = (counts) => ITEMS.reduce((n, item) => n + counts[item], 0);
function start(puzzle) {
	const palette = puzzle.palette ?? ITEMS;
	const remap = (item) => palette[ITEMS.indexOf(item)];
	return {
		board: puzzle.rows.flatMap((row) => [...row]).map(remap),
		needs: puzzle.seats.map((seat) => {
			const counts = emptyCounts();
			for (const item of seat) counts[remap(item)]++;
			return counts;
		}),
		movesLeft: puzzle.moves,
		rng: puzzle.seed >>> 0,
		palette
	};
}
function status(state) {
	if (state.needs.every((need) => total(need) === 0)) return "won";
	return state.movesLeft === 0 ? "lost" : "playing";
}
function lineIndices(slide, size = 5) {
	return Array.from({ length: size }, (_, i) => slide.axis === "row" ? slide.line * size + i : i * size + slide.line);
}
function shifted(board, slide) {
	const next = [...board];
	const size = Math.sqrt(board.length);
	const line = lineIndices(slide, size);
	line.forEach((index, i) => {
		next[line[(i + slide.delta + size) % size]] = board[index];
	});
	return next;
}
function matches(board) {
	return matchInfo(board).matched;
}
function matchInfo(board) {
	const size = Math.sqrt(board.length);
	let longest = 0;
	const found = /* @__PURE__ */ new Set();
	function scan(line) {
		let first = 0;
		for (let end = 1; end <= line.length; end++) {
			const item = board[line[first]];
			if (end < line.length && board[line[end]] === item) continue;
			if (item && end - first >= 3) {
				longest = Math.max(longest, end - first);
				line.slice(first, end).forEach((index) => found.add(index));
			}
			first = end;
		}
	}
	for (let line = 0; line < size; line++) {
		scan(lineIndices({
			axis: "row",
			line
		}, size));
		scan(lineIndices({
			axis: "column",
			line
		}, size));
	}
	return {
		matched: [...found].sort((a, b) => a - b),
		longest
	};
}
/** Refill at the top. New tiles don't create matches on insertion. Cascades come from pieces settling. */
function refill(board, cleared, state) {
	const size = Math.sqrt(board.length);
	const gone = new Set(cleared);
	const filled = Array(board.length).fill(null);
	const drops = {};
	let rng = state.rng;
	for (let col = 0; col < size; col++) {
		let dest = size - 1;
		for (let row = size - 1; row >= 0; row--) {
			const from = row * size + col;
			if (gone.has(from)) continue;
			const to = dest * size + col;
			filled[to] = board[from];
			if (row !== dest) drops[to] = dest - row;
			dest--;
		}
		for (let row = dest; row >= 0; row--) drops[row * size + col] = dest + 1;
	}
	for (let index = 0; index < filled.length; index++) {
		if (filled[index] !== null) continue;
		rng = Math.imul(rng, 1664525) + 0x3c6ef35f >>> 0;
		const offset = (rng >>> 16) % ITEMS.length;
		for (let k = 0; k < ITEMS.length; k++) {
			filled[index] = state.palette[(offset + k) % ITEMS.length];
			if (!matches(filled).includes(index)) break;
		}
	}
	return {
		board: filled,
		drops,
		rng
	};
}
function takeTurn(state, slide, { unlimited = false } = {}) {
	const size = Math.sqrt(state.board.length);
	if (status(state) !== "playing" || !Number.isInteger(slide.line) || slide.line < 0 || slide.line >= size || Math.abs(slide.delta) !== 1 || slide.axis !== "row" && slide.axis !== "column") return null;
	const moved = shifted(state.board, slide);
	if (moved.every((item, i) => item === state.board[i])) return null;
	let next = {
		...state,
		board: moved,
		movesLeft: unlimited ? state.movesLeft : state.movesLeft - 1
	};
	const cascades = [];
	while (cascades.length < 12) {
		const { matched, longest } = matchInfo(next.board);
		if (!matched.length) break;
		const needs = next.needs.map((seat) => ({ ...seat }));
		for (const cell of matched) {
			const item = next.board[cell];
			const ready = needs.find((seat) => seat[item] > 0);
			if (ready) ready[item]--;
		}
		const { board, drops, rng } = refill(next.board, matched, next);
		cascades.push({
			matched,
			longest,
			board,
			drops,
			needs
		});
		next = {
			...next,
			board,
			needs,
			rng
		};
		if (status(next) === "won") break;
	}
	return {
		moved,
		cascades,
		next
	};
}
// src/games/settable/dashPuzzles.ts
var DASH_PUZZLES = [
	{
		rows: [
			"BPBBCC",
			"NBPCPP",
			"CNNBPP",
			"CNCBBN",
			"NBNPNC",
			"BBPPCB"
		],
		seats: ["CB", "BN"],
		seed: 0xfeb5ccd
	},
	{
		rows: [
			"PBBPNB",
			"CCNNCB",
			"PPCBPC",
			"NCPCBC",
			"NBBCNB",
			"PNNPNN"
		],
		seats: ["PNN", "CCB"],
		seed: 403523442
	},
	{
		rows: [
			"PPNCNP",
			"BPPBCP",
			"NCPBBN",
			"PCNCPB",
			"NBPBBN",
			"PCCBCP"
		],
		seats: ["NCCP", "PCCB"],
		seed: 0xcdbaf03e
	},
	{
		rows: [
			"PBPNBC",
			"PNNCCB",
			"CNCNNB",
			"PCBCBN",
			"NPNBNC",
			"CPCBBN"
		],
		seats: ["PPP", "PBB"],
		seed: 0xc68ca304
	},
	{
		rows: [
			"PCCNNB",
			"BCBNCB",
			"CPCBBN",
			"BBNNBB",
			"CCBPPC",
			"NCCPPB"
		],
		seats: ["PPPPB", "BCCB"],
		seed: 0x8771a6bf
	},
	{
		rows: [
			"CNCCNC",
			"BCCBNP",
			"CPBNPP",
			"CNPNCN",
			"BCCBPB",
			"NPPNPB"
		],
		seats: ["NNNNCC", "CCPPB"],
		seed: 375846709
	},
	{
		rows: [
			"BPPBPP",
			"PNNPBP",
			"CBPCBB",
			"BBCNPC",
			"BCNCBC",
			"CBBCCP"
		],
		seats: ["CP", "PB"],
		seed: 0xc6e8fa36
	},
	{
		rows: [
			"BCBPPN",
			"NCNPBP",
			"PNBBCC",
			"CPCPCC",
			"CCNBNP",
			"BPBPNP"
		],
		seats: ["BCC", "CC"],
		seed: 0x9556d581
	},
	{
		rows: [
			"PPNNPC",
			"NNCBNB",
			"BNPBCP",
			"NCPCBN",
			"PBCPCN",
			"CCBBCP"
		],
		seats: ["PPPPNN", "NNNNB"],
		seed: 854819799
	},
	{
		rows: [
			"NNBNPP",
			"NPNCBN",
			"BNCBPC",
			"BBCNBB",
			"CPPBBC",
			"BNPPCB"
		],
		seats: ["CB", "BN"],
		seed: 0x44d27198
	},
	{
		rows: [
			"NNBPPB",
			"BBCNNB",
			"CNNBPN",
			"CNCBNP",
			"BPNPNP",
			"CCNCPN"
		],
		seats: ["PPPPN", "NNNN"],
		seed: 0xb61e1cdf
	},
	{
		rows: [
			"PPNPCB",
			"PPBBCP",
			"NCPNBB",
			"NPPCBC",
			"BCBPNP",
			"PCNPBN"
		],
		seats: ["CCCCPP", "BBBBP"],
		seed: 0x831046a3
	},
	{
		rows: [
			"CNNCBN",
			"BBCCBN",
			"PPNBPP",
			"PCBCCP",
			"CCPPNN",
			"PNNPPC"
		],
		seats: ["PPPP", "CCC"],
		seed: 34561651
	},
	{
		rows: [
			"CBNBNP",
			"BPCNNC",
			"BCNPPN",
			"NNBPCP",
			"CPCCBN",
			"NPCCBC"
		],
		seats: ["PPPPC", "CBBN"],
		seed: 899988187
	},
	{
		rows: [
			"PCNNBP",
			"BNPNBP",
			"NBBPCN",
			"NBBPNB",
			"CCNCNC",
			"PNBPCC"
		],
		seats: ["BBBBC", "CNNNN"],
		seed: 737081800
	},
	{
		rows: [
			"BBNBPC",
			"PCNCCB",
			"PNBPPN",
			"CPNPPN",
			"NNCCNC",
			"PCCNPN"
		],
		seats: ["NNNN", "NCC"],
		seed: 917479025
	}
];
var need = (entry) => entry.seats.join("").length;
var RANKED = [...DASH_PUZZLES].sort((a, b) => need(a) - need(b) || a.seed - b.seed);
/** Tables get harder as a race goes on: three easy, three medium, then the hardest half on repeat. */
var TIERS = [
	RANKED.slice(0, 4),
	RANKED.slice(4, 8),
	RANKED.slice(8)
];
var TIER_START = [
	0,
	3,
	6
];
function dashTier(index) {
	return index >= TIER_START[2] ? 2 : index >= TIER_START[1] ? 1 : 0;
}
function dashPuzzle(seed, index) {
	const tier = dashTier(index);
	const pool = TIERS[tier];
	const local = index - TIER_START[tier];
	const cycle = Math.floor(local / pool.length);
	const rng = seededRng(seed ^ Math.imul(tier * 1009 + cycle + 1, 0x9e3779b1));
	const order = shuffle$2(pool, rng);
	return {
		...order[local % order.length],
		title: `Table ${index + 1}`,
		moves: 1,
		palette: shuffle$2(ITEMS, rng)
	};
}
// src/games/settable/dashRules.ts
var DASH_DURATION_MS = 6e4;
var DASH_ROOM_COUNTDOWN_MS = 6e3;
function createDash(players, seed, startsAt) {
	const table = start(dashPuzzle(seed, 0));
	return {
		seed,
		startsAt,
		players: Array.from({ length: players }, () => ({
			table,
			goals: table.needs,
			sequence: 0,
			deadline: startsAt + DASH_DURATION_MS,
			finished: false,
			tables: 0,
			points: 0,
			streak: 0,
			bestStreak: 0
		}))
	};
}
function dashBonus(longest) {
	return longest >= 6 ? 30 : longest === 5 ? 15 : longest === 4 ? 10 : 0;
}
function dashStatus(race) {
	if (race.players.some((player) => !player.finished)) return { kind: "playing" };
	const best = [...race.players].sort(compareDash)[0];
	return {
		kind: "won",
		winners: race.players.flatMap((player, seat) => compareDash(player, best) === 0 ? [seat] : [])
	};
}
function compareDash(a, b) {
	return b.tables - a.tables || b.points - a.points;
}
function dashView(race, seat) {
	return {
		startsAt: race.startsAt,
		player: seat === null ? null : race.players[seat] ?? null,
		standings: race.players.map(({ deadline, finished, tables, points, streak, bestStreak }) => ({
			deadline,
			finished,
			tables,
			points,
			streak,
			bestStreak
		}))
	};
}
function expireDash(race, now) {
	return {
		...race,
		players: race.players.map((player) => !player.finished && now >= player.deadline ? {
			...player,
			finished: true
		} : player)
	};
}
function validSlide(slide) {
	return !!slide && (slide.axis === "row" || slide.axis === "column") && Number.isInteger(slide.line) && slide.line >= 0 && slide.line < 6 && (slide.delta === 1 || slide.delta === -1);
}
function changesDashBoard(board, slide) {
	return shifted(board, slide).some((item, index) => item !== board[index]);
}
function playDash(race, seat, move, now) {
	const player = race.players[seat];
	if (!player || player.finished || now < race.startsAt || now >= player.deadline || move?.startsAt !== race.startsAt || move.sequence !== player.sequence || !validSlide(move.slide)) return null;
	const turn = takeTurn(player.table, move.slide, { unlimited: true });
	if (!turn) return null;
	const longest = Math.max(0, ...turn.cascades.map((step) => step.longest));
	const seconds = dashBonus(longest);
	const tiles = turn.cascades.reduce((sum, step) => sum + step.matched.length, 0);
	const served = status(turn.next) === "won";
	const tables = player.tables + Number(served);
	const streak = tiles ? player.streak + 1 : 0;
	const table = served ? start(dashPuzzle(race.seed, tables)) : turn.next;
	const next = {
		...player,
		table,
		goals: served ? table.needs : player.goals,
		tables,
		points: player.points + tiles * 10 + (served ? 100 : 0),
		streak,
		bestStreak: Math.max(streak, player.bestStreak),
		deadline: player.deadline + seconds * 1e3,
		sequence: player.sequence + 1,
		last: {
			longest,
			seconds,
			tiles,
			served
		}
	};
	const updated = expireDash(race, now);
	return {
		...updated,
		players: updated.players.map((entry, i) => i === seat ? next : entry)
	};
}
/** The existing room timer nudges at the next player's deadline, then switches to the next one. */
function nextSeat(race) {
	return race.players.reduce((earliest, player, seat) => !player.finished && (earliest === null || player.deadline < race.players[earliest].deadline) ? seat : earliest, null);
}
var dashRoomRules = {
	id: "settable",
	minPlayers: 2,
	maxPlayers: 4,
	setup: (count, _options, rng, now = 0) => createDash(count, Math.floor(rng() * 2 ** 32), now + DASH_ROOM_COUNTDOWN_MS),
	status: dashStatus,
	currentSeat: nextSeat,
	nextDeadline: (race) => {
		const seat = nextSeat(race);
		return seat === null ? null : race.players[seat].deadline;
	},
	canMove: (race, seat) => !!race.players[seat] && !race.players[seat].finished,
	legalMoves: (race, seat) => {
		const player = race.players[seat];
		if (!player || player.finished) return [];
		const slides = [];
		for (const axis of ["row", "column"]) for (let line = 0; line < 6; line++) for (const delta of [-1, 1]) slides.push({
			axis,
			line,
			delta
		});
		return slides.filter((slide) => changesDashBoard(player.table.board, slide)).map((slide) => ({
			sequence: player.sequence,
			startsAt: race.startsAt,
			slide
		}));
	},
	applyMove: (race, seat, move, _rng, ctx) => {
		const next = ctx?.now === void 0 ? null : playDash(race, seat, move, ctx.now);
		if (!next) throw new Error("That slide is not available.");
		return {
			state: next,
			events: []
		};
	},
	onTimeout: (race, seat, now = race.players[seat].deadline) => ({
		state: expireDash(race, now),
		events: []
	}),
	chooseMove: () => {
		throw new Error("Dine-In Dash rooms are for people.");
	}
};
var same = (state) => state;
var ONLINE_GAMES = {
	settable: {
		rules: dashRoomRules,
		turnSeconds: 60,
		options: () => ({}),
		redact: (state, seat) => dashView(state, seat),
		humansOnly: true,
		concurrent: true
	},
	stash: {
		rules: stashRules,
		turnSeconds: 15,
		options: () => ({}),
		redact: same
	},
	"five-dice": {
		rules: fiveRules,
		turnSeconds: 30,
		options: () => ({}),
		redact: same
	},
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
		tableView: true,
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
		options: (c) => ({ variant: checkersVariant(c.variant) }),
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
		redact: same,
		pauseAfter: ludiPause
	},
	hiddenlink: {
		rules: hiddenLinkRules,
		turnSeconds: 90,
		options: (c) => ({ puzzles: linkPuzzles(c.settings?.puzzles) }),
		redact: same,
		concurrent: true,
		pauseAfter: (events) => events.some((e) => e.kind === "done") ? 5e3 : 0
	},
	crosswords: {
		rules: crossWordsRules,
		turnSeconds: 120,
		options: (c) => ({ puzzle: crossPuzzle(c.settings?.puzzle) }),
		redact: same,
		concurrent: true
	},
	tug: {
		rules: tugRules,
		turnSeconds: 20,
		options: (c) => ({
			limit: tugLimit(c.settings?.limit),
			level: tugLevel(c.settings?.level),
			kinds: tugKinds(c.settings?.kinds)
		}),
		redact: same,
		concurrent: true,
		pauseAfter: (events) => events.some((e) => e.kind === "solved") ? 2500 : 0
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
	lowbattery: {
		rules: lowBatteryRoomRules,
		turnSeconds: 15,
		options: (c) => ({
			level: lbLevel(c.settings?.level),
			rounds: lbRounds(c.settings?.rounds),
			names: c.profiles.map((p) => p.name),
			computerSeats: c.seats.flatMap((seat, i) => seat === "remote" ? [] : [i])
		}),
		redact: (state) => redactLowBattery(state),
		concurrent: true
	},
	grammar: {
		rules: grammarRoomRules,
		turnSeconds: 25,
		options: (c) => ({
			cap: gsCards(c.settings?.cards),
			mode: gsMode(c.settings?.level ?? "2"),
			names: c.profiles.map((p) => p.name),
			computerSeats: c.seats.flatMap((seat, i) => seat === "remote" ? [] : [i])
		}),
		redact: (state) => redactGrammar(state),
		concurrent: true
	},
	memoryvault: {
		rules: memoryVaultRoomRules,
		turnSeconds: 20,
		options: (c) => ({
			cards: mvCards(c.settings?.cards),
			study: mvStudy(c.settings?.study)
		}),
		redact: (state) => redactMemoryVault(state),
		humansOnly: true,
		concurrent: true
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
	thinktwice: {
		rules: thinkRules,
		turnSeconds: 25,
		options: (c) => ({ puzzles: thinkCount(c.settings?.puzzles) }),
		redact: same,
		concurrent: true,
		pauseAfter: (events) => events.some((e) => e.kind === "solved") ? 5e3 : 0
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
		pauseAfter: (events) => {
			if (events.some((event) => event.kind === "battle")) return 1400;
			const war = events.find((event) => event.kind === "war");
			return war ? warDealPause(war.seats?.length ?? 2) : 0;
		}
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
		turnSeconds: 63,
		options: (c) => sketchRoomOptions(c.variant, void 0, c.settings?.rounds),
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
		hint: "Gallery words plus all themed packs."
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
		hint: "Salon, campus and sports."
	},
	{
		id: "classics",
		label: "Black American classics",
		hint: "Family, music and community."
	}
];
var ALL_GAMES = [
	{
		id: "spades",
		category: "cards",
		name: "Spades",
		tagline: "Cookout rules. Partners across.",
		minPlayers: 4,
		maxPlayers: 4,
		theme: "theme-spades",
		ready: true,
		privateHands: true,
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
		id: "holdem",
		category: "cards",
		name: "Hold’em",
		tagline: "Build your best five-card hand. Play chips on one device.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-spades",
		ready: true,
		retired: true
	},
	{
		id: "hold-release",
		category: "cards",
		name: "Hold or Play",
		tagline: "Play one secret card. Bank the pile or play it on the next reveal.",
		minPlayers: 3,
		maxPlayers: 4,
		theme: "theme-war",
		ready: true
	},
	{
		id: "chess",
		category: "board",
		name: "Chess",
		tagline: "Play Classic, race the clock, or earn time in Chess Press.",
		minPlayers: 2,
		maxPlayers: 2,
		theme: "theme-checkers",
		ready: true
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
		tagline: "Play Official rules or settle it at the Kitchen Table.",
		minPlayers: 2,
		maxPlayers: 2,
		theme: "theme-checkers",
		ready: true,
		variants: [{
			id: "classic",
			label: "Official",
			hint: "Captures are required. Kings move one diagonal square at a time."
		}, {
			id: "kitchen",
			label: "Kitchen Table",
			hint: "Skip a jump and your opponent may huff a piece. Start jumps forward, then continue in either direction. Kings fly, and move hints are off."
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
		retired: true,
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
		id: "stash",
		chanceOnly: true,
		selfPaced: true,
		timerLabel: "Take your time handing out each dollar.",
		category: "dice",
		name: "Left, Right, Stash It",
		tagline: "Pass play cash left or right and be the last one to take the pot.",
		minPlayers: 3,
		maxPlayers: 8,
		theme: "theme-dominoes",
		ready: true
	},
	{
		id: "five-dice",
		category: "dice",
		name: "Five Dice",
		tagline: "Hold, reroll, and fill eight slots on your scorecard.",
		minPlayers: 1,
		maxPlayers: 4,
		theme: "theme-dominoes",
		turnSeconds: 30,
		ready: true
	},
	{
		id: "solitaire",
		category: "cards",
		name: "Solitaire",
		tagline: "Deal a quiet solo game and build each suit from ace to king.",
		minPlayers: 1,
		maxPlayers: 1,
		theme: "theme-gofish",
		ready: true,
		retired: true
	},
	{
		id: "dominoes",
		category: "dice",
		name: "Dominoes",
		tagline: "Match the ends. Domino!",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-dominoes",
		turnSeconds: 20,
		ready: true,
		settings: [{
			id: "partners",
			label: "Mode",
			hint: "Six love: everyone for themselves, first to win six hands. Partners: four players, partners sit across (Players 1 & 3 against 2 & 4), first team to six hands.",
			options: [{
				id: "off",
				label: "Six love"
			}, {
				id: "on",
				label: "Partners (4 players)"
			}]
		}]
	},
	{
		id: "settable",
		category: "brain",
		name: "Set the Table",
		tagline: "Slide a row. Make a match. Serve every seat.",
		minPlayers: 2,
		maxPlayers: 4,
		humansOnly: true,
		alwaysTimed: true,
		theme: "theme-settable",
		ready: true
	},
	{
		id: "hiddenlink",
		category: "brain",
		name: "Hidden Link",
		tagline: "Twelve tiles, four hidden groups of three.",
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
		id: "crosswords",
		category: "brain",
		name: "Crosswise",
		tagline: "Themed crosswords. Everyone races to fill the grid.",
		minPlayers: 1,
		maxPlayers: 4,
		theme: "theme-crosswords",
		turnSeconds: 120,
		ready: true,
		settings: [{
			id: "puzzle",
			label: "Crossword",
			hint: "Listed easiest first. Each right word scores 10 a letter. A wrong check costs half and sits you out until a word falls.",
			options: [
				{
					id: "random",
					label: "Surprise me"
				},
				{
					id: "animal-kingdom",
					label: "Animal Kingdom"
				},
				{
					id: "around-the-house",
					label: "Around the House"
				},
				{
					id: "baby-shower",
					label: "Baby Shower"
				},
				{
					id: "computer-terms",
					label: "Computer Terms"
				},
				{
					id: "cookout",
					label: "Family Cookout"
				},
				{
					id: "holidays",
					label: "Holiday Season"
				},
				{
					id: "kitchen",
					label: "In the Kitchen"
				},
				{
					id: "old-time-sayings",
					label: "Old-Time Sayings"
				},
				{
					id: "school-days",
					label: "School Days"
				},
				{
					id: "jamaican-kitchen",
					label: "Jamaican Kitchen"
				},
				{
					id: "laugh-lines",
					label: "Laugh Lines & Leading Men"
				},
				{
					id: "nappy-roots",
					label: "Nappy Roots"
				},
				{
					id: "new-dad",
					label: "New Dad"
				},
				{
					id: "riddles",
					label: "Riddle Me This"
				},
				{
					id: "sports-talk",
					label: "Sports Talk"
				},
				{
					id: "hip-hop-rnb",
					label: "Hip Hop & R&B"
				}
			]
		}]
	},
	{
		id: "redherring",
		category: "brain",
		name: "Red Herring",
		tagline: "Sixteen words, four Links, one trap. Watch what flips.",
		minPlayers: 1,
		maxPlayers: 1,
		theme: "theme-redherring",
		ready: true,
		featured: "second"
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
						label: PACK_LABELS[id]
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
		id: "tug",
		category: "trivia",
		name: "Tug of War",
		tagline: "Two players, one puzzle. Answer first to pull the rope your way.",
		minPlayers: 2,
		maxPlayers: 2,
		theme: "theme-tug",
		turnSeconds: 20,
		ready: true,
		retired: true,
		modeOf: "thinktwice",
		timerLabel: "20 seconds per puzzle",
		settings: [
			{
				id: "kinds",
				label: "Puzzles",
				hint: "Pictures are photos and picture rebuses. Words are spelling, emoji, scrambles, missing vowels and patterns.",
				options: [
					{
						id: "all",
						label: "All"
					},
					{
						id: "words",
						label: "Words"
					},
					{
						id: "pictures",
						label: "Pictures"
					}
				]
			},
			{
				id: "level",
				label: "Level",
				hint: "Mixed takes from every level.",
				options: [
					{
						id: "mixed",
						label: "Mixed"
					},
					{
						id: "1",
						label: "Medium"
					},
					{
						id: "2",
						label: "Challenging"
					},
					{
						id: "3",
						label: "Hard"
					}
				]
			},
			{
				id: "limit",
				label: "Length",
				hint: "After the last puzzle, whoever has the knot on their side wins.",
				options: [{
					id: "15",
					label: "15 puzzles"
				}, {
					id: "25",
					label: "25 puzzles"
				}]
			}
		]
	},
	{
		id: "riddles",
		category: "trivia",
		name: "Riddles",
		tagline: "One line at a time. Answer early for double.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-riddles",
		turnSeconds: 15,
		ready: true,
		retired: true,
		modeOf: "thinktwice",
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
		id: "thinktwice",
		category: "trivia",
		name: "Think Twice",
		tagline: "Trick questions, riddles or a head-to-head tug. Think before you answer.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-thinktwice",
		turnSeconds: 25,
		ready: true,
		modes: [
			{
				id: "thinktwice",
				label: "Trick questions"
			},
			{
				id: "riddles",
				label: "Riddles"
			},
			{
				id: "tug",
				label: "Tug of War · 2 players"
			}
		],
		settings: [{
			id: "puzzles",
			label: "Puzzles",
			hint: "Puzzles get harder as you go. The last one is worth double; ties go to sudden death.",
			options: [{
				id: "8",
				label: "8 puzzles"
			}, {
				id: "12",
				label: "12 puzzles"
			}]
		}]
	},
	{
		id: "lowbattery",
		category: "trivia",
		name: "Low Battery",
		tagline: "Light up the phrase before the phone dies.",
		minPlayers: 2,
		maxPlayers: 6,
		theme: "theme-lowbattery",
		turnSeconds: 15,
		ready: true,
		sharedDifficulty: true,
		timerLabel: "15 seconds per letter call",
		settings: [{
			id: "level",
			label: "Difficulty",
			hint: "Experienced starts with 7 bars. Vet gives you 5. Adaptive raises the difficulty after three hits and eases up after three misses.",
			options: [
				{
					id: "medium",
					label: "Experienced"
				},
				{
					id: "hard",
					label: "Vet"
				},
				{
					id: "adaptive",
					label: "Adaptive"
				}
			]
		}, {
			id: "rounds",
			label: "Puzzles",
			hint: "Most points after the last puzzle wins; a tie plays sudden death.",
			options: [
				{
					id: "8",
					label: "8 puzzles"
				},
				{
					id: "5",
					label: "5 puzzles"
				},
				{
					id: "12",
					label: "12 puzzles"
				}
			]
		}]
	},
	{
		id: "grammar",
		category: "trivia",
		name: "Teacher’s Pet",
		tagline: "Spot the spelling and grammar slip on the sign, the cake, the group chat. Fix it first.",
		minPlayers: 2,
		maxPlayers: 6,
		theme: "theme-grammar",
		turnSeconds: 25,
		ready: true,
		sharedDifficulty: true,
		timerLabel: "25 seconds to buzz · answer time varies by question",
		settings: [{
			id: "level",
			label: "Difficulty",
			hint: "The computer hosts and judges every answer. Adaptive adjusts after three correct or three wrong answers.",
			options: [
				{
					id: "2",
					label: "Experienced"
				},
				{
					id: "3",
					label: "Vet"
				},
				{
					id: "adaptive",
					label: "Adaptive"
				}
			]
		}, {
			id: "cards",
			label: "Questions",
			hint: "The last question is the Red Pen Finale, worth double. Ties go to sudden death.",
			options: [
				{
					id: "16",
					label: "16 questions"
				},
				{
					id: "10",
					label: "10 questions"
				},
				{
					id: "24",
					label: "24 questions"
				}
			]
		}]
	},
	{
		id: "memoryvault",
		category: "brain",
		name: "Memory Vault",
		tagline: "Study nine pictures. Then something changes.",
		minPlayers: 2,
		maxPlayers: 6,
		theme: "theme-memoryvault",
		turnSeconds: 20,
		ready: true,
		humansOnly: true,
		timerLabel: "20 seconds to answer (the study clock always runs)",
		settings: [{
			id: "cards",
			label: "Cards",
			hint: "The match runs What’s missing? (200), then the glowing square (400), then two pictures swapped (600).",
			options: [
				{
					id: "9",
					label: "9 cards"
				},
				{
					id: "6",
					label: "6 cards"
				},
				{
					id: "12",
					label: "12 cards"
				}
			]
		}, {
			id: "study",
			label: "Study time",
			hint: "Seconds everyone gets to study the nine pictures.",
			options: [
				{
					id: "15",
					label: "15 seconds"
				},
				{
					id: "10",
					label: "10 seconds"
				},
				{
					id: "20",
					label: "20 seconds"
				}
			]
		}]
	},
	{
		id: "hangman",
		category: "expression",
		name: "Balloon Pop",
		tagline: "Call letters. Solve the word before the last balloon pops.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-hangman",
		turnSeconds: 30,
		ready: true,
		retired: true,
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
		chanceOnly: true,
		category: "expression",
		name: "Bingo",
		tagline: "Take turns calling. First to the pattern wins.",
		minPlayers: 2,
		maxPlayers: 8,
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
		chanceOnly: true,
		category: "cards",
		name: "I Declare War",
		tagline: "Flip. Highest card takes them all.",
		minPlayers: 2,
		maxPlayers: 2,
		theme: "theme-war",
		turnSeconds: 10,
		ready: true,
		retired: true,
		settings: [{
			id: "length",
			label: "Game length",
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
		ready: true,
		retired: true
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
		retired: true,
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
		category: "expression",
		name: "Sketch It",
		tagline: "Draw it. Guess it. Fast.",
		minPlayers: 2,
		maxPlayers: 4,
		theme: "theme-sketch",
		featured: "lead",
		ready: true,
		humansOnly: true,
		timerLabel: "60-second drawing timer",
		wordsInputVariant: "custom",
		variants: [
			{
				id: "everyday",
				label: "Everyday things",
				hint: "Toothbrush, kite, teddy bear, giraffe, pizza… gets harder each round."
			},
			{
				id: "scenes",
				label: "Silly scenes",
				hint: "Dog on a skateboard, cat in a box, penguin with a scarf…"
			},
			{
				id: "holidays",
				label: "Holidays",
				hint: "Christmas tree, mistletoe, jack-o’-lantern, Easter egg, fireworks…"
			},
			{
				id: "landmarks",
				label: "American landmarks",
				hint: "Mount Rushmore, Statue of Liberty, Golden Gate Bridge…"
			},
			{
				id: "logos",
				label: "Logos and icons",
				hint: "Instagram logo, Twitter bird, Nike swoosh, Wi-Fi symbol…"
			},
			{
				id: "genz",
				label: "Gen Z",
				hint: "AirPods, Crocs, boba, Roblox, doomscrolling, rizz…"
			},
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
				hint: "Grandma, uncle at the grill, folding chairs…"
			},
			{
				id: "modern",
				label: "Modern life",
				hint: "Ozempic, Ring doorbell, air fryer, group chat…"
			},
			{
				id: SHARED_MOMENTS_ID,
				label: SHARED_MOMENTS_LABEL,
				hint: "Basketball hoop, graduation cap, porch swing…"
			},
			{
				id: "custom",
				label: "Custom",
				hint: "Type your own words below."
			}
		],
		settings: [{
			id: "rounds",
			label: "Rounds",
			hint: "Words start easy and get harder. Two misses in a row eases them off.",
			options: [
				{
					id: "auto",
					label: "Best fit (10 or 12)"
				},
				{
					id: "10",
					label: "10"
				},
				{
					id: "12",
					label: "12"
				},
				{
					id: "15",
					label: "15"
				}
			]
		}]
	},
	{
		id: "imposter",
		category: "expression",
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
		category: "expression",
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
ALL_GAMES.filter((g) => !g.retired);
function gameById(id) {
	return ALL_GAMES.find((g) => g.id === id);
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
/** A room made from the lobby before anyone picks a game: people gather, then the host picks. */
var OPEN_ROOM = "open";
var isOpenRoom = (c) => c.game === OPEN_ROOM;
var isTableSeat = (seat) => seat >= 100;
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
	if (!seats.every((s) => s === "remote" || isAiLevel(s))) fail("Unknown player type.");
	if (!seats.includes("remote")) fail("At least one seat must be for a person.");
	if (game.humansOnly && !seats.every((s) => s === "remote")) fail("This game is for people only.");
	const profiles = Array.isArray(c.profiles) ? c.profiles : [];
	if (profiles.length !== seats.length) fail("Each seat needs a player.");
	const colours = PLAYER_COLOURS.map((x) => x.id);
	const clean = profiles.map((p, i) => ({
		name: typeof p?.name === "string" && p.name.trim().slice(0, MAX_NAME) || `Player ${i + 1}`,
		icon: isPlayerIcon(p?.icon) ? p.icon : PLAYER_ICONS[i % PLAYER_ICONS.length].id,
		colour: colours.includes(p?.colour) ? p.colour : colours[i % colours.length]
	}));
	const settings = {};
	for (const [k, v] of Object.entries(c.settings ?? {})) if (typeof v === "string" && k.length < 20 && v.length < 20) settings[k] = v;
	return {
		game: c.game,
		profiles: clean,
		seats,
		timerOn: !!game.rules.nextDeadline || !gameById(c.game)?.selfPaced && c.timerOn !== false,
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
	const people = playersOf(room.members).sort((a, b) => a.seat - b.seat);
	if (people.length > game.rules.maxPlayers) fail(`That game is for up to ${game.rules.maxPlayers} players.`);
	const catalogGame = gameById(c.game);
	const humansOnly = game.humansOnly || catalogGame?.humansOnly;
	if (c.computerLevel !== void 0 && !isAiLevel(c.computerLevel)) fail("Unknown computer difficulty.");
	const level = !catalogGame?.chanceOnly && isAiLevel(c.computerLevel) ? c.computerLevel : "simple";
	if (humansOnly && people.length < game.rules.minPlayers) fail(`That game needs at least ${game.rules.minPlayers} people.`);
	const profiles = people.map((m) => ({
		...room.config.profiles[m.seat],
		name: m.name
	}));
	const seats = people.map(() => "remote");
	while (seats.length < game.rules.minPlayers) {
		profiles.push(freshProfile(profiles, `Computer ${seats.length + 1 - people.length}`));
		seats.push(level);
	}
	const config = cleanConfig({
		game: c.game,
		profiles,
		seats,
		timerOn: typeof c.timerOn === "boolean" ? c.timerOn : room.config.timerOn,
		variant: c.variant,
		settings: c.settings
	});
	const tables = game.tableView ? tablesOf(room.members) : [];
	return {
		config,
		members: [...people.map((m, i) => ({
			...m,
			seat: i
		})), ...tables]
	};
}
/** The room's game (never called for an open room: it has no session and cannot start). */
var gameOf = (room) => isOpenRoom(room.config) ? fail("Pick a game first.") : ONLINE_GAMES[room.config.game];
/** People a room can seat: the game's limit, or the biggest group any game takes while no game is picked. */
var maxPeople = (room) => isOpenRoom(room.config) ? 8 : gameOf(room).rules.maxPlayers;
/** Seated players (table screens and spectators are members too, but never play). */
var playersOf = (members) => members.filter((m) => !isTableSeat(m.seat));
var tablesOf = (members) => members.filter((m) => isTableSeat(m.seat));
function controllers(config) {
	return config.seats.map((s) => s === "remote" ? { kind: "human" } : {
		kind: "computer",
		level: s
	});
}
/** Words the host's phone saw lately (Sketch It), kept short and plain. */
function cleanRecent(raw) {
	if (!Array.isArray(raw)) return [];
	return raw.filter((w) => typeof w === "string" && w.length > 0 && w.length <= 40).slice(-400);
}
/** Adds a phone's recent words to the room's own history, without repeats; the room's newest stay last. */
function withRecent(history, recent) {
	if (!recent.length) return history ? [...history] : void 0;
	const own = new Set(history ?? []);
	return [...recent.filter((w) => !own.has(w)), ...history ?? []].slice(-600);
}
function sketchHistory(room) {
	if (room.config.game === "sketch" && room.session) return issuedPrompts(room.session.game);
	return room.sketchPromptHistory;
}
function lowBatteryHistory(room) {
	const used = room.config.game === "lowbattery" ? (room.session?.game)?.g.used ?? [] : [];
	const recent = new Set(used);
	return [...(room.lowBatteryHistory ?? []).filter((id) => !recent.has(id)), ...recent];
}
/** A seat's view of the room. The only path by which game data leaves the server. */
function viewFor(room, seat, now) {
	const over = room.phase === "over";
	const s = isOpenRoom(room.config) ? null : room.session;
	const game = s ? ONLINE_GAMES[room.config.game] : null;
	const turnSeat = s && game && s.status.kind === "playing" ? game.rules.currentSeat(s.game) : null;
	const computerDelay = s && game && turnSeat !== null && s.seats[turnSeat]?.kind === "computer" ? game.rules.computerDelayMs?.(s.game) : void 0;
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
		game: s && game ? game.redact(s.game, isTableSeat(seat) ? null : seat, over) : null,
		status: s ? s.status : { kind: "playing" },
		turnSeat,
		...computerDelay === void 0 ? {} : { computerAt: room.updatedAt + computerDelay },
		deadline: s ? s.timer.deadline : null,
		resumeAt: room.resumeAt,
		lastEvents: s ? s.lastEvents : [],
		lock: room.lock ? {
			hash: room.lock.hash,
			secret: over ? room.lock.secret : null,
			map: over ? room.lock.map : null
		} : null,
		serverNow: now,
		...room.departed?.length ? { departed: room.departed } : {}
	};
}
function allViews(room, now) {
	return [...room.config.seats.map((_, seat) => seat), ...tablesOf(room.members).map((m) => m.seat)].map((seat) => ({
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
		const result = outcomes(after.session.status, playersOf(after.members).map((m) => m.seat));
		const rows = playersOf(after.members).flatMap((m) => m.playerId && result.has(m.seat) ? [{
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
		const pause = gameOf(room).pauseAfter?.(session.lastEvents) ?? 0;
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
	/** `built` is a config the server made itself (an open room); anything from a browser goes through cleanConfig. */
	async function create(userId, rawConfig, rawName, built, recent = []) {
		const config = built ?? cleanConfig(rawConfig);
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
				updatedAt: now,
				...config.game === "sketch" && recent.length ? { sketchPromptHistory: withRecent(void 0, recent) } : {}
			};
			if (await store.save(room, null, allViews(room, now))) return respond(room, userId, now);
		}
		return fail("Could not make a room code. Try again.");
	}
	async function handle(userId, req) {
		try {
			switch (req?.action) {
				case "create": return await create(userId, req.config, req.name, void 0, cleanRecent(req.recent));
				case "open": {
					const name = cleanName(req.name);
					return await create(userId, null, name, {
						game: OPEN_ROOM,
						seats: ["remote"],
						profiles: [freshProfile([], name)],
						timerOn: true
					});
				}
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
						else if (seats.length < maxPeople(room)) {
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
				case "watch": {
					const name = cleanName(req.name);
					return await mutate(req.code, userId, (room) => {
						if (memberOf(room, userId)) return null;
						if (!isOpenRoom(room.config) && !gameOf(room).tableView) fail("This game has no table screen. Join as a player instead.");
						const taken = new Set(room.members.map((m) => m.seat));
						const seat = Array.from({ length: 4 }, (_, i) => 100 + i).find((x) => !taken.has(x));
						if (seat === void 0) fail("This room already has the most table screens it can take.");
						return {
							...room,
							members: [...room.members, {
								userId,
								seat,
								name,
								playerId: null
							}]
						};
					});
				}
				case "identity": return await mutate(req.code, userId, (room) => {
					const me = memberOf(room, userId) ?? fail("You are not in this room.");
					if (isTableSeat(me.seat)) fail("Join as a player to choose a token.");
					if (room.phase !== "lobby") fail("Go back to the room lobby to change your token.");
					const { icon, colour } = req;
					if (!isPlayerIcon(icon) || !PLAYER_COLOURS.some((c) => c.id === colour)) fail("Choose an available token and colour.");
					const current = room.config.profiles[me.seat];
					if (current.icon === icon && current.colour === colour) return null;
					if (current.colour !== colour && room.config.profiles.some((p, seat) => seat !== me.seat && p.colour === colour)) fail("That colour is already in use. Pick another.");
					const profiles = room.config.profiles.map((p, seat) => seat === me.seat ? {
						...p,
						icon,
						colour
					} : p);
					return {
						...room,
						config: {
							...room.config,
							profiles
						}
					};
				});
				case "leave":
					for (let attempt = 0; attempt < 4; attempt++) {
						const room = await load(req.code);
						const now = deps.now();
						const me = memberOf(room, userId);
						if (!me) return {
							ok: true,
							view: viewFor(room, -1, now)
						};
						const departed = [...room.departed ?? [], {
							name: me.name,
							at: now
						}].slice(-3);
						let next;
						if (isTableSeat(me.seat)) next = {
							...room,
							members: room.members.filter((m) => m.userId !== userId),
							departed
						};
						else {
							const seats = room.config.seats.filter((_, i) => i !== me.seat);
							const profiles = room.config.profiles.filter((_, i) => i !== me.seat);
							const members = room.members.filter((m) => m.userId !== userId).map((m) => !isTableSeat(m.seat) && m.seat > me.seat ? {
								...m,
								seat: m.seat - 1
							} : m);
							const midGame = room.phase !== "lobby";
							next = {
								...room,
								config: {
									...room.config,
									seats: seats.length ? seats : room.config.seats.slice(0, 1),
									profiles: profiles.length ? profiles : room.config.profiles.slice(0, 1)
								},
								members,
								departed,
								...midGame ? {
									sketchPromptHistory: sketchHistory(room),
									lowBatteryHistory: lowBatteryHistory(room),
									phase: "lobby",
									session: null,
									lock: null,
									resumeAt: now
								} : {}
							};
						}
						if (!isTableSeat(me.seat) && !isOpenRoom(next.config)) {
							const computer = room.config.seats.find((s) => s !== "remote");
							try {
								next = {
									...next,
									...switchConfig(next, {
										...next.config,
										computerLevel: computer
									})
								};
							} catch {
								const people = playersOf(next.members).sort((a, b) => a.seat - b.seat);
								next = {
									...next,
									config: {
										...next.config,
										game: OPEN_ROOM,
										seats: people.map(() => "remote"),
										profiles: people.map((m) => next.config.profiles[m.seat])
									},
									members: [...people.map((m, i) => ({
										...m,
										seat: i
									})), ...tablesOf(next.members)]
								};
							}
						}
						if (room.host === userId) {
							const heir = playersOf(next.members).sort((a, b) => a.seat - b.seat)[0] ?? next.members[0];
							if (heir) next = {
								...next,
								host: heir.userId
							};
						}
						const saved = {
							...next,
							version: room.version + 1,
							updatedAt: now
						};
						if (await store.save(saved, room.version, allViews(saved, now))) return {
							ok: true,
							view: viewFor(saved, -1, now)
						};
					}
					return fail("The room is busy. Try again.");
				case "start": return await mutate(req.code, userId, async (room, now) => {
					memberOf(room, userId) ?? fail("You are not in this room.");
					if (room.phase === "playing") return null;
					if (userId !== room.host) fail("Only the host can start the game.");
					if (isOpenRoom(room.config)) fail("Pick a game first.");
					const remote = room.config.seats.filter((s) => s === "remote").length;
					if (playersOf(room.members).length < remote) fail("Waiting for everyone to join.");
					const game = gameOf(room);
					const timer = createTimer(room.config.timerOn, game.turnSeconds * 1e3);
					const lowBatterySeen = lowBatteryHistory(room);
					let options = game.options(room.config);
					if (room.config.game === "sketch") options = sketchRoomOptions(room.config.variant, sketchHistory(room), room.config.settings?.rounds);
					if (room.config.game === "lowbattery") options = {
						...options,
						seen: lowBatterySeen
					};
					const session = startSession(game.rules, controllers(room.config), options, timer, deps.rng, now);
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
						resumeAt: now,
						lowBatteryHistory: lowBatterySeen
					};
				});
				case "lockin": {
					if (!stats) fail("Saved stats are not set up yet.");
					const room = await load(req.code);
					const me = memberOf(room, userId) ?? fail("You are not in this room.");
					if (isTableSeat(me.seat)) fail("Table screens do not keep stats.");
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
						sketchPromptHistory: sketchHistory(room),
						lowBatteryHistory: lowBatteryHistory(room),
						phase: "lobby",
						session: null,
						lock: null,
						resumeAt: now
					};
				});
				case "switch": return await mutate(req.code, userId, (room) => {
					if (isTableSeat((memberOf(room, userId) ?? fail("You are not in this room.")).seat)) fail("Pick the game on a player’s phone.");
					if (room.phase !== "lobby") fail("Go back to the room lobby first.");
					if (userId !== room.host) fail("Only the host can pick the game.");
					const recent = req.config?.game === "sketch" ? cleanRecent(req.recent) : [];
					return {
						...room,
						...switchConfig(room, req.config),
						...recent.length ? { sketchPromptHistory: withRecent(sketchHistory(room), recent) } : {}
					};
				});
				case "move":
					if (JSON.stringify(req.move ?? null).length > MAX_MOVE_BYTES) fail("Move too large.");
					return await mutate(req.code, userId, (room, now) => {
						const me = memberOf(room, userId) ?? fail("You are not in this room.");
						if (isTableSeat(me.seat)) fail("The table screen shows the game; moves are made on players’ phones.");
						if (room.phase !== "playing" || !room.session) fail("The game is not running.");
						const game = gameOf(room);
						const kitchenCheckers = game.rules.id === "checkers" && room.config.variant === "kitchen";
						if ((!game.concurrent || kitchenCheckers) && req.version !== room.version) fail("stale");
						if (game.rules.id === "ludi" && now < room.resumeAt) fail("Wait for the piece to land.");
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
					const session = tick(gameOf(room).rules, room.session, now);
					return session === room.session ? null : advance(room, session, now);
				});
				case "step": return await mutate(req.code, userId, (room, now) => {
					memberOf(room, userId) ?? fail("You are not in this room.");
					if (room.phase !== "playing" || !room.session) return null;
					const game = gameOf(room);
					const delay = game.rules.computerDelayMs?.(room.session.game) ?? 700;
					if (now < room.resumeAt || now < room.updatedAt + delay) return null;
					const session = playComputerTurn(game.rules, room.session, deps.rng, now);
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
