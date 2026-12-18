// The working mark's picture (`working-mark.tsx`): a 3×3×3 cube built from the Pi mark's pieces (the blue T, the red L,
// the yellow two-block and, to make 27, one yellow three-block). While it tumbles, the pieces fly in one by one,
// spinning, and slide into their places along a free straight path; the whole cube turns on a moment, then shrinks away
// and the cycle starts again. Drawn once per page into a strip of frames (`drawStrip`, a painter's sort of 27 unit
// cubes' faces on a 2D canvas) that the marks step through (`working-mark.tsx`): playing it draws nothing.

/** A vector or a point: x to the right, y up, z towards the viewer. */
type Vec = readonly [number, number, number];

/** A 3×3 rotation, rows. */
type Mat = readonly [Vec, Vec, Vec];

type PieceKind = "t" | "l" | "two" | "three";

/** A piece where it ends: its cells in the cube (0 to 2 on each axis), where it flies in from, the axis it spins on. */
type Piece = {
	readonly kind: PieceKind;
	readonly cells: readonly Vec[];
	readonly from: Vec;
	readonly spin: Vec;
};

/**
 * The cube's pieces in the order they come (2 T, 3 L, 2 two-blocks, 1 three-block: 8 + 12 + 4 + 3 = 27), found by an
 * exact-cover search that also asked for the fewest faces shared by two pieces of one colour. Each rests on the floor or
 * on pieces already in, and slides in along `from` without passing through any of them.
 */
const PIECES: readonly Piece[] = [
	{
		kind: "l",
		cells: [
			[0, 0, 1],
			[1, 0, 1],
			[2, 0, 1],
			[2, 0, 2],
		],
		from: [-1, 0, 0],
		spin: [0, 1, 0.4],
	},
	{
		kind: "two",
		cells: [
			[0, 0, 2],
			[1, 0, 2],
		],
		from: [0, 0, 1],
		spin: [1, 0.3, 0],
	},
	{
		kind: "t",
		cells: [
			[0, 0, 0],
			[1, 0, 0],
			[2, 0, 0],
			[1, 1, 0],
		],
		from: [0, 0, -1],
		spin: [0.2, 1, 0],
	},
	{
		kind: "three",
		cells: [
			[0, 1, 1],
			[1, 1, 1],
			[2, 1, 1],
		],
		from: [1, 0, 0],
		spin: [1, 0, 0],
	},
	{
		kind: "t",
		cells: [
			[0, 1, 2],
			[1, 1, 2],
			[2, 1, 2],
			[1, 2, 2],
		],
		from: [0, 0, 1],
		spin: [0, 0.5, 1],
	},
	{
		kind: "l",
		cells: [
			[0, 1, 0],
			[0, 2, 0],
			[0, 2, 1],
			[0, 2, 2],
		],
		from: [-1, 0, 0],
		spin: [1, 0.6, 0],
	},
	{
		kind: "l",
		cells: [
			[2, 1, 0],
			[2, 2, 0],
			[2, 2, 1],
			[2, 2, 2],
		],
		from: [1, 0, 0],
		spin: [0, 1, -0.5],
	},
	{
		kind: "two",
		cells: [
			[1, 2, 0],
			[1, 2, 1],
		],
		from: [0, 1, 0],
		spin: [0, 1, 0],
	},
];

/** The Pi mark's colours (`PiMark`, `/v1/web`): red L, blue T, yellow blocks. */
const BRAND: Readonly<Record<PieceKind, Vec>> = {
	l: [228, 138, 122],
	t: [79, 142, 179],
	two: [234, 182, 93],
	three: [234, 182, 93],
};

/** The colours at rest: each piece's brand colour as its grey (its luminance), the page fading it. */
const GREY: Readonly<Record<PieceKind, Vec>> = {
	l: grey(BRAND.l),
	t: grey(BRAND.t),
	two: grey(BRAND.two),
	three: grey(BRAND.three),
};

/** The cycle, in ms: a piece comes every STEP and takes FLY; the whole cube turns HOLD, shrinks VANISH, then GAP. */
const STEP = 380;
const FLY = 720;
const HOLD = 2200;
const VANISH = 420;
const GAP = 260;
const BUILT = (PIECES.length - 1) * STEP + FLY;

/** One cycle's length in ms. */
export const CYCLE = BUILT + HOLD + VANISH + GAP;

/**
 * Frames per second of the strip: few, as a 16px mark shows little between them and every frame is memory (one
 * strip per page, however many marks) and a wake of the page.
 */
const FPS = 6;

