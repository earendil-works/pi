// The list's glide to its end (Max's Transcript spec, "Going back to the end"): from at most one height of the list
// before the end (a farther start jumps there first), in the time of Elanor's `movement.scroll` on its ease-out curve,
// toward the end as it is in each frame (rows measured during the glide move it). The motion tokens are 0 when the
// person prefers reduced motion, so the glide is then one step.

/** A glide under way: `stop` leaves the list where it is. */
export type Glide = { readonly stop: () => void };

/**
 * Glides `element` to its end, writing each position through `write` (the list marks it as its own), and calls `done`
 * once there.
 */
export function glideToEnd(element: HTMLElement, write: (top: number) => void, done: () => void): Glide {
	const duration = tokenMs(element, "--semantic-transition-movement-scroll-duration");
	const from = Math.max(element.scrollTop, element.scrollHeight - 2 * element.clientHeight);
	if (from > element.scrollTop) write(from);
	const start = performance.now();
	let frame = 0;
	const step = (now: number) => {
		const t = duration === 0 ? 1 : Math.min(1, (now - start) / duration);
		const end = element.scrollHeight - element.clientHeight;
		write(from + (end - from) * (1 - (1 - t) ** 3));
		if (t < 1) frame = requestAnimationFrame(step);
		else done();
	};
	frame = requestAnimationFrame(step);
	return { stop: () => cancelAnimationFrame(frame) };
}

/** A duration token's value on `element`, in milliseconds (`300ms`, `0.3s`, or 0 where it isn't set). */
export function tokenMs(element: HTMLElement, token: string): number {
	const value = getComputedStyle(element).getPropertyValue(token).trim();
	const amount = Number.parseFloat(value);
	if (Number.isNaN(amount)) return 0;
	return value.endsWith("ms") ? amount : amount * 1000;
}
