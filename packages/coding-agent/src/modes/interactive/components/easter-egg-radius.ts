import type { Prism, Rgb } from "./easter-egg-3d.ts";

/**
 * The Pi → Radius morph for the 3D easter egg (see easter-egg-3d.ts): the ten blocks of the pi logo rearrange into
 * the Radius logo while the camera holds still.
 *
 * The view tilts to a three-quarter angle. The blue column stays and the coral row slides one cell right. The coral
 * corner slides right to where the swoop begins, and the blue and yellow blocks beside it arc onto it there,
 * turquoise where they overlap, until all three meet in one turquoise block. That block bends in place into the
 * swoop; the last yellow block turns 45 degrees and stretches into the leg. The view turns back to the front. No block
 * ever splits or doubles, so each can be followed from start to end.
 *
 * It also times the captions the easter egg shows below the finished logo (radiusCaptions).
 *
 * Geometry is in logo cells: the logo is 4 x 4 cells with its top-left corner at (0, 0).
 */

/** The pi logo's three colors and the swoop's turquoise. */
export interface RadiusColors {
	coral: Rgb;
	blue: Rgb;
	yellow: Rgb;
	teal: Rgb;
}

/** The morph at one time: its blocks as prisms in model space, and the view's tilt. */
export interface RadiusFrame {
	prisms: Prism[];
	yaw: number;
	pitch: number;
}

// The morph's own clock, in seconds; storyTime maps the easter egg's clock onto it.
const TIMES = {
	lens: [1.0, 2.6],
	move: [2.8, 7.4],
	swoopShape: [7.4, 8.0],
	swoopSweep: [8.0, 9.2],
	legTurn: [9.2, 9.8],
	legGrow: [9.8, 10.5],
	lensBack: [10.3, 11.4],
} satisfies Record<string, readonly [number, number]>;
// The morph runs PACE times faster than TIMES, and RUSH times faster again from the end of the tilt until the leg
// is complete.
const PACE = 1.45;
const RUSH = 1.61;
const RUSH_START = TIMES.lens[1];
const RUSH_END = TIMES.legGrow[1];
// The easter egg's clock, times PACE, when the rush ends.
const RUSH_END_PACED = RUSH_START + (RUSH_END - RUSH_START) / RUSH;

/** Seconds from the easter egg's start until the morph has finished on the Radius logo. */
export const RADIUS_DURATION = (RUSH_END_PACED + TIMES.lensBack[1] - RUSH_END) / PACE;

/**
 * A line of text over the morph at one time. `reveal` runs from 0 to 1 while the text decodes out of braille dust;
 * `alpha` fades it in or out.
 */
export type RadiusCaption =
	| { kind: "title" | "sign-up" | "hint"; reveal: number; alpha: number }
	| { kind: "feature"; text: string; reveal: number; alpha: number };

/** What Radius adds, from the Radius announcement. The captions show one at a time, in this order, then repeat. */
export const RADIUS_FEATURES: readonly string[] = [
	"Curated frontier and open models, language, image and decision models, from hand-picked providers",
	"Memberships from $15, with $1 of free usage for every $5 spent",
	"Web search built in",
	"Virtual models and routing rules, set up from inside Pi",
	"Budgets for people, teams and agents",
	"Usage analytics",
	"Rules that trim context, so you pay for less",
	"Share artifacts with your team",
	"One account for your whole team",
];

/** Text in the features that the easter egg draws in rainbow colors. */
export const RADIUS_RAINBOW = "free usage";

