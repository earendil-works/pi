// A message to the agent (Max's Message spec), on Elanor's `Message`.
// Its mentions are cut from its words at the places the input stored, never found by reading the text: words that read
// `@Anna` without a mention stay words. Who sent it is the input entry's author, never its text. Another agent's
// message of this session is agent output, drawn as Markdown as an answer's.

import { IconButton, Message } from "@earendil-works/elanor-react";
import type { EntryId } from "@earendil-works/pi-durable";
import type { EpochMs } from "@earendil-works/pi-roam/v1";
import type { InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { ChatEntry } from "@earendil-works/pi-roam/v1/sessions";
import { type EntryRecord, useComponent } from "@earendil-works/pi-roam/v1/web";
import { Fragment, type ReactNode, use, useCallback, useMemo } from "react";
import { AnswerMarkdown } from "../answer-markdown.tsx";
import { imagesOf, type ShownMention, saidOf, sentAtOf, textOf } from "../content.ts";
import { MessageFoot, type MessageFootProps, SenderLine } from "../contract.web.ts";
import { MentionChipView } from "../mention-chip.tsx";
import { useMessageLabels } from "../message-labels.ts";
import { useMessageTime } from "../message-time.ts";
import { messageParts, plainText, type QuotedLine } from "../quote-text.ts";
import { type Sender, SendersContext, senderOf } from "../senders.ts";
import { TranscriptContext } from "../transcript-context.ts";
import { Images } from "./images.tsx";
import styles from "./rows.module.css";

/**
 * A user entry's message: an input entry's by its author, a `pi.user` as Durable's own, a chat message (chat mode) by its
 * person, marked as said to the people here.
 */
export function UserRow({ entry, expand }: { readonly entry: EntryRecord; readonly expand?: object | undefined }) {
	const senders = use(SendersContext);
	const labels = useMessageLabels();
	const { author, content, mentions } = saidOf(entry, entry.model?.[0]?.content);
	const sender = senderOf(author, senders);
	return (
		<UserMessage
			expand={expand}
			footer={entry.kind === ChatEntry.kind ? labels.chat : undefined}
			sender={sender}
			text={textOf(content)}
			mentions={mentions}
			images={<Images images={imagesOf(content)} />}
			sentAt={sentAtOf(entry)}
			// The main agent's messages to a subagent (`main` as it wrote, whichever is main now) are instructions, shown
			// whole there; another agent's message is output, Markdown under Show more.
			agentOutput={sender.kind === "subagent" && !(author?.kind === "conversation" && author.main === true)}
			entry={entry.id}
			author={author}
		/>
	);
}

/** Something the reader may do with a message (a queued one's Edit and Cancel). */
export type MessageAction = {
	readonly key: string;
	readonly label: string;
	readonly icon: ReactNode;
	/** While an action of the message runs: none presses again. */
	readonly disabled: boolean;
	readonly onPress: () => void;
};

/**
 * A message bubble by `sender`: the reader's at the end side, anyone else's at the start side under its sender line;
 * its pictures, its text (as Markdown, cut at about four lines, when it is another agent's output: `agentOutput`; a
 * drawn input's `body` in its place), its time (`sentAt`; none for a queued one, which is faded), or in its place an
 * optional `note` (a queued run's), and under it a footer line: its `actions` (a queued one's Edit and Cancel),
 * small dimmed icons as under an answer, at every width, then an optional footer note (a chat's, a send's state).
 */
export function UserMessage(props: {
	readonly sender: Sender;
	readonly text: string;
	/** Its mentions, at their places in `text` (none by default). */
	readonly mentions?: readonly ShownMention[] | undefined;
	readonly images?: ReactNode;
	readonly sentAt?: EpochMs | undefined;
	readonly pending?: boolean;
	readonly footer?: string | undefined;
	/** A note in the bubble where a sent message's time goes (a queued run's "Queued (steer)"). */
	readonly note?: string | undefined;
	readonly actions?: readonly MessageAction[] | undefined;
	readonly agentOutput?: boolean;
	/** The visit asking to show this message's full text. */
	readonly expand?: object | undefined;
	/** What it says, drawn by its entry kind's renderer (a drawn input: a page's send), in place of `text`. */
	readonly body?: ReactNode;
	/** The entry it is stored as, which a plugin may draw something under (`MessageFoot`); none while on its way. */
	readonly entry?: EntryId;
	/** Who sent it as its entry stores it, for `MessageFoot` (`sender` is how the page draws them). */
	readonly author?: InputAuthor | undefined;
}) {
	const labels = useMessageLabels();
	const time = useMessageTime();
	const { sender, actions, expand } = props;
	const textRef = useCallback(
		(text: HTMLDivElement | null) => {
			if (expand === undefined || text === null) return;
			// Elanor owns the disclosure. Use its toggle once it measures the clamp, then leave it with the reader.
			const open = () => {
				const toggle = text.parentElement?.querySelector<HTMLButtonElement>(
					`button[aria-controls="${CSS.escape(text.id)}"]`,
				);
				if (toggle === null || toggle === undefined) return false;
				if (toggle.getAttribute("aria-expanded") === "false") toggle.click();
				return true;
			};
			if (open()) return;
			const observer = new MutationObserver(() => {
				if (open()) observer.disconnect();
			});
			observer.observe(text.parentElement!, { childList: true, subtree: true });
			return () => observer.disconnect();
		},
		[expand],
	);
	const own = sender.kind === "reader";
	// Trust boundary: a stored entry may lack its time, and an invalid date throws in `toISOString`.
	const sent = props.sentAt === undefined || !Number.isFinite(props.sentAt) ? undefined : time(props.sentAt);
	const content = (
		<>
			{sender.kind === "reader" ? null : <SenderLine sender={sender} />}
			{props.images}
			{props.body !== undefined ? (
				<div className={styles.drawnBody} data-transcript-drawn="">
					{props.body}
				</div>
			) : props.agentOutput === true ? (
				<Message.Text
					ref={expand === undefined ? undefined : textRef}
					className={styles.agentText}
					data-transcript-agent-output=""
					showLessLabel={labels.showLess}
					showMoreLabel={labels.showMore}
				>
					<AgentText text={props.text} />
				</Message.Text>
			) : (
				<Message.Text
					className={styles.saidText}
					ref={expand === undefined ? undefined : textRef}
					showLessLabel={labels.showLess}
					showMoreLabel={labels.showMore}
				>
					<SaidText mentions={props.mentions ?? NO_MENTIONS} text={props.text} />
				</Message.Text>
			)}
			{sent === undefined ? null : (
				<Message.Info>
					{/* Room for the "Not sent yet" clock on the reader's own: the time doesn't shift when it goes. */}
					{own ? <Message.Status /> : null}
					<Message.Time className={styles.saidTime} dateTime={sent.dateTime} />
				</Message.Info>
			)}
			{/* A queued one's note where a sent one's time goes: in the bubble's lower end corner. */}
			{props.note === undefined ? null : (
				<Message.Info>
					<span className={styles.saidNote} data-transcript-note="">
						{props.note}
					</span>
				</Message.Info>
			)}
		</>
	);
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
			<Message.Bubble className={styles.bubble}>{content}</Message.Bubble>
			{props.footer === undefined && actions === undefined ? null : (
				<Message.Footer className={actions === undefined ? undefined : styles.actionsFooter}>
					{actions === undefined ? null : <Actions actions={actions} />}
					{props.footer}
				</Message.Footer>
			)}
			{props.entry === undefined ? null : <Foot entry={props.entry} author={props.author} />}
		</Message.Root>
	);
}

