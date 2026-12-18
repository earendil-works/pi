// A run's line turning as a prism (`activity-row.tsx`): Elanor's Ticker slides its track up an item at a time; this lays
// each item on a face of a long four-sided prism instead, so a new step's words turn up from the face underneath while
// the old face turns up and away. The Ticker keeps moving its track (a roll is its CSS transition, a drag or wheel turn
// its writes per frame); this reads where the track is each frame while it moves and turns the one or two items facing
// the reader by their distance from the front, cancelling the slide. Every other item is hidden by CSS
// (`rows.module.css`, `[data-prism]`), so a long run's items cost nothing. Nothing runs while the track rests.

/** Lays the items of `viewport` (a `Ticker.Viewport`'s element, as its ref) on a prism until the returned stop. */
export function prism(viewport: HTMLElement): () => void {
	// The Viewport renders its track as its only child, the items as the track's children.
	const track = viewport.firstElementChild;
	if (!(track instanceof HTMLElement)) return () => {};
	viewport.setAttribute("data-prism", "");
	const faces = new Set<HTMLElement>();
	let size: Size | undefined;
	let frame = 0;
	let last = Number.NaN;
	const step = () => {
		size ??= measure(track);
		const at = place(track, size, faces);
		// Resting: where it was last frame and no transition under way.
		if (at === last && track.getAnimations().length === 0) {
			frame = 0;
			return;
		}
		last = at;
		frame = requestAnimationFrame(step);
	};
	// The Ticker writes the track's style when a roll starts and each frame it is turned by hand; items come and go.
	// Sizes are measured again at each such change, never per frame.
	const observer = new MutationObserver(() => {
		size = undefined;
		if (frame === 0) frame = requestAnimationFrame(step);
	});
	observer.observe(track, { attributes: true, attributeFilter: ["style"], childList: true });
	step();
	return () => {
		cancelAnimationFrame(frame);
		observer.disconnect();
		viewport.removeAttribute("data-prism");
	};
}

/** An item's height, the perspective the faces turn in and where it is seen from. */
type Size = { readonly height: number; readonly perspective: number; readonly origin: string };

/** The perspective, as a multiple of the line's width: deep enough that its ends hardly lean. */
const DEPTH = 2.5;

/** Where along the line it is seen from, in item heights from its start (at most its middle). */
const EYE = 4;

/** Measures `track`'s items (all of one size; none while it has none). */
function measure(track: HTMLElement): Size | undefined {
	// The track's children are the items, HTML elements.
	const first = track.firstElementChild as HTMLElement | null;
	const height = first?.offsetHeight ?? 0;
	if (first === null || height === 0) return undefined;
	const width = first.offsetWidth;
	return {
		height,
		perspective: Math.max(height * 40, width * DEPTH),
		// Seen from over the line's first words, not its middle: words far from where it is seen from lean as they turn.
		origin: `${Math.min(width / 2, height * EYE)}px 50%`,
	};
}

/**
 * Turns the items of `track` facing the reader to where its slide has it now, marking them (`data-face`) and unmarking
 * those of `faces` (the ones marked before) that turned away; answers that place, in items from the first.
 */
function place(track: HTMLElement, size: Size | undefined, faces: Set<HTMLElement>): number {
	if (size === undefined) return 0;
	const { height } = size;
	const transform = getComputedStyle(track).transform;
	const at = transform === "none" ? 0 : -new DOMMatrixReadOnly(transform).m42 / height;
	const facing = new Set<HTMLElement>();
	for (let index = Math.floor(at); index <= Math.ceil(at); index++) {
		// The track's children are the items, HTML elements.
		const item = track.children[index] as HTMLElement | undefined;
		const away = index - at;
		// Faces a quarter turn or more from the front are edge-on or behind.
		if (item === undefined || Math.abs(away) >= 1) continue;
		facing.add(item);
		item.setAttribute("data-face", "");
		item.style.transformOrigin = size.origin;
		// Back to the front's place, then about the prism's axis, half an item behind the line.
		item.style.transform =
			Math.abs(away) < 0.0005
				? ""
				: `translateY(${-away * height}px) perspective(${size.perspective}px) translateZ(${-height / 2}px) rotateX(${-away * 90}deg) translateZ(${height / 2}px)`;
	}
	for (const item of faces) {
		if (facing.has(item)) continue;
		item.removeAttribute("data-face");
		item.style.transform = "";
		item.style.transformOrigin = "";
	}
	faces.clear();
	for (const item of facing) faces.add(item);
	return at;
}
