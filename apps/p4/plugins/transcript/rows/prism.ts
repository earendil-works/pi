// A run's line turning as a prism (`activity-row.tsx`): Elanor's Ticker slides its track up an item at a time; this lays
// each item on a face of a long four-sided prism instead, so a new step's words turn up from the face underneath while
// the old face turns up and away. The Ticker keeps moving its track (a roll is its CSS transition, a drag or wheel turn
// its writes per frame); this reads where the track is each frame while it moves and turns every item by its distance
// from the front, cancelling the slide. Nothing runs while the track rests.

/** Lays the items of `viewport` (a `Ticker.Viewport`'s element, as its ref) on a prism until the returned stop. */
export function prism(viewport: HTMLElement): () => void {
	// The Viewport renders its track as its only child, the items as the track's children.
	const track = viewport.firstElementChild;
	if (!(track instanceof HTMLElement)) return () => {};
	let frame = 0;
	let last = Number.NaN;
	const step = () => {
		const at = place(track);
		// Resting: where it was last frame and no transition under way.
		if (at === last && track.getAnimations().length === 0) {
			frame = 0;
			return;
		}
		last = at;
		frame = requestAnimationFrame(step);
	};
	const wake = () => {
		if (frame === 0) frame = requestAnimationFrame(step);
	};
	// The Ticker writes the track's style when a roll starts and each frame it is turned by hand; items come and go.
	const observer = new MutationObserver(wake);
	observer.observe(track, { attributes: true, attributeFilter: ["style"], childList: true });
	place(track);
	return () => {
		cancelAnimationFrame(frame);
		observer.disconnect();
	};
}

/** The perspective the faces turn in, as a multiple of the line's width: deep enough that its ends hardly lean. */
const DEPTH = 2.5;

/** Where along the line it is seen from, in item heights from its start (at most its middle). */
const EYE = 4;

/** Turns `track`'s items to where its slide has it now; answers that place, in items from the first. */
function place(track: HTMLElement): number {
	// The track's children are the items, HTML elements.
	const first = track.firstElementChild as HTMLElement | null;
	const height = first?.offsetHeight ?? 0;
	if (first === null || height === 0) return 0;
	const perspective = Math.max(height * 40, first.offsetWidth * DEPTH);
	// Seen from over the line's first words, not its middle: words far from where it is seen from lean as they turn.
	const origin = `${Math.min(first.offsetWidth / 2, height * EYE)}px 50%`;
	const transform = getComputedStyle(track).transform;
	const at = transform === "none" ? 0 : -new DOMMatrixReadOnly(transform).m42 / height;
	const half = height / 2;
	for (const [index, item] of [...track.children].entries()) {
		const style = (item as HTMLElement).style;
		const away = index - at;
		// Faces a quarter turn or more from the front are edge-on or behind.
		if (Math.abs(away) >= 1) {
			style.visibility = "hidden";
			style.transform = "";
			style.transformOrigin = "";
			continue;
		}
		style.visibility = "";
		style.transformOrigin = origin;
		// Back to the front's place, then about the prism's axis, half an item behind the line.
		style.transform =
			Math.abs(away) < 0.0005
				? ""
				: `translateY(${-away * height}px) perspective(${perspective}px) translateZ(${-half}px) rotateX(${-away * 90}deg) translateZ(${half}px)`;
	}
	return at;
}
