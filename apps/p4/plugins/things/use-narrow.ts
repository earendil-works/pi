// Whether a component's own container is narrow (below 48rem): inline components take their phone form by their
// container, not the viewport (a Settings view in a 300 px tab is a phone's), followed with a `ResizeObserver` on the
// element the returned ref is given (a callback ref: an element that mounts later, after a loading render, is followed
// too).

import { useEffect, useState } from "react";

/** 48rem in pixels at the page's root font size. */
function narrowWidth(): number {
	return 48 * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
}

/** Whether the element given to the returned ref is narrower than 48rem (`false` until measured), and that ref. */
export function useNarrow(): readonly [boolean, (element: HTMLElement | null) => void] {
	const [element, setElement] = useState<HTMLElement | null>(null);
	const [narrow, setNarrow] = useState(false);
	useEffect(() => {
		if (element === null) return;
		const observer = new ResizeObserver(([entry]) => {
			if (entry !== undefined) setNarrow(entry.contentRect.width < narrowWidth());
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, [element]);
	return [narrow, setElement];
}
