// Home's motion, one place for every timing and curve of the first run and the return (the B18 design's `M`): rare
// first-run moments move calmly (400-950 ms, an ease-out with a small blur on arrival); what a person repeats (hover,
// press) stays fast (100-250 ms). With reduced motion nothing travels, scales or blurs: arrivals and exits
// are 160 ms fades and sizes snap. The helpers animate through the Web Animations API, so a caller awaits the end.

/** Arrivals: fast out, a long settle. */
export const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";

/** Exits: a soft start, then away. */
export const EASE_IN = "cubic-bezier(0.4, 0, 1, 1)";

/** In-place changes and travel: soft at both ends. */
export const EASE_IN_OUT = "cubic-bezier(0.65, 0, 0.35, 1)";

/**
 * `EASE_IN_OUT` as a function of progress (0 to 1), for motion drawn frame by frame (the intro's canvas): the same
 * cubic Bézier, solved by bisection.
 */
export function easeInOut(x: number): number {
	return cubicBezier(0.65, 0, 0.35, 1, x);
}

/** A CSS `cubic-bezier(x1, y1, x2, y2)` at progress `x`. */
function cubicBezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
	if (x <= 0) return 0;
	if (x >= 1) return 1;
	const at = (a: number, b: number, t: number) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
	let low = 0;
	let high = 1;
	for (let i = 0; i < 30; i++) {
		const mid = (low + high) / 2;
		if (at(x1, x2, mid) < x) low = mid;
		else high = mid;
	}
	return at(y1, y2, (low + high) / 2);
}

/** Every timing, in milliseconds. */
export const M = {
	introBeat: 120,
	introShrink: 750,
	introLetter: 130,
	introFade: 300,
	introFadeGap: 150,
	introStill: 600,
	rise: 600,
	riseStagger: 120,
	named: 450,
	namedDelay: 700,
	askLine: 750,
	relayout: 650,
	actIn: 450,
	actInDelay: 200,
	actOut: 250,
	link: 500,
	signedHold: 700,
	flight: 900,
	landBeat: 200,
	lock: 700,
	ringStep: 110,
	ringSettle: 500,
	wire: 800,
	iconStep: 80,
	grow: 600,
	growQuick: 250,
	homeOut: 250,
	appIn: 450,
	phraseGap: 400,
	lockupHold: 400,
	lockupMove: 900,
	appear: 600,
	fade: 160,
} as const;

/** Whether the person asked for reduced motion (read when a motion starts, so a change applies to the next one). */
export function reducedMotion(): boolean {
	return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Resolves after `ms` milliseconds. */
export function wait(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

/** How an element arrives: its delay, rise, duration and blur (defaults: none, 8 px, `M.rise`, 4 px). */
export type Arrival = {
	readonly delay?: number;
	readonly y?: number;
	readonly duration?: number;
	readonly blur?: number;
};

/**
 * A calm arrival (none for no element): opacity, a small rise and a blur that clears; opacity alone with reduced motion. Fills backwards,
 * so a delayed one never flashes in first. Resolves when it is in (or when it was cancelled).
 */
export function rise(
	element: Element | null,
	{ delay = 0, y = 8, duration = M.rise, blur = 4 }: Arrival = {},
): Promise<void> {
	if (element === null) return Promise.resolve();
	const reduced = reducedMotion();
	return settled(
		element.animate(
			reduced
				? [{ opacity: 0 }, { opacity: 1 }]
				: [
						{ opacity: 0, transform: `translateY(${y}px)`, filter: `blur(${blur}px)` },
						{ opacity: 1, transform: "none", filter: "blur(0px)" },
					],
			{ duration: reduced ? M.fade : duration, delay: reduced ? 0 : delay, easing: EASE_OUT, fill: "backwards" },
		),
	);
}

/** A quieter exit than the arrival: a fade that settles 4 px, faster; it stays out until aborted, even once finished. */
export function sink(element: Element | null, duration: number = M.actOut, signal?: AbortSignal): Promise<void> {
	return leave(
		element,
		reducedMotion() ? FADE_OUT : [{ opacity: 1 }, { opacity: 0, transform: "translateY(4px)" }],
		duration,
		signal,
	);
}

/**
 * `sink` without the settle, for an element as tall as the area it scrolls in (the whole of Home): moved down, it
 * would stand past the area's end and grow its scroll range while it leaves, which shows the area's scrollbar (a
 * phone's overlay one) for that moment.
 */
export function fadeOut(element: Element, duration: number, signal?: AbortSignal): Promise<void> {
	return leave(element, FADE_OUT, duration, signal);
}

/** An exit's plain fade. */
const FADE_OUT: Keyframe[] = [{ opacity: 1 }, { opacity: 0 }];

/** Runs exit `keyframes` on `element`, kept at their end until aborted. */
function leave(
	element: Element | null,
	keyframes: Keyframe[],
	duration: number,
	signal: AbortSignal | undefined,
): Promise<void> {
	if (element === null) return Promise.resolve();
	const animation = element.animate(keyframes, { duration, easing: EASE_IN, fill: "forwards" });
	signal?.addEventListener("abort", () => animation.cancel(), { once: true });
	return settled(animation);
}

/**
 * Lights a thing's face: its icon arrives (opacity, a 4 px blur that clears, 90 % to full size), the one highlight of
 * the design wherever a thing comes to light; nothing with reduced motion (its tone's transition still runs).
 */
export function lightUp(face: Element, delay: number, duration: number): Promise<void> {
	if (reducedMotion()) return Promise.resolve();
	return settled(
		face.animate(
			[
				{ opacity: 0, transform: "scale(0.9)", filter: "blur(4px)" },
				{ opacity: 1, transform: "none", filter: "blur(0px)" },
			],
			{ duration, delay, easing: EASE_OUT, fill: "backwards" },
		),
	);
}

/** An element to move from where it was (`was`, its rect before a layout change). */
export type Move = { readonly element: Element; readonly was: DOMRect };

/** Moves each element from where it was to where it is now: a FLIP after a layout change; nothing with reduced motion. */
export function glide(moves: readonly Move[], duration: number): void {
	if (reducedMotion()) return;
	for (const { element, was } of moves) {
		const now = element.getBoundingClientRect();
		const dx = was.left - now.left;
		const dy = was.top - now.top;
		if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
		element.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
			duration,
			easing: EASE_OUT,
		});
	}
}

/** An animation's end, also when it was cancelled (a part unmounted under it): never a rejection. */
export function settled(animation: Animation): Promise<void> {
	return animation.finished.then(
		() => undefined,
		() => undefined,
	);
}