// Caption times, in seconds since the easter egg started. "Radius extends your Pi" decodes as the view turns to the
// front on the finished logo; then the features cycle, the sign-up offer follows the first one, and the hint to
// leave comes last.
const TITLE = { start: RADIUS_DURATION - 1.1, reveal: 0.8 };
const FEATURES = { start: TITLE.start + 0.9, reveal: 0.8, fade: 0.5 };
// Each feature stays until it can be read at a relaxed pace: a second to find it, then 15 characters a second.
const FEATURE_PERIODS = RADIUS_FEATURES.map((text) => FEATURES.reveal + 1 + text.length / 15 + FEATURES.fade);
const FEATURE_CYCLE = FEATURE_PERIODS.reduce((sum, period) => sum + period, 0);
const SIGN_UP = { start: FEATURES.start + 1, reveal: 0.6 };
const HINT = { start: SIGN_UP.start + 0.8, fade: 0.5 };

/** The captions at `time` seconds since the easter egg started. `signUp` adds the sign-up offer. */
export function radiusCaptions(time: number, signUp: boolean): RadiusCaption[] {
	const captions: RadiusCaption[] = [];
	const decode = (kind: "title" | "sign-up", start: number, reveal: number) => {
		if (time > start) captions.push({ kind, reveal: Math.min(1, (time - start) / reveal), alpha: 1 });
	};
	decode("title", TITLE.start, TITLE.reveal);
	if (time > FEATURES.start) {
		let phase = (time - FEATURES.start) % FEATURE_CYCLE;
		let index = 0;
		while (index < FEATURE_PERIODS.length - 1 && phase >= FEATURE_PERIODS[index]!) phase -= FEATURE_PERIODS[index++]!;
		captions.push({
			kind: "feature",
			text: RADIUS_FEATURES[index]!,
			reveal: Math.min(1, phase / FEATURES.reveal),
			alpha: Math.min(1, (FEATURE_PERIODS[index]! - phase) / FEATURES.fade),
		});
	}
	if (signUp) decode("sign-up", SIGN_UP.start, SIGN_UP.reveal);
	if (time > HINT.start)
		captions.push({ kind: "hint", reveal: 1, alpha: Math.min(1, (time - HINT.start) / HINT.fade) });
	return captions;
}

/** The morph at `time` seconds since the easter egg started. */
export function radiusFrame(time: number, colors: RadiusColors): RadiusFrame {
	const story = storyTime(time);
	const lens = inOut(span(story, TIMES.lens)) * (1 - inOut(span(story, TIMES.lensBack)));
	const move = sine(span(story, TIMES.move));
	const prisms: Prism[] = [];
	const add = (outline: readonly Point[], [x, y, z]: Vec3, color: Rgb) =>
		prisms.push({ outline: outline.map(([px, py]) => [px + x - 2, py + y - 2]), z, color });
	const blue = place(SWOOP, move);
	const yellow = place(BLEND, move);
	// Blue comes from the left and yellow from the right; they overlap once less than a cell apart.
	const overlap = yellow[0] - blue[0] < 1;
	for (const block of BLOCKS) {
		if (block === COVERED && move >= 0.97) continue;
		if (block === BLEND && overlap) continue;
		if (block === SWOOP && overlap && move < 1) {
			const band = (left: number, right: number): Point[] => [
				[left, blue[1] - 0.5],
				[right, blue[1] - 0.5],
				[right, blue[1] + 0.5],
				[left, blue[1] + 0.5],
			];
			const height: Vec3 = [0, 0, blue[2]];
			add(band(blue[0] - 0.5, yellow[0] - 0.5), height, colors.blue);
			add(band(yellow[0] - 0.5, blue[0] + 0.5), height, colors.teal);
			add(band(blue[0] + 0.5, yellow[0] + 0.5), height, colors.yellow);
			continue;
		}
		const color = block === SWOOP && move >= 1 ? colors.teal : colors[block.color];
		add(outline(block, story), place(block, move), color);
	}
	return { prisms, yaw: -0.5 * lens, pitch: 0.62 * lens };
}

/** The morph's clock at `time` seconds since the easter egg started. */
function storyTime(time: number): number {
	const paced = time * PACE;
	if (paced <= RUSH_START) return paced;
	if (paced <= RUSH_END_PACED) return RUSH_START + (paced - RUSH_START) * RUSH;
	return RUSH_END + paced - RUSH_END_PACED;
}

