// The words Elanor's `Message` takes from the app (Ramiz's 0aadb2233 in p3), for every message row.

import { useMessages } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { messages } from "./messages.ts";

/**
 * `role` is a message's `aria-roledescription`, `showMore` and `showLess` are `Message.Text`'s labels. Ramiz's `you`
 * (the reader's own message's `aria-label`) comes with the input's author (ERNDL-1485).
 */
type MessageLabels = {
	readonly role: string;
	readonly showMore: string;
	readonly showLess: string;
};

/** The words for Elanor's `Message`, in the reader's language. */
export function useMessageLabels(): MessageLabels {
	const { t } = useMessages(messages);
	return useMemo(() => ({ role: t("messageRole"), showMore: t("showMore"), showLess: t("showLess") }), [t]);
}
