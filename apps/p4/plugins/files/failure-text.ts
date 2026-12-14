// A followed read's failure (`ReadFailure`: the home folder, a folder's listing, a shown path) in the reader's words:
// its message where Files gave one, else the server's or the machine's own text.

import { useMessageText } from "@earendil-works/p4/v1/web";
import { useCallback } from "react";
import type { ReadFailure } from "./contract.ts";

/** `failure` in the reader's words (see the file's head): one function per language. */
export function useFailureText(): (failure: ReadFailure) => string {
	const text = useMessageText();
	return useCallback(
		(failure: ReadFailure) => (failure.message === undefined ? failure.details : text(failure.message)),
		[text],
	);
}
