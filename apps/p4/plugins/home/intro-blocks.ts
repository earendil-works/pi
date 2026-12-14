// The Pi Roam intro's drawing (`intro.tsx` plays it): pi.dev's block logo, the same board, pieces, palette and bevels
// as its home page's hero logo, with each piece flying in from a corner (clockwise from the bottom left), the bottom
// row clearing into "Pi"; the word takes the Pi symbol's colors, moves left, and "Roam" appears beside it as the Pi
// logo's lettering would set it ("PI" in the brand's horizontal lockup): the brand's wordmarks are Marcellus outlines,
// so "Roam" is Marcellus's outlines too, as path data (no font), at the lockup's size, gap and tracking. Pure drawing:
// a frame is the cells and how many letters show, painted on a 2D canvas context.

/**
 * A block's color: one of the falling pieces' four, the clear row's flash, the settled word's (`ink`: the page's
 * text), or one of the Pi symbol's three (`coral`, `blue`, `yellow`: the brand's logo tokens, flat).
 */
export type BlockColor = "cyan" | "red" | "green" | "orange" | "flash" | "ink" | SymbolColor;

/** The Pi symbol's colors. */
export type SymbolColor = "coral" | "blue" | "yellow";

/** The colors the page gives: its text, the symbol's three and the wordmark's (the brand's logo tokens). */
export type Palette = { readonly ink: string; readonly wordmark: string } & Readonly<Record<SymbolColor, string>>;

/** Cells by `row:column` key, each with its color. */
export type Cells = ReadonlyMap<string, BlockColor>;

/** One frame: the blocks, and how many letters of "Roam" show (Pi's move is in the cells). */
export type Frame = { readonly cells: Cells; readonly letters: number };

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

