// Text that arrives while the reader watches (an answer, a thought) comes in letter by letter at an even pace, each
// letter fading in, as if written there, however the stream delivers it: in bursts, several lines at once after a
// pause, or whole.

import {
	type RefObject,
	useContext,
	useEffect,
	useLayoutEffect,
	useReducer,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { tokenNumber, tokenTime } from "../ui/index.ts";
import { CATCHING_UP, CaughtUpAt } from "./activity.tsx";

/**
 * The reveal's timing, from Elanor's tokens (read once: they do not change with the reader's preferences): the pace
 * (characters per ms) text comes in at least, about as fast as a model writes (`number.transcript.reveal.pace`, 300
 * a second); what has arrived but does not show yet comes in within about `catchUp` (ms), the pace rising with it
 * (`duration.transcript.reveal.catchUp`); a letter fades in over `fade` (ms; `transition.fade.content`).
 */
let timing: { pace: number; catchUp: number; fade: number } | undefined;
function reveal(): { pace: number; catchUp: number; fade: number } {
	timing ??= {
		pace: tokenNumber("--semantic-number-transcript-reveal-pace", undefined, 300) / 1000,
		catchUp: tokenTime("--semantic-duration-transcript-reveal-catch-up", undefined, 600),
		fade: tokenTime("--semantic-transition-fade-content-duration", undefined, 300),
	};
	return timing;
}
/** The pace changes gently: it goes this much of the way to where it should be each ms. */
const EASE = 1 / 150;
/** A letter fades in in this many steps (`::highlight(reveal-<step>)`). */
const STEPS = 6;

/**
 * How far each text was shown, by its key, while it still came in: a row drawn again (scrolled back into view, or
 * an answer that became a note when a call followed it) goes on from there, not from the start or at once.
 */
const progress = new Map<string, number>();

/**
 * The texts shown whole on this page, by key (the newest `WHOLE`): drawn again (scrolled back into view while the
 * agent still works), they show at once, not from the start again.
 */
const whole = new Set<string>();
const WHOLE = 1000;

function shownWhole(key: string): void {
	progress.delete(key);
	whole.delete(key);
	whole.add(key);
	if (whole.size > WHOLE) whole.delete(whole.values().next().value as string);
}

/**
 * The texts new to the page (`markNew`): added at the end of a transcript it already showed. They come in as written
 * even when they arrive whole (an answer that came in one update), not only while they stream.
 */
const fresh = new Set<string>();

/**
 * Marks the items of `keys` after the last of `before` (the transcript as it was shown) as new to the page. Rows
 * loaded before the first are not new; nor is anything when there was nothing before (the transcript opened).
 */
export function markNew(before: readonly string[] | undefined, keys: readonly string[]): void {
	if (!before?.length) return;
	const last = keys.lastIndexOf(before.at(-1) as string);
	const known = new Set(before);
	for (const key of last < 0 ? keys : keys.slice(last + 1)) if (!known.has(key)) fresh.add(key);
	// Bounded: the newest only.
	while (fresh.size > WHOLE) fresh.delete(fresh.values().next().value as string);
}

/** The texts still coming in on screen, by key, and who wants to know whether any are. */
const coming = new Set<string>();
const listeners = new Set<() => void>();

function setComing(key: string, now: boolean): void {
	if (coming.has(key) === now) return;
	if (now) coming.add(key);
	else coming.delete(key);
	for (const listener of listeners) listener();
}

/** Whether text is still coming in on screen (`useReveal`): the turn is not over for the reader yet. */
export function useRevealing(): boolean {
	return useSyncExternalStore(
		(listener) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		() => coming.size > 0,
	);
}

const reducedMotion = (): boolean =>
	typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Letters shown together, from `from` to `to` in the text: when they came (`at`, ms). */
type Arrival = { from: number; to: number; at: number };

/**
 * The letters fading in, by text, as ranges of the page per step (the newest first). They are painted by the CSS
 * Custom Highlight API: in a colour that is more transparent the newer the letters, without changing the text's
 * elements (which React and the Markdown own). Where the browser has no highlights, letters just appear.
 */
const fading = new Map<string, Range[][]>();
const highlights = typeof CSS !== "undefined" && "highlights" in CSS && typeof Highlight === "function";

function paint(): void {
	if (!highlights) return;
	for (let step = 0; step < STEPS; step++) {
		const ranges = [...fading.values()].flatMap((steps) => steps[step] ?? []);
		if (ranges.length) CSS.highlights.set(`reveal-${step}`, new Highlight(...ranges));
		else CSS.highlights.delete(`reveal-${step}`);
	}
}

// The steps' colours: the text's own (`--reveal-color`, the primary text's by default), more transparent the newer.
if (highlights && typeof document !== "undefined") {
	const style = document.createElement("style");
	style.textContent = Array.from(
		{ length: STEPS },
		(_, step) =>
			`::highlight(reveal-${step}) { color: color-mix(in srgb, var(--reveal-color, var(--semantic-color-text-primary)) ${Math.round(((step + 0.5) / STEPS) * 100)}%, transparent); }`,
	).join("\n");
	document.head.append(style);
}

/**
 * Marks the letters of `element` that are fading in: those of `arrivals` younger than the fade, counted from the end of
 * the text shown (`shown` letters; Markdown's markers are not on the page, but near the end, where letters arrive,
 * the two agree closely enough).
 */
function fade(
	key: string,
	element: HTMLElement | null,
	arrivals: readonly Arrival[],
	shown: number,
	now: number,
): void {
	const fadeTime = reveal().fade;
	const young = arrivals.filter((arrival) => now - arrival.at < fadeTime);
	if (!highlights) return;
	if (!element || !young.length) {
		if (fading.delete(key)) paint();
		return;
	}
	// The letters by distance from the end of the page's text, and the step each is in.
	const distance = (position: number): number => shown - position;
	const nodes: Text[] = [];
	const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node; node = walker.nextNode()) nodes.push(node as Text);
	const steps: Range[][] = Array.from({ length: STEPS }, () => []);
	for (const arrival of young) {
		const step = Math.min(STEPS - 1, Math.floor(((now - arrival.at) / fadeTime) * STEPS));
		// From the end: letters `near` to `far` from it (exclusive).
		let near = Math.max(0, distance(arrival.to));
		const far = Math.max(0, distance(arrival.from));
		let end = 0;
		for (let index = nodes.length - 1; index >= 0 && near < far; index--) {
			const node = nodes[index]!;
			const start = end;
			end += node.data.length;
			if (end <= near) continue;
			const range = document.createRange();
			range.setStart(node, Math.max(0, node.data.length - (Math.min(far, end) - start)));
			range.setEnd(node, node.data.length - (near - start));
			steps[step]!.push(range);
			near = Math.min(far, end);
		}
	}
	fading.set(key, steps);
	paint();
}

