// A search field's query as its list asks it: the typed text once typing paused (300 ms), so a keystroke is no new
// list object (each query is its own list on the server).

import { useEffect, useState } from "react";

/** How long typing must pause before the query is asked. */
const PAUSE_MS = 300;

/** `value`, once it stayed the same for `PAUSE_MS`. */
export function useDebounced(value: string): string {
	const [settled, setSettled] = useState(value);
	useEffect(() => {
		const timer = setTimeout(() => setSettled(value), PAUSE_MS);
		return () => clearTimeout(timer);
	}, [value]);
	return settled;
}
