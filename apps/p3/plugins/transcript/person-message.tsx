// A message to the model as the transcript pane shows it, sent or queued (Max's Message spec), as Elanor's `Message`:
// the reader's own at the end side, anyone else's at the start side under its sender line (a person's name; a robot
// icon and an agent's name), its pictures above its text. A sent one shows its time, with room for the status on the
// reader's own; a queued one is faded with no time, and the last of a run queued the same way by one sender carries
// the run's note.

import { Message } from "@earendil-works/elanor-react";
import { type InputAuthor, inputAuthor, reportBody } from "@earendil-works/p3/v1";
import type { InboxItem, UserMessage } from "@earendil-works/p3/v1/web";
import { createContext, memo, use } from "react";
import styles from "./entries.module.css";
import { useMessageLabels } from "./message-labels.ts";
import { type MessageImage, PictureGrid } from "./message-pictures.tsx";
import { type MessageSender, MessageSenderLine } from "./message-sender.tsx";
import { useMessageTime } from "./message-time.ts";
import type { PersonNameOf } from "./person-names.ts";

/** Who reads the transcript, and the names of the people who wrote in it, for the sender lines. */
export type Senders = {
	/** The reader's person id; while it is not known, every person's message is the reader's. */
	readonly reader: string | undefined;
	readonly nameOf: PersonNameOf;
};

/**
 * The transcript's `Senders`, provided around its entries. A context rather than a prop, so new names re-render the
 * messages and no other row. Its default, before the pane knows the reader, shows every message as the reader's.
 */
export const SendersContext = createContext<Senders>({ reader: undefined, nameOf: () => undefined });

/** An input waiting for the run: steered in at its next step, or followed up after it. */
export type QueuedInput = Extract<InboxItem, { mode: "steer" | "followUp" }>;

/** The queued inputs, in their order. Memoized, so a streamed piece of an answer does not re-render them. */
export const QueuedMessages = memo(function QueuedMessages(props: { readonly queued: readonly QueuedInput[] }) {
	const { queued } = props;
	return queued.map((item, index) => {
		const author = item.entry === undefined ? undefined : inputAuthor(item.entry);
		const next = queued[index + 1];
		// Several in a row from one sender queued the same way share one note, below the last (the spec's "Queued").
		const shared =
			next !== undefined &&
			next.mode === item.mode &&
			sameAuthor(author, next.entry === undefined ? undefined : inputAuthor(next.entry));
		return (
			<li data-entry="queued" key={item.id}>
				<PersonMessage
					author={author}
					content={item.content}
					said={{ kind: "queued", note: shared ? undefined : item.mode }}
				/>
			</li>
		);
	});
});

/** A message sent (at `at`) or queued (with its note; `undefined` where the next message carries the shared note). */
type Said =
	| { readonly kind: "sent"; readonly at: number }
	| { readonly kind: "queued"; readonly note: QueuedInput["mode"] | undefined };

/**
 * One message: `content` by `author` (`undefined` for an input placed before authors were recorded, shown as the
 * reader's own).
 */
export function PersonMessage(props: {
	readonly content: UserMessage["content"];
	readonly author: InputAuthor | undefined;
	readonly said: Said;
}) {
	const { author, content, said } = props;
	const senders = use(SendersContext);
	const labels = useMessageLabels();
	const time = useMessageTime();
	const sender = senderOf(author, senders);
	const own = sender.kind === "reader";
	// Trust boundary: a stored entry may lack its time, and an invalid date throws in `toISOString`.
	const sent = said.kind === "sent" && Number.isFinite(said.at) ? time(said.at) : undefined;
	const { text, images } = partsOf(content, author);
	return (
		<Message.Root
			align={own ? "end" : "start"}
			aria-label={own ? labels.you : undefined}
			aria-roledescription={labels.role}
			pending={said.kind === "queued"}
			time={sent?.label}
		>
			<Message.Bubble className={styles.bubble}>
				{sender.kind === "reader" ? null : <MessageSenderLine sender={sender} />}
				{images.length === 0 ? null : <PictureGrid images={images} />}
				<Message.Text showLessLabel={labels.showLess} showMoreLabel={labels.showMore}>
					<p className={styles.said}>{text}</p>
				</Message.Text>
				{sent === undefined ? null : (
					<Message.Info>
						{/* Room for the "Not sent yet" clock on the reader's own, so the time does not shift when it goes. */}
						{own ? <Message.Status /> : null}
						<Message.Time dateTime={sent.dateTime} />
					</Message.Info>
				)}
			</Message.Bubble>
			{said.kind === "queued" && said.note !== undefined ? (
				<Message.Footer>{labels.queued(said.note)}</Message.Footer>
			) : null}
		</Message.Root>
	);
}

/** Who sent a message, as its reader sees it: the reader, or someone its sender line names. */
type Sender = { readonly kind: "reader" } | MessageSender;

/** The sender of a message by `author`, as read by `senders.reader`. */
function senderOf(author: InputAuthor | undefined, senders: Senders): Sender {
	switch (author?.kind) {
		case undefined:
			return { kind: "reader" };
		case "person":
			return senders.reader === undefined || author.person === senders.reader
				? { kind: "reader" }
				: { kind: "person", name: senders.nameOf(author.person) };
		case "subagent":
			return { kind: "subagent", name: author.name, intent: author.outcome };
		// Another session's agent, the session's own (to its subagent), or the server: not named yet.
		case "agent":
		case "conversation":
		case "server":
			return { kind: "agent", title: undefined };
	}
}

function sameAuthor(one: InputAuthor | undefined, other: InputAuthor | undefined): boolean {
	if (one === undefined || other === undefined) return one === other;
	switch (one.kind) {
		case "person":
			return other.kind === "person" && other.person === one.person;
		case "agent":
			return other.kind === "agent" && other.session === one.session;
		case "server":
			return other.kind === "server";
		case "subagent":
			return other.kind === "subagent" && other.conversation === one.conversation;
		case "conversation":
			return other.kind === "conversation" && other.conversation === one.conversation;
	}
}

/** A message's text and its pictures; a subagent's report without the name and outcome its sender line shows. */
function partsOf(content: UserMessage["content"], author: InputAuthor | undefined) {
	const parts = typeof content === "string" ? [{ type: "text", text: content } as const] : content;
	const text = parts.map((part) => (part.type === "text" ? part.text : "")).join("");
	return {
		text: author?.kind === "subagent" ? reportBody(text, author) : text,
		images: parts.filter((part): part is MessageImage => part.type === "image"),
	};
}