/**
 * The part of `text` to show: all of it, unless it comes in now (`arriving`: being written, or new to the page:
 * `markNew`; and seen happening: the page visible, the transcript not just taken whole) or came in a moment ago and is
 * still being shown. Then it starts empty and follows the text letter by letter at an even pace (`reveal`'s, faster
 * when far behind, changing gently: `EASE`), each letter fading in in `element`, where the text is shown. `done`: all
 * of it shows.
 */
export function useReveal(
	key: string,
	text: string,
	arriving: boolean,
	element: RefObject<HTMLElement | null>,
): { shown: string; done: boolean } {
	const caughtUpAt = useContext(CaughtUpAt);
	const [start] = useState(() => {
		const kept = progress.get(key);
		if (kept !== undefined) return kept;
		if (whole.has(key)) return text.length;
		const seen =
			document.visibilityState === "visible" &&
			(caughtUpAt === undefined || performance.now() - caughtUpAt > CATCHING_UP);
		return (arriving || fresh.has(key)) && seen && !reducedMotion() ? 0 : text.length;
	});
	const state = useRef({ at: start, pace: reveal().pace, arrivals: [] as Arrival[] });
	const target = useRef(text.length);
	target.current = text.length;
	const [, redraw] = useReducer((count: number) => count + 1, 0);
	const shown = Math.min(text.length, Math.floor(state.current.at));
	// The letters fading in, after each render: where they are on the page changes with it.
	useLayoutEffect(() => {
		fade(key, element.current, state.current.arrivals, shown, performance.now());
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: each change of the text goes on from where it shows.
	useEffect(() => {
		const own = state.current;
		if (own.at >= target.current && !own.arrivals.length) {
			own.at = target.current;
			shownWhole(key);
			setComing(key, false);
			return;
		}
		if (own.at < target.current) setComing(key, true);
		let frame = 0;
		let last = performance.now();
		const { pace, catchUp, fade: fadeTime } = reveal();
		const step = (now: number): void => {
			const elapsed = Math.min(Math.max(now - last, 0), 100);
			last = now;
			if (own.at < target.current) {
				const wanted = Math.max(pace, (target.current - own.at) / catchUp);
				own.pace += (wanted - own.pace) * Math.min(1, elapsed * EASE);
				const from = Math.floor(own.at);
				own.at = Math.min(target.current, own.at + own.pace * elapsed);
				const to = Math.floor(own.at);
				if (to > from) {
					own.arrivals.push({ from, to, at: now });
					redraw();
				}
				progress.set(key, own.at);
				if (own.at >= target.current) {
					shownWhole(key);
					setComing(key, false);
				}
			}
			own.arrivals = own.arrivals.filter((arrival) => now - arrival.at < fadeTime);
			fade(key, element.current, own.arrivals, Math.floor(own.at), now);
			if (own.at < target.current || own.arrivals.length) frame = requestAnimationFrame(step);
		};
		frame = requestAnimationFrame(step);
		return () => cancelAnimationFrame(frame);
	}, [text, key]);
	// Gone from the screen (drawn no more, another conversation shown): not coming in here.
	useEffect(
		() => () => {
			setComing(key, false);
			if (fading.delete(key)) paint();
		},
		[key],
	);
	return { shown: shown >= text.length ? text : text.slice(0, shown), done: shown >= text.length };
}