type Point = readonly [number, number];
type Vec3 = readonly [number, number, number];

interface Block {
	color: "coral" | "blue" | "yellow";
	/** Centers of the block's cell before and after the move. */
	from: Point;
	to: Point;
	/** Height of the arc the block moves on, toward the camera. */
	lift: number;
}

// Outlines have SIDE points per side, so a square can morph point by point into the swoop and the leg.
const SIDE = 12;
// The swoop is a quarter of the ring around (1, 1) between radii 1.5 and 2.5.
const RING = { x: 1, y: 1, inner: 1.5, outer: 2.5 };
// Before it sweeps, the swoop is a wedge one cell long, measured along the ring's middle.
const SEED_ANGLE = 1 / ((RING.inner + RING.outer) / 2);
// Where the coral, blue and yellow blocks meet: the middle of that wedge, so the turquoise block bends in place.
const MEET = onRing((RING.inner + RING.outer) / 2, SEED_ANGLE / 2);

/** A block whose arc rises with the distance it moves, so paths cross over each other instead of through. */
function block(color: Block["color"], from: Point, to: Point): Block {
	return { color, from, to, lift: 0.5 + 0.55 * Math.hypot(to[0] - from[0], to[1] - from[1]) };
}

// The coral corner slides flat; blue and yellow arc equally high, so they meet level and overlap as one band.
const COVERED: Block = { color: "coral", from: [2.5, 1.5], to: MEET, lift: 0 };
const SWOOP: Block = { color: "blue", from: [1.5, 2.5], to: MEET, lift: 0.5 + 0.55 * Math.SQRT2 };
const BLEND: Block = { ...SWOOP, color: "yellow", from: [3.5, 2.5] };
const LEG_BLOCK = block("yellow", [3.5, 3.5], [3.5, 3.5]);
const BLOCKS: Block[] = [
	block("blue", [0.5, 1.5], [0.5, 1.5]),
	block("blue", [0.5, 2.5], [0.5, 2.5]),
	block("blue", [0.5, 3.5], [0.5, 3.5]),
	block("coral", [0.5, 0.5], [1.5, 0.5]),
	block("coral", [1.5, 0.5], [2.5, 0.5]),
	block("coral", [2.5, 0.5], [3.5, 0.5]),
	COVERED,
	SWOOP,
	BLEND,
	LEG_BLOCK,
];

/** A block's center at move progress `u`: a cubic arc that rises toward the camera and lands on its target. */
function place(block: Block, u: number): Vec3 {
	const v = 1 - u;
	const along = u * u * (3 - 2 * u);
	return [
		block.from[0] + (block.to[0] - block.from[0]) * along,
		block.from[1] + (block.to[1] - block.from[1]) * along,
		3 * v * u * block.lift,
	];
}

/** A block's outline relative to its center: a square, or on its way to the swoop or the leg. */
function outline(block: Block, story: number): readonly Point[] {
	if (block === SWOOP) {
		const sweep = sine(span(story, TIMES.swoopSweep));
		if (sweep > 0) return relative(wedge(SEED_ANGLE + (Math.PI / 2 - SEED_ANGLE) * sweep), MEET);
		return morph(SQUARE, relative(wedge(SEED_ANGLE), MEET), inOut(span(story, TIMES.swoopShape)));
	}
	if (block === LEG_BLOCK) {
		const grow = inOut(span(story, TIMES.legGrow));
		if (grow > 0) return morph(relative(LEG_FOOT, block.to), relative(LEG, block.to), grow);
		// The square turns 45 degrees while its center moves onto the foot's.
		const turn = inOut(span(story, TIMES.legTurn));
		const [cx, cy] = FOOT_CENTER;
		const angle = (turn * Math.PI) / 4;
		const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
		return SQUARE.map(([x, y]) => [x * cos - y * sin + cx * turn, x * sin + y * cos + cy * turn]);
	}
	return SQUARE;
}

