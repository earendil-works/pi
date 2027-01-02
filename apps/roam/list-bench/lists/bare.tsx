// The smallest list without React, an example of the other way in: every loaded row, each element made once. Not for judging.

import { LOOK, type Mount, mountedList, withoutReact } from "../without-react.tsx";
import { byHand } from "./hand.ts";
import type { ListPlug } from "../plug.ts";

const mount: Mount = (host, chat) => {
	const scroller = host.appendChild(document.createElement("div"));
	scroller.dataset.transcriptScroller = "";
	scroller.style.cssText = "flex: 1; min-height: 0; overflow-y: auto; position: relative";
	const around = scroller.appendChild(document.createElement("div"));
	around.className = LOOK.host;
	const box = around.appendChild(document.createElement("div"));
	box.className = LOOK.column;
	const held = new Map<string, { readonly element: HTMLElement; readonly undo: () => void }>();
	let follows = true;
	let last = 0;
	const draw = () =>
		chat.batch(() => {
			const keys = new Set(chat.keys());
			for (const [key, { element, undo }] of held)
				if (!keys.has(key)) {
					undo();
					element.remove();
					held.delete(key);
				}
			let next: Element | null = null;
			for (const key of [...keys].reverse()) {
				let row = held.get(key);
				if (row === undefined) {
					const element = document.createElement("div");
					row = { element, undo: chat.render(key, element) };
					held.set(key, row);
				}
				if (row.element.nextElementSibling !== next || row.element.parentNode !== box) box.insertBefore(row.element, next);
				next = row.element;
			}
		});
	const pin = () => {
		if (follows) scroller.scrollTop = scroller.scrollHeight;
	};
	draw();
	const sizes = new ResizeObserver(pin);
	sizes.observe(box);
	sizes.observe(scroller);
	const stop = chat.on((change) => {
		if (change.kind === "rows") draw();
	});
	const ask = () => {
		if (scroller.scrollTop < 3 * scroller.clientHeight) chat.loadEarlier();
	};
	scroller.addEventListener("scroll", () => {
		const top = scroller.scrollTop;
		if (scroller.scrollHeight - scroller.clientHeight - top <= 4) follows = true;
		else if (top < last && byHand()) follows = false;
		last = top;
		ask();
	});
	pin();
	return {
		toEnd: () => {
			follows = true;
			pin();
		},
		place: () => scroller.scrollTop,
		restore: (place) => {
			scroller.scrollTop = place as number;
		},
		following: () => follows,
		destroy: () => {
			stop();
			sizes.disconnect();
			for (const { undo } of held.values()) undo();
			host.replaceChildren();
		},
	};
};

export default {
	about: "Example of a list without React (without-react.tsx): every loaded row. Not for judging",
	List: withoutReact(mount),
	following: () => mountedList()?.following?.() ?? false,
} satisfies ListPlug;
