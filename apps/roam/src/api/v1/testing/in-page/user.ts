// A person's input on a component test's page: the browser's own events, sent by the test process over DevTools
// (`Input.dispatch…`), so focus, hit tests, default actions and touch are the browser's.

import type { Caller } from "./node-bridge.ts";
import { underWay } from "./page-tests.ts";

export type User = {
	/**
	 * Clicks `element` at its centre, once it is visible, enabled, on top (scrolled into view) and still. Rejects if the
	 * press landed on something else after all: the page moved it in between.
	 */
	click(element: Element): Promise<void>;
	hover(element: Element): Promise<void>;
	/** Clicks `element`, then types `text` a key at a time. */
	type(element: Element, text: string): Promise<void>;
	/** Presses keys: characters, and named ones in braces (`{Escape}`, `{Control>}k{/Control}`). */
	keyboard(keys: string): Promise<void>;
	/** Empties a field. */
	clear(element: Element): Promise<void>;
	tab(): Promise<void>;
};

/** A person on the page whose calls to the test process are `call`'s. */
export function userOf(call: Caller): User {
	const click = async (element: Element) => {
		const at = await aimed(element);
		let landed: { readonly on: EventTarget | undefined; readonly there: boolean } | undefined;
		// First of all listeners: where the press goes, before anything it does draws another in the element's place.
		const note = (event: Event) => {
			const path = event.composedPath();
			landed ??= { on: path[0], there: path.includes(element) };
		};
		window.addEventListener("pointerdown", note, { capture: true });
		try {
			await call<void>("mouse", "click", at);
		} finally {
			window.removeEventListener("pointerdown", note, { capture: true });
		}
		if (landed?.there !== true) {
			const on = landed?.on instanceof Element ? tagOf(landed.on) : "nothing";
			throw new Error(`the press meant for ${tagOf(element)} landed on ${on}`);
		}
	};
	return {
		click,
		hover: async (element) => call("mouse", "move", await aimed(element)),
		type: async (element, text) => {
			await click(element);
			await call("text", text);
		},
		keyboard: (keys) => call("keys", keys),
		clear: async (element) => {
			(element as HTMLInputElement).focus();
			(element as HTMLInputElement).select?.();
			await call("keys", "{Backspace}");
		},
		tab: () => call("keys", "{Tab}"),
	};
}

/**
 * `element`'s centre once a press there reaches it. One that left the page fails at once: the page drew another in its
 * place, which the test asks for again. A press that never reaches it is named by a case that hangs.
 */
async function aimed(element: Element): Promise<{ readonly x: number; readonly y: number }> {
	const stack = new Error("a press").stack ?? "";
	let why = "";
	const waiting = () => `${stack}\n  waits: ${why}`;
	underWay.add(waiting);
	try {
		for (let last = ""; ; ) {
			if (!element.isConnected) throw new Error("the element left the page before the press: ask for it again");
			element.scrollIntoView({ block: "nearest", inline: "nearest" });
			const box = element.getBoundingClientRect();
			const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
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
