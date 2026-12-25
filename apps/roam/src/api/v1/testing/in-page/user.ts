// A person's input on a component test's page: the browser's own events, sent by the test process over DevTools
// (`Input.dispatch…`), so focus, hit tests, default actions and touch are the browser's.

import type { MouseButton, MouseEventType, Point } from "./input.ts";
import { callNode } from "./node-bridge.ts";
import { onCaseEnd, underWay } from "./page-tests.ts";

export type User = {
	/**
	 * Clicks `element` at its centre, once it is visible, enabled, on top (scrolled into view) and still. Rejects if the
	 * press landed on something else after all: the page moved it in between. The left button, unless `button` says other.
	 */
	click(element: Element, button?: MouseButton): Promise<void>;
	/** Clicks `element` twice in one place, as a double click: both presses have to land on it. */
	dblClick(element: Element): Promise<void>;
	hover(element: Element): Promise<void>;
	/** Clicks `element`, then types `text` a key at a time. */
	type(element: Element, text: string): Promise<void>;
	/** Presses keys: characters, and named ones in braces (`{Escape}`, `{Control>}k{/Control}`), or by code in brackets
	 * (`[Period]`), as user-event writes them. One held (`{Shift>}`) stays down over the acts after it, a click with Shift,
	 * until it is let go (`{/Shift}`); a case that ends with one held fails. */
	keyboard(keys: string): Promise<void>;
	/** Empties a field, once a click would reach it. */
	clear(element: Element): Promise<void>;
	tab(): Promise<void>;
	/** The mouse by hand, for a drag: a press held over moves. A case that ends with it held fails. */
	readonly mouse: {
		/** Moves it to a point of the page, or to an element's middle. */
		move(to: Element | Point): Promise<void>;
		/** Presses `button` (the left one) where the mouse is, and holds it. */
		down(button?: MouseButton): Promise<void>;
		/** Releases what is held, where the mouse is. */
		up(): Promise<void>;
		/** Turns the wheel where the mouse is, down (or right) for positive pixels; what it scrolls moves a frame later. */
		wheel(deltaY: number, deltaX?: number): Promise<void>;
	};
};

/** The person at the page. */
export const user: User = {
	click: (element, button) => click(element, button),
	dblClick: async (element) => {
		await click(element);
		await pressed(element, "left", 2);
	},
	hover: async (element) => mouse.move(await aimed(element)),
	type: async (element, text) => {
		await click(element);
		await callNode("text", text);
	},
	keyboard: (keys) => callNode("keys", keys),
	clear: async (element) => {
		// A dialog whose focused control went away takes the focus again a frame later: before that, the key is lost.
		await aimed(element);
		(element as HTMLInputElement).focus();
		(element as HTMLInputElement).select?.();
		await callNode("keys", "{Backspace}");
	},
	tab: () => callNode("keys", "{Tab}"),
	get mouse() {
		return mouse;
	},
};

/** Where the mouse is, and its button held. */
let at: Point = { x: -1, y: -1 };
let held: MouseButton | undefined;
/** `count`: which press of a click, a double click's second one 2. */
const send = (type: MouseEventType, button: MouseButton | "none", count = 1) =>
	callNode<void>("mouse", type, at, button, count);