/** What a plugin draws under stored message `entry` by `author` (`MessageFoot`), below its bubble; nothing without one. */
function Foot({ entry, author }: Pick<MessageFootProps, "entry" | "author">) {
	const shared = use(TranscriptContext);
	const isFilled = useComponent(MessageFoot) !== undefined;
	if (shared === undefined || !isFilled) return null;
	return (
		<div className={styles.messageFoot}>
			<MessageFoot session={shared.session} conversation={shared.conversation} entry={entry} author={author} />
		</div>
	);
}

/**
 * `actions` under a bubble, at the footer line's start (Elanor's `Message.Actions` in `Message.Footer`): small icons,
 * dimmed until used, as an answer's Copy and Quote (rows.module.css), each named by its label, at every width.
 */
function Actions({ actions }: { readonly actions: readonly MessageAction[] }) {
	return (
		<Message.Actions className={styles.messageActions} data-transcript-actions="">
			{actions.map((action) => (
				<IconButton
					aria-label={action.label}
					data-transcript-action={action.key}
					disabled={action.disabled}
					key={action.key}
					onClick={action.onPress}
				>
					{action.icon}
				</IconButton>
			))}
		</Message.Actions>
	);
}

const NO_MENTIONS: readonly ShownMention[] = [];

/** Another agent's output as Markdown, an answer's look and mentions. */
function AgentText({ text }: { readonly text: string }) {
	return <AnswerMarkdown text={text} />;
}

