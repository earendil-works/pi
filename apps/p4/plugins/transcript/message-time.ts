// When a message was sent, as every row with a time shows it (Max's Message spec, "When it was sent"; Ramiz's 0aadb2233
// in p3, `message-time.ts`). The words and formats are the catalog's (`messages.ts`).

import { useMessages } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { messages } from "./messages.ts";

/** When a message was sent, as shown (`label`: `Message.Root`'s `time`) and for machines (`dateTime`: ISO 8601). */
type MessageTime = { readonly label: string; readonly dateTime: string };

/**
 * Formats when a message was sent (milliseconds since the epoch), in the reader's language and time zone: the time of
 * day today, "Yesterday 14:05", the weekday within the week, else the day (with the year when it is another one), each
 * with the time.
 */
export function useMessageTime(): (at: number) => MessageTime {
	const { t } = useMessages(messages);
	return useMemo(
		() => (at) => {
			const date = new Date(at);
			const now = new Date();
			const days = Math.round((dayStart(now) - dayStart(date)) / DAY_MS);
			const label =
				days <= 0
					? t("sentToday", at)
					: days === 1
						? t("sentYesterday", at)
						: days < 7
							? t("sentThisWeek", at)
							: date.getFullYear() === now.getFullYear()
								? t("sentThisYear", at)
								: t("sentBefore", at);
			return { label, dateTime: date.toISOString() };
		},
		[t],
	);
}

const DAY_MS = 86_400_000;

/** The start of `date`'s day in the reader's time zone, in milliseconds since the epoch. */
function dayStart(date: Date): number {
	return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}
