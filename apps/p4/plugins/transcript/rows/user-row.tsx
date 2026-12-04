// A message to the agent (Max's Message spec; Ramiz's 0aadb2233 and c6fedb0e8 in p3, `person-message.tsx`): Elanor's
// `Message`, the reader's own at the end side named "You" with room for the status before its time, anyone else's at
// the start side under its sender line (the `SenderLine` token: a person's name, a robot and an agent's name); its
// pictures above its text (which folds under Show more when long, keeping its line breaks), its quotes as
// `Message.Quote` references to what it answers, the reference tags a pill sent as pills again. Who sent it is the
// input entry's author (`senders.ts`), never its text.

import { Message } from "@earendil-works/elanor-react";
import type { EntryRecord } from "@earendil-works/p4/v1/web";
import { type ReactNode, use, useMemo } from "react";
import { imagesOf, saidOf, textOf } from "../content.ts";
import { SenderLine } from "../contract.web.ts";
import { useMessageLabels } from "../message-labels.ts";
import { useMessageTime } from "../message-time.ts";
import { messageParts, plainText } from "../quote-text.ts";
import { ReferencePill } from "../reference-pill.tsx";
import { referenceLabel, referenceParts } from "../references.ts";
import { type Sender, SendersContext, senderOf } from "../senders.ts";
import { Images } from "./images.tsx";
import styles from "./rows.module.css";

/** A user entry's message: an input entry's by its author, a `pi.user` as Durable's own. */
export function UserRow({ entry }: { readonly entry: EntryRecord }) {
	const senders = use(SendersContext);
	const { author, content } = saidOf(entry, entry.model?.[0]?.content);
	const at = (entry.model?.[0] as { timestamp?: number } | undefined)?.timestamp;
	return (
		<UserMessage
			sender={senderOf(author, senders)}
			text={textOf(content)}
			images={<Images images={imagesOf(content)} />}
			at={at}
		/>
	);
}

/**
 * A message bubble by `sender`: the reader's at the end side, anyone else's at the start side under its sender line;
 * its pictures, its text, its time (`at`; none for a queued one, which is faded) and an optional footer (a queued
 * one's note).
 */
export function UserMessage(props: {
	readonly sender: Sender;
	readonly text: string;
	readonly images?: ReactNode;
	readonly at?: number | undefined;
	readonly pending?: boolean;
	readonly footer?: string | undefined;
}) {
	const labels = useMessageLabels();
	const time = useMessageTime();
	const { sender } = props;
	const own = sender.kind === "reader";
	// Trust boundary: a stored entry may lack its time, and an invalid date throws in `toISOString` (Ramiz's).
	const sent = props.at === undefined || !Number.isFinite(props.at) ? undefined : time(props.at);
	return (
		<Message.Root
			align={own ? "end" : "start"}
			// The reader's own has no sender line to name it; anyone else's is named by theirs.
			aria-label={own ? labels.you : undefined}
			aria-roledescription={labels.role}
			time={sent?.label}
			pending={props.pending}
			data-transcript-user={own ? "own" : sender.kind}
		>
			<Message.Bubble className={styles.bubble}>
				{sender.kind === "reader" ? null : <SenderLine sender={sender} />}
				{props.images}
				<Message.Text showLessLabel={labels.showLess} showMoreLabel={labels.showMore}>
					<SaidText text={props.text} />
				</Message.Text>
				{sent === undefined ? null : (
					<Message.Info>
						{/* Room for the "Not sent yet" clock on the reader's own: the time doesn't shift when it goes. */}
						{own ? <Message.Status /> : null}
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
	if (!parts.some((part) => part.kind === "quote")) return <SaidWords text={text} />;
	return parts.map((part, index) =>
		part.kind === "text" ? (
			// biome-ignore lint/suspicious/noArrayIndexKey: a message's parts do not change.
			<SaidWords key={index} text={part.text} />
		) : (
			// biome-ignore lint/suspicious/noArrayIndexKey: a message's parts do not change.
			<Message.Quote data-transcript-quoted="" key={index}>
				{plainText(part.text)}
			</Message.Quote>
		),
	);
}

/** A paragraph of a message's own words, each reference tag in it as its pill. */
function SaidWords({ text }: { readonly text: string }) {
	const parts = useMemo(() => referenceParts(text), [text]);
	return (
		<p className={styles.said}>
			{parts.map((part, index) =>
				part.kind === "text" ? (
					part.text
				) : (
					// biome-ignore lint/suspicious/noArrayIndexKey: a message's parts do not change.
					<ReferencePill key={index} kind={part.reference.kind} label={referenceLabel(part.reference)} />
				),
			)}
		</p>
	);
}
