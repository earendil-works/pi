// A person's message (Max's Message spec; Ramiz's 0aadb2233 and c6fedb0e8 in p3, `person-message.tsx`, without the
// sender line): Elanor's `Message` at the end side, its pictures above its text (which folds under Show more when long,
// keeping its line breaks), its quotes as `Message.Quote` references to what it answers, its time, and room for the
// status. Who sent it comes with ERNDL-1485 (the input's author), so every person's message is named neutrally
// ("Message") and none is the reader's own yet.

import { Message } from "@earendil-works/elanor-react";
import { type EntryRecord, useMessages } from "@earendil-works/p4/v1/web";
import { type ReactNode, useMemo } from "react";
import { contentOf, imagesOf, textOf } from "../content.ts";
import { useMessageLabels } from "../message-labels.ts";
import { useMessageTime } from "../message-time.ts";
import { messages } from "../messages.ts";
import { messageParts, plainText } from "../quote-text.ts";
import { Images } from "./images.tsx";
import styles from "./rows.module.css";

/** A user entry's message. */
export function UserRow({ entry }: { readonly entry: EntryRecord }) {
	const content = contentOf(entry);
	const at = (entry.model?.[0] as { timestamp?: number } | undefined)?.timestamp;
	return <UserMessage text={textOf(content)} images={<Images images={imagesOf(content)} />} at={at} />;
}

/**
 * A message bubble at the end side: its pictures, its text, its time (`at`; none for a queued one, which is faded) and
 * an optional footer (a queued one's note).
 */
export function UserMessage(props: {
	readonly text: string;
	readonly images?: ReactNode;
	readonly at?: number | undefined;
	readonly pending?: boolean;
	readonly footer?: string | undefined;
}) {
	const { t } = useMessages(messages);
	const labels = useMessageLabels();
	const time = useMessageTime();
	// Trust boundary: a stored entry may lack its time, and an invalid date throws in `toISOString` (Ramiz's).
	const sent = props.at === undefined || !Number.isFinite(props.at) ? undefined : time(props.at);
	return (
		<Message.Root
			align="end"
			aria-label={t("personMessage")}
			aria-roledescription={labels.role}
			time={sent?.label}
			pending={props.pending}
			data-transcript-user=""
		>
			<Message.Bubble className={styles.bubble}>
				{props.images}
				<Message.Text showLessLabel={labels.showLess} showMoreLabel={labels.showMore}>
					<SaidText text={props.text} />
				</Message.Text>
				{sent === undefined ? null : (
					<Message.Info>
						{/* Room for the "Not sent yet" clock, so the time does not shift when it goes. */}
						<Message.Status />
						<Message.Time dateTime={sent.dateTime} />
					</Message.Info>
				)}
			</Message.Bubble>
			{props.footer === undefined ? null : <Message.Footer>{props.footer}</Message.Footer>}
		</Message.Root>
	);
}

/**
 * What a message said, as its bubble shows it: its own words with their line breaks, its quotes as references to what
 * it answers, in plain text cut to two lines (`Message.Quote`), not whole. The text sent keeps them whole.
 */
function SaidText({ text }: { readonly text: string }) {
	const parts = useMemo(() => messageParts(text), [text]);
	if (!parts.some((part) => part.kind === "quote")) return <p className={styles.said}>{text}</p>;
	return parts.map((part, index) =>
		part.kind === "text" ? (
			// biome-ignore lint/suspicious/noArrayIndexKey: a message's parts do not change.
			<p className={styles.said} key={index}>
				{part.text}
			</p>
		) : (
			// biome-ignore lint/suspicious/noArrayIndexKey: a message's parts do not change.
			<Message.Quote data-transcript-quoted="" key={index}>
				{plainText(part.text)}
			</Message.Quote>
		),
	);
}
