// The Pi Roam intro's drawing (`intro.tsx` plays it): pi.dev's block logo, the same board, pieces, palette and bevels
// as its home page's hero logo, with each piece flying in from a corner (clockwise from the bottom left), the bottom
// row clearing into "Pi"; then Pi moves left and "Roam" appears beside it: the R is Radius's symbol, "oam" is set in
// the page's UI font. Pure drawing: a frame is the cells and what of "Roam" shows, painted on a 2D canvas context.

/** A block's color: one of the logo's four, the clear row's flash, or the settled word's (`ink`: the page's text). */
export type BlockColor = "cyan" | "red" | "green" | "orange" | "flash" | "ink";

/** Cells by `row:column` key, each with its color. */
export type Cells = ReadonlyMap<string, BlockColor>;

/** One frame: the blocks, and the R's opacity and how many letters of "oam" show (Pi's move is in the cells). */
export type Frame = { readonly cells: Cells; readonly r: number; readonly letters: number };

/** One step of the intro: a frame and how long it stays, in milliseconds. */
export type Step = { readonly frame: Frame; readonly ms: number };

/** The logo's 8 x 9 board sits in the middle of the intro's, so the pieces start off it, in its corners. */
const X_OFFSET = 9;
const Y_OFFSET = 4;

/** The intro's board, in cells. */
export const BOARD_W = 8 + 2 * X_OFFSET;
export const BOARD_H = 9 + 2 * Y_OFFSET;

/** The logo's frame rate, and the row that clears. */
const FPS = 18;
const CLEAR_ROW = 6 + Y_OFFSET;

const FILL: Record<Exclude<BlockColor, "ink">, string> = {
	cyan: "#4B607C",
	red: "#8F4632",
	green: "#A3A473",
	orange: "#D4904E",
	flash: "#fff5b4",
};

const BORDER: Partial<Record<BlockColor, string>> = {
	cyan: "#2D3D55",
	red: "#4F271C",
	green: "#5A5A3F",
	orange: "#754F2B",
};

/** A piece: its color, its cells relative to its top-left, where it starts (a corner) and where it lands. */
type Piece = {
	readonly color: BlockColor;
	readonly cells: readonly (readonly [number, number])[];
	readonly from: readonly [number, number];
	readonly to: readonly [number, number];
};

// The pieces in the order they land, each from a corner, clockwise from the bottom left ([row, column] throughout).
const PIECES: readonly Piece[] = [
	{
		color: "orange",
		cells: [
			[0, 0],
			[0, 1],
			[0, 2],
			[0, 3],
		],
		from: [BOARD_H + 1, -4],
		to: [6 + Y_OFFSET, 1 + X_OFFSET],
	},
	{
		color: "red",
		cells: [
			[0, 0],
			[1, 0],
			[1, 1],
			[2, 0],
		],
		from: [-3, -3],
		to: [3 + Y_OFFSET, 2 + X_OFFSET],
	},
	{
		color: "cyan",
		cells: [
			[0, 0],
			[0, 1],
			[0, 2],
			[1, 2],
		],
		from: [-2, BOARD_W + 1],
		to: [2 + Y_OFFSET, 2 + X_OFFSET],
	},
	{
		color: "green",
		cells: [
			[0, 0],
			[1, 0],
			[2, 0],
			[2, 1],
		],
		from: [BOARD_H + 1, BOARD_W + 1],
		to: [4 + Y_OFFSET, 5 + X_OFFSET],
	},
];

/** How long each piece's flight takes before its distance adds to it, and the pause after each lands. */
const FLIGHT_MS = [91, 91, 91, 91];
const HOLD_AFTER_MS = [11, 11, 11, 49];

/** The settled word "Pi", once the row cleared and the rest dropped: [row, column]. */
const WORD: readonly (readonly [number, number])[] = [
	[3, 2],
	[3, 3],
	[3, 4],
	[4, 2],
	[4, 4],
	[5, 2],
	[5, 3],
	[5, 5],
	[6, 2],
	[6, 5],
].map(([y, x]) => [y + Y_OFFSET, x + X_OFFSET] as const);

/** The word's top row and height: the R is as tall, "oam" stands on its baseline. */
export const WORD_TOP = 3 + Y_OFFSET;
export const WORD_ROWS = 4;

