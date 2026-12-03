// The words around Elanor's `Message` that every message row shows alike (Ramiz's 0aadb2233 and c6fedb0e8 in p3).

import { useMessages } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { messages } from "./messages.ts";

/**
 * `role` is a message's `aria-roledescription`, `showMore` and `showLess` are `Message.Text`'s labels, `queued(mode)`
 * is the note below a run of queued messages. Ramiz's `you` (the reader's own message's `aria-label`) comes with the
 * input's author (ERNDL-1485).
 */
type MessageLabels = {
	readonly role: string;
	readonly showMore: string;
	readonly showLess: string;
	readonly queued: (mode: "steer" | "followUp") => string;
};

/** The words for Elanor's `Message` and the queued messages' note, in the reader's language. */
export function useMessageLabels(): MessageLabels {
	const { t } = useMessages(messages);
	return useMemo(
		() => ({
			role: t("messageRole"),
			showMore: t("showMore"),
			showLess: t("showLess"),
			queued: (mode) => (mode === "steer" ? t("queuedSteer") : t("queuedFollowUp")),
		}),
		[t],
	);
}
