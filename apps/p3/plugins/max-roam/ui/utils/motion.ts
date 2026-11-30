// Elanor's motion tokens for scripts: a motion a script times (a spring, a slide by the Web Animations API, a
// timer that waits for a transition) reads its token from the computed style, as CSS uses it, so both follow the
// tokens. Movement tokens are 0 where the reader prefers reduced motion: what is timed by them is then at once.

/** A time token (`300ms`, `0.3s`) of `element` (the root by default) in ms; `fallback` where it is not set. */
export function tokenTime(name: string, element?: Element, fallback = 0): number {
	const value = read(name, element);
	const time = Number.parseFloat(value);
	if (!Number.isFinite(time)) return fallback;
	return value.endsWith("ms") ? time : value.endsWith("s") ? time * 1000 : time;
}

/** A unitless token of `element` (the root by default); `fallback` where it is not set. */
export function tokenNumber(name: string, element?: Element, fallback = 0): number {
	const value = Number.parseFloat(read(name, element));
	return Number.isFinite(value) ? value : fallback;
}

/**
 * A transition token's parts (`name` without `-duration`): its duration in ms and its easing as CSS writes it, for
 * the Web Animations API or a style.
 */
export function transitionToken(name: string, element?: Element): { duration: number; easing: string } {
	return {
		duration: tokenTime(`${name}-duration`, element),
		easing: read(`${name}-timing-function`, element) || "ease",
	};
}

/**
 * An easing as CSS writes it (`cubic-bezier(…)`) as a function from the time gone (0 to 1) to the way gone, for a
 * motion drawn frame by frame. Other easings are taken as linear.
 */
export function easingFunction(easing: string): (progress: number) => number {
	const points = /^cubic-bezier\(([^)]*)\)$/.exec(easing.trim())?.[1]?.split(",").map(Number);
	if (!points || points.length !== 4 || points.some((point) => !Number.isFinite(point))) return (progress) => progress;
	const [x1, y1, x2, y2] = points as [number, number, number, number];
	const curve = (a: number, b: number, t: number): number =>
		3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
	return (progress) => {
		if (progress <= 0) return 0;
		if (progress >= 1) return 1;
		// The curve's parameter at this time, by halving (x grows with it on any easing curve).
		let low = 0;
		let high = 1;
		for (let step = 0; step < 24; step++) {
			const middle = (low + high) / 2;
			if (curve(x1, x2, middle) < progress) low = middle;
			else high = middle;
		}
		return curve(y1, y2, (low + high) / 2);
	};
}

function read(name: string, element?: Element): string {
	if (typeof document === "undefined") return "";
	return getComputedStyle(element ?? document.documentElement)
		.getPropertyValue(name)
		.trim();
}
