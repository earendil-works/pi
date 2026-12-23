import {
	backgroundAnsi,
	type Color,
	type Component,
	colorToRgb,
	foregroundAnsi,
	getKeybindings,
	indexedColor,
	rgbColor,
	type TUI,
	type TuiMouseEvent,
	type TuiMouseEventResult,
	visibleWidth,
} from "@earendil-works/pi-tui";
import { getTimeoutMs } from "../../../core/timeouts.ts";
import { theme } from "../theme/theme.ts";
import { ARMIN_HEIGHT, ARMIN_WIDTH, isArminPixel } from "./armin.ts";
import { RADIUS_RAINBOW, type RadiusColors, radiusCaptions, radiusFrame } from "./easter-egg-radius.ts";
import { formatKeyText } from "./keybinding-hints.ts";

/**
 * Fullscreen 3D easter eggs: the pi logo (header logo click), Armin (/arminsayshi), and the Pi → Radius morph
 * (/radius). All are bitmaps built from one block per pixel. The current screen dissolves into braille dust while
 * the model plays in the center. Leaving plays the same timeline backwards, so the screen reassembles.
 *
 * The pi logo and Armin spin while their blocks play a sliding puzzle. The morph holds the camera still at a
 * three-quarter view while the pi logo's blocks rearrange into the Radius logo (see easter-egg-radius.ts). Its
 * captions decode out of braille dust below the finished logo: "Radius extends your Pi", Radius's features one
 * at a time, "enter to sign up" unless Radius is already signed in,
 * and last the hint to leave. Where it offers sign-up, Enter or a click anywhere closes the easter egg at once and
 * starts the login, also before the offer shows; elsewhere both leave.
 *
 * The pi logo lifts off the header, flies to the center, and grows; the dust spreads out from the header logo.
 * Armin and the morph grow out of a speck at the center; the dust spreads out from the center.
 *
 * The blocks are drawn per braille dot: boxes by ray casting, the morph's prisms by scan conversion, into one depth
 * buffer. A braille cell holds 2x4 roughly square dots, so one pixel of a half-block bitmap is exactly 2x2 dots,
 * and the header logo (4x2 cells) is 8x8 dots when it lifts off.
 */

export type Rgb = readonly [number, number, number];

interface ScreenCell {
	text: string;
	/** 1 or 2 for a grapheme, 0 for the second column of a wide grapheme. */
	width: number;
	fg: Rgb;
	/** Undefined when the cell uses the terminal's default background. */
	bg: Rgb | undefined;
	/** Seconds until the cell turns into braille dust. */
	delay: number;
	/** Number of braille dots the glyph turns into. */
	ink: number;
	seed: number;
}

interface Star {
	/** Braille character with the single dot the star occupies. */
	glyph: string;
	/** Color the star leans toward; it only ever shows a small step from the background toward it. */
	tint: Rgb;
	/** Largest step from the background toward the tint, from 0 to 1. */
	strength: number;
	phase: number;
	/** Flicker speed in radians per second. */
	speed: number;
}

interface Box {
	min: readonly [number, number, number];
	max: readonly [number, number, number];
	color: Rgb;
}

/** A block extruded from an outline in the x-y plane: front and back faces at `z` ± DEPTH / 2, one wall per edge. */
export interface Prism {
	outline: ReadonlyArray<readonly [number, number]>;
	z: number;
	color: Rgb;
}

interface Pose {
	centerX: number;
	centerY: number;
	/** Braille dots per model pixel at depth 0. */
	scale: number;
	yaw: number;
	pitch: number;
	roll: number;
}

const DEPTH = 0.7;
const FLY_START = 0.1;
const FLY_DURATION = 1.3;
/** Braille dots per pixel when a model without an origin appears, growing from a speck at the center. */
const START_SCALE = 0.1;

/** Grid position of a block: column and row in the bitmap, and layer (-1, 0, 1) in depth. */
type Cell3 = readonly [number, number, number];

/** A bitmap built from one block per foreground pixel, and how its blocks move once it has flown in. */
interface Model {
	/** Bitmap size in pixels. */
	columns: number;
	rows: number;
	/** Camera distance from the model's center, in pixels. */
	cameraDistance: number;
	/** Farthest distance of any block corner from the center, with blocks on the outer depth layers. */
	radius: number;
	/** Largest share of the screen width the model covers. */
	widthShare: number;
	/** Largest share of the rows between the text rows that the model's farthest reach covers. */
	heightShare: number;
	/**
	 * Top-left cell of the model's half-block rendering on screen. The model lifts off from there and replaces it.
	 * Undefined to grow out of the center.
	 */
	origin: { column: number; row: number } | undefined;
	/** Rows kept free of the model at the top and bottom of the screen, for text. */
	textRows: { top: number; bottom: number };
	motion: Motion;
}

/**
 * How the blocks move. A puzzle model spins while blocks slide around and back home, until it is dismissed. The
 * Radius morph plays once, with a still camera, and holds the Radius logo.
 */
type Motion = PuzzleMotion | RadiusMotion;

interface RadiusMotion {
	kind: "radius-morph";
	colors: RadiusColors;
	/** Runs `/login radius`, once the easter egg has closed. Undefined when Radius is signed in: no offer shows. */
	onLogin: (() => void) | undefined;
}

/** A line of text over the animation, in parts of one color each. */
interface Label {
	row: number;
	start: number;
	text: string;
	/** Color per character of `text`. */
	colors: Rgb[];
}

function centeredLabel(row: number, width: number, parts: ReadonlyArray<{ text: string; color: Rgb }>): Label {
	const text = parts.map((part) => part.text).join("");
	return {
		row,
		start: Math.floor((width - text.length) / 2),
		text,
		colors: parts.flatMap((part) => Array.from(part.text, () => part.color)),
	};
}

/** `text` on one row, or on two rows broken at the space nearest its middle. Undefined when that does not fit. */
function wrapCaption(text: string, width: number): string[] | undefined {
	if (text.length <= width) return [text];
	let split = -1;
	for (let index = 0; index < text.length; index++) {
		if (text[index] !== " ") continue;
		if (split < 0 || Math.abs(index - text.length / 2) < Math.abs(split - text.length / 2)) split = index;
	}
	if (split < 0) return undefined;
	const lines = [text.slice(0, split), text.slice(split + 1)];
	return lines.every((line) => line.length <= width) ? lines : undefined;
}

/** What one frame draws: the camera's pose and the model's blocks. */
interface Scene {
	pose: Pose;
	boxes: Box[];
	prisms: Prism[];
}

/**
 * How the model gets home on exit. A puzzle model turns to face the camera while its blocks gather; the Radius
 * morph rewinds.
 */
type Landing =
	| {
			kind: "spin";
			motion: PuzzleMotion;
			yaw: number;
			targetYaw: number;
			offsets: Array<[number, number, number]>;
	  }
	| { kind: "rewind"; motion: RadiusMotion };

interface PuzzleMotion {
	kind: "puzzle";
	blocks: Array<{ home: Cell3; color: Rgb }>;
	/** Number of blocks the puzzle moves per step, given a random number from 0 to 1. */
	puzzleMoves: (random: number) => number;
}

function createModel(
	columns: number,
	rows: number,
	pixel: (column: number, row: number) => Rgb | undefined,
	options: Pick<Model, "cameraDistance" | "widthShare" | "origin"> & {
		puzzleMoves: (random: number, blockCount: number) => number;
	},
): Model {
	const blocks: PuzzleMotion["blocks"] = [];
	for (let row = 0; row < rows; row++) {
		for (let column = 0; column < columns; column++) {
			const color = pixel(column, row);
			if (color) blocks.push({ home: [column, row, 0], color });
		}
	}
	return {
		columns,
		rows,
		cameraDistance: options.cameraDistance,
		radius: Math.hypot(columns / 2, rows / 2, 1 + DEPTH / 2),
		widthShare: options.widthShare,
		heightShare: 0.96,
		origin: options.origin,
		// The hint to leave.
		textRows: { top: 0, bottom: 1 },
		motion: { kind: "puzzle", blocks, puzzleMoves: (random) => options.puzzleMoves(random, blocks.length) },
	};
}

const CORAL: Rgb = [228, 138, 122];
const BLUE: Rgb = [79, 142, 179];
const YELLOW: Rgb = [234, 182, 93];
const PI_LOGO_PIXELS = ["ccc.", "b.c.", "bb.y", "b..y"];
const PI_LOGO_COLORS: Record<string, Rgb> = { c: CORAL, b: BLUE, y: YELLOW };

function piLogoModel(origin: { column: number; row: number }): Model {
	return createModel(4, 4, (column, row) => PI_LOGO_COLORS[PI_LOGO_PIXELS[row]![column]!], {
		cameraDistance: 10,
		widthShare: 0.35,
		puzzleMoves: (random) => (random < 0.4 ? 2 : 1),
		origin,
	});
}

// The swoop's turquoise, matched to the pi logo's terminal colors.
const TEAL: Rgb = [120, 190, 196];