const mouse: User["mouse"] = {
	move: async (to) => {
		at = to instanceof Element ? middleOf(to) : to;
		if (to instanceof Element && (at.x < 0 || at.y < 0 || at.x >= innerWidth || at.y >= innerHeight))
			throw new Error(`mouse.move: ${tagOf(to)} is not in view (its middle at ${at.x},${at.y}): scroll to it first`);
		await send("mouseMoved", held ?? "none");
	},
	down: async (button = "left") => {
		if (held !== undefined) throw new Error(`mouse.down: the ${held} button is held already`);
		held = button;
		await send("mousePressed", button);
	},
	up: async () => {
		if (held === undefined) throw new Error("mouse.up: no button is held");
		const button = held;
		held = undefined;
		await send("mouseReleased", button);
	},
	wheel: async (deltaY, deltaX = 0) => {
		// The compositor finds what scrolls there in the last frame it was given: the page's as it is now.
		for (let frame = 0; frame < 2; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
		await callNode("wheel", at, deltaX, deltaY);
	},
};
onCaseEnd(() => {
	if (held !== undefined)
		throw new Error(`the case ended with the mouse's ${held} button held: release it (mouse.up())`);
});

function middleOf(element: Element): Point {
	const box = element.getBoundingClientRect();
	return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
}

async function click(element: Element, button: MouseButton = "left"): Promise<void> {
	await mouse.move(await aimed(element));
	await pressed(element, button, 1);
}

/** Presses and releases `button` where the mouse is, which has to be on `element`. */
async function pressed(element: Element, button: MouseButton, count: number): Promise<void> {
	// First of all listeners: where the press goes, before anything it does draws another in the element's place.
	const press = landing("pointerdown", element);
	const release = landing("pointerup", element);
	let before: Point;
	try {
		before = middleOf(element);
		held = button;
		await send("mousePressed", button, count);
		held = undefined;
		await send("mouseReleased", button, count);
	} finally {
		press.end();
		release.end();
	}
	press.check("press");
	// One that slid away under the button gets no click. A press that takes its element away (a menu closing, a drag)
	// is released elsewhere rightly.
	const now = middleOf(element);
	if (element.isConnected && (now.x !== before.x || now.y !== before.y)) release.check("release");
}

/** Where the next `type` lands, noted before the page hears of it; `check` throws unless `element` got it. */
function landing(type: "pointerdown" | "pointerup", element: Element) {
	let landed: { readonly on: EventTarget | undefined; readonly there: boolean } | undefined;
	const note = (event: Event) => {
		const path = event.composedPath();
		landed ??= { on: path[0], there: path.includes(element) };
	};
	window.addEventListener(type, note, { capture: true });
	return {
		end: () => window.removeEventListener(type, note, { capture: true }),
		check: (what: string) => {
			if (landed?.there === true) return;
			const on = landed?.on instanceof Element ? tagOf(landed.on) : "nothing";
			throw new Error(`the ${what} meant for ${tagOf(element)} landed on ${on}`);
		},
	};
}

/**
 * `element`'s centre once a press there reaches it. One that left the page fails at once: the page drew another in its
 * place, which the test asks for again. A press that never reaches it is named by a case that hangs.
 */
async function aimed(element: Element): Promise<Point> {
	const stack = new Error("a press").stack ?? "";
	let why = "";
	const waiting = { at: () => stack, last: async () => why };
	underWay.add(waiting);
	try {
		for (let last = ""; ; ) {
			if (!element.isConnected) throw new Error("the element left the page before the press: ask for it again");
			element.scrollIntoView({ block: "nearest", inline: "nearest" });
			const box = element.getBoundingClientRect();
			const { x, y } = middleOf(element);
			const hit = document.elementFromPoint(x, y);
			const now = `${x},${y}`;
			if ((element as HTMLButtonElement).disabled) why = "it is disabled";
			else if (box.width === 0 || hit === null) why = `it is not in view (${now}, ${box.width}x${box.height})`;
			else if (hit !== element && !element.contains(hit)) why = `${tagOf(hit)} is over it`;
			else if (slides(element)) why = "it is animated";
			// The same place twice: no script moves it either.
			else if (now === last) return { x, y };
			else why = "it moves";
			last = now;
			await new Promise((resolve) => requestAnimationFrame(resolve));
		}
	} finally {
		underWay.delete(waiting);
	}
}

/** Whether an animation that ends runs on `element` or on what holds it: a busy page draws one place of it twice. */
function slides(element: Element): boolean {
	return document.getAnimations().some(({ effect, playState }) => {
		if (playState !== "running" || !(effect instanceof KeyframeEffect)) return false;
		return effect.target?.contains(element) === true && Number.isFinite(effect.getComputedTiming().endTime);
	});
}

/** `element`'s own tag, as a failure names it. */
function tagOf(element: Element): string {
	return (element.cloneNode(false) as Element).outerHTML.slice(0, 200);
}