/** Radius's symbol, its 560 x 560 artwork: each part's color and path. */
export const RADIUS_SYMBOL: readonly { readonly fill: string; readonly d: string }[] = [
	{
		fill: "#f1be58",
		d: "M560 461.005L461.005 560L333.019 432.014C372.288 406.005 406.005 372.288 432.014 333.019L560 461.005Z",
	},
	{ fill: "#4d9abf", d: "M140 560H0V140H140V560Z" },
	{ fill: "#f08f88", d: "M560 0V140H140V0H560Z" },
	{ fill: "#83ccd2", d: "M490 140C490 333.3 333.3 490 140 490V350C255.98 350 350 255.98 350 140H490Z" },
];

/** The rest of "Roam" after the R. */
export const OAM = "oam";

/** Cells between Pi and the R, and between the R and "oam". */
const R_GAP = 1.5;
const OAM_GAP = 0.3;

/** Where "Pi Roam" goes once "oam" is `oamCells` wide: Pi's move (whole columns), the R's and "oam"'s columns. */
export type RoamLayout = { readonly shift: number; readonly rX: number; readonly oamX: number };

/** "Pi Roam" centered on the board, "oam" being `oamCells` wide. */
export function roamLayout(oamCells: number): RoamLayout {
	const left = Math.round((BOARD_W - (4 + R_GAP + WORD_ROWS + OAM_GAP + oamCells)) / 2);
	const rX = left + 4 + R_GAP;
	return { shift: left - (2 + X_OFFSET), rX, oamX: rX + WORD_ROWS + OAM_GAP };
}

/** The intro's steps, "oam" being `oamCells` wide: about three seconds in all. */
export function introSteps(oamCells: number): readonly Step[] {
	const frameMs = 1000 / FPS;
	const steps: Step[] = [];
	const still = (cells: Cells, ms: number, r = 0, letters = 0) => steps.push({ frame: { cells, r, letters }, ms });
	const settled = new Map<string, BlockColor>();
	still(new Map(), 28);
	PIECES.forEach((piece, index) => {
		// pi.dev's timing: a flight lasts its base time plus a little per cell of distance past six, at most 392 ms.
		const distance = Math.max(Math.abs(piece.to[0] - piece.from[0]), Math.abs(piece.to[1] - piece.from[1]));
		const ms = Math.min(392, (FLIGHT_MS[index] ?? 91) + Math.max(0, distance - 6) * 8);
		const frames = Math.max(Math.round(ms / frameMs), 7);
		for (let i = 0; i < frames; i++) {
			const t = easeOutCubic((i + 1) / frames);
			const y = Math.round(piece.from[0] + (piece.to[0] - piece.from[0]) * t);
			const x = Math.round(piece.from[1] + (piece.to[1] - piece.from[1]) * t);
			still(withPiece(settled, piece, y, x), frameMs);
		}
		for (const [y, x] of piece.cells) settled.set(key(piece.to[0] + y, piece.to[1] + x), piece.color);
		still(new Map(settled), 35 + (HOLD_AFTER_MS[index] ?? 0));
	});
	// The bottom row flashes while the rest turns the word's color, five times, then clears and the rest drops a row.
	for (let i = 0; i < 5; i++) {
		const cells = new Map<string, BlockColor>();
		for (const [k, color] of settled) cells.set(k, i % 2 === 0 ? "ink" : color);
		if (i % 2 === 0) for (let x = 1 + X_OFFSET; x <= 6 + X_OFFSET; x++) cells.set(key(CLEAR_ROW, x), "flash");
		still(cells, 35);
	}
	const floating = new Map<string, BlockColor>();
	for (const k of settled.keys()) if (!k.startsWith(`${CLEAR_ROW}:`)) floating.set(k, "ink");
	still(floating, 49);
	const layout = roamLayout(oamCells);
	still(word(0), 154 + 120);
	// Pi moves left a column a frame, slowing at the end; the R fades in; "oam" appears a letter at a time.
	const columns = -layout.shift;
	for (let step = 1; step <= columns; step++) still(word(-step), step > columns - 3 ? 70 : 40);
	for (const r of [0.25, 0.5, 0.75]) still(word(layout.shift), 45, r);
	still(word(layout.shift), 120, 1);
	for (let letters = 1; letters <= OAM.length; letters++) still(word(layout.shift), 130, 1, letters);
	return steps;
}

/** The last frame: "Pi Roam", what reduced motion shows at once. */
export function finalFrame(oamCells: number): Frame {
	return { cells: word(roamLayout(oamCells).shift), r: 1, letters: OAM.length };
}

/** The settled word "Pi" moved `shift` columns. */
function word(shift: number): Cells {
	return new Map(WORD.map(([y, x]) => [key(y, x + shift), "ink"] as const));
}

