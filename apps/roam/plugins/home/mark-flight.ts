// The mark's flight as a component (`MarkFlight`, the token's): a provider's mark flown from its card into a slot
// (`flyMark` to its `landingBox`) after the beat that lets the card's "Signed in" be read (`M.signedHold`), as on
// Home's first run, for a page other than it (the tour), which draws the flight while it is under way and the
// provider's square once it landed. The slot is told when to turn to take the mark (`onReceiving`).

import type { KindName } from "@earendil-works/pi-roam/v1";
import { useEffect, useLayoutEffect, useRef } from "react";
import { flyMark, landingBox } from "./flight.ts";
import { M, wait } from "./motion.ts";
import type { SquareSize } from "./thing-square.tsx";

/**
 * What the flight takes: the mark on its card (`source`, hidden as it leaves), the slot it lands in, the kind of the
 * provider thing whose mark it is and the slot's square size (none: an unsized square's), what runs when the slot is to
 * turn to take it (about half way) and once it landed.
 */
export type MarkFlightProps = {
	readonly source: HTMLElement;
	readonly slot: Element;
	readonly kind: KindName;
	readonly size?: SquareSize;
	readonly onReceiving?: () => void;
	readonly onLanded: () => void;
};

/**
 * One flight: where it flies, when it set off (after the beat), its copy once landed (none: no mount held it when the
 * beat ended, so it never flew), and how many mounts hold it.
 */
type Flight = {
	readonly source: HTMLElement;
	readonly slot: Element;
	readonly left: Promise<void>;
	readonly done: Promise<HTMLElement | null>;
	held: number;
};

/** When the slot turns to take the mark, from the flight's start (Home's first run's). */
const RECEIVING_AT = 300;

/**
 * Flies the mark once mounted, after the beat; landed, it calls `onLanded` and keeps the copy in place until it
 * unmounts, the copy going two frames later, once the square drawn for the landing shows its own mark under it. Draws
 * nothing in the page's tree.
 */
export function MarkFlight({ source, slot, kind, size, onReceiving, onLanded }: MarkFlightProps): null {
	const handlers = useRef({ onReceiving, onLanded });
	useLayoutEffect(() => {
		handlers.current = { onReceiving, onLanded };
	});
	const flight = useRef<Flight>(undefined);
	useEffect(() => {
		// A replayed mount (StrictMode) keeps the flight under way: a second one would clone the source it hid.
		let held = flight.current;
		if (held === undefined || held.source !== source || held.slot !== slot) {
			const left = wait(M.signedHold);
			const flying: Flight = {
				source,
				slot,
				left,
				done: left.then(() => (flying.held > 0 ? flyMark(source, landingBox(slot, kind, size)) : null)),
				held: 0,
			};
			held = flying;
			flight.current = held;
		}
		const mine = held;
		mine.held++;
		let gone = false;
		let receiving: ReturnType<typeof setTimeout> | undefined;
		void mine.left.then(() => {
			if (!gone) receiving = setTimeout(() => handlers.current.onReceiving?.(), RECEIVING_AT);
		});
		void mine.done.then((copy) => {
			if (!gone && copy !== null) handlers.current.onLanded();
		});
		return () => {
			gone = true;
			clearTimeout(receiving);
			mine.held--;
			void mine.done.then((copy) =>
				requestAnimationFrame(() =>
					requestAnimationFrame(() => {
						if (mine.held === 0) copy?.remove();
					}),
				),
			);
		};
	}, [source, slot, kind, size]);
	return null;
}
