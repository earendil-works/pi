// Keeps the rows a flick will reach painted, in WebKit (`reach.ts` says which). It paints an inner scroller only about
// 256 px ahead of the view, and what a hard flick passes in one busy frame is more: the view then shows nothing, however
// long the rows have been laid out. Two things it does by its source (GraphicsLayerCA, Safari 27.3):
// - A layer no higher than `most` is painted whole at once, a higher one in tiles as the view nears them. So each row is
//   a layer, and of a higher one its blocks are.
// - It drops the picture of a layer out of that reach, but not of one in something whose transform animation takes it
//   it can't work out where. So each group gets one that turns in space, stopped in its first moment: it turns nothing,
//   and no frame is drawn for it.

/** A group kept painted: `stop` leaves it to the browser. */
export type Painted = { readonly stop: () => void };

/** Never moves anything: it stands at its start, no turn. */
const TURN: Keyframe[] = [{ transform: "rotateY(0deg)" }, { transform: "rotateY(1deg)" }];

/** Blocks are looked for this deep in a row: its body, a quote or a list in it. */
const DEPTH = 6;

/** Keeps `group`'s rows painted. */
export function keepPainted(group: HTMLElement): Painted {
	const layers = [...group.children].flatMap((row) => layersOf(row as HTMLElement, most(), DEPTH));
	for (const layer of layers) layer.dataset.layer = "";
	const turn = group.animate(TURN, { duration: 1e9, iterations: Number.POSITIVE_INFINITY });
	let frame = 0;
	// Stopped before it ran, it counts for nothing: two frames on, as it runs by then.
	void turn.ready.then(
		() => {
			frame = requestAnimationFrame(() => {
				frame = requestAnimationFrame(() => {
					turn.currentTime = 0;
					turn.pause();
				});
			});
		},
		// Cancelled before it was ready.
		() => {},
	);
	return {
		stop: () => {
			cancelAnimationFrame(frame);
			turn.cancel();
			for (const layer of layers) delete layer.dataset.layer;
		},
	};
}

/** The highest layer painted whole, in the page's pixels: 2,048 of the screen's, 1,280 on an iPhone or iPad. */
function most(): number {
	return (navigator.maxTouchPoints > 1 ? 1280 : 2048) / devicePixelRatio;
}

/** `element`, or the blocks in it that are no higher than `high`; what lies outside them is painted in tiles. */
function layersOf(element: HTMLElement, high: number, depth: number): HTMLElement[] {
	if (element.offsetHeight <= high) return element.offsetHeight === 0 ? [] : [element];
	if (depth === 0) return [];
	return [...element.children].flatMap((child) =>
		child instanceof HTMLElement ? layersOf(child, high, depth - 1) : [],
	);
}
