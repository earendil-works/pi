// The mark's flight as a component (`MarkFlight`, the token's): a provider's mark flown from its card into a slot
// (`flyMark` to its `landingBox`), for a page other than Home's first run (the tour), which draws the flight while it
// is under way and the provider's square once it landed.

import type { KindName } from "@earendil-works/p4/v1";
import { useEffect, useLayoutEffect, useRef } from "react";
import { flyMark, landingBox } from "./flight.ts";
import type { SquareSize } from "./thing-square.tsx";

/**
 * What the flight takes: the mark on its card (`source`, hidden as it leaves), the slot it lands in, the kind of the
 * provider thing whose mark it is and the slot's square size (none: an unsized square's), and what runs once it landed.
 */
export type MarkFlightProps = {
	readonly source: HTMLElement;
	readonly slot: Element;
	readonly kind: KindName;
	readonly size?: SquareSize;
	readonly onLanded: () => void;
};

/** One flight under way or landed: where it flies, its copy once landed, and how many mounts hold it. */
type Flight = {
	readonly source: HTMLElement;
	readonly slot: Element;
	readonly done: Promise<HTMLElement>;
	held: number;
};

/**
 * Flies the mark once mounted; landed, it calls `onLanded` and keeps the copy in place until it unmounts, the copy going
 * two frames later, once the square drawn for the landing shows its own mark under it. Draws nothing in the page's tree.
 */
export function MarkFlight({ source, slot, kind, size, onLanded }: MarkFlightProps): null {
	const landed = useRef(onLanded);
	useLayoutEffect(() => {
		landed.current = onLanded;
	});
	const flight = useRef<Flight>(undefined);
	useEffect(() => {
		// A replayed mount (StrictMode) keeps the flight under way: a second one would clone the source it hid.
		let held = flight.current;
		if (held === undefined || held.source !== source || held.slot !== slot) {
			held = { source, slot, done: flyMark(source, landingBox(slot, kind, size)), held: 0 };
			flight.current = held;
		}
		const mine = held;
		mine.held++;
		let gone = false;
		void mine.done.then(() => {
			if (!gone) landed.current();
		});
		return () => {
			gone = true;
			mine.held--;
			void mine.done.then((copy) =>
				requestAnimationFrame(() =>
					requestAnimationFrame(() => {
						if (mine.held === 0) copy.remove();
					}),
				),
			);
		};
	}, [source, slot, kind, size]);
	return null;
}
