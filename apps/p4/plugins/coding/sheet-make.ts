// A make from a sheet (the new-session and New project sheets): one make at a time (a second submit while one is out
// is ignored, and `pending` says so for the button), its failure kept as the sheet's error, and the navigation to what
// it made only while the sheet that asked it is still open: a make that finishes after Back, or after another
// navigation closed the sheet, moves the page nowhere (what it made stays, listed where it was made).

import type { Context } from "@earendil-works/p4/v1";
import { navigate, useAction } from "@earendil-works/p4/v1/web";
import { useEffect, useRef } from "react";

/** What a sheet's make answers: the address to go to once it is made. */
export type SheetMade = (context: Context) => Promise<string>;

/** A sheet's make state while the sheet is `open`. */
export type SheetMake = {
	readonly pending: boolean;
	readonly error: string | undefined;
	/** Makes with `make` unless a make is out, then goes to its address if the sheet is still open. */
	run(make: SheetMade): void;
};

/** The make of a sheet that is `open` now (see the file's head). */
export function useSheetMake(open: boolean): SheetMake {
	const action = useAction();
	const out = useRef(false);
	const current = useRef(open);
	current.current = open;
	useEffect(
		() => () => {
			current.current = false;
		},
		[],
	);
	return {
		pending: action.pending,
		error: action.error,
		run: (make) => {
			if (out.current) return;
			out.current = true;
			action.run(async (ctx) => {
				try {
					const path = await make(ctx);
					if (current.current) navigate(path);
				} finally {
					out.current = false;
				}
			});
		},
	};
}
