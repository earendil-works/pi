// The Pi Roam intro's drawing (`intro.tsx` plays it): pi.dev's block logo built from the corners into the Pi symbol, on
// pi.dev's board, with its pieces, timing, palette and bevels; then the symbol in the brand's colors, which the intro
// carries onto the hero's own symbol. "ROAM" is Marcellus's outlines as path data (no font), the hero's wordmark.
// Pure drawing: a frame is cells, painted on a 2D canvas context. Its smooth version (the onboarding's building logo,
// `building-logo.tsx`) plays the same as a function of time, blocks at fractional cells gliding instead of stepping a
// cell per frame, and ends on the whole lockup (the symbol glided left, "ROAM" fading in beside it).

/**
 * A block's color: one of the falling pieces' four (named after pi.dev's, painted in the Pi logo's), the clear row's flash, the settled word's (`ink`: the page's
 * text), or one of the Pi symbol's three (`coral`, `blue`, `yellow`: the brand's logo tokens, flat).
 */
export type BlockColor = "cyan" | "red" | "green" | "orange" | "flash" | "ink" | SymbolColor;

/** The Pi symbol's colors. */
export type SymbolColor = "coral" | "blue" | "yellow";

/**
 * The colors the page gives: its text, the symbol's three and the logo's fourth, calamine blue (the brand's logo
 * tokens `--semantic-color-logo-symbol-1..4`); without `calamine` the green piece takes the symbol's blue.
 */
export type Palette = { readonly ink: string; readonly calamine?: string } & Readonly<Record<SymbolColor, string>>;

/** Cells by `row:column` key, each with its color. */
export type Cells = ReadonlyMap<string, BlockColor>;

/** One frame of the assembly and when it starts, in milliseconds from the intro's start. */
export type Frame = { readonly at: number; readonly cells: Cells };

/** The assembly: its frames, the last the symbol in its colors, which shows from `colored` on. */
export type Assembly = { readonly frames: readonly Frame[]; readonly colored: number };

/** The logo's 8 x 9 board sits in the middle of the intro's, so the pieces start off it, in its corners. */
const X_OFFSET = 9;
const Y_OFFSET = 4;

/** The intro's board, in cells. */
export const BOARD_W = 8 + 2 * X_OFFSET;
export const BOARD_H = 9 + 2 * Y_OFFSET;

/** The Pi symbol's lit cells on its 4 x 4 grid: row, column and color (the hero draws the same). */
export const SYMBOL: readonly (readonly [number, number, SymbolColor])[] = [
	[0, 0, "coral"],
	[0, 1, "coral"],
	[0, 2, "coral"],
	[1, 0, "blue"],
	[1, 2, "coral"],
	[2, 0, "blue"],
	[2, 1, "blue"],
	[2, 3, "yellow"],
	[3, 0, "blue"],
	[3, 3, "yellow"],
];

/** The symbol's top row and left column on the board, once the row cleared and the rest dropped. */
export const SYMBOL_TOP = 3 + Y_OFFSET;
export const SYMBOL_LEFT = 2 + X_OFFSET;

/** The logo's frame rate, and the row that clears. */
const FPS = 18;
const CLEAR_ROW = 6 + Y_OFFSET;

/**
 * The falling pieces' colors are the Pi logo's four (the brand's logo tokens, as bright as the symbol they become):
 * the orange piece cream yellow, the red coral red, the cyan cerulean blue, the green calamine blue.
 */
const PIECE_TONE: Partial<Record<BlockColor, "blue" | "coral" | "calamine" | "yellow">> = {
	cyan: "blue",
	red: "coral",
	green: "calamine",
	orange: "yellow",
};

/** The clear row's flash. */
const FLASH = "#fff5b4";

/**
 * How strong a piece's bevel is: its edges are its own color under black at this fraction of pi.dev's alphas, so the
 * hue reads as the logo's rather than darkened.
 */
const SHADE = 0.32;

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

/** Where the assembly plays in an area: the board's top-left and a cell's size, in CSS pixels from the area's corner. */
export type Stage = { readonly left: number; readonly top: number; readonly cell: number };

/** The widest the board is drawn, in CSS pixels. */
const STAGE_WIDTH = 820;

/**
 * Where the assembly plays in an area `width` wide, in a view `height` tall: as wide as the area allows up to 820 px,
 * centred across it and in the view's top 70 % (from the top once it is taller), as the intro has always played.
 */
export function stageOf(width: number, height: number): Stage {
	const boardWidth = Math.min(STAGE_WIDTH, width);
	const cell = boardWidth / BOARD_W;
	return { left: (width - boardWidth) / 2, top: Math.max(0, (0.7 * height - BOARD_H * cell) / 2), cell };
}