/**
 * What a message said, as its bubble shows it: its own words as written (line breaks and spaces kept) with its mentions
 * as chips at their stored places, its quotes as references to what it answers, in plain text cut to two lines
 * (`Message.Quote`), not whole; a quote holding a mention shows its lines as written with the chip. The text sent
 * keeps them whole. Every run is cut from the said text by place, so the chips' words, as read aloud, are the said
 * text's (`@<label>`; a copy: `mention-copy.ts`).
 */
function SaidText({ text, mentions }: { readonly text: string; readonly mentions: readonly ShownMention[] }) {
	const shared = use(TranscriptContext);
	const parts = useMemo(() => messageParts(text), [text]);
	const where = useMemo<MentionWhere | undefined>(
		() =>
			shared === undefined
				? undefined
				: { workspace: shared.session, session: shared.session, conversation: shared.conversation },
		[shared],
	);
	// A run of the said text from `at`, its mentions drawn (none outside a transcript: no place to open them from).
	const run = (words: string, at: number): ReactNode =>
		where === undefined || mentions.length === 0 ? (
			words
		) : (
			<WithMentions at={at} mentions={mentions} text={words} where={where} />
		);
	if (!parts.some((part) => part.kind === "quote")) return <p className={styles.said}>{run(text, 0)}</p>;
	return parts.map((part, index) =>
		part.kind === "text" ? (
			// biome-ignore lint/suspicious/noArrayIndexKey: a message's parts do not change.
			<p className={styles.said} key={index}>
				{run(part.text, part.at)}
			</p>
		) : (
			// biome-ignore lint/suspicious/noArrayIndexKey: a message's parts do not change.
			<Message.Quote data-transcript-quoted="" key={index}>
				{where !== undefined && mentions.some((mention) => inQuote(mention, part.lines))
					? part.lines.map((line, at) => (
							// biome-ignore lint/suspicious/noArrayIndexKey: a quote's lines do not change.
							<Fragment key={at}>
								{at === 0 ? null : "\n"}
								{run(line.text, line.at)}
							</Fragment>
						))
					: plainText(part.text)}
			</Message.Quote>
		),
	);
}

/** Whether `mention`'s place lies in one of a quote's `lines`. */
function inQuote(mention: ShownMention, lines: readonly QuotedLine[]): boolean {
	return lines.some((line) => mention.at >= line.at && mention.end <= line.at + line.text.length);
}

/**
 * `text` (a run of the said text from `at`) with each mention whose words lie in it drawn as its chip: a mention whose
 * stored place no longer holds its words (`@<label>`) stays words.
 */
function WithMentions(props: {
	readonly text: string;
	readonly at: number;
	readonly mentions: readonly ShownMention[];
	readonly where: MentionWhere;
}) {
	const { text, at, mentions, where } = props;
	const drawn: ReactNode[] = [];
	let from = 0;
	for (const mention of mentions) {
		const start = mention.at - at;
		const end = mention.end - at;
		if (start < from || end > text.length || text.slice(start, end) !== `@${mention.label}`) continue;
		if (start > from) drawn.push(text.slice(from, start));
		drawn.push(
			<MentionChipView
				key={mention.at}
				label={mention.label}
				outcome={mention.outcome}
				place="transcript"
				subject={mention.subject}
				type={mention.type}
				where={where}
			/>,
		);
		from = end;
	}
	if (from < text.length) drawn.push(text.slice(from));
	return drawn;
}
