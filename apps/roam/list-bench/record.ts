// What the page says of itself. `window.bench` answers when asked and costs nothing otherwise. Recording is off unless
// `?record` asks for it: `light` writes down each frame's time and the scroll position, `full` also what the hands and
// the list do. The marks (an answer starts, an older page is asked for, "it jumped") are kept in every mode.

import { eachFrame } from "./each-frame.ts";
import { PARAMS } from "./params.ts";

declare const BENCH_COMMIT: string;
declare const BENCH_APP: string;

type Line = readonly [at: number, what: string, more?: unknown];

export const RUN = PARAMS.run ?? `${PARAMS.list}-${new Date().toISOString().slice(5, 19).replace(/[:T]/g, "-")}`;
/** The bench's commit, and the last one that changed the app it is built from. */
export const COMMIT = BENCH_COMMIT;
export const APP = BENCH_APP;

/** Every mark of this page, for the console and the tests. */
export const MARKS: Line[] = [];
let lines: Line[] = [];

const now = () => Math.round(performance.now() * 10) / 10;

/** Notes `what` happened, in every mode. */
export function mark(what: string, more?: object): void {
	const line: Line = more === undefined ? [now(), what] : [now(), what, more];
	MARKS.push(line);
	lines.push(line);
}

/** Notes `what`, which only a recording page calls. */
function note(what: string, more: unknown): void {
	lines.push([now(), what, more]);
}

/** How many lines wait at most while nobody takes them. */
const WAITING = 5000;

/** Sends what is noted so far, and answers whether it got there; what didn't goes along the next time. */
export async function send(): Promise<boolean> {
	if (lines.length === 0) return true;
	const sent = lines;
	lines = [];
	const body = JSON.stringify({ run: RUN, lines: sent });
	const there = await fetch("report", { method: "POST", body, keepalive: body.length < 60_000 }).then(
		({ ok }) => ok,
		() => false,
	);
	if (!there) lines = [...sent, ...lines].slice(-WAITING);
	return there;
}

/** Starts what `?record` asks for over the scroller `scroller` answers. */
export function record(
	scroller: () => HTMLElement | null,
	rowsBox: () => Element | null,
	view: () => readonly number[],
): void {
	mark("page", { time: new Date().toISOString(), address: location.href, commit: COMMIT, app: APP, agent: navigator.userAgent, width: innerWidth, height: innerHeight, scale: devicePixelRatio });
	addEventListener("pagehide", () => void send());
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "hidden") void send();
	});
	setInterval(() => void send(), 1000);
	if (PARAMS.record === "off") return;
	const full = PARAMS.record === "full";
	let batch: number[][] = [];
	eachFrame((at) => {
		const element = scroller();
		const top = element?.scrollTop ?? 0;
		batch.push(full && element !== null ? [at, top, element.scrollHeight, element.clientHeight, ...view()] : [at, top]);
		if (batch.length >= 60) {
			note("frames", batch.map((each) => each.map((value) => Math.round(value * 10) / 10)));
			batch = [];
		}
	});
	if (full) recordHands(scroller);
	if (full) recordWrites(scroller);
	if (full) recordRows(rowsBox);
}

function recordHands(scroller: () => HTMLElement | null): void {
	const passive = { passive: true, capture: true };
	addEventListener("wheel", (event) => note("wheel", [Math.round(event.deltaY * 10) / 10, event.timeStamp]), passive);
	for (const type of ["touchstart", "touchmove", "touchend", "touchcancel"] as const)
		addEventListener(type, (event) => note(type, [event.touches[0]?.clientY, event.timeStamp]), passive);
	for (const type of ["scroll", "scrollend"] as const)
		addEventListener(type, (event) => event.target === scroller() && note(type, scroller()?.scrollTop), passive);
}

/** Every write of the scroll position by code, with the line that made it. */
function recordWrites(scroller: () => HTMLElement | null): void {
	const stack = () =>
		(new Error().stack ?? "")
			.split("\n")
			.filter((line) => !line.includes("recordWrites") && line.trim() !== "Error")
			.slice(1, 5)
			.map((line) => line.trim());
	const top = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
	Object.defineProperty(Element.prototype, "scrollTop", {
		...top,
		set(this: Element, value: number) {
			const before = top.get!.call(this);
			top.set!.call(this, value);
			if (this === scroller()) note("write", [before, value, top.get!.call(this), stack()]);
		},
	});
	for (const name of ["scrollTo", "scrollBy", "scroll", "scrollIntoView"] as const) {
		const own = Element.prototype[name] as (...args: unknown[]) => void;
		(Element.prototype as unknown as Record<string, unknown>)[name] = function (this: Element, ...args: unknown[]) {
			note(name, [args, stack()]);
			return own.apply(this, args);
		};
	}
}

/** Rows drawn and let go of, and blocks inside them exchanged. */
function recordRows(rowsBox: () => Element | null): void {
	const keyOf = (node: Node) => (node instanceof HTMLElement ? (node.dataset.blockKey ?? node.dataset.rowKey) : undefined);
	const changes = new MutationObserver((records) => {
		const drawn: string[] = [];
		const gone: string[] = [];
		const swapped: Record<string, number> = {};
		for (const { addedNodes, removedNodes } of records) {
			for (const node of addedNodes) drawn.push(...(keyOf(node) === undefined ? [] : [keyOf(node)!]));
			for (const node of removedNodes) {
				const key = keyOf(node);
				if (key !== undefined) gone.push(key);
				else if (node instanceof Element) swapped[node.nodeName] = (swapped[node.nodeName] ?? 0) + 1;
			}
		}
		if (drawn.length > 0 || gone.length > 0) note("rows", { drawn: drawn.length, gone: gone.length, first: drawn[0], last: drawn.at(-1) });
		if (Object.keys(swapped).length > 0) note("swapped", swapped);
	});
	const wait = () => {
		const box = rowsBox();
		if (box === null) requestAnimationFrame(wait);
		else changes.observe(box, { childList: true, subtree: true });
	};
	wait();
}
