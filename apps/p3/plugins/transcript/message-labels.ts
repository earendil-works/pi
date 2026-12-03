// The words Elanor's `Message` takes from the app, shared by every transcript through `contract.web.tsx`.

import { useMessages } from "@earendil-works/p3/v1/web";
import { useMemo } from "react";
import { messages } from "./messages.ts";

/**
 * `you` names the reader's own message (`Message.Root`'s `aria-label`: it has no `Message.Sender` to name it), `role`
 * is its `aria-roledescription`, `showMore` and `showLess` are `Message.Text`'s labels.
 */
type MessageLabels = {
	readonly you: string;
	readonly role: string;
	readonly showMore: string;
	readonly showLess: string;
};

/** The words for Elanor's `Message`, in the reader's language. */
export function useMessageLabels(): MessageLabels {
	const { t } = useMessages(messages);
	return useMemo(
		() => ({ you: t("you"), role: t("messageRole"), showMore: t("showMore"), showLess: t("showLess") }),
		[t],
	);
}
