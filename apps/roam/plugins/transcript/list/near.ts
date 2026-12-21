// Whether a row is near the reader: a row that loads what it stands for once drawn (a gap) waits until it is within a
// viewport of the list's viewport. The list draws rows far off screen too (`plain-list.tsx`), and a gap loading at once
// would load the next part of itself, and the next, to its end. Outside a list (a row drawn alone), a row is near.

import { createContext, useContext, useEffect, useState } from "react";

/** Calls `near` once `element` is within a viewport of the list's viewport; the returned function stops. */
export type Nearness = (element: Element, near: () => void) => () => void;

/** The list's nearness; none outside a list. */
export const NearContext = createContext<Nearness | undefined>(undefined);

/** Whether the row `element` stands for is near the reader (see the file's head); at once outside a list. */
export function useNear(element: Element | null): boolean {
	const nearness = useContext(NearContext);
	const [near, setNear] = useState(nearness === undefined);
	useEffect(() => {
		if (nearness === undefined || element === null || near) return;
		return nearness(element, () => setNear(true));
	}, [nearness, element, near]);
	return near || nearness === undefined;
}

/**
 * A list's nearness, defined from its first render on: rows drawn before its scroller is attached wait for it. Over the
 * scroller (`attach`): one `IntersectionObserver` reaching a viewport beyond each of its edges; `attach` answers its stop.
 */
export function listNearness(): { readonly nearness: Nearness; readonly attach: (root: Element) => () => void } {
	const waiting = new Map<Element, () => void>();
	let observer: IntersectionObserver | undefined;
	return {
		nearness: (element, near) => {
			waiting.set(element, near);
			observer?.observe(element);
			return () => {
				waiting.delete(element);
				observer?.unobserve(element);
			};
		},
		attach: (root) => {
			const current = new IntersectionObserver(
				(entries) => {
					for (const entry of entries) {
						if (!entry.isIntersecting) continue;
						const near = waiting.get(entry.target);
						waiting.delete(entry.target);
						current.unobserve(entry.target);
						near?.();
					}
				},
				{ root, rootMargin: "100% 0px" },
			);
			observer = current;
			for (const element of waiting.keys()) current.observe(element);
			return () => {
				current.disconnect();
				if (observer === current) observer = undefined;
			};
		},
	};
}