/** The strip's moving frames: one cycle at FPS. After them come the still cube in colour, then in grey. */
export const FRAMES = Math.round((CYCLE / 1000) * FPS);

/** How long each moving frame shows, in ms. */
export const FRAME_MS = CYCLE / FRAMES;

/** A drawing context, on the page or off it. */
type Context2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/**
 * Draws the strip into `context`: FRAMES moving frames of one cycle, then the cube still and assembled in colour and in
 * grey, FRAMES + 2 squares `size` CSS px wide side by side from the left, at `scale` device pixels per CSS px. The
 * cycle's end is its empty gap, so the strip loops without a seam.
 */
export function drawStrip(context: Context2D, size: number, scale: number): void {
	for (let frame = 0; frame < FRAMES + 2; frame++) {
		context.setTransform(scale, 0, 0, scale, frame * size * scale, 0);
		drawCube(context, size, frame < FRAMES ? frame * FRAME_MS : undefined, frame <= FRAMES ? BRAND : GREY);
	}
}

/**
 * Draws the cube in `colours` into a square `size` CSS px wide at `time` ms into the cycle, or still and assembled
 * without one.
 */
function drawCube(
	context: Context2D,
	size: number,
	time: number | undefined,
	colours: Readonly<Record<PieceKind, Vec>>,
): void {
	context.clearRect(0, 0, size, size);
	const at = time ?? BUILT + HOLD / 2;
	const vanish = clamp((at - BUILT - HOLD) / VANISH);
	const shrink = at >= BUILT + HOLD + VANISH ? 0 : 1 - vanish * vanish * vanish;
	if (shrink <= 0) return;
	const view =
		time === undefined ? multiply(rotationX(PITCH), rotationY(REST_YAW)) : tumble(time, vanish * vanish * 2.4);
	const scale = (size / 2 / FIT) * shrink;
	const faces: Face[] = [];
	const landed = PIECES.map((_, index) => progress(at, index) >= 1);
	for (const [index, piece] of PIECES.entries()) {
		const p = progress(at, index);
		if (p <= 0) continue;
		collectFaces(piece, index, p, landed, view, scale, size, faces);
	}
	faces.sort((a, b) => a.depth - b.depth);
	const edge = EDGE * scale;
	for (const face of faces) paintFace(context, face, colours[PIECES[face.piece]!.kind], edge);
}

/** `colour` as the grey of its luminance (Rec. 709). */
function grey([r, g, b]: Vec): Vec {
	const level = 0.2126 * r + 0.7152 * g + 0.0722 * b;
	return [level, level, level];
}

/** At rest the camera looks down by PITCH (radians) at the cube turned by REST_YAW. */
const PITCH = 0.46;
const REST_YAW = -0.62;

/** Turn: one round about the spin axis in ms. */
const TURN = 4200;

/**
 * The cube's turn at `time` (ms), `extra` radians further round: it spins about an axis that keeps wandering, so it
 * tumbles rather than turning like a record. The cube leans on its own axes (`lean`, `twist`) before it spins, so the
 * axis moves through it; the camera's height and roll drift too, each on a period of its own.
 */
function tumble(time: number, extra: number): Mat {
	const spin = (time / TURN) * Math.PI * 2 + extra;
	const lean = 0.62 * Math.sin(time / 2300);
	const twist = 0.45 * Math.sin(time / 3100 + 1.3);
	const pitch = PITCH + 0.26 * Math.sin(time / 2700 + 0.6);
	const roll = 0.3 * Math.sin(time / 3700 + 2.1);
	const camera = multiply(rotationX(pitch), rotationZ(roll));
	return multiply(camera, multiply(rotationY(spin), multiply(rotationX(lean), rotationZ(twist))));
}

/** The radius (in cells, about the cube's centre) the canvas fits: the cube's widest turned outline, perspective in. */
const FIT = 2.7;

/** The camera's distance (cells) from the cube's centre. */
const CAMERA = 14;

/** A piece's outline width, in cells. */
const EDGE = 0.045;

/** How far along piece `index` is at `at` ms into the cycle: 0 before it comes, 1 once it is in. */
function progress(at: number, index: number): number {
	return clamp((at - index * STEP) / FLY);
}

/** A face to paint: its corners on the canvas, its lighting, its depth for the sort and which edges to outline. */
type Face = {
	readonly piece: number;
	readonly points: readonly (readonly [number, number])[];
	readonly light: number;
	readonly depth: number;
	readonly edges: readonly boolean[];
};