/** The pi logo turning into the Radius logo. */
function radiusModel(onLogin: (() => void) | undefined): Model {
	return {
		columns: 4,
		rows: 4,
		cameraDistance: 10,
		// Blocks arc toward the camera as they move, up to about 1.3 pixels.
		radius: Math.hypot(2, 2, 1.3 + DEPTH / 2),
		widthShare: 0.4,
		// The reach counts the blocks' arcs toward the camera, which only last while they move; the finished logo is
		// flat and smaller, so it may take more of the rows.
		heightShare: 1.35,
		origin: undefined,
		// Some air above; the title, a feature on up to two rows, the sign-up offer, and the hint below.
		textRows: { top: 3, bottom: 10 },
		motion: {
			kind: "radius-morph",
			colors: { coral: CORAL, blue: BLUE, yellow: YELLOW, teal: TEAL },
			onLogin,
		},
	};
}

function arminModel(color: Rgb): Model {
	return createModel(ARMIN_WIDTH, ARMIN_HEIGHT, (column, row) => (isArminPixel(column, row) ? color : undefined), {
		// Far enough that the perspective stays mild for a figure about 36 blocks tall.
		cameraDistance: 80,
		widthShare: 0.45,
		puzzleMoves: (random, blockCount) => Math.round(blockCount * (0.03 + random * 0.04)),
		origin: undefined,
	});
}

// The sliding puzzle: after the model spun for a while, blocks slide into free neighboring cells, a few at a time.
// Each cycle shuffles, flies every block back home, and holds the model briefly.
const PUZZLE_START = FLY_START + FLY_DURATION + 3;
const PUZZLE_STEP = 0.3;
const PUZZLE_STEPS = 12;
const PUZZLE_RETURN = 1;
const PUZZLE_HOLD = 0.6;
const PUZZLE_CYCLE = PUZZLE_STEP * PUZZLE_STEPS + PUZZLE_RETURN + PUZZLE_HOLD;
const PUZZLE_MOVES: Cell3[] = [
	[1, 0, 0],
	[-1, 0, 0],
	[0, 1, 0],
	[0, -1, 0],
	[1, 0, 0],
	[-1, 0, 0],
	[0, 1, 0],
	[0, -1, 0],
	[0, 0, 1],
	[0, 0, -1],
];

/** Block positions after each step of one shuffle cycle, starting at home. Deterministic per cycle. */
function shuffleSteps(model: Model, motion: PuzzleMotion, cycle: number): Cell3[][] {
	const { columns, rows } = model;
	let positions: Cell3[] = motion.blocks.map((block) => block.home);
	const steps = [positions];
	const lastMoved = new Set<number>();
	let random = cycle * 7_919 + 1;
	const next = () => hash(random++);
	const key = ([x, y, z]: Cell3) => ((z + 1) * rows + y) * columns + x;
	for (let step = 0; step < PUZZLE_STEPS; step++) {
		const occupied = new Set(positions.map(key));
		const nextPositions = [...positions];
		const moved = new Set<number>();
		const moveCount = motion.puzzleMoves(next());
		for (let move = 0; move < moveCount; move++) {
			const candidates: Array<{ block: number; target: Cell3 }> = [];
			for (let block = 0; block < positions.length; block++) {
				if (moved.has(block)) continue;
				const [x, y, z] = positions[block]!;
				for (const [dx, dy, dz] of PUZZLE_MOVES) {
					const target: Cell3 = [x + dx, y + dy, z + dz];
					if (target[0] < 0 || target[0] >= columns || target[1] < 0 || target[1] >= rows) continue;
					if (target[2] < -1 || target[2] > 1 || occupied.has(key(target))) continue;
					candidates.push({ block, target });
				}
			}
			// Prefer blocks that did not just move, so the puzzle does not look like one block jittering.
			const fresh = candidates.filter((candidate) => !lastMoved.has(candidate.block));
			const pool = fresh.length > 0 ? fresh : candidates;
			const choice = pool[Math.floor(next() * pool.length)];
			if (!choice) break;
			occupied.add(key(choice.target));
			nextPositions[choice.block] = choice.target;
			moved.add(choice.block);
		}
		lastMoved.clear();
		for (const block of moved) lastMoved.add(block);
		positions = nextPositions;
		steps.push(positions);
	}
	return steps;
}

const FRAME_MS = 1000 / 30;
const DUST_DURATION = 0.35;
const WAVE_SPREAD = 0.55;
const WAVE_JITTER = 0.12;
const DISSOLVE_END = FLY_START + WAVE_SPREAD + WAVE_JITTER + DUST_DURATION;
const BACKGROUND_FADE = 0.5;
const EXIT_DURATION = 1.1;
// The Radius morph rewinds on exit, which takes longer to read.
const RADIUS_EXIT_DURATION = 2.4;
// A faint starfield fades in behind the logo once the screen has dissolved.
const STARS_START = 2.5;
const STARS_FADE = 2;
const STAR_DENSITY = 0.018;
// Star tints: neutral, pale blue, pale gold, and pale rose, each mixed half with the terminal's foreground.
const STAR_TINTS: Rgb[] = [
	[255, 255, 255],
	[170, 195, 255],
	[255, 225, 170],
	[255, 190, 205],
];
const LOGO_COLOR_STEP = 5;
// On light backgrounds most of each braille cell shows the bright background, which washes the logo out. There,
// the logo gets a halo: its colors and coverage blurred into the cell backgrounds, strongest under the logo and
// fading out over HALO_RADIUS_X columns and HALO_RADIUS_Y rows (cells are about twice as tall as wide).
const LIGHT_HALO_STRENGTH = 0.3;
const HALO_RADIUS_X = 6;
const HALO_RADIUS_Y = 3;
const HALO_LEVELS = 32;
const STAR_ALPHA_LEVELS = 8;
const STAR_FLICKER_LEVELS = 3;
const HINT_FADE = 0.5;

// Braille dot bits, indexed by row * 2 + column within the 2x4 cell.
const DOT_BITS = [0x01, 0x08, 0x02, 0x10, 0x04, 0x20, 0x40, 0x80];
const BRAILLE = Array.from({ length: 256 }, (_, bits) => String.fromCharCode(0x2800 + bits));
// Captions decode out of braille glyphs of one or two dots, like the dust the screen dissolves into. Characters
// settle left to right behind a band of CAPTION_SCRAMBLE changing glyphs.
const CAPTION_DUST = DOT_BITS.flatMap((a) => DOT_BITS.map((b) => BRAILLE[a | b]!));
const CAPTION_SCRAMBLE = 8;
const CAPTION_GLYPHS_PER_SECOND = 24;
// Longer features wrap onto two rows.
const CAPTION_WIDTH = 72;
// "Radius" in the title shimmers in the logo's colors, as in the /login menu.
const SHIMMER_CHARS_PER_COLOR = 1.5;
const SHIMMER_COLORS_PER_SECOND = 1.6;
// "free usage" runs through the rainbow: hue degrees per character, and per second.
const RAINBOW_HUE_PER_CHAR = 36;
const RAINBOW_HUE_PER_SECOND = 240;
const LIGHT = normalize([-0.45, -0.6, 0.75]);
const HALF_VECTOR = normalize([LIGHT[0], LIGHT[1], LIGHT[2] + 1]);

function normalize(v: readonly [number, number, number]): [number, number, number] {
	const length = Math.hypot(v[0], v[1], v[2]);
	return [v[0] / length, v[1] / length, v[2] / length];
}

function clamp01(value: number): number {
	return value < 0 ? 0 : value > 1 ? 1 : value;
}

/** Quintic smoothstep. */
function smooth(value: number): number {
	const t = clamp01(value);
	return t * t * t * (t * (t * 6 - 15) + 10);
}

function easeOut(value: number): number {
	const t = 1 - clamp01(value);
	return 1 - t * t * t;
}

function mix(a: Rgb, b: Rgb, amount: number): Rgb {
	return [a[0] + (b[0] - a[0]) * amount, a[1] + (b[1] - a[1]) * amount, a[2] + (b[2] - a[2]) * amount];
}

function hash(value: number): number {
	let x = Math.imul(value ^ 0x9e3779b9, 0x85ebca6b);
	x ^= x >>> 13;
	x = Math.imul(x, 0xc2b2ae35);
	x ^= x >>> 16;
	return (x >>> 0) / 0x100000000;
}

/** Whether a background is light, by relative luminance. */
function isLight([r, g, b]: Rgb): boolean {
	return 0.2126 * r + 0.7152 * g + 0.0722 * b > 128;
}

function toRgb(color: Color): Rgb {
	const { r, g, b } = colorToRgb(color);
	return [r, g, b];
}

