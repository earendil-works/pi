// A file's size as people read it ("21 B", "412 KB", "1.2 MB"): bytes below a kilobyte, then the largest unit that
// keeps the number at least 1, with at most one decimal (1000 to a step), the number in Pi's language (the `size`
// message formats it), not the browser's.

import { useMessages } from "@earendil-works/p4/v1/web";
import { useCallback } from "react";
import { messages } from "./messages.ts";

/** The units, smallest first. */
const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** Sizes in words in the reader's language: one function per language. */
export function useSizeText(): (bytes: number) => string {
	const { t } = useMessages(messages);
	return useCallback(
		(bytes: number) => {
			let unit = 0;
			let value = bytes;
			while (value >= 1000 && unit < UNITS.length - 1) {
				value /= 1000;
				unit++;
			}
			return t("size", value, UNITS[unit]!);
		},
		[t],
	);
}
