// Row heights before a row is measured, estimated per row kind.
// Each kind's estimates are scaled by how far its measured rows were off, so the next ones land closer: within half and
// double, and never below the kind's height without text. Unbounded, one row far off its estimate (a huge message
// folded under Show more, a tall results card) made every row of its kind estimate 0 px (all drawn at once) or many
// times its height (each commit's measuring drew one more row, until React's update limit).

/** What the estimator needs of a row: its kind, its text's length, and its images' sizes. */
export type Estimable = {
	readonly kind: string;
	readonly chars: number;
	readonly images: readonly { readonly width: number | null; readonly height: number | null }[];
};

/** The column's text: about this many pixels per character and per line. */
const CHAR_WIDTH = 7.5;
const LINE_HEIGHT = 24;
/** Pictures in a row: at most this high (the Markdown spec's 480 px), as wide as the column. */
const IMAGE_MAX_HEIGHT = 480;
/** An image without a known size. */
const IMAGE_FALLBACK = 240;
/** How far the learned scale goes each way. */
const SCALE_MIN = 0.5;
const SCALE_MAX = 2;

/** Each kind's height without text: padding, a footer, a card's frame. */
const BASE: Readonly<Record<string, number>> = {
	edge: 40,
	gap: 40,
	user: 48,
	answer: 56,
	streaming: 56,
	activity: 40,
	call: 44,
	nested: 44,
	"live-nested": 44,
	thought: 32,
	entry: 48,
	marker: 32,
	failed: 56,
	queued: 48,
	compacting: 32,
	"run-failed": 56,
};

/** Estimates row heights for a column `width` pixels wide, learning per kind from measured rows. */
export class RowEstimator {
	/** Per kind: measured and estimated heights summed, for the scale. */
	readonly #learned = new Map<string, { measured: number; estimated: number }>();

	/** The estimate uses this view's text width. Other views share the scale, not the width. */
	estimate(row: Estimable, width: number): number {
		const learned = this.#learned.get(row.kind);
		const scale =
			learned === undefined || learned.estimated === 0
				? 1
				: Math.min(SCALE_MAX, Math.max(SCALE_MIN, learned.measured / learned.estimated));
		return Math.max(BASE[row.kind] ?? 40, Math.round(this.#raw(row, width) * scale));
	}

	/** `row` measured `height`: its kind's later estimates follow. */
	learn(row: Estimable, height: number, width: number): void {
		// An empty renderer has no bearing on the height of other entries.
		if (height === 0) return;
		const learned = this.#learned.get(row.kind) ?? { measured: 0, estimated: 0 };
		learned.measured += height;
		learned.estimated += this.#raw(row, width);
		this.#learned.set(row.kind, learned);
	}

	#raw(row: Estimable, columnWidth: number): number {
		const perLine = Math.max(Math.floor(columnWidth / CHAR_WIDTH), 20);
		const lines = row.chars === 0 ? 0 : Math.ceil(row.chars / perLine);
		const images = row.images.reduce((sum, { width, height }) => {
			if (width === null || height === null || width === 0) return sum + IMAGE_FALLBACK;
			return sum + Math.min((height * Math.min(width, columnWidth)) / width, IMAGE_MAX_HEIGHT);
		}, 0);
		return (BASE[row.kind] ?? 40) + lines * LINE_HEIGHT + images;
	}
}
