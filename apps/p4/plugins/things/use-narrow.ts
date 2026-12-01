// Whether a component's own container is narrow (below 48rem): inline components take their phone form by their
// container, not the viewport (a Settings view in a 300 px tab is a phone's), followed with a `ResizeObserver`.

import { type RefObject, useEffect, useState } from "react";

/** 48rem in pixels at the page's root font size. */
function narrowWidth(): number {
	return 48 * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
}

/** Whether the element `ref` holds is narrower than 48rem; `false` until it is measured. */
export function useNarrow(ref: RefObject<HTMLElement | null>): boolean {
	const [narrow, setNarrow] = useState(false);
	useEffect(() => {
		const element = ref.current;
		if (element === null) return;
		const observer = new ResizeObserver(([entry]) => {
			if (entry !== undefined) setNarrow(entry.contentRect.width < narrowWidth());
		});
		observer.observe(element);
		return () => observer.disconnect();
	}, [ref]);
	return narrow;
}
