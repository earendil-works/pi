// A followed read's failure (`ReadFailure`) in the reader's words.

import { useMessageText } from "@earendil-works/pi-roam/v1/web";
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
