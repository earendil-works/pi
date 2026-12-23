// The room a completions list keeps from the window's edges, followed while the list is open: a phone is turned, its
// keyboard comes, and the host bridge changes its insets on the root's style.

import { useEffect, useState } from "react";

type Room = { readonly top: number; readonly right: number; readonly bottom: number; readonly left: number };

/** The list's distance from the window's edges, Elanor's own. */
const EDGE = 8;

/** A list with less room than this between the bar and its line, a few rows, lies over the page's bar instead. */
const LEAST_ROOM = 256;

/** The room the list keeps from each edge now; on a screen not worked by `touch`, Elanor's own distance. */
export function useListRoom(touch: boolean): Room | number {
	const [room, setRoom] = useState(phoneRoom);
	useEffect(() => {
		if (!touch) return;
		const measure = () =>
			setRoom((before) => {
				const now = phoneRoom();
				return sameRoom(before, now) ? before : now;
			});
		measure();
		addEventListener("resize", measure);
		const insets = new MutationObserver(measure);
		insets.observe(document.documentElement, { attributeFilter: ["style"] });
		return () => {
			removeEventListener("resize", measure);
			insets.disconnect();
		};
	}, [touch]);
	return touch ? room : EDGE;
}

/**
 * The room on a phone: from the top also what a phone app covers with its own controls (the host bridge's top inset),
 * where a list opening upwards over the keyboard would end under them. Held sideways over its keyboard a phone has no
 * room under the bar: there the list lies over the page's part of it, beside those controls.
 */
function phoneRoom(): Room {
	const given = (name: string) => {
		const value = Number.parseFloat(document.documentElement.style.getPropertyValue(name));
		return Number.isNaN(value) ? 0 : value;
	};
	const low = innerHeight < LEAST_ROOM;
	return {
		top: low ? 0 : EDGE + given("--safe-area-inset-top"),
		right: EDGE + given("--safe-area-inset-right"),
		bottom: low ? 0 : EDGE,
		left: Math.max(EDGE, given("--safe-area-inset-left"), low ? given("--titlebar-area-x") : 0),
	};
}

/** Whether `a` and `b` keep the same room. */
function sameRoom(a: Room, b: Room): boolean {
	return a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
}