const FILL: Record<Exclude<BlockColor, "ink" | SymbolColor>, string> = {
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

/** The settled word "Pi", once the row cleared and the rest dropped: [row, column] and its color in the Pi symbol. */
const WORD: readonly (readonly [number, number, SymbolColor])[] = (
	[
		[3, 2, "coral"],
		[3, 3, "coral"],
		[3, 4, "coral"],
		[4, 2, "blue"],
		[4, 4, "coral"],
		[5, 2, "blue"],
		[5, 3, "blue"],
		[5, 5, "yellow"],
		[6, 2, "blue"],
		[6, 5, "yellow"],
	] as const
).map(([y, x, color]) => [y + Y_OFFSET, x + X_OFFSET, color] as const);

/** The word's top row and left column on the logo's board: the symbol's top-left, four cells square. */
const WORD_TOP = 3 + Y_OFFSET;
const WORD_LEFT = 2 + X_OFFSET;

/** The lockup's units per cell: the brand's symbol is 560 units, four cells. */
const UNITS = 140;

/**
 * "Roam" in the Pi logo's lettering, as path data in the lockup's units: Marcellus's outlines, scaled as the Pi
 * lockup's "PI" (its cap height 569.6 units for the symbol's 560), tracked as its P and I are, the baseline at y 0
 * and each letter's origin from the first's. Made with fontTools from Marcellus Regular (SIL OFL 1.1, Brian J.
 * Bonislawsky), kerned with HarfBuzz.
 */
export const ROAM_LETTERS: readonly string[] = [
	"M140.6 -155.3Q140.6 -121.5 141.6 -96.3Q142.6 -71.1 144 -52.8Q145.4 -34.6 147.6 -22.2Q149.7 -9.9 152.1 -1.6V0H56.8V-1.6Q59.2 -9.9 61.4 -22.2Q63.6 -34.6 64.9 -52.8Q66.3 -71.1 67.3 -96.1Q68.3 -121.1 68.3 -155.3V-413.9Q68.3 -447.7 67.3 -472.9Q66.3 -498.1 64.9 -516.4Q63.6 -534.6 61.4 -547.2Q59.2 -559.7 56.8 -568V-569.6L73.5 -568Q81 -567.2 90.4 -567Q99.7 -566.8 109.6 -566.8Q125.1 -566.8 151.5 -570.6Q178 -574.4 218.9 -574.4Q257 -574.4 289.4 -564Q321.7 -553.7 345.6 -533.9Q369.4 -514 382.7 -485.2Q396 -456.4 396 -419.9Q396 -391.3 388.7 -366.8Q381.3 -342.4 368 -322.5Q354.7 -302.7 336 -287.4Q317.4 -272.1 294.3 -261.8L433.8 -65.9Q444.1 -51.2 453 -40.5Q462 -29.8 470.1 -22Q478.2 -14.3 485.8 -9.3Q493.3 -4.4 501.3 -1.6V0H386.5Q385.3 -7.5 378.7 -20.1Q372.2 -32.6 363.4 -44.9L222.8 -243.1Q213.7 -242.3 204.6 -241.7Q195.4 -241.1 185.9 -241.1Q174.8 -241.1 163.5 -241.9Q152.1 -242.7 140.6 -244.7ZM140.6 -275.7Q151.3 -273.3 162.5 -272.3Q173.6 -271.3 183.9 -271.3Q213.7 -271.3 238.3 -280.2Q263 -289.2 280.2 -307.4Q297.5 -325.7 307 -352.9Q316.6 -380.1 316.6 -416.7Q316.6 -446.5 309.8 -470.7Q303.1 -494.9 289.8 -511.8Q276.5 -528.7 256.2 -538Q235.9 -547.4 208.9 -547.4Q181.5 -547.4 165.2 -544.6Q149 -541.8 140.6 -538.6Z",
	"M478.2 -204.2Q478.2 -249.1 494.9 -287.4Q511.6 -325.7 540.8 -353.9Q570 -382.1 609.7 -398Q649.4 -413.9 695.1 -413.9Q740 -413.9 779.5 -399Q819 -384.1 848.4 -356.7Q877.8 -329.3 894.7 -290Q911.6 -250.6 911.6 -201.8Q911.6 -160.9 897.3 -123.1Q883 -85.4 855.2 -56.4Q827.4 -27.4 787.1 -10.1Q746.8 7.1 694.3 7.1Q649.8 7.1 610.5 -7.5Q571.2 -22.2 541.8 -49.7Q512.4 -77.1 495.3 -116.2Q478.2 -155.3 478.2 -204.2ZM703.5 -21.8Q731.7 -21.8 755.3 -33Q778.9 -44.1 796 -65.1Q813.1 -86.2 822.6 -116.4Q832.2 -146.6 832.2 -184.7Q832.2 -227.6 823 -264.3Q813.9 -301.1 795.8 -327.9Q777.7 -354.7 750.3 -369.8Q722.9 -384.9 686.4 -384.9Q658.2 -384.9 634.7 -374Q611.3 -363.1 594 -342.4Q576.7 -321.7 567.2 -291.8Q557.7 -261.8 557.7 -223.6Q557.7 -180.7 567 -143.8Q576.4 -106.8 594.6 -79.6Q612.9 -52.4 640.1 -37.1Q667.3 -21.8 703.5 -21.8Z",
	"M938.6 -117.2Q938.6 -148.6 951.5 -171.6Q964.4 -194.6 985.9 -210.9Q1007.3 -227.2 1034.7 -237.3Q1062.1 -247.5 1091.5 -253.2Q1120.9 -259 1149.5 -261.2Q1178.1 -263.4 1202 -263.7V-284Q1202 -310.2 1195.2 -329.3Q1188.5 -348.4 1176.1 -360.9Q1163.8 -373.4 1146.5 -379.5Q1129.3 -385.7 1108.6 -385.7Q1094.3 -385.7 1080.4 -383.3Q1066.5 -380.9 1051.6 -375.4Q1036.7 -369.8 1020.2 -360.3Q1003.8 -350.7 984.7 -336L980.7 -338.4L1007.7 -394.4Q1020.8 -400.4 1033.5 -404.2Q1046.3 -407.9 1059.4 -410.3Q1072.5 -412.7 1086.2 -413.7Q1099.9 -414.7 1115 -414.7Q1156.7 -414.7 1186.3 -404.6Q1215.9 -394.4 1234.7 -376.8Q1253.6 -359.1 1262.3 -335.4Q1271.1 -311.8 1271.1 -284.8V-155.3Q1271.1 -121.5 1272.1 -96.3Q1273.1 -71.1 1274.5 -52.8Q1275.8 -34.6 1278 -22.2Q1280.2 -9.9 1282.6 -1.6V0H1194.8V-1.6Q1196.8 -7.9 1197.8 -15.9Q1198.8 -23.8 1199.6 -35Q1191.2 -27.8 1179.9 -20.3Q1168.6 -12.7 1154.1 -6.6Q1139.6 -0.4 1121.9 3.4Q1104.2 7.1 1083.2 7.1Q1014.1 7.1 976.3 -25.2Q938.6 -57.6 938.6 -117.2ZM1202 -232.8Q1165.8 -232.4 1132.4 -228.6Q1099.1 -224.8 1073.5 -212.9Q1047.8 -201 1032.5 -178.9Q1017.3 -156.9 1017.3 -120.4Q1017.3 -73.5 1040.7 -48.9Q1064.1 -24.2 1105.4 -24.2Q1124.5 -24.2 1140.2 -29.6Q1155.9 -35 1168 -43.1Q1180.1 -51.2 1188.5 -61Q1196.8 -70.7 1201.2 -79.8Q1202 -94.9 1202 -113.4Q1202 -131.9 1202 -155.3Z",
	"M1625.8 -267.7Q1625.8 -293.9 1620.4 -313Q1615.1 -332.1 1604.9 -344.6Q1594.8 -357.1 1580.5 -363.2Q1566.2 -369.4 1548.7 -369.4Q1536.8 -369.4 1522.1 -364.6Q1507.4 -359.9 1491.7 -351.7Q1476 -343.6 1460.3 -332.9Q1444.7 -322.1 1430.8 -309.8Q1430 -297.1 1430 -282.6Q1430 -268.1 1430 -251.4V-155.3Q1430 -121.5 1430.8 -96.3Q1431.5 -71.1 1433.1 -52.8Q1434.7 -34.6 1436.7 -22.2Q1438.7 -9.9 1441.1 -1.6V0H1349.3V-1.6Q1351.7 -9.9 1353.9 -22.2Q1356.1 -34.6 1357.5 -52.8Q1358.9 -71.1 1359.9 -96.3Q1360.8 -121.5 1360.8 -155.3V-251.4Q1360.8 -285.2 1359.9 -310.4Q1358.9 -335.6 1357.5 -353.9Q1356.1 -372.2 1353.9 -384.5Q1351.7 -396.8 1349.3 -405.2V-406.7H1441.1V-405.2Q1437.9 -396 1436.1 -381.9Q1434.3 -367.8 1432.3 -346.4Q1448.2 -359.1 1466.5 -371.4Q1484.8 -383.7 1504 -393.2Q1523.3 -402.8 1542.8 -408.7Q1562.2 -414.7 1581.3 -414.7Q1603.9 -414.7 1621.4 -408.7Q1638.9 -402.8 1652 -392.4Q1665.1 -382.1 1674 -368.2Q1683 -354.3 1687.7 -338.4Q1704 -352.3 1723.3 -366Q1742.6 -379.7 1763 -390.5Q1783.5 -401.2 1804.7 -407.9Q1826 -414.7 1846.2 -414.7Q1877.2 -414.7 1898.9 -404Q1920.5 -393.2 1934.2 -375.8Q1947.9 -358.3 1954.1 -335.8Q1960.2 -313.4 1960.2 -290.4V-155.3Q1960.2 -121.5 1961 -96.3Q1961.8 -71.1 1963.4 -52.8Q1965 -34.6 1967.2 -22.2Q1969.4 -9.9 1971.8 -1.6V0H1879.6V-1.6Q1882 -9.9 1884.2 -22.2Q1886.4 -34.6 1887.9 -52.8Q1889.5 -71.1 1890.3 -96.3Q1891.1 -121.5 1891.1 -155.3V-267.7Q1891.1 -320.2 1870.1 -344.8Q1849 -369.4 1813.7 -369.4Q1801.4 -369.4 1786.5 -364.6Q1771.6 -359.9 1755.7 -351.5Q1739.8 -343.2 1723.9 -332.3Q1708 -321.3 1694.1 -309Q1694.9 -304.3 1694.9 -299.5Q1694.9 -294.7 1694.9 -290.4V-155.3Q1694.9 -121.5 1695.9 -96.3Q1696.9 -71.1 1698.3 -52.8Q1699.7 -34.6 1701.8 -22.2Q1704 -9.9 1706.4 -1.6V0H1614.7V-1.6Q1617 -9.9 1619 -22.2Q1621 -34.6 1622.6 -52.8Q1624.2 -71.1 1625 -96.3Q1625.8 -121.5 1625.8 -155.3Z",
];

/** The lettering: where it starts from the symbol's left, its baseline from the symbol's top, its width (units). */
const LETTERING_X = 735.2;
const BASELINE_Y = 564.6;
const LETTERING_WIDTH = 1971.8;

/** Where the lockup goes: Pi's move (whole columns), the lettering's left and baseline, in cells. */
export type Lockup = { readonly shift: number; readonly x: number; readonly baseline: number };

/** The lockup centered on the board: the symbol moved whole columns, the lettering beside it. */
export function lockup(): Lockup {
	const width = (LETTERING_X + LETTERING_WIDTH) / UNITS;
	const left = Math.round((BOARD_W - width) / 2);
	return { shift: left - WORD_LEFT, x: left + LETTERING_X / UNITS, baseline: WORD_TOP + BASELINE_Y / UNITS };
}

/** How many cells one lockup unit is. */
export const CELLS_PER_UNIT = 1 / UNITS;

/** The intro's steps: about three seconds in all. */
export function introSteps(): readonly Step[] {
	const frameMs = 1000 / FPS;
	const steps: Step[] = [];
	const still = (cells: Cells, ms: number, letters = 0) => steps.push({ frame: { cells, letters }, ms });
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
	const { shift } = lockup();
	still(word(0, "ink"), 154);
	// The word takes the symbol's colors, moves left a column a frame, slowing at the end; the lettering appears a
	// letter at a time.
	still(word(0), 220);
	const columns = -shift;
	for (let step = 1; step <= columns; step++) still(word(-step), step > columns - 3 ? 70 : 40);
	still(word(shift), 120);
	for (let letters = 1; letters <= ROAM_LETTERS.length; letters++) still(word(shift), 130, letters);
	return steps;
}

/** The last frame: the lockup, what reduced motion shows at once. */
export function finalFrame(): Frame {
	return { cells: word(lockup().shift), letters: ROAM_LETTERS.length };
}

/** The settled word "Pi" moved `shift` columns, in the symbol's colors or all in `color`. */
function word(shift: number, color?: BlockColor): Cells {
	return new Map(WORD.map(([y, x, own]) => [key(y, x + shift), color ?? own] as const));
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

/** Paints `cells` on `ctx`, a canvas `width` x `height` pixels for the whole board, in the page's `palette`. */
export function paintCells(
	ctx: CanvasRenderingContext2D,
	cells: Cells,
	width: number,
	height: number,
	palette: Palette,
) {
	ctx.clearRect(0, 0, width, height);
	const xLine = (x: number) => Math.round((x * width) / BOARD_W);
	const yLine = (y: number) => Math.round((y * height) / BOARD_H);
	for (const [k, color] of cells) {
		const [y = 0, x = 0] = k.split(":").map(Number);
		const left = xLine(x);
		const top = yLine(y);
		const same = (dy: number, dx: number) => cells.get(key(y + dy, x + dx)) === color;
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
 * One block as pi.dev draws it: its face, lighter above and darker below, and bevelled edges, fainter where it meets a
 * block of its own color. The flash, the word's color and the symbol's are flat.
 */
function paintBlock(ctx: CanvasRenderingContext2D, box: Box, color: BlockColor, palette: Palette, same: Sides) {
	ctx.fillStyle =
		color === "ink" || color === "coral" || color === "blue" || color === "yellow" ? palette[color] : FILL[color];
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