function line(a: Point, b: Point): Point[] {
	return Array.from({ length: SIDE }, (_, i) => [
		a[0] + ((b[0] - a[0]) * i) / SIDE,
		a[1] + ((b[1] - a[1]) * i) / SIDE,
	]);
}

function onRing(radius: number, angle: number): Point {
	return [RING.x + Math.cos(angle) * radius, RING.y + Math.sin(angle) * radius];
}

function arc(radius: number, from: number, to: number): Point[] {
	return Array.from({ length: SIDE }, (_, i) => onRing(radius, from + ((to - from) * i) / SIDE));
}

/** The ring from angle 0 to `to`, starting at its edge at angle 0, as a square starts at its top-left corner. */
function wedge(to: number): Point[] {
	return [
		...line(onRing(RING.inner, 0), onRing(RING.outer, 0)),
		...arc(RING.outer, 0, to),
		...line(onRing(RING.outer, to), onRing(RING.inner, to)),
		...arc(RING.inner, to, 0),
	];
}

const SQUARE: Point[] = [
	...line([-0.5, -0.5], [0.5, -0.5]),
	...line([0.5, -0.5], [0.5, 0.5]),
	...line([0.5, 0.5], [-0.5, 0.5]),
	...line([-0.5, 0.5], [-0.5, -0.5]),
];

// Corners of the Radius logo's leg, from its SVG (560 units, 140 per cell). Its inner end follows the ring's outside.
const svg = (x: number, y: number): Point => [x / 140, y / 140];
const LEG_TOP = svg(432.014, 333.019);
const LEG_RIGHT = svg(560, 461.005);
const LEG_BOTTOM = svg(461.005, 560);
const LEG_LEFT = svg(333.019, 432.014);
const angleOf = ([x, y]: Point) => Math.atan2(y - RING.y, x - RING.x);
const LEG: Point[] = [
	...line(LEG_TOP, LEG_RIGHT),
	...line(LEG_RIGHT, LEG_BOTTOM),
	...line(LEG_BOTTOM, LEG_LEFT),
	...arc(RING.outer, angleOf(LEG_LEFT), angleOf(LEG_TOP)),
];

/** The leg's outer end, one cell turned 45 degrees: what the last yellow block becomes before it stretches. */
const LEG_FOOT: Point[] = (() => {
	const back = Math.SQRT1_2;
	const top: Point = [LEG_RIGHT[0] - back, LEG_RIGHT[1] - back];
	const left: Point = [LEG_BOTTOM[0] - back, LEG_BOTTOM[1] - back];
	return [...line(top, LEG_RIGHT), ...line(LEG_RIGHT, LEG_BOTTOM), ...line(LEG_BOTTOM, left), ...line(left, top)];
})();

// The foot's center relative to the last yellow block's center.
const FOOT_CENTER = centroid(relative(LEG_FOOT, LEG_BLOCK.to));

function relative(points: readonly Point[], [x, y]: Point): Point[] {
	return points.map(([px, py]) => [px - x, py - y]);
}

function morph(from: readonly Point[], to: readonly Point[], amount: number): Point[] {
	return from.map(([x, y], i) => [x + (to[i]![0] - x) * amount, y + (to[i]![1] - y) * amount]);
}

function centroid(points: readonly Point[]): Point {
	let x = 0;
	let y = 0;
	for (const [px, py] of points) {
		x += px;
		y += py;
	}
	return [x / points.length, y / points.length];
}

function span(time: number, [start, end]: readonly [number, number]): number {
	return Math.max(0, Math.min(1, (time - start) / (end - start)));
}

function inOut(u: number): number {
	return u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
}

function sine(u: number): number {
	return (1 - Math.cos(Math.PI * u)) / 2;
}