/** The symbol on the board, in its colors. */
export const SYMBOL_CELLS: Cells = word();

/**
 * The assembly, pi.dev's frames as they always played (about 2.2 seconds): the pieces from the corners, the bottom row
 * flashing and clearing, the rest dropping in ink, then the symbol in its colors.
 */
export function assembly(): Assembly {
	const frameMs = 1000 / FPS;
	const frames: Frame[] = [];
	let at = 0;
	const still = (cells: Cells, ms: number) => {
		frames.push({ at, cells });
		at += ms;
	};
	const settled = new Map<string, BlockColor>();
	still(new Map(), 28);
	PIECES.forEach((piece, index) => {
		// pi.dev's timing: a flight lasts its base time plus a little per cell of distance past six, at most 392 ms.
		const distance = Math.max(Math.abs(piece.to[0] - piece.from[0]), Math.abs(piece.to[1] - piece.from[1]));
		const ms = Math.min(392, (FLIGHT_MS[index] ?? 91) + Math.max(0, distance - 6) * 8);
		const count = Math.max(Math.round(ms / frameMs), 7);
		for (let i = 0; i < count; i++) {
			const t = easeOutCubic((i + 1) / count);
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
	still(word("ink"), 154);
	frames.push({ at, cells: SYMBOL_CELLS });
	return { frames, colored: at };
}

/** The cells showing at `t` milliseconds into `frames` (none before the first). */
export function cellsAt(frames: readonly Frame[], t: number): Cells {
	let cells: Cells = new Map();
	for (const frame of frames) {
		if (frame.at > t) break;
		cells = frame.cells;
	}
	return cells;
}

/** The symbol on the board, in its colors or all in `color`. */
function word(color?: BlockColor): Cells {
	return new Map(SYMBOL.map(([y, x, own]) => [key(y + SYMBOL_TOP, x + SYMBOL_LEFT), color ?? own] as const));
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

/** A block at a whole or fractional cell of the board, in its color. */
export type Placed = { readonly y: number; readonly x: number; readonly color: BlockColor };

/** What shows at one moment of the smooth assembly: the blocks, and how much of "ROAM" (2.5: two letters, a half). */
export type Moment = { readonly blocks: readonly Placed[]; readonly letters: number };

/** One stretch of the smooth assembly: how long it lasts and what shows `t` (0 to 1) through it. */
type Stretch = { readonly ms: number; readonly at: (t: number) => Moment };

/** The smooth assembly: its stretches in order (`smoothAssembly`), read by `momentAt`. */
export type SmoothAssembly = { readonly stretches: readonly Stretch[] };

/** What shows `ms` into the smooth assembly, or `undefined` once it ended (then `finalMoment` stays). */
export function momentAt(smooth: SmoothAssembly, ms: number): Moment | undefined {
	let left = ms;
	for (const stretch of smooth.stretches) {
		if (left < stretch.ms) return stretch.at(left / stretch.ms);
		left -= stretch.ms;
	}
	return undefined;
}

/** The smooth assembly's last moment: the whole lockup, what reduced motion shows at once. */
export function finalMoment(): Moment {
	return { blocks: symbolBlocks(lockup().shift), letters: ROAM_LETTERS.length };
}

/**
 * The assembly as a function of time (about 3.3 seconds): the pieces glide in from the corners, the bottom row flashes
 * (a flicker on purpose) and clears, the rest falls a row, the symbol takes its colors and glides left into the
 * lockup while "ROAM" fades in a letter at a time.
 */
export function smoothAssembly(): SmoothAssembly {
	const stretches: Stretch[] = [];
	const still = (blocks: readonly Placed[], ms: number) => stretches.push({ ms, at: () => ({ blocks, letters: 0 }) });
	const settled: Placed[] = [];
	still([], 28);
	PIECES.forEach((piece, index) => {
		const distance = Math.max(Math.abs(piece.to[0] - piece.from[0]), Math.abs(piece.to[1] - piece.from[1]));
		const before = [...settled];
		stretches.push({
			// A little longer than the stepped flight: a glide reads quicker than the same time in steps.
			ms: Math.min(520, (FLIGHT_MS[index] ?? 91) * 2.2 + Math.max(0, distance - 6) * 10),
			at: (t) => {
				const e = easeOutCubic(t);
				const y = piece.from[0] + (piece.to[0] - piece.from[0]) * e;
				const x = piece.from[1] + (piece.to[1] - piece.from[1]) * e;
				const flying = piece.cells.map(([dy, dx]) => ({ y: y + dy, x: x + dx, color: piece.color }));
				return { blocks: [...before, ...flying], letters: 0 };
			},
		});
		for (const [dy, dx] of piece.cells)
			settled.push({ y: piece.to[0] + dy, x: piece.to[1] + dx, color: piece.color });
		still([...settled], 60 + (HOLD_AFTER_MS[index] ?? 0));
	});
	for (let i = 0; i < 5; i++) {
		const lit = i % 2 === 0;
		const color = (block: Placed): BlockColor => (lit ? (block.y === CLEAR_ROW ? "flash" : "ink") : block.color);
		still(
			settled.map((block) => ({ ...block, color: color(block) })),
			45,
		);
	}
	const floating = settled
		.filter((block) => block.y !== CLEAR_ROW)
		.map((block) => ({ ...block, color: "ink" as const }));
	still(floating, 60);
	// Falling: slow at first, quicker as it lands, as a dropped thing does.
	stretches.push({
		ms: 260,
		at: (t) => ({ blocks: floating.map((block) => ({ ...block, y: block.y + t * t })), letters: 0 }),
	});
	still(symbolBlocks(0, "ink"), 200);
	still(symbolBlocks(0), 260);
	const { shift } = lockup();
	// The lettering starts as the symbol slows into place, so "ROAM" arrives with it rather than after it.
	stretches.push({
		ms: 700,
		at: (t) => ({
			blocks: symbolBlocks(shift * easeInOutCubic(t)),
			letters: Math.max(0, t - 0.7) * 2 * ROAM_LETTERS.length,
		}),
	});
	stretches.push({
		ms: 380,
		at: (t) => ({ blocks: symbolBlocks(shift), letters: (0.6 + 0.4 * t) * ROAM_LETTERS.length }),
	});
	return { stretches };
}

/** The settled symbol moved `shift` columns (a fraction while it glides), in its colors or all in `color`. */
function symbolBlocks(shift: number, color?: BlockColor): Placed[] {
	return SYMBOL.map(([y, x, own]) => ({ y: y + SYMBOL_TOP, x: x + SYMBOL_LEFT + shift, color: color ?? own }));
}

/** The lockup's units per cell: the brand's symbol is 560 units, four cells. */
const UNITS = 140;

/** How many cells one lockup unit is (the lettering's paths are in units). */
export const CELLS_PER_UNIT = 1 / UNITS;

/** The lettering: where it starts from the symbol's left, its baseline from the symbol's top, its width (units). */
const LETTERING_X = 735.2;
const BASELINE_Y = 564.6;
const LETTERING_WIDTH = 2393.2;

/** Where the lockup goes on the board: the symbol's move (whole columns), the lettering's left and baseline, in cells. */
export type Lockup = { readonly shift: number; readonly x: number; readonly baseline: number };

/** The lockup centred on the board: the symbol moved whole columns left, the lettering beside it. */
export function lockup(): Lockup {
	const width = (LETTERING_X + LETTERING_WIDTH) / UNITS;
	const left = Math.round((BOARD_W - width) / 2);
	return { shift: left - SYMBOL_LEFT, x: left + LETTERING_X / UNITS, baseline: SYMBOL_TOP + BASELINE_Y / UNITS };
}

function easeInOutCubic(t: number): number {
	return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
}

/**
 * "ROAM" in the Pi logo's lettering, as path data in the lockup's units: Marcellus's outlines, scaled as the Pi
 * lockup's "PI" (its cap height 569.6 units for the symbol's 560), tracked as its P and I are, the baseline at y 0
 * and each letter's origin from the first's. Made with fontTools from Marcellus Regular (SIL OFL 1.1, Brian J.
 * Bonislawsky), kerned with HarfBuzz.
 */
export const ROAM_LETTERS: readonly string[] = [
	"M140.6 -155.3Q140.6 -121.5 141.6 -96.3Q142.6 -71.1 144 -52.8Q145.4 -34.6 147.6 -22.2Q149.7 -9.9 152.1 -1.6V0H56.8V-1.6Q59.2 -9.9 61.4 -22.2Q63.6 -34.6 64.9 -52.8Q66.3 -71.1 67.3 -96.1Q68.3 -121.1 68.3 -155.3V-413.9Q68.3 -447.7 67.3 -472.9Q66.3 -498.1 64.9 -516.4Q63.6 -534.6 61.4 -547.2Q59.2 -559.7 56.8 -568V-569.6L73.5 -568Q81 -567.2 90.4 -567Q99.7 -566.8 109.6 -566.8Q125.1 -566.8 151.5 -570.6Q178 -574.4 218.9 -574.4Q257 -574.4 289.4 -564Q321.7 -553.7 345.6 -533.9Q369.4 -514 382.7 -485.2Q396 -456.4 396 -419.9Q396 -391.3 388.7 -366.8Q381.3 -342.4 368 -322.5Q354.7 -302.7 336 -287.4Q317.4 -272.1 294.3 -261.8L433.8 -65.9Q444.1 -51.2 453 -40.5Q462 -29.8 470.1 -22Q478.2 -14.3 485.8 -9.3Q493.3 -4.4 501.3 -1.6V0H386.5Q385.3 -7.5 378.7 -20.1Q372.2 -32.6 363.4 -44.9L222.8 -243.1Q213.7 -242.3 204.6 -241.7Q195.4 -241.1 185.9 -241.1Q174.8 -241.1 163.5 -241.9Q152.1 -242.7 140.6 -244.7ZM140.6 -275.7Q151.3 -273.3 162.5 -272.3Q173.6 -271.3 183.9 -271.3Q213.7 -271.3 238.3 -280.2Q263 -289.2 280.2 -307.4Q297.5 -325.7 307 -352.9Q316.6 -380.1 316.6 -416.7Q316.6 -446.5 309.8 -470.7Q303.1 -494.9 289.8 -511.8Q276.5 -528.7 256.2 -538Q235.9 -547.4 208.9 -547.4Q181.5 -547.4 165.2 -544.6Q149 -541.8 140.6 -538.6Z",
	"M767 -579.1Q833.3 -579.1 889.6 -557.5Q945.8 -535.8 986.7 -496.7Q1027.6 -457.6 1050.6 -402.8Q1073.7 -348 1073.7 -281.6Q1073.7 -243.9 1064.9 -207.3Q1056.2 -170.8 1039.3 -138.2Q1022.4 -105.7 997.8 -78.1Q973.2 -50.4 941.6 -30.4Q910 -10.3 871.9 1Q833.7 12.3 789.7 12.3Q723.3 12.3 667.1 -8.9Q610.9 -30.2 570 -69.1Q529.1 -108 506 -162.7Q483 -217.3 483 -284Q483 -321.7 491.7 -358.3Q500.5 -394.8 517.4 -427.8Q534.2 -460.8 558.7 -488.4Q583.1 -516 614.7 -536.2Q646.3 -556.5 684.6 -567.8Q722.9 -579.1 767 -579.1ZM789.7 -23.4Q833.7 -23.4 870.3 -39.3Q906.8 -55.2 933.2 -85.4Q959.7 -115.6 974.4 -159.1Q989.1 -202.6 989.1 -257.8Q989.1 -319 975 -371.2Q960.9 -423.4 933 -461.8Q905.2 -500.1 863.7 -521.7Q822.2 -543.4 767 -543.4Q722.9 -543.4 686.4 -527.7Q649.8 -512 623.4 -482.2Q597 -452.4 582.3 -409.1Q567.6 -365.8 567.6 -310.6Q567.6 -249.8 581.5 -197.2Q595.4 -144.6 623.2 -106.1Q651 -67.5 692.7 -45.5Q734.4 -23.4 789.7 -23.4Z",
	"M1526.9 0V-1.6Q1527.7 -3.6 1528.1 -7.5Q1528.5 -11.5 1528.5 -14.7Q1528.5 -27 1525.1 -41.9Q1521.7 -56.8 1512.2 -79L1464.1 -187.1Q1441.9 -187.9 1404.9 -187.9Q1368 -187.9 1325.1 -187.9Q1293.7 -187.9 1264.5 -187.9Q1235.3 -187.9 1211.9 -187.1L1166.2 -82.2Q1160.3 -67.5 1153.5 -50Q1146.7 -32.6 1146.7 -14.7Q1146.7 -9.5 1147.5 -6.2Q1148.3 -2.8 1149.1 -1.6V0H1068.1V-1.6Q1075.2 -9.1 1086 -28.4Q1096.7 -47.7 1109.4 -76.7L1337 -581.5H1368.8L1584.5 -96.1Q1592 -79 1600.2 -63Q1608.3 -46.9 1615.5 -34.2Q1622.6 -21.4 1628.2 -12.7Q1633.7 -4 1635.7 -1.6V0ZM1269.5 -222Q1292.5 -222 1316.8 -222.2Q1341 -222.4 1364.2 -222.6Q1387.5 -222.8 1408.9 -223Q1430.4 -223.2 1447.8 -223.6L1336.2 -475.9L1226.6 -222Z",
	"M1626.2 -1.6Q1630.5 -7.9 1636.1 -20.5Q1641.7 -33 1644.8 -52Q1649.2 -79.8 1654.6 -114.6Q1659.9 -149.4 1665.7 -187.5Q1671.5 -225.6 1677.2 -265.5Q1683 -305.5 1688.3 -344.2Q1693.7 -382.9 1698.7 -418.9Q1703.6 -454.8 1707.6 -484.6Q1711.6 -514.4 1714.2 -536.4Q1716.7 -558.5 1717.9 -569.6H1768.4L2018.2 -102.5L2266.1 -569.6H2303.8L2369 -97.7Q2371.7 -75.5 2374.9 -59.6Q2378.1 -43.7 2381.3 -32.4Q2384.5 -21.1 2387.4 -13.7Q2390.4 -6.4 2393.2 -1.6V0H2293.1V-1.6Q2295.1 -6 2296.9 -15.9Q2298.7 -25.8 2298.7 -39.7Q2298.7 -44.9 2298.3 -50.2Q2297.9 -55.6 2297.1 -62L2246.6 -442.5L2012.3 -1.6L1984.9 -4.8L1748.9 -446.5Q1735 -352.3 1724.7 -272.5Q1720.3 -238.3 1715.9 -204.4Q1711.6 -170.4 1708.2 -141Q1704.8 -111.6 1702.8 -89.2Q1700.9 -66.7 1700.9 -56Q1700.9 -42.5 1701.7 -32.2Q1702.4 -21.8 1703.2 -14.7Q1704.4 -6.4 1705.6 0H1626.2Z",
];

/** Where the board goes on a canvas: its top-left corner and a cell's size, in device pixels (fractions allowed). */
export type Grid = { readonly left: number; readonly top: number; readonly cell: number };

/**
 * Paints `cells` on `ctx` at `grid` in the page's `palette`, every cell's edges on whole device pixels as the page's
 * own boxes are, so the symbol's flat cells match the hero's pixel for pixel. It paints over what is there.
 */
export function paintCells(ctx: CanvasRenderingContext2D, cells: Cells, grid: Grid, palette: Palette) {
	const blocks: Placed[] = [];
	for (const [k, color] of cells) {
		const [y = 0, x = 0] = k.split(":").map(Number);
		blocks.push({ y, x, color });
	}
	paintBlocks(ctx, blocks, grid, palette);
}

/**
 * Paints `blocks` (at whole or fractional cells) on `ctx` at `grid` in the page's `palette`, each block's edges on
 * whole device pixels; blocks of one color a whole cell apart (one piece, the settled symbol) meet with fainter edges.
 * It paints over what is there.
 */
export function paintBlocks(ctx: CanvasRenderingContext2D, blocks: readonly Placed[], grid: Grid, palette: Palette) {
	const xLine = (x: number) => Math.round(grid.left + x * grid.cell);
	const yLine = (y: number) => Math.round(grid.top + y * grid.cell);
	// Hundredths of a cell: a glide's fractions compare alike once rounded.
	const spot = (y: number, x: number, color: BlockColor) => `${Math.round(y * 100)}:${Math.round(x * 100)}:${color}`;
	const at = new Set(blocks.map((block) => spot(block.y, block.x, block.color)));
	for (const { y, x, color } of blocks) {
		const left = xLine(x);
		const top = yLine(y);
		const same = (dy: number, dx: number) => at.has(spot(y + dy, x + dx, color));
		paintBlock(ctx, { left, top, width: xLine(x + 1) - left, height: yLine(y + 1) - top }, color, palette, {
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
 * One block as pi.dev draws it: its face, a touch lighter above and darker below, and bevelled edges, fainter where it
 * meets a block of its own color; a piece's face is the logo's color itself and its bevel a light shade of it. The
 * flash, the word's color and the symbol's are flat.
 */
function paintBlock(ctx: CanvasRenderingContext2D, box: Box, color: BlockColor, palette: Palette, same: Sides) {
	const tone = PIECE_TONE[color];
	const symbol = color === "ink" || color === "coral" || color === "blue" || color === "yellow";
	ctx.fillStyle = symbol ? palette[color] : tone === undefined ? FLASH : (palette[tone] ?? palette.blue);
	ctx.fillRect(box.left, box.top, box.width, box.height);
	if (tone === undefined) return;
	const border = "#000000";
	const inner = { left: box.left + 1, top: box.top + 1, width: box.width - 2, height: box.height - 2 };
	const inset = box.width > 4 && box.height > 4;
	const fill = (style: string, alpha: number, x: number, y: number, w: number, h: number) => {
		if (alpha <= 0 || w <= 0 || h <= 0) return;
		ctx.globalAlpha = style === border ? alpha * SHADE : alpha;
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