/** The six face normals. */
const NORMALS: readonly Vec[] = [
	[1, 0, 0],
	[-1, 0, 0],
	[0, 1, 0],
	[0, -1, 0],
	[0, 0, 1],
	[0, 0, -1],
];

/** For each normal, two in-plane axes; a face's corners go round them (±u ±v) in this order. */
const PLANES: readonly (readonly [Vec, Vec])[] = NORMALS.map((normal) => {
	const u: Vec = normal[0] !== 0 ? [0, 1, 0] : [1, 0, 0];
	const v = cross(normal, u);
	return [u, v];
});

/** The light, from above left and in front, in view space. */
const LIGHT = normalize([-0.45, 0.8, 0.55]);

/** Which cube cell each piece holds: the owner of a cell by `x + 3y + 9z`. */
const OWNER: readonly number[] = (() => {
	const owner = new Array<number>(27).fill(-1);
	for (const [index, piece] of PIECES.entries()) for (const cell of piece.cells) owner[cellIndex(cell)] = index;
	return owner;
})();

/** Each piece's centre (the mean of its cells), the point it spins and grows about. */
const CENTRES: readonly Vec[] = PIECES.map((piece) => {
	const sum = piece.cells.reduce<Vec>((total, cell) => add(total, cell), [0, 0, 0]);
	return scaleVec(sum, 1 / piece.cells.length);
});

/** Each piece's faces: those no other cell of the same piece covers, the neighbouring piece's, the edges to outline. */
const PIECE_FACES = PIECES.map((piece, index) =>
	piece.cells.flatMap((cell) =>
		NORMALS.flatMap((normal, side) => {
			const beyond = add(cell, normal);
			if (ownerOf(beyond) === index) return [];
			const [u, v] = PLANES[side]!;
			// Edges in corner order: +v, -u, -v, +u (corners go +u+v, -u+v, -u-v, +u-v). One stays unlined where the
			// piece's surface goes on flat beyond it.
			const edges = [v, scaleVec(u, -1), scaleVec(v, -1), u].map((step) => {
				const next = add(cell, step);
				return !(ownerOf(next) === index && ownerOf(add(next, normal)) !== index);
			});
			return [{ cell, side, neighbour: ownerOf(beyond), edges }];
		}),
	),
);

/** Adds piece `index`'s visible faces, `p` along its flight, to `faces`. */
function collectFaces(
	piece: Piece,
	index: number,
	p: number,
	landed: readonly boolean[],
	view: Mat,
	scale: number,
	size: number,
	faces: Face[],
): void {
	const centre = CENTRES[index]!;
	// It slides in along `from`, slowing as it comes; it spins only while still out of the cube, then slides straight.
	const away = (1 - p) * (1 - p) * FLIGHT;
	const spinLeft = 1 - easeOut(clamp(p / SPIN_END));
	const local = rotationAxis(normalize(piece.spin), spinLeft * SPIN * (index % 2 === 0 ? 1 : -1));
	const grow = easeOut(clamp(p / GROW_END));
	const offset = add(scaleVec(piece.from, away), [-1.5, -1.5, -1.5]);
	const whole = multiply(view, local);
	for (const face of PIECE_FACES[index]!) {
		// Hidden once both pieces sharing it are in.
		if (p >= 1 && face.neighbour >= 0 && landed[face.neighbour]) continue;
		const normal = apply(whole, NORMALS[face.side]!);
		const [u, v] = PLANES[face.side]!;
		const base = sub(add(face.cell, [0.5, 0.5, 0.5]), centre);
		const corners = [
			add(add(base, scaleVec(NORMALS[face.side]!, 0.5)), add(scaleVec(u, 0.5), scaleVec(v, 0.5))),
			add(add(base, scaleVec(NORMALS[face.side]!, 0.5)), add(scaleVec(u, -0.5), scaleVec(v, 0.5))),
			add(add(base, scaleVec(NORMALS[face.side]!, 0.5)), add(scaleVec(u, -0.5), scaleVec(v, -0.5))),
			add(add(base, scaleVec(NORMALS[face.side]!, 0.5)), add(scaleVec(u, 0.5), scaleVec(v, -0.5))),
		].map((corner) => apply(view, add(add(apply(local, scaleVec(corner, grow)), centre), offset)));
		const middle = scaleVec(
			corners.reduce<Vec>((total, corner) => add(total, corner), [0, 0, 0]),
			1 / 4,
		);
		// Seen from the camera, not along z: perspective shows a little of faces turned just past edge-on.
		if (dot(normal, sub([0, 0, CAMERA], middle)) <= 0) continue;
		faces.push({
			piece: index,
			points: corners.map(([x, y, z]) => {
				const near = CAMERA / (CAMERA - z);
				return [size / 2 + x * scale * near, size / 2 - y * scale * near] as const;
			}),
			light: AMBIENT + DIFFUSE * Math.max(0, dot(normal, LIGHT)),
			depth: middle[2],
			edges: face.edges,
		});
	}
}