/** Braille dots a glyph turns into, a rough measure of how much ink it has. */
function glyphInk(text: string, seed: number): number {
	if (text.trim() === "") return 0;
	if (/^[.,:;'`\-_·]$/.test(text)) return 2;
	if (/^[\u2500-\u257f]$/.test(text)) return 3;
	return 4 + Math.floor(seed * 3);
}

const segmenter = new Intl.Segmenter();

/** Parse rendered lines into cells with resolved colors. Other escape sequences (OSC, APC, cursor) are skipped. */
function parseScreen(
	lines: readonly string[],
	width: number,
	foreground: Rgb,
	background: Rgb,
): Array<Array<ScreenCell>> {
	const palette = (index: number): Rgb => toRgb(indexedColor(index));
	return lines.map((line) => {
		const cells: ScreenCell[] = [];
		let fg: Rgb | undefined;
		let bg: Rgb | undefined;
		let dim = false;
		let inverse = false;
		const applySgr = (params: string) => {
			const codes = params === "" ? ["0"] : params.split(";");
			for (let i = 0; i < codes.length; i++) {
				const parts = codes[i]!.split(":").map((part) => Number.parseInt(part, 10));
				const code = parts[0] ?? 0;
				if (code === 38 || code === 48) {
					// Extended color, either as `38;5;n` / `38;2;r;g;b` or colon sub-parameters.
					let args: number[];
					if (parts.length > 1) {
						args = parts.slice(1).filter((part) => !Number.isNaN(part));
						// `38:2::r:g:b` has an empty color space id, dropped above.
					} else {
						const kind = Number.parseInt(codes[i + 1] ?? "", 10);
						const count = kind === 5 ? 2 : kind === 2 ? 4 : 1;
						args = codes.slice(i + 1, i + 1 + count).map((part) => Number.parseInt(part, 10));
						i += count;
					}
					let color: Rgb | undefined;
					if (args[0] === 5 && args[1] !== undefined) color = palette(args[1]);
					else if (args[0] === 2 && args.length >= 4) color = [args[1]!, args[2]!, args[3]!];
					if (color) {
						if (code === 38) fg = color;
						else bg = color;
					}
				} else if (code === 0) {
					fg = undefined;
					bg = undefined;
					dim = false;
					inverse = false;
				} else if (code === 2) dim = true;
				else if (code === 22) dim = false;
				else if (code === 7) inverse = true;
				else if (code === 27) inverse = false;
				else if (code >= 30 && code <= 37) fg = palette(code - 30);
				else if (code >= 90 && code <= 97) fg = palette(code - 90 + 8);
				else if (code === 39) fg = undefined;
				else if (code >= 40 && code <= 47) bg = palette(code - 40);
				else if (code >= 100 && code <= 107) bg = palette(code - 100 + 8);
				else if (code === 49) bg = undefined;
			}
		};
		const pushText = (text: string) => {
			for (const { segment } of segmenter.segment(text)) {
				const glyphWidth = visibleWidth(segment);
				if (glyphWidth === 0 || cells.length + glyphWidth > width) continue;
				let cellFg = fg ?? foreground;
				let cellBg = bg;
				if (inverse) {
					cellFg = bg ?? background;
					cellBg = fg ?? foreground;
				}
				if (dim) cellFg = mix(cellFg, cellBg ?? background, 0.4);
				const cell = { text: segment, width: glyphWidth, fg: cellFg, bg: cellBg, delay: 0, ink: 0, seed: 0 };
				cells.push(cell);
				if (glyphWidth === 2) cells.push({ ...cell, text: "", width: 0 });
			}
		};
		let i = 0;
		while (i < line.length) {
			const sequenceStart = line.indexOf("\x1b", i);
			if (sequenceStart === -1) {
				pushText(line.slice(i));
				break;
			}
			if (sequenceStart > i) pushText(line.slice(i, sequenceStart));
			const kind = line[sequenceStart + 1];
			if (kind === "[") {
				let end = sequenceStart + 2;
				while (end < line.length && (line.charCodeAt(end) < 0x40 || line.charCodeAt(end) > 0x7e)) end++;
				if (line[end] === "m") applySgr(line.slice(sequenceStart + 2, end));
				i = end + 1;
			} else if (kind === "]" || kind === "_" || kind === "P" || kind === "^") {
				// String sequences end at BEL or ST (ESC \).
				const bell = line.indexOf("\x07", sequenceStart + 2);
				const st = line.indexOf("\x1b\\", sequenceStart + 2);
				if (bell === -1 && st === -1) break;
				i = bell !== -1 && (st === -1 || bell < st) ? bell + 1 : st + 2;
			} else {
				i = sequenceStart + 2;
			}
		}
		return cells;
	});
}

/** Row-major 3x3 rotation matrix for yaw (y), then pitch (x), then roll (z). */
function rotation(yaw: number, pitch: number, roll: number): number[] {
	const [sy, cy, sx, cx, sz, cz] = [
		Math.sin(yaw),
		Math.cos(yaw),
		Math.sin(pitch),
		Math.cos(pitch),
		Math.sin(roll),
		Math.cos(roll),
	];
	// Rz * Rx * Ry
	const ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
	const rx = [1, 0, 0, 0, cx, -sx, 0, sx, cx];
	const rz = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
	return multiply(rz, multiply(rx, ry));
}

function multiply(a: number[], b: number[]): number[] {
	const result = new Array<number>(9);
	for (let row = 0; row < 3; row++) {
		for (let column = 0; column < 3; column++) {
			result[row * 3 + column] =
				a[row * 3]! * b[column]! + a[row * 3 + 1]! * b[3 + column]! + a[row * 3 + 2]! * b[6 + column]!;
		}
	}
	return result;
}

// The spin is locked to the puzzle: one turn per cycle, facing the camera in the middle of each hold.
const SPIN_RAMP = 1.4;
const SPIN_SPEED = (Math.PI * 2) / PUZZLE_CYCLE;
// How much the spin slows down while facing the camera (and speeds up while facing away), from 0 to 1.
const SPIN_LINGER = 0.6;
const FIRST_FRONT_VIEW = PUZZLE_START + PUZZLE_STEP * PUZZLE_STEPS + PUZZLE_RETURN + PUZZLE_HOLD / 2;

/** Uniform spin that accelerates from rest over SPIN_RAMP, then turns at SPIN_SPEED. */
function baseSpinPhase(time: number): number {
	const elapsed = time - FLY_START;
	if (elapsed <= 0) return 0;
	const u = elapsed / SPIN_RAMP;
	// Integral of the quintic smoothstep ramp.
	if (u < 1) return SPIN_SPEED * SPIN_RAMP * (u ** 6 - 3 * u ** 5 + 2.5 * u ** 4);
	return SPIN_SPEED * (SPIN_RAMP * 0.5 + elapsed - SPIN_RAMP);
}

// Extra rotation added during the flight, so the phase is a whole number of turns at every assembled front view.
const SPIN_ALIGNMENT = Math.PI * 2 - (baseSpinPhase(FIRST_FRONT_VIEW) % (Math.PI * 2));

/** Spin phase: whole turns exactly when the reassembled logo faces the camera. */
function spinPhase(time: number): number {
	return baseSpinPhase(time) + SPIN_ALIGNMENT * smooth((time - FLY_START) / FLY_DURATION);
}

/** Yaw of the logo. It matches the phase at whole turns but lingers there, so the logo reads from the front. */
function spinAngle(time: number): number {
	const phase = spinPhase(time);
	return phase - SPIN_LINGER * Math.sin(phase);
}

/** A flat face's color, lit from its camera-space normal. */
function shadeFace(color: Rgb, nx: number, ny: number, nz: number, lightBackground: boolean): Rgb {
	const diffuse = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
	const rim = Math.max(0, nx * 0.8 - nz * 0.3);
	// On light backgrounds, highlights toward white would vanish, so faces only get darker than the brand colors
	// there.
	const specular = lightBackground
		? 0
		: Math.max(0, nx * HALF_VECTOR[0] + ny * HALF_VECTOR[1] + nz * HALF_VECTOR[2]) ** 24 * 0.6 * 255;
	const light = lightBackground ? Math.min(1, 0.55 + diffuse * 0.45 + rim * 0.1) : 0.45 + diffuse * 0.78 + rim * 0.25;
	return [
		Math.min(255, color[0] * light + specular),
		Math.min(255, color[1] * light + specular),
		Math.min(255, color[2] * light + specular),
	];
}

interface Face {
	axis: number;
	/** Plane coordinate on `axis` in object space. */
	plane: number;
	uMin: number;
	uMax: number;
	vMin: number;
	vMax: number;
	/** Projected bounds in braille dots, inclusive. */
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
	red: number;
	green: number;
	blue: number;
}

/** A face of a prism: a flat polygon, rasterized by scanlines over its projection. */
interface PolygonFace {
	/** Projected corners in braille dots. */
	points: Array<readonly [number, number]>;
	/** Projected bounds in braille dots, inclusive. */
	minX: number;
	minY: number;
	maxX: number;
	maxY: number;
	/** The face's plane in camera space, n . p = d, for the depth of each dot. */
	nx: number;
	ny: number;
	nz: number;
	d: number;
	red: number;
	green: number;
	blue: number;
}

/**
 * Renders the model's blocks into braille cells. Only faces that point at the camera and are not covered by a
 * touching block are drawn. Each box face is rasterized over its projected bounds by intersecting each dot's ray
 * with the face's plane; prism faces are scan-converted from their projected corners. A depth buffer resolves
 * overlaps between all of them. Buffers are reused between frames.
 */
class BlockRaster {
	/** Braille dot bits per cell. */
	bits = new Uint8Array(0);
	/** Lit dots per cell. */
	counts = new Uint8Array(0);
	/** Summed RGB of the lit dots per cell. */
	rgb = new Float32Array(0);
	/** Halo tint strength per cell, from 0 to 1. Only set when a halo was requested. */
	haloAmount = new Float32Array(0);
	/** Halo color per cell. */
	haloRgb = new Float32Array(0);
	private width = 0;
	private height = 0;
	/** Ray parameter of the nearest hit per dot; smaller is nearer. */
	private depth = new Float32Array(0);
	/** Face index + 1 of the nearest hit per dot, 0 for none. */
	private faceIds = new Uint16Array(0);
	/** Cells written by the previous frame, cleared before the next one. */
	private dirty: { minX: number; minY: number; maxX: number; maxY: number } | undefined;
	/** Cells with a halo from the previous frame, cleared before the next one. */
	private haloDirty: { minX: number; minY: number; maxX: number; maxY: number } | undefined;
	private readonly cameraDistance: number;

	constructor(cameraDistance: number) {
		this.cameraDistance = cameraDistance;
	}

	render(
		width: number,
		height: number,
		pose: Pose,
		boxes: readonly Box[],
		prisms: readonly Prism[],
		background: Rgb,
		haloStrength: number,
	): void {
		const dotWidth = width * 2;
		const dotHeight = height * 4;
		if (width !== this.width || height !== this.height) {
			this.width = width;
			this.height = height;
			this.bits = new Uint8Array(width * height);
			this.counts = new Uint8Array(width * height);
			this.rgb = new Float32Array(width * height * 3);
			this.haloAmount = new Float32Array(width * height);
			this.haloRgb = new Float32Array(width * height * 3);
			this.haloDirty = undefined;
			this.depth = new Float32Array(dotWidth * dotHeight).fill(Infinity);
			this.faceIds = new Uint16Array(dotWidth * dotHeight);
			this.dirty = undefined;
		} else if (this.dirty) {
			const { minX, minY, maxX, maxY } = this.dirty;
			for (let row = minY; row <= maxY; row++) {
				this.bits.fill(0, row * width + minX, row * width + maxX + 1);
				this.counts.fill(0, row * width + minX, row * width + maxX + 1);
				this.rgb.fill(0, (row * width + minX) * 3, (row * width + maxX + 1) * 3);
			}
			this.dirty = undefined;
		}
		if (this.haloDirty) {
			const { minX, minY, maxX, maxY } = this.haloDirty;
			for (let row = minY; row <= maxY; row++) {
				this.haloAmount.fill(0, row * width + minX, row * width + maxX + 1);
				this.haloRgb.fill(0, (row * width + minX) * 3, (row * width + maxX + 1) * 3);
			}
			this.haloDirty = undefined;
		}

		const m = rotation(pose.yaw, pose.pitch, pose.roll);
		const { centerX, centerY, scale } = pose;
		const cameraDistance = this.cameraDistance;
		// The camera sits at (0, 0, cameraDistance) in camera space; object space is the transpose rotation.
		const origin = [m[6]! * cameraDistance, m[7]! * cameraDistance, m[8]! * cameraDistance];
		const light = isLight(background);
		const faces = this.visibleFaces(m, origin, pose, boxes, dotWidth, dotHeight, light);
		const polygons = this.visiblePolygons(m, pose, prisms, dotWidth, dotHeight, light);
		if (faces.length === 0 && polygons.length === 0) return;
		let minX = dotWidth;
		let minY = dotHeight;
		let maxX = -1;
		let maxY = -1;
		for (const face of [...faces, ...polygons]) {
			minX = Math.min(minX, face.minX);
			minY = Math.min(minY, face.minY);
			maxX = Math.max(maxX, face.maxX);
			maxY = Math.max(maxY, face.maxY);
		}
		if (maxX < minX || maxY < minY) return;

		const depth = this.depth;
		const faceIds = this.faceIds;
		for (let faceIndex = 0; faceIndex < faces.length; faceIndex++) {
			const face = faces[faceIndex]!;
			const a = face.axis;
			const u = (a + 1) % 3;
			const v = (a + 2) % 3;
			const originA = origin[a]!;
			const originU = origin[u]!;
			const originV = origin[v]!;
			// The ray direction in object space is linear in the dot position, so it is stepped per dot.
			const stepA = m[a]! / scale;
			const stepU = m[u]! / scale;
			const stepV = m[v]! / scale;
			const sx = (face.minX + 0.5 - centerX) / scale;
			for (let dotY = face.minY; dotY <= face.maxY; dotY++) {
				const sy = (dotY + 0.5 - centerY) / scale;
				let directionA = m[a]! * sx + m[3 + a]! * sy - m[6 + a]! * cameraDistance;
				let directionU = m[u]! * sx + m[3 + u]! * sy - m[6 + u]! * cameraDistance;
				let directionV = m[v]! * sx + m[3 + v]! * sy - m[6 + v]! * cameraDistance;
				let index = dotY * dotWidth + face.minX;
				for (let dotX = face.minX; dotX <= face.maxX; dotX++, index++) {
					const t = (face.plane - originA) / directionA;
					if (t > 0 && t < depth[index]!) {
						const hitU = originU + t * directionU;
						const hitV = originV + t * directionV;
						if (hitU >= face.uMin && hitU <= face.uMax && hitV >= face.vMin && hitV <= face.vMax) {
							depth[index] = t;
							faceIds[index] = faceIndex + 1;
						}
					}
					directionA += stepA;
					directionU += stepU;
					directionV += stepV;
				}
			}
		}
		this.rasterizePolygons(polygons, faces.length, pose, dotWidth);

		// Shade the hit dots, pack them into braille cells, and reset the dot buffers for the next frame.
		const bits = this.bits;
		const counts = this.counts;
		const rgb = this.rgb;
		let cellMinX = width;
		let cellMinY = height;
		let cellMaxX = -1;
		let cellMaxY = -1;
		for (let dotY = minY; dotY <= maxY; dotY++) {
			let index = dotY * dotWidth + minX;
			for (let dotX = minX; dotX <= maxX; dotX++, index++) {
				const id = faceIds[index]!;
				if (id === 0) continue;
				const face = id <= faces.length ? faces[id - 1]! : polygons[id - 1 - faces.length]!;
				// Points farther from the camera fade slightly toward the background for depth.
				const fog = clamp01(0.15 - cameraDistance * (1 - depth[index]!) * 0.12) * (light ? 0.5 : 1);
				faceIds[index] = 0;
				depth[index] = Infinity;
				const cellX = dotX >> 1;
				const cellY = dotY >> 2;
				const cell = cellY * width + cellX;
				bits[cell]! |= DOT_BITS[(dotY & 3) * 2 + (dotX & 1)];
				counts[cell]!++;
				rgb[cell * 3] += face.red + (background[0] - face.red) * fog;
				rgb[cell * 3 + 1] += face.green + (background[1] - face.green) * fog;
				rgb[cell * 3 + 2] += face.blue + (background[2] - face.blue) * fog;
				if (cellX < cellMinX) cellMinX = cellX;
				if (cellX > cellMaxX) cellMaxX = cellX;
				if (cellY < cellMinY) cellMinY = cellY;
				if (cellY > cellMaxY) cellMaxY = cellY;
			}
		}
		if (cellMaxX >= 0) this.dirty = { minX: cellMinX, minY: cellMinY, maxX: cellMaxX, maxY: cellMaxY };
		if (haloStrength > 0) this.renderHalo(haloStrength);
	}

	/**
	 * Blur the logo's coverage and color over neighboring cells with a separable tent filter, so the tint falls
	 * off smoothly past the logo's edges.
	 */
	private renderHalo(strength: number): void {
		const cells = this.dirty;
		if (!cells) return;
		const { width, height, counts, rgb } = this;
		const minX = Math.max(0, cells.minX - HALO_RADIUS_X);
		const maxX = Math.min(width - 1, cells.maxX + HALO_RADIUS_X);
		const minY = Math.max(0, cells.minY - HALO_RADIUS_Y);
		const maxY = Math.min(height - 1, cells.maxY + HALO_RADIUS_Y);
		const regionWidth = maxX - minX + 1;
		const tent = (radius: number) => {
			const weights = Array.from({ length: radius * 2 + 1 }, (_, i) => radius + 1 - Math.abs(i - radius));
			const total = weights.reduce((sum, weight) => sum + weight, 0);
			return weights.map((weight) => weight / total);
		};
		const weightsX = tent(HALO_RADIUS_X);
		const weightsY = tent(HALO_RADIUS_Y);

		// Horizontal pass over the rows that contain the logo: coverage and premultiplied color per cell.
		const rows = cells.maxY - cells.minY + 1;
		const horizontal = new Float32Array(rows * regionWidth * 4);
		for (let y = cells.minY; y <= cells.maxY; y++) {
			for (let x = minX; x <= maxX; x++) {
				let coverage = 0;
				let red = 0;
				let green = 0;
				let blue = 0;
				for (let dx = -HALO_RADIUS_X; dx <= HALO_RADIUS_X; dx++) {
					const sourceX = x + dx;
					if (sourceX < cells.minX || sourceX > cells.maxX) continue;
					const source = y * width + sourceX;
					const count = counts[source]!;
					if (count === 0) continue;
					const weight = weightsX[dx + HALO_RADIUS_X]! / 8;
					coverage += count * weight;
					red += rgb[source * 3]! * weight;
					green += rgb[source * 3 + 1]! * weight;
					blue += rgb[source * 3 + 2]! * weight;
				}
				const target = ((y - cells.minY) * regionWidth + (x - minX)) * 4;
				horizontal[target] = coverage;
				horizontal[target + 1] = red;
				horizontal[target + 2] = green;
				horizontal[target + 3] = blue;
			}
		}

		// Vertical pass into the halo buffers.
		for (let y = minY; y <= maxY; y++) {
			for (let x = minX; x <= maxX; x++) {
				let coverage = 0;
				let red = 0;
				let green = 0;
				let blue = 0;
				for (let dy = -HALO_RADIUS_Y; dy <= HALO_RADIUS_Y; dy++) {
					const sourceY = y + dy;
					if (sourceY < cells.minY || sourceY > cells.maxY) continue;
					const weight = weightsY[dy + HALO_RADIUS_Y]!;
					const source = ((sourceY - cells.minY) * regionWidth + (x - minX)) * 4;
					coverage += horizontal[source]! * weight;
					red += horizontal[source + 1]! * weight;
					green += horizontal[source + 2]! * weight;
					blue += horizontal[source + 3]! * weight;
				}
				const target = y * width + x;
				// Cells under the logo keep at least their own coverage, so faces stay solidly tinted.
				const count = counts[target]!;
				if (count > 0 && count / 8 > coverage) {
					coverage = count / 8;
					red = (rgb[target * 3]! / count) * coverage;
					green = (rgb[target * 3 + 1]! / count) * coverage;
					blue = (rgb[target * 3 + 2]! / count) * coverage;
				}
				if (coverage <= 0) continue;
				// Quantized so neighboring cells usually share a background and its escape sequence.
				const amount = Math.round(strength * Math.min(1, coverage) ** 0.7 * HALO_LEVELS) / HALO_LEVELS;
				if (amount <= 0) continue;
				this.haloAmount[target] = amount;
				this.haloRgb[target * 3] = Math.round(red / coverage / LOGO_COLOR_STEP) * LOGO_COLOR_STEP;
				this.haloRgb[target * 3 + 1] = Math.round(green / coverage / LOGO_COLOR_STEP) * LOGO_COLOR_STEP;
				this.haloRgb[target * 3 + 2] = Math.round(blue / coverage / LOGO_COLOR_STEP) * LOGO_COLOR_STEP;
			}
		}
		this.haloDirty = { minX, minY, maxX, maxY };
	}

	/**
	 * Scan-converts prism faces into the depth buffer, sampling dot centers. Their ids follow the box faces'. A dot's
	 * ray is (t sx, t sy, D (1 - t)) in camera space, the parametrization the box faces use, so depths compare.
	 */
	private rasterizePolygons(polygons: readonly PolygonFace[], firstId: number, pose: Pose, dotWidth: number): void {
		const { depth, faceIds, cameraDistance } = this;
		const crossings: number[] = [];
		for (let polygonIndex = 0; polygonIndex < polygons.length; polygonIndex++) {
			const polygon = polygons[polygonIndex]!;
			const { points, nx, ny, nz, d } = polygon;
			const numerator = d - nz * cameraDistance;
			for (let dotY = polygon.minY; dotY <= polygon.maxY; dotY++) {
				const y = dotY + 0.5;
				crossings.length = 0;
				for (let i = 0; i < points.length; i++) {
					const [xa, ya] = points[i]!;
					const [xb, yb] = points[(i + 1) % points.length]!;
					if ((ya <= y && yb > y) || (yb <= y && ya > y)) crossings.push(xa + ((y - ya) / (yb - ya)) * (xb - xa));
				}
				if (crossings.length < 2) continue;
				crossings.sort((a, b) => a - b);
				const sy = (y - pose.centerY) / pose.scale;
				for (let k = 0; k + 1 < crossings.length; k += 2) {
					// Dots whose centers lie in [left, right), so faces sharing an edge neither overlap nor leave a gap.
					const first = Math.max(polygon.minX, Math.ceil(crossings[k]! - 0.5));
					const last = Math.min(polygon.maxX, Math.ceil(crossings[k + 1]! - 0.5) - 1);
					let index = dotY * dotWidth + first;
					for (let dotX = first; dotX <= last; dotX++, index++) {
						const sx = (dotX + 0.5 - pose.centerX) / pose.scale;
						const t = numerator / (nx * sx + ny * sy - nz * cameraDistance);
						if (t > 0 && t < depth[index]!) {
							depth[index] = t;
							faceIds[index] = firstId + polygonIndex + 1;
						}
					}
				}
			}
		}
	}

	/** The faces of the prisms that point at the camera: front and back faces and one wall per outline edge. */
	private visiblePolygons(
		m: number[],
		pose: Pose,
		prisms: readonly Prism[],
		dotWidth: number,
		dotHeight: number,
		lightBackground: boolean,
	): PolygonFace[] {
		const polygons: PolygonFace[] = [];
		const cameraDistance = this.cameraDistance;
		const toCamera = (x: number, y: number, z: number): [number, number, number] => [
			m[0]! * x + m[1]! * y + m[2]! * z,
			m[3]! * x + m[4]! * y + m[5]! * z,
			m[6]! * x + m[7]! * y + m[8]! * z,
		];
		const add = (corners: Array<[number, number, number]>, normal: readonly [number, number, number], color: Rgb) => {
			const [nx, ny, nz] = toCamera(normal[0], normal[1], normal[2]);
			const [px, py, pz] = corners[0]!;
			const d = nx * px + ny * py + nz * pz;
			// Back faces point away from the camera at (0, 0, cameraDistance).
			if (nz * cameraDistance - d <= 0) return;
			let minX = Infinity;
			let minY = Infinity;
			let maxX = -Infinity;
			let maxY = -Infinity;
			const points = corners.map(([x, y, z]): readonly [number, number] => {
				const perspective = (pose.scale * cameraDistance) / (cameraDistance - z);
				const screenX = pose.centerX + x * perspective;
				const screenY = pose.centerY + y * perspective;
				minX = Math.min(minX, screenX);
				minY = Math.min(minY, screenY);
				maxX = Math.max(maxX, screenX);
				maxY = Math.max(maxY, screenY);
				return [screenX, screenY];
			});
			const bounds = {
				minX: Math.max(0, Math.floor(minX)),
				minY: Math.max(0, Math.floor(minY)),
				maxX: Math.min(dotWidth - 1, Math.ceil(maxX)),
				maxY: Math.min(dotHeight - 1, Math.ceil(maxY)),
			};
			if (bounds.maxX < bounds.minX || bounds.maxY < bounds.minY) return;
			const [red, green, blue] = shadeFace(color, nx, ny, nz, lightBackground);
			polygons.push({ points, ...bounds, nx, ny, nz, d, red, green, blue });
		};
		const half = DEPTH / 2;
		for (const prism of prisms) {
			const { outline, z, color } = prism;
			const front = outline.map(([x, y]) => toCamera(x, y, z + half));
			const back = outline.map(([x, y]) => toCamera(x, y, z - half));
			add(front, [0, 0, 1], color);
			add(back, [0, 0, -1], color);
			// Outward wall normals depend on the outline's winding: the shoelace sign.
			let area = 0;
			for (let i = 0; i < outline.length; i++) {
				const [xa, ya] = outline[i]!;
				const [xb, yb] = outline[(i + 1) % outline.length]!;
				area += xa * yb - xb * ya;
			}
			const winding = area > 0 ? 1 : -1;
			for (let i = 0; i < outline.length; i++) {
				const j = (i + 1) % outline.length;
				const [xa, ya] = outline[i]!;
				const [xb, yb] = outline[j]!;
				const length = Math.hypot(xb - xa, yb - ya);
				if (length < 1e-9) continue;
				const normal = [((yb - ya) / length) * winding, (-(xb - xa) / length) * winding, 0] as const;
				add([front[i]!, front[j]!, back[j]!, back[i]!], normal, color);
			}
		}
		return polygons;
	}

	private visibleFaces(
		m: number[],
		origin: number[],
		pose: Pose,
		boxes: readonly Box[],
		dotWidth: number,
		dotHeight: number,
		lightBackground: boolean,
	): Face[] {
		const faces: Face[] = [];
		const cameraDistance = this.cameraDistance;
		for (const box of boxes) {
			for (let a = 0; a < 3; a++) {
				const u = (a + 1) % 3;
				const v = (a + 2) % 3;
				for (const side of [-1, 1]) {
					const plane = side > 0 ? box.max[a]! : box.min[a]!;
					// Back faces point away from the camera.
					if ((origin[a]! - plane) * side <= 0) continue;
					// Faces pressed against a neighboring block are hidden. Positions are exact while blocks rest.
					const covered = boxes.some(
						(other) =>
							other !== box &&
							(side > 0 ? other.min[a] : other.max[a]) === plane &&
							other.min[u]! <= box.min[u]! &&
							other.max[u]! >= box.max[u]! &&
							other.min[v]! <= box.min[v]! &&
							other.max[v]! >= box.max[v]!,
					);
					if (covered) continue;

					let minX = Infinity;
					let minY = Infinity;
					let maxX = -Infinity;
					let maxY = -Infinity;
					const corner = [0, 0, 0];
					for (const cornerU of [box.min[u]!, box.max[u]!]) {
						for (const cornerV of [box.min[v]!, box.max[v]!]) {
							corner[a] = plane;
							corner[u] = cornerU;
							corner[v] = cornerV;
							const x = m[0]! * corner[0]! + m[1]! * corner[1]! + m[2]! * corner[2]!;
							const y = m[3]! * corner[0]! + m[4]! * corner[1]! + m[5]! * corner[2]!;
							const z = m[6]! * corner[0]! + m[7]! * corner[1]! + m[8]! * corner[2]!;
							const perspective = (pose.scale * cameraDistance) / (cameraDistance - z);
							const screenX = pose.centerX + x * perspective;
							const screenY = pose.centerY + y * perspective;
							minX = Math.min(minX, screenX);
							minY = Math.min(minY, screenY);
							maxX = Math.max(maxX, screenX);
							maxY = Math.max(maxY, screenY);
						}
					}
					const face = {
						minX: Math.max(0, Math.floor(minX)),
						minY: Math.max(0, Math.floor(minY)),
						maxX: Math.min(dotWidth - 1, Math.ceil(maxX)),
						maxY: Math.min(dotHeight - 1, Math.ceil(maxY)),
					};
					if (face.maxX < face.minX || face.maxY < face.minY) continue;

					// Faces are flat, so lighting is computed once per face. The normal in camera space is a
					// column of the rotation matrix.
					const [red, green, blue] = shadeFace(
						box.color,
						m[a]! * side,
						m[3 + a]! * side,
						m[6 + a]! * side,
						lightBackground,
					);
					faces.push({
						axis: a,
						plane,
						uMin: box.min[u]!,
						uMax: box.max[u]!,
						vMin: box.min[v]!,
						vMax: box.max[v]!,
						...face,
						red,
						green,
						blue,
					});
				}
			}
		}
		return faces;
	}
}

/**
 * Which easter egg to play. The pi logo lifts off the header logo, whose top-left cell is at `column`, `row`.
 */
export type EasterEgg3d =
	| { kind: "pi-logo"; column: number; row: number }
	| { kind: "armin" }
	| { kind: "radius"; onLogin: (() => void) | undefined };

let playing = false;

/**
 * Show the animation as a fullscreen overlay until it is dismissed. The overlay takes focus and mouse input and
 * returns focus when hidden, so the rest of the UI keeps running underneath untouched.
 */
export async function playEasterEgg3d(tui: TUI, screen: readonly string[], egg: EasterEgg3d): Promise<void> {
	if (playing) return;
	playing = true;
	// Fading needs the terminal's actual default colors; the theme only knows its own.
	const reported = await tui.queryTerminalColors({ timeoutMs: getTimeoutMs("terminalQueryMs") });
	const dark = theme.appearance === "dark";
	const toRgbTuple = (rgb: { r: number; g: number; b: number } | undefined, fallback: Rgb): Rgb =>
		rgb ? [rgb.r, rgb.g, rgb.b] : fallback;
	const colors = {
		foreground: toRgbTuple(reported.foreground, toRgb(theme.colors.text)),
		background: toRgbTuple(reported.background, dark ? [0, 0, 0] : [255, 255, 255]),
	};
	if (tui.hasOverlay()) {
		playing = false;
		return;
	}
	const model =
		egg.kind === "armin"
			? arminModel(toRgb(theme.colors.accent))
			: egg.kind === "radius"
				? radiusModel(egg.onLogin)
				: piLogoModel({ column: egg.column, row: egg.row });
	const animation = new EasterEgg3dAnimation(tui, screen, model, colors, () => {
		playing = false;
		overlay.hide();
	});
	const overlay = tui.showOverlay(animation, { anchor: "top-left", width: "100%", maxHeight: "100%" });
}

export class EasterEgg3dAnimation implements Component {
	private readonly tui: TUI;
	/** The screen to dissolve, as rendered lines. */
	private readonly screen: readonly string[];
	private readonly model: Model;
	private readonly foreground: Rgb;
	private readonly background: Rgb;
	private readonly onDone: () => void;
	private readonly startTime = performance.now();
	private lastRender = performance.now();
	private timer: ReturnType<typeof setInterval> | undefined;
	private exit: { start: number; time: number; landing: Landing } | undefined;
	private shuffle: { cycle: number; steps: Cell3[][] } | undefined;
	private screenWidth = -1;
	private screenHeight = -1;
	/** Star per cell index, or undefined. */
	private stars: Array<Star | undefined> = [];
	private cells: ScreenCell[][] = [];
	private readonly ansiCache = new Map<number, string>();
	private readonly raster: BlockRaster;

	constructor(
		tui: TUI,
		screen: readonly string[],
		model: Model,
		colors: { foreground: Rgb; background: Rgb },
		onDone: () => void,
	) {
		this.tui = tui;
		this.screen = screen;
		this.model = model;
		this.raster = new BlockRaster(model.cameraDistance);
		this.foreground = colors.foreground;
		this.background = colors.background;
		this.onDone = onDone;
		this.timer = setInterval(() => {
			// Also stop when no longer rendered, e.g. when pi hides all overlays on exit.
			if ((this.exit && this.exitProgress() >= 1) || performance.now() - this.lastRender > 1000) this.finish();
			else this.tui.requestRender();
		}, FRAME_MS);
		this.timer.unref?.();
	}

	/** Play the exit animation. A second call skips it. */
	close(): void {
		if (this.exit) {
			this.finish();
			return;
		}
		const time = this.elapsed();
		const start = performance.now();
		const motion = this.model.motion;
		if (motion.kind === "radius-morph") {
			this.exit = { start, time, landing: { kind: "rewind", motion } };
			return;
		}
		const yaw = spinAngle(time);
		const turn = Math.PI * 2;
		const targetYaw = Math.ceil(yaw / turn) * turn;
		this.exit = {
			start,
			time,
			landing: { kind: "spin", motion, yaw, targetYaw, offsets: this.blockOffsets(motion, time) },
		};
	}

	handleInput(data: string): void {
		const keybindings = getKeybindings();
		if (keybindings.matches(data, "tui.select.cancel") || keybindings.matches(data, "app.clear")) this.close();
		// Enter, like a click, signs up where the easter egg offers it, and leaves elsewhere.
		else if (keybindings.matches(data, "tui.select.confirm") && !this.startLogin()) this.close();
	}

	handleMouse(event: TuiMouseEvent): TuiMouseEventResult {
		if (event.type === "click" && !this.startLogin()) this.close();
		return { handled: true, render: false };
	}

	/**
	 * Closes the easter egg at once and runs `/login radius`, at any time before leaving, where the easter egg offers
	 * sign-up. Returns whether it did.
	 */
	private startLogin(): boolean {
		const motion = this.model.motion;
		if (this.exit || motion.kind !== "radius-morph" || !motion.onLogin) return false;
		this.finish();
		motion.onLogin();
		return true;
	}

	invalidate(): void {
		this.screenWidth = -1;
		this.screenHeight = -1;
		this.ansiCache.clear();
	}

	render(width: number): string[] {
		const height = Math.max(1, this.tui.terminal.rows);
		const foreground = this.foreground;
		const background = this.background;
		this.lastRender = performance.now();
		if (width !== this.screenWidth || height !== this.screenHeight) {
			this.screenWidth = width;
			this.screenHeight = height;
			this.cells = this.prepareCells(width, foreground);
			this.stars = this.prepareStars(width, height);
		}

		// Dissolve time runs forward on entry and backward on exit, so the screen reassembles in reverse order.
		let dissolveTime: number;
		// Captions stop where they were on exit and fade out.
		let captionTime: number;
		let captionFade: number;
		let starAlpha: number;
		let scene: Scene;
		if (this.exit) {
			const { time, landing } = this.exit;
			const progress = this.exitProgress();
			const arrival = clamp01(progress / 0.8);
			const settle = 1 - smooth(arrival);
			dissolveTime = Math.min(time, DISSOLVE_END) * (1 - progress);
			captionTime = time;
			captionFade = 1 - smooth(progress / 0.2);
			starAlpha = this.starAlpha(time) * (1 - smooth(progress / 0.3));
			const flight = this.flyProgress(time) * settle;
			if (landing.kind === "spin") {
				const pose = this.spinPose(width, height, flight, time);
				pose.yaw = landing.yaw + (landing.targetYaw - landing.yaw) * easeOut(arrival);
				pose.pitch *= settle;
				pose.roll *= settle;
				// Blocks are home well before the logo lands.
				const gather = 1 - smooth(progress / 0.5);
				const offsets = landing.offsets.map(([x, y, z]): Cell3 => [x * gather, y * gather, z * gather]);
				scene = { pose, boxes: this.boxes(landing.motion, offsets), prisms: [] };
			} else {
				// The morph rewinds while the logo flies back, so it lands as the pi logo it started from.
				scene = this.morphScene(width, height, flight, time * (1 - smooth(progress / 0.75)), landing.motion);
			}
		} else {
			const time = this.elapsed();
			dissolveTime = time;
			captionTime = time;
			captionFade = 1;
			starAlpha = this.starAlpha(time);
			const flight = this.flyProgress(time);
			const motion = this.model.motion;
			scene =
				motion.kind === "puzzle"
					? {
							pose: this.spinPose(width, height, flight, time),
							boxes: this.boxes(motion, this.blockOffsets(motion, time)),
							prisms: [],
						}
					: this.morphScene(width, height, flight, time, motion);
		}

		const raster = this.raster;
		const haloStrength = isLight(background) ? LIGHT_HALO_STRENGTH : 0;
		raster.render(width, height, scene.pose, scene.boxes, scene.prisms, background, haloStrength);
		const halo = (index: number, base: Rgb | undefined): Rgb | undefined => {
			const amount = raster.haloAmount[index]!;
			if (amount <= 0) return base;
			const color = raster.haloRgb;
			return mix(base ?? background, [color[index * 3]!, color[index * 3 + 1]!, color[index * 3 + 2]!], amount);
		};
		const backgroundFade = smooth(dissolveTime / BACKGROUND_FADE);
		const textFade = smooth(dissolveTime / 0.6) * 0.3;
		// Once the screen has fully dissolved, the text layer is empty and can be skipped.
		const textActive = dissolveTime < DISSOLVE_END || backgroundFade < 1;
		const motion = this.model.motion;
		const labels =
			motion.kind === "puzzle"
				? [this.hint(width, height, this.hintAlpha(captionTime) * captionFade, background)]
				: this.captionLabels(width, height, captionTime, captionFade, background, motion);
		const frame = Math.floor(dissolveTime * 14);
		const now = this.elapsed();
		// Star brightness is quantized, so a row only changes when one of its stars steps to another level
		// instead of on every frame.
		const starLevel = Math.round(starAlpha * STAR_ALPHA_LEVELS) / STAR_ALPHA_LEVELS;
		const starfield = (index: number): { text: string; fg: Rgb } | undefined => {
			if (starLevel <= 0) return undefined;
			const star = this.stars[index];
			if (!star) return undefined;
			const flicker =
				Math.round((0.5 + 0.5 * Math.sin(now * star.speed + star.phase)) * STAR_FLICKER_LEVELS) /
				STAR_FLICKER_LEVELS;
			return {
				text: star.glyph,
				fg: mix(background, mix(foreground, star.tint, 0.5), star.strength * (0.7 + 0.3 * flicker) * starLevel),
			};
		};
		const lines: string[] = [];
		for (let row = 0; row < height; row++) {
			const cells = this.cells[row] ?? [];
			let line = "";
			let currentFg = -1;
			let currentBg = -1;
			const emit = (text: string, fg: Rgb | undefined, bg: Rgb | undefined) => {
				const fgKey = fg ? this.pack(fg) : -1;
				const bgKey = bg ? this.pack(bg) : -1;
				if (fgKey !== currentFg && text !== " ") {
					line += fg ? this.ansi(fgKey, false) : "\x1b[39m";
					currentFg = fgKey;
				}
				if (bgKey !== currentBg) {
					line += bg ? this.ansi(bgKey, true) : "\x1b[49m";
					currentBg = bgKey;
				}
				line += text;
			};
			const label = labels.find((candidate) => candidate?.row === row);
			for (let column = 0; column < width; column++) {
				const index = row * width + column;
				const cell = textActive ? cells[column] : undefined;
				const cellBg = halo(
					index,
					cell?.bg && backgroundFade < 1 ? mix(cell.bg, background, backgroundFade) : undefined,
				);
				if (label && column >= label.start && column < label.start + label.text.length) {
					const offset = column - label.start;
					emit(label.text[offset]!, label.colors[offset]!, cellBg);
					continue;
				}
				const dots = raster.bits[index]!;
				if (dots) {
					// Quantized so neighboring cells on one face usually share a color and its escape sequence.
					const step = LOGO_COLOR_STEP * raster.counts[index]!;
					const rgb = raster.rgb;
					const color: Rgb = [
						Math.round(rgb[index * 3]! / step) * LOGO_COLOR_STEP,
						Math.round(rgb[index * 3 + 1]! / step) * LOGO_COLOR_STEP,
						Math.round(rgb[index * 3 + 2]! / step) * LOGO_COLOR_STEP,
					];
					emit(BRAILLE[dots]!, color, cellBg);
					continue;
				}
				if (!cell) {
					const star = starfield(index);
					emit(star?.text ?? " ", star?.fg, cellBg);
					continue;
				}
				const dust = (dissolveTime - cell.delay) / DUST_DURATION;
				if (dust < 0 && cell.width === 2 && !raster.bits[index + 1]) {
					emit(cell.text, mix(cell.fg, background, textFade), cellBg);
					column++;
					continue;
				}
				if (dust < 0 && cell.width === 1) {
					emit(cell.text, mix(cell.fg, background, textFade), cellBg);
					continue;
				}
				const dotCount = dust < 0 ? cell.ink : Math.round(cell.ink * (1 - clamp01(dust)));
				if (dotCount <= 0) {
					const star = starfield(index);
					emit(star?.text ?? " ", star?.fg, cellBg);
					continue;
				}
				// Pick `dotCount` distinct dots; the choice changes a few times per second so the dust shimmers.
				let bits = 0;
				let placed = 0;
				for (let attempt = 0; placed < dotCount && attempt < 32; attempt++) {
					const bit = DOT_BITS[Math.floor(hash(cell.seed * 7919 + frame * 131 + attempt) * 8)]!;
					if (bits & bit) continue;
					bits |= bit;
					placed++;
				}
				const fade = textFade + (1 - textFade) * clamp01(dust) ** 0.8;
				emit(BRAILLE[bits]!, mix(cell.fg, background, fade), cellBg);
			}
			lines.push(`${line}\x1b[0m`);
		}
		return lines;
	}

	private elapsed(): number {
		return (performance.now() - this.startTime) / 1000;
	}

	private exitProgress(): number {
		if (!this.exit) return 0;
		const duration = this.exit.landing.kind === "rewind" ? RADIUS_EXIT_DURATION : EXIT_DURATION;
		return clamp01((performance.now() - this.exit.start) / 1000 / duration);
	}

	private finish(): void {
		if (!this.timer) return;
		clearInterval(this.timer);
		this.timer = undefined;
		this.onDone();
	}

	/** The spinning puzzle's pose at `time`, `progress` of the way to the center. */
	private spinPose(width: number, height: number, progress: number, time: number): Pose {
		return {
			...this.placement(width, height, progress),
			yaw: spinAngle(time),
			// Tilts are zero at whole turns, so the camera looks straight at the front of the reassembled logo.
			pitch: 0.3 * Math.sin(spinPhase(time)) * progress,
			roll: 0.06 * Math.sin(2 * spinPhase(time)) * progress,
		};
	}

	/** The Radius morph at `time`: its prisms, seen from the morph's still camera. */
	private morphScene(width: number, height: number, progress: number, time: number, motion: RadiusMotion): Scene {
		const frame = radiusFrame(time, motion.colors);
		return {
			pose: { ...this.placement(width, height, progress), yaw: frame.yaw, pitch: frame.pitch, roll: 0 },
			boxes: [],
			prisms: frame.prisms,
		};
	}

	/** The puzzle's blocks, displaced from their places in the model by `offsets`. */
	private boxes(motion: PuzzleMotion, offsets: readonly Cell3[]): Box[] {
		const { columns, rows } = this.model;
		return motion.blocks.map((block, index) => {
			const [dx, dy, dz] = offsets[index]!;
			const x = block.home[0] - columns / 2 + dx;
			const y = block.home[1] - rows / 2 + dy;
			return { min: [x, y, dz - DEPTH / 2], max: [x + 1, y + 1, dz + DEPTH / 2], color: block.color };
		});
	}

	/** Each block's displacement from its place in the model at `time`, in grid units. */
	private blockOffsets(motion: PuzzleMotion, time: number): Array<[number, number, number]> {
		const blocks = motion.blocks;
		const home = (): Array<[number, number, number]> => blocks.map(() => [0, 0, 0]);
		if (time < PUZZLE_START) return home();
		const cycle = Math.floor((time - PUZZLE_START) / PUZZLE_CYCLE);
		const local = time - PUZZLE_START - cycle * PUZZLE_CYCLE;
		if (this.shuffle?.cycle !== cycle) this.shuffle = { cycle, steps: shuffleSteps(this.model, motion, cycle) };
		const steps = this.shuffle.steps;
		const offset = (position: Cell3, index: number): [number, number, number] => {
			const block = blocks[index]!.home;
			return [position[0] - block[0], position[1] - block[1], position[2] - block[2]];
		};
		const shuffleEnd = PUZZLE_STEP * PUZZLE_STEPS;
		if (local < shuffleEnd) {
			const step = Math.floor(local / PUZZLE_STEP);
			const progress = smooth((local - step * PUZZLE_STEP) / PUZZLE_STEP);
			return steps[step]!.map((from, index) => {
				const a = offset(from, index);
				const b = offset(steps[step + 1]![index]!, index);
				return [a[0] + (b[0] - a[0]) * progress, a[1] + (b[1] - a[1]) * progress, a[2] + (b[2] - a[2]) * progress];
			});
		}
		if (local < shuffleEnd + PUZZLE_RETURN) {
			// All blocks fly home at once. Alternating arcs in depth keep them from passing through each other.
			const u = (local - shuffleEnd) / PUZZLE_RETURN;
			const remaining = 1 - smooth(u);
			const arc = Math.sin(Math.PI * clamp01(u)) * 0.8;
			return steps[PUZZLE_STEPS]!.map((position, index) => {
				const [x, y, z] = offset(position, index);
				return [x * remaining, y * remaining, z * remaining + (index % 2 === 0 ? arc : -arc)];
			});
		}
		return home();
	}

	private flyProgress(time: number): number {
		return smooth((time - FLY_START) / FLY_DURATION);
	}

	private starAlpha(time: number): number {
		return smooth((time - STARS_START) / STARS_FADE);
	}

	private hintAlpha(time: number): number {
		return smooth((time - FLY_START - FLY_DURATION) / HINT_FADE);
	}

	/** Where the model is drawn and how large, `progress` of the way from its start to the center. */
	private placement(width: number, height: number, progress: number): Pick<Pose, "centerX" | "centerY" | "scale"> {
		const { columns, rows, cameraDistance, radius, widthShare, heightShare, origin, textRows } = this.model;
		const reach = radius * (cameraDistance / (cameraDistance - radius));
		// Lifting off, the front face must cover exactly the half-block cells (2x2 dots per pixel) despite the
		// perspective.
		const startScale = origin ? (2 * (cameraDistance - DEPTH / 2)) / cameraDistance : START_SCALE;
		// The model ends centered between the text rows, one row clear of them.
		const freeRows = height - textRows.top - textRows.bottom - 1;
		const endScale = Math.max(startScale, Math.min(width * 2 * widthShare, (freeRows * 4 * heightShare) / 2) / reach);
		const endX = width;
		const endY = (height + textRows.top - textRows.bottom) * 2;
		const startX = origin ? origin.column * 2 + columns : endX;
		const startY = origin ? origin.row * 4 + rows : endY;
		return {
			centerX: startX + (endX - startX) * progress,
			centerY: startY + (endY - startY) * progress,
			// Interpolate the zoom geometrically so it feels uniform.
			scale: startScale * (endScale / startScale) ** progress,
		};
	}

	/**
	 * The Radius morph's captions at `time`, faded by `fade`, at the bottom: the title, the feature (one or two
	 * rows), the sign-up offer, and the hint.
	 */
	private captionLabels(
		width: number,
		height: number,
		time: number,
		fade: number,
		background: Rgb,
		motion: RadiusMotion,
	): Array<Label | undefined> {
		const dim = toRgb(theme.colors.dim);
		const muted = toRgb(theme.colors.muted);
		const accent = toRgb(theme.colors.accent);
		const text = toRgb(theme.colors.text);
		const labels: Array<Label | undefined> = [];
		for (const caption of radiusCaptions(time, motion.onLogin !== undefined)) {
			const alpha = caption.alpha * fade;
			const decode = (row: number, parts: ReadonlyArray<{ text: string; color: Rgb }>, reveal = caption.reveal) =>
				this.decodedLabel(row, width, parts, reveal, alpha, background);
			switch (caption.kind) {
				case "title":
					labels.push(
						decode(height - 9, [
							...Array.from("Radius", (char, index) => ({
								text: char,
								color: this.shimmer(index, motion.colors),
							})),
							{ text: " extends your Pi", color: text },
						]),
					);
					break;
				case "feature": {
					const lines = wrapCaption(caption.text, Math.min(width - 4, CAPTION_WIDTH));
					if (!lines) break;
					// A second row starts decoding when the first is halfway.
					const firstRow = height - 5 - lines.length;
					lines.forEach((line, index) => {
						const reveal = clamp01(caption.reveal * (1 + index / 2) - index / 2);
						const at = line.indexOf(RADIUS_RAINBOW);
						const parts =
							at < 0
								? [{ text: line, color: muted }]
								: [
										{ text: line.slice(0, at), color: muted },
										...Array.from(RADIUS_RAINBOW, (char, offset) => ({
											text: char,
											color: this.rainbow(offset, background),
										})),
										{ text: line.slice(at + RADIUS_RAINBOW.length), color: muted },
									];
						labels.push(decode(firstRow + index, parts, reveal));
					});
					break;
				}
				case "sign-up": {
					const key = formatKeyText(getKeybindings().getKeys("tui.select.confirm")[0] ?? "enter");
					labels.push(
						decode(height - 4, [
							{ text: key, color: muted },
							{ text: " to ", color: dim },
							{ text: "sign up", color: accent },
						]),
					);
					break;
				}
				case "hint":
					labels.push(this.hint(width, height, alpha, background));
					break;
			}
		}
		return labels;
	}

	/**
	 * A centered label `reveal` of the way through decoding: settled characters, then a band of changing braille dust,
	 * then blanks. Undefined while hidden or when it does not fit.
	 */
	private decodedLabel(
		row: number,
		width: number,
		parts: ReadonlyArray<{ text: string; color: Rgb }>,
		reveal: number,
		alpha: number,
		background: Rgb,
	): Label | undefined {
		if (alpha <= 0 || reveal <= 0 || row < 0) return undefined;
		const label = centeredLabel(row, width, parts);
		if (label.text.length > width) return undefined;
		const front = reveal * (label.text.length + CAPTION_SCRAMBLE);
		const glyphFrame = Math.floor(this.elapsed() * CAPTION_GLYPHS_PER_SECOND);
		let text = "";
		for (let index = 0; index < label.text.length; index++) {
			const char = label.text[index]!;
			const color = label.colors[index]!;
			if (index < front - CAPTION_SCRAMBLE || char === " ") {
				text += char;
				label.colors[index] = mix(background, color, alpha);
			} else if (index < front) {
				text += CAPTION_DUST[Math.floor(hash(index * 977 + glyphFrame * 131 + row) * CAPTION_DUST.length)]!;
				label.colors[index] = mix(background, color, alpha * 0.6);
			} else {
				text += " ";
			}
		}
		return { ...label, text };
	}

	/** Color of character `index` of a rainbow text, flowing over time; darker on light backgrounds to stay legible. */
	private rainbow(index: number, background: Rgb): Rgb {
		const hue = (((index * RAINBOW_HUE_PER_CHAR - this.elapsed() * RAINBOW_HUE_PER_SECOND) % 360) + 360) % 360;
		const value = isLight(background) ? 0.7 : 1;
		const channel = (n: number) => {
			const k = (n + hue / 60) % 6;
			return 255 * value * (1 - 0.55 * Math.max(0, Math.min(k, 4 - k, 1)));
		};
		return [channel(5), channel(3), channel(1)];
	}

	/** Color of character `index` of "Radius": the logo's colors flow through it. */
	private shimmer(index: number, colors: RadiusColors): Rgb {
		const palette = [colors.blue, colors.teal, colors.yellow, colors.coral];
		const flow = index / SHIMMER_CHARS_PER_COLOR - this.elapsed() * SHIMMER_COLORS_PER_SECOND;
		const position = ((flow % palette.length) + palette.length) % palette.length;
		const band = Math.floor(position);
		return mix(palette[band]!, palette[(band + 1) % palette.length]!, smooth(position - band));
	}

	private hint(width: number, height: number, alpha: number, background: Rgb): Label | undefined {
		if (alpha <= 0) return undefined;
		const key = formatKeyText(getKeybindings().getKeys("tui.select.cancel")[0] ?? "escape");
		const result = centeredLabel(height - 2, width, [
			{ text: key, color: mix(background, toRgb(theme.colors.muted), alpha) },
			{ text: " to return", color: mix(background, toRgb(theme.colors.dim), alpha) },
		]);
		return result.text.length > width ? undefined : result;
	}

	/** A sparse, deterministic starfield: one braille dot in about STAR_DENSITY of all cells. */
	private prepareStars(width: number, height: number): Array<Star | undefined> {
		const stars = new Array<Star | undefined>(width * height);
		for (let index = 0; index < width * height; index++) {
			if (hash(index * 3 + 0x51ed) >= STAR_DENSITY) continue;
			const random = (salt: number) => hash(index * 7 + salt * 0x9e37);
			stars[index] = {
				glyph: BRAILLE[DOT_BITS[Math.floor(random(1) * 8)]!]!,
				tint: STAR_TINTS[Math.floor(random(2) * STAR_TINTS.length)]!,
				strength: 0.1 + random(3) * 0.12,
				phase: random(4) * Math.PI * 2,
				speed: 0.4 + random(5) * 0.8,
			};
		}
		return stars;
	}

	private prepareCells(width: number, foreground: Rgb): ScreenCell[][] {
		const cells = parseScreen(this.screen, width, foreground, this.background);
		const height = Math.max(1, this.tui.terminal.rows);
		const { columns, rows, origin } = this.model;
		// The dust spreads out from where the model starts.
		const centerX = origin ? origin.column + columns / 2 : width / 2;
		const centerY = origin ? origin.row + rows / 4 : height / 2;
		const farthest = Math.hypot(Math.max(centerX, width - centerX), Math.max(centerY, height - centerY) * 2);
		for (let row = 0; row < cells.length; row++) {
			const line = cells[row]!;
			for (let column = 0; column < line.length; column++) {
				const cell = line[column]!;
				// Wide graphemes share their first column's timing so both halves change together.
				const owner = cell.width === 0 ? line[column - 1]! : cell;
				const seed = hash(row * 65_537 + column);
				if (cell.width !== 0) {
					const distance = Math.hypot(column - centerX, (row - centerY) * 2) / farthest;
					cell.delay = FLY_START + distance * WAVE_SPREAD + seed * WAVE_JITTER;
				} else {
					cell.delay = owner.delay;
				}
				cell.seed = row * 65_537 + column;
				cell.ink = glyphInk(owner.text, seed);
			}
		}
		// The 3D model replaces its half-block rendering on screen.
		if (origin) {
			for (let row = origin.row; row < origin.row + Math.ceil(rows / 2); row++) {
				const line = cells[row];
				if (!line) continue;
				for (let column = origin.column; column < origin.column + columns; column++) {
					const cell = line[column];
					if (cell) {
						cell.text = " ";
						cell.width = 1;
						cell.ink = 0;
						cell.bg = undefined;
					}
				}
			}
		}
		return cells;
	}

	private pack(color: Rgb): number {
		return (Math.round(color[0]) << 16) | (Math.round(color[1]) << 8) | Math.round(color[2]);
	}

	private ansi(key: number, isBackground: boolean): string {
		const cacheKey = key * 2 + (isBackground ? 1 : 0);
		let value = this.ansiCache.get(cacheKey);
		if (value === undefined) {
			const color = rgbColor((key >> 16) & 255, (key >> 8) & 255, key & 255);
			const mode = theme.getColorMode();
			value = isBackground ? backgroundAnsi(color, mode) : foregroundAnsi(color, mode);
			this.ansiCache.set(cacheKey, value);
		}
		return value;
	}
}
