// A run's, a step's or a thought's line nobody has reached for since it settled (`rows.module.css`, `.atRest`): Elanor's
// Ticker is built to turn, its drum masked, clipped and placed, which costs eight of the layers Safari keeps and walks at
// each scroll, and a long chat has hundreds of lines. Until a pointer, a finger or the focus comes, it lies flat; it
// looks the same.

import { useMemo, useState } from "react";
import styles from "./rows.module.css";

/** The props of a `Ticker.Line`: its class, flat unless it is `live` (it may turn) or `open` (it looks pressed). */
export function useLineAtRest(live: boolean, open: boolean) {
	const [reached, setReached] = useState(live);
	if (live && !reached) setReached(true);
	const reach = useMemo(() => {
		if (reached) return {};
		const reach = () => setReached(true);
		return { onPointerEnter: reach, onPointerDown: reach, onFocus: reach, onTouchStart: reach };
	}, [reached]);
	return { ...reach, className: reached || open ? styles.line : `${styles.line} ${styles.atRest}` };
}