function withPiece(settled: Cells, piece: Piece, y: number, x: number): Cells {
	const cells = new Map(settled);
	for (const [dy, dx] of piece.cells) cells.set(key(y + dy, x + dx), piece.color);
	return cells;
}

function key(y: number, x: number): string {
	return `${y}:${x}`;
}

function easeOutCubic(t: number): number {
	return 1 - (1 - t) ** 3;
}

/** Paints `cells` on `ctx`, a canvas `width` x `height` pixels for the whole board; `ink` is the word's color. */
export function paintCells(ctx: CanvasRenderingContext2D, cells: Cells, width: number, height: number, ink: string) {
	ctx.clearRect(0, 0, width, height);
	const xLine = (x: number) => Math.round((x * width) / BOARD_W);
	const yLine = (y: number) => Math.round((y * height) / BOARD_H);
	for (const [k, color] of cells) {
		const [y = 0, x = 0] = k.split(":").map(Number);
		const left = xLine(x);
		const top = yLine(y);
		const same = (dy: number, dx: number) => cells.get(key(y + dy, x + dx)) === color;
		paintBlock(ctx, { left, top, width: xLine(x + 1) - left, height: yLine(y + 1) - top }, color, ink, {
			top: same(-1, 0),
			right: same(0, 1),
			bottom: same(1, 0),
			left: same(0, -1),
		});
	}
}

type Box = { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
type Sides = { readonly top: boolean; readonly right: boolean; readonly bottom: boolean; readonly left: boolean };

/**
 * One block as pi.dev draws it: its face, lighter above and darker below, and bevelled edges, fainter where it meets a
 * block of its own color. The flash and the word's color are flat.
 */
function paintBlock(ctx: CanvasRenderingContext2D, box: Box, color: BlockColor, ink: string, same: Sides) {
	ctx.fillStyle = color === "ink" ? ink : FILL[color];
	ctx.fillRect(box.left, box.top, box.width, box.height);
	const border = BORDER[color];
	if (border === undefined) return;
	const inner = { left: box.left + 1, top: box.top + 1, width: box.width - 2, height: box.height - 2 };
	const inset = box.width > 4 && box.height > 4;
	const fill = (style: string, alpha: number, x: number, y: number, w: number, h: number) => {
		if (alpha <= 0 || w <= 0 || h <= 0) return;
		ctx.globalAlpha = alpha;
		ctx.fillStyle = style;
		ctx.fillRect(x, y, w, h);
		ctx.globalAlpha = 1;
	};
	if (inner.width > 0 && inner.height > 0) {
		const upper = Math.max(1, Math.floor(inner.height * 0.55));
		fill("#ffffff", 0.08, inner.left, inner.top, inner.width, upper);
		fill("#000000", 0.06, inner.left, inner.top + upper, inner.width, inner.height - upper);
	}
	const topOuter = same.top ? 1 : 2;
	const topInner = same.top ? 0.5 : 1;
	const bottomOuter = same.bottom ? 1 : 2;
	const bottomInner = same.bottom ? 0.5 : 1;
	fill("#ffffff", same.top ? Math.max(0.12, 0.28 * 0.45) : 0.28, box.left, box.top, box.width, topOuter);
	fill(border, same.bottom ? 0.24 : 1, box.left, box.top + box.height - bottomOuter, box.width, bottomOuter);
	if (inset) {
		fill("#ffffff", same.top ? 0.06 : 0.14, inner.left, box.top + topOuter, inner.width, topInner);
		const y = box.top + box.height - bottomOuter - bottomInner;
		fill(border, same.bottom ? 0.12 : 0.78, inner.left, y, inner.width, bottomInner);
	}
	const leftOuter = same.left ? 1 : 2;
	const rightOuter = same.right ? 1 : 2;
	fill(border, same.left ? 0.22 : 0.62, box.left, box.top, leftOuter, box.height);
	fill(border, same.right ? 0.22 : 0.62, box.left + box.width - rightOuter, box.top, rightOuter, box.height);
	if (inset) {
		fill(
			same.left ? "#ffffff" : border,
			same.left ? 0.08 : 0.38,
			inner.left,
			inner.top,
			same.left ? 0.5 : 1,
			inner.height,
		);
		const x = box.left + box.width - rightOuter;
		fill(same.right ? "#ffffff" : border, same.right ? 0.08 : 0.38, x, inner.top, same.right ? 0.5 : 1, inner.height);
	}
}