/** Flight: from FLIGHT cells out; spinning SPIN radians, done at SPIN_END of it; grown from nothing by GROW_END. */
const FLIGHT = 2.8;
const SPIN = Math.PI * 1.5;
const SPIN_END = 0.6;
const GROW_END = 0.35;

/** Lighting: what a face in shadow keeps, and what light facing it adds. */
const AMBIENT = 0.74;
const DIFFUSE = 0.36;

/** Paints `face` in `color` lit, outlined where its piece's edges are. */
function paintFace(context: Context2D, face: Face, color: Vec, edge: number): void {
	const fill = `rgb(${color.map((channel) => Math.round(Math.min(255, channel * face.light))).join(" ")})`;
	context.beginPath();
	const [first, ...rest] = face.points;
	context.moveTo(first![0], first![1]);
	for (const [x, y] of rest) context.lineTo(x, y);
	context.closePath();
	context.fillStyle = fill;
	context.fill();
	// A hairline of the face's own colour closes the antialiased seams between faces of one piece.
	context.strokeStyle = fill;
	context.lineWidth = 0.6;
	context.lineJoin = "round";
	context.stroke();
	if (edge >= 0.35) {
		context.beginPath();
		for (const [i, drawn] of face.edges.entries()) {
			if (!drawn) continue;
			const a = face.points[i]!;
			const b = face.points[(i + 1) % 4]!;
			context.moveTo(a[0], a[1]);
			context.lineTo(b[0], b[1]);
		}
		context.strokeStyle = "rgb(0 0 0 / 0.2)";
		context.lineWidth = edge;
		context.lineCap = "round";
		context.stroke();
	}
}

/** The piece holding cube cell `cell`, -1 outside the cube. */
function ownerOf(cell: Vec): number {
	return cell.every((value) => value >= 0 && value <= 2) ? OWNER[cellIndex(cell)]! : -1;
}

function cellIndex([x, y, z]: Vec): number {
	return x + 3 * y + 9 * z;
}

function clamp(value: number): number {
	return Math.min(1, Math.max(0, value));
}

function easeOut(value: number): number {
	return 1 - (1 - value) ** 3;
}

function add(a: Vec, b: Vec): Vec {
	return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub(a: Vec, b: Vec): Vec {
	return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scaleVec(a: Vec, by: number): Vec {
	return [a[0] * by, a[1] * by, a[2] * by];
}

function dot(a: Vec, b: Vec): number {
	return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a: Vec, b: Vec): Vec {
	return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function normalize(a: Vec): Vec {
	return scaleVec(a, 1 / Math.hypot(a[0], a[1], a[2]));
}

function apply(m: Mat, a: Vec): Vec {
	return [dot(m[0], a), dot(m[1], a), dot(m[2], a)];
}

function multiply(a: Mat, b: Mat): Mat {
	const column = (i: number): Vec => [b[0][i], b[1][i], b[2][i]];
	const row = (r: Vec): Vec => [dot(r, column(0)), dot(r, column(1)), dot(r, column(2))];
	return [row(a[0]), row(a[1]), row(a[2])];
}

function rotationX(angle: number): Mat {
	const c = Math.cos(angle);
	const s = Math.sin(angle);
	return [
		[1, 0, 0],
		[0, c, -s],
		[0, s, c],
	];
}

function rotationY(angle: number): Mat {
	const c = Math.cos(angle);
	const s = Math.sin(angle);
	return [
		[c, 0, s],
		[0, 1, 0],
		[-s, 0, c],
	];
}

function rotationZ(angle: number): Mat {
	const c = Math.cos(angle);
	const s = Math.sin(angle);
	return [
		[c, -s, 0],
		[s, c, 0],
		[0, 0, 1],
	];
}

/** Rodrigues: a rotation by `angle` about unit `axis`. */
function rotationAxis([x, y, z]: Vec, angle: number): Mat {
	const c = Math.cos(angle);
	const s = Math.sin(angle);
	const t = 1 - c;
	return [
		[t * x * x + c, t * x * y - s * z, t * x * z + s * y],
		[t * x * y + s * z, t * y * y + c, t * y * z - s * x],
		[t * x * z - s * y, t * y * z + s * x, t * z * z + c],
	];
}
