// A person's input on a component test's page: the browser's own events, sent by the test process over DevTools
// (`Input.dispatch…`), so focus, hit tests, default actions and touch are the browser's.

import { callNode } from "./node-bridge.ts";
import { underWay } from "./page-tests.ts";

export type User = {
	/** Clicks `element` at its centre, once it is visible, enabled and on top (scrolled into view). */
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

export const user: User = {
	click: async (element) => callNode("mouse", "click", await aimed(element)),
	hover: async (element) => callNode("mouse", "move", await aimed(element)),
	type: async (element, text) => {
		await user.click(element);
		await callNode("keys", text);
	},
	keyboard: (keys) => callNode("keys", keys),
	clear: async (element) => {
		(element as HTMLInputElement).focus();
		(element as HTMLInputElement).select?.();
		await callNode("keys", "{Backspace}");
	},
	tab: () => callNode("keys", "{Tab}"),
};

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
			else if (hit !== element && !element.contains(hit))
				why = `${hit.cloneNode(false) instanceof Element ? (hit.cloneNode(false) as Element).outerHTML.slice(0, 200) : "?"} is over it`;
			// The same place twice: nothing moves it any more.
			else if (now === last) return { x, y };
			else why = "it moves";
			last = now;
			await new Promise((resolve) => requestAnimationFrame(resolve));
		}
	} finally {
		underWay.delete(waiting);
	}
}
