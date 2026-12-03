// A sheet's content scrolled by the finger, by this code instead of the browser. A browser that has begun to scroll
// something keeps the gesture until the finger lifts: content dragged down to its start cannot hand the same drag
// on to the sheet, and the finger has to lift and come down again, which a phone's own sheets do not ask for. So a
// touch on the content is the page's (`touch-action: none`): this moves the content with the finger, one to one,
// and carries on when it lets go, with iOS's deceleration; at the content's start, a drag down is not this code's
// any more and the sheet (Base UI's swipe, which sees the same touches) takes it from there, in the same gesture.
// The wheel, the keyboard and a scrollbar scroll the element as ever: it is an ordinary scroll container.

/** iOS's normal deceleration: velocity is multiplied by this every millisecond. */
const DECELERATION = 0.998;
/** Samples of the finger in this window (ms) give the velocity it lets go with. */
const VELOCITY_WINDOW = 80;
/** Slower than this (px per ms), a let-go content stays where it is. */
const MIN_FLING = 0.05;
/** iOS's rubber band constant: how much content dragged past its end gives. */
const RUBBER_BAND = 0.55;
/** Past its end, the content comes back: each ms the way left shrinks by this. */
const RETURN = 0.99;

/** How far content shows past its end for a finger `over` px beyond it, in an area `size` tall: less and less. */
const band = (over: number, size: number): number => (1 - 1 / ((over * RUBBER_BAND) / size + 1)) * size;

/**
 * Makes `element` (a scroll container with `touch-action: none`) scroll with the finger. `held` says whether
 * something else has the gesture (the sheet is being dragged): then the content stays. `content` is the element
 * inside that is shifted while the content is dragged past its end. Returns what undoes it.
 */
export function touchScroll(element: HTMLElement, content: HTMLElement, held: () => boolean): () => void {
	let last: number | undefined;
	/** The content was moved in this gesture, and has not been handed on at its start since. */
	let scrolled = false;
	let samples: { time: number; y: number }[] = [];
	let frame = 0;
	/** How far the finger is past the content's end (px), shown as less (`band`). */
	let over = 0;
	const end = (): number => element.scrollHeight - element.clientHeight;
	const show = (): void => {
		content.style.transform = over > 0 ? `translateY(${-band(over, element.clientHeight)}px)` : "";
	};
	const stop = (): void => {
		cancelAnimationFrame(frame);
		frame = 0;
	};
	/** Moves the content by the finger's `delta` (down is positive): scrolls, and past the end, gives. */
	const move = (delta: number): void => {
		if (over > 0) {
			// Past its end: further up it gives more, and a way down brings it back before it scrolls.
			const back = Math.min(over, Math.max(delta, 0));
			over -= delta < 0 ? delta : back;
			delta = delta < 0 ? 0 : delta - back;
			show();
			if (delta === 0) return;
		}
		const limit = end();
		const top = element.scrollTop - delta;
		// Content that does not fill its area has no end to be dragged past: the sheet gives instead.
		if (top > limit && limit > 0) {
			element.scrollTop = limit;
			over += top - limit;
			show();
		} else element.scrollTop = top;
	};
	/** After the finger: on at the velocity it had (px per ms, down is positive), slowing as iOS does. */
	const coast = (velocity: number): void => {
		let time = performance.now();
		const tick = (now: number): void => {
			const elapsed = Math.max(0, now - time);
			time = now;
			if (over > 0) {
				// Past the end: back to it.
				over *= RETURN ** elapsed;
				if (over < 0.5) over = 0;
				show();
				if (over > 0) frame = requestAnimationFrame(tick);
				return;
			}
			// The distance covered while the velocity decays over `elapsed`.
			const decay = DECELERATION ** elapsed;
			const distance = (velocity * (decay - 1)) / Math.log(DECELERATION);
			velocity *= decay;
			const before = element.scrollTop;
			element.scrollTop = before - distance;
			// At an end, or too slow to see: it rests.
			if (Math.abs(velocity) < MIN_FLING || element.scrollTop === before) return;
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
	};
	/**
	 * The content has come to its start under a finger that goes on down: from here the drag is the sheet's. The
	 * sheet (Base UI's swipe) measures a drag from where the touch began, and would jump by all the way the content
	 * has scrolled since; told that a touch begins here, with the finger where it is now, it starts from here.
	 */
	const handOn = (event: TouchEvent): void => {
		const begin = new Event("touchstart", { bubbles: true, cancelable: true });
		for (const list of ["touches", "targetTouches", "changedTouches"] as const)
			Object.defineProperty(begin, list, { value: event.touches });
		event.target?.dispatchEvent(begin);
	};
	const start = (event: TouchEvent): void => {
		// Not the one this code sends itself (`handOn`).
		if (!event.isTrusted && scrolled) return;
		scrolled = false;
		// A finger catches the content where it is.
		stop();
		const touch = event.touches[0];
		last = event.touches.length === 1 && touch ? touch.clientY : undefined;
		samples = touch ? [{ time: event.timeStamp, y: touch.clientY }] : [];
	};
	const moved = (event: TouchEvent): void => {
		const touch = event.touches[0];
		if (last === undefined || !touch || event.touches.length !== 1) return;
		// The gesture stays this page's to decide, move by move: a browser that is not told so stops asking after
		// the first move, and the sheet could then not take the drag over at the content's start.
		if (event.cancelable) event.preventDefault();
		const delta = touch.clientY - last;
		last = touch.clientY;
		samples.push({ time: event.timeStamp, y: touch.clientY });
		while (samples.length > 2 && event.timeStamp - (samples[0]?.time ?? 0) > VELOCITY_WINDOW) samples.shift();
		// The sheet has the gesture (dragged from the content's start): the content stays in it.
		if (held()) return;
		// At its start, a drag down is the sheet's, not the content's.
		if (delta > 0 && element.scrollTop <= 0 && over === 0) return;
		move(delta);
		if (delta > 0 && element.scrollTop <= 0 && scrolled) {
			handOn(event);
			scrolled = false;
		} else scrolled = true;
	};
	const ended = (event: TouchEvent): void => {
		if (last === undefined || event.touches.length > 0) return;
		last = undefined;
		const first = samples[0];
		const latest = samples.at(-1);
		// No move in the window before letting go: the finger rested, and so does the content.
		const velocity =
			!held() && first && latest && latest.time > first.time && event.timeStamp - latest.time < VELOCITY_WINDOW
				? (latest.y - first.y) / (latest.time - first.time)
				: 0;
		samples = [];
		if (over > 0 || Math.abs(velocity) >= MIN_FLING) coast(velocity);
	};
	const passive = { passive: true } as const;
	element.addEventListener("touchstart", start, passive);
	element.addEventListener("touchmove", moved, { passive: false });
	element.addEventListener("touchend", ended, passive);
	element.addEventListener("touchcancel", ended, passive);
	return () => {
		stop();
		content.style.transform = "";
		element.removeEventListener("touchstart", start);
		element.removeEventListener("touchmove", moved);
		element.removeEventListener("touchend", ended);
		element.removeEventListener("touchcancel", ended);
	};
}
