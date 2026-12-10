// A message to the agent (Max's Message spec; Ramiz's 0aadb2233 and c6fedb0e8 in p3, `person-message.tsx`): Elanor's
// `Message`, the reader's own at the end side named "You" with room for the status before its time, anyone else's at
// the start side under its sender line (the `SenderLine` token: a person's name, a robot and an agent's name); its
// pictures above its text (which folds under Show more when long, keeping its line breaks), its quotes as
// `Message.Quote` references to what it answers, its mentions as their types' chips, cut from its words at the
// places the input stored (never found by reading the text: words that read `@Anna` without a mention stay words).
// Who sent it is the input entry's author (`senders.ts`), never its text. Another agent's message of this session (a
// subagent's report or message, a sibling's) is folded to one line (Elanor's `Collapsible`: a chevron, who sent it as
// a sender line names an agent and what it is, its first line muted and cut), unfolded by a press, per viewer and never stored (the row's `open`,
// the transcript's page state); the main agent's messages to a subagent show unfolded in its transcript, as its
// instructions.

import { Collapsible, IconButton, Menu, Message } from "@earendil-works/elanor-react";
import { type EpochMs, epochOf, type InputAuthor, type MentionWhere, type SentMention } from "@earendil-works/p4/v1";
import {
	ChevronRightIcon,
	type EntryRecord,
	SmartToyIcon,
	useMessages,
	useNarrowViewport,
	usePopup,
} from "@earendil-works/p4/v1/web";
import { Fragment, type ReactNode, use, useMemo } from "react";
import { imagesOf, saidOf, textOf } from "../content.ts";
import { SenderLine } from "../contract.web.ts";
import { MentionChipView } from "../mention-chip.tsx";
import { useMessageLabels } from "../message-labels.ts";
import { useMessageTime } from "../message-time.ts";
import { messages } from "../messages.ts";
import { messageParts, plainText, type QuotedLine } from "../quote-text.ts";
import { type Sender, SendersContext, senderOf } from "../senders.ts";
import { TranscriptContext, useTranscript } from "../transcript-context.ts";
import { Images } from "./images.tsx";
import styles from "./rows.module.css";

/**
 * A user entry's message: an input entry's by its author, a `pi.user` as Durable's own; another agent's of this
 * session folded unless `open` (its row's key `rowKey` toggles it).
 */
export function UserRow({
	entry,
	open,
	rowKey,
}: {
	readonly entry: EntryRecord;
	readonly open: boolean;
	readonly rowKey: string;
}) {
	const senders = use(SendersContext);
	const { t } = useMessages(messages);
	const { toggle } = useTranscript();
	const { author, content, mentions } = saidOf(entry, entry.model?.[0]?.content);
	const timestamp = (entry.model?.[0] as { timestamp?: number } | undefined)?.timestamp;
	const sender = senderOf(author, senders);
	const text = textOf(content);
	const message = (
		<UserMessage
			sender={sender}
			text={text}
			mentions={mentions}
			images={<Images images={imagesOf(content)} />}
			sentAt={timestamp === undefined ? undefined : epochOf(timestamp)}
		/>
	);
	if (sender.kind !== "subagent" || fromMain(author)) return message;
	return (
		<Collapsible.Root
			className={styles.folded}
			data-transcript-folded={sender.intent}
			onOpenChange={(opened) => toggle(rowKey, opened)}
			open={open}
		>
			<Collapsible.Trigger className={styles.foldLine} data-transcript-fold="">
				<ChevronRightIcon className={styles.foldChevron} />
				{/* Who sent it, as a sender line names an agent (a robot, then its name), in the line's own spans. */}
				<span className={styles.foldSender} data-transcript-sender="subagent">
					<SmartToyIcon aria-label={t("anAgent")} />
					{sender.name}
				</span>
				<span className={styles.foldIntent}>{t("folded", sender.intent)}</span>
				<span className={styles.foldPreview}>{firstLine(text)}</span>
			</Collapsible.Trigger>
			<Collapsible.Panel>{open ? message : null}</Collapsible.Panel>
		</Collapsible.Root>
	);
}

/** `text`'s first line: a folded message's preview (the line cuts it further). */
function firstLine(text: string): string {
	const end = text.indexOf("\n");
	return end === -1 ? text : text.slice(0, end);
}

/**
 * Whether `author` wrote as the main conversation (as it was when the message was written, whichever is main now): its
 * messages to a subagent stay unfolded there.
 */
function fromMain(author: InputAuthor | undefined): boolean {
	return author?.kind === "conversation" && author.main === true;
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
 * its pictures, its text, its time (`sentAt`; none for a queued one, which is faded), an optional footer (a queued
 * one's note) and its `actions`: on a desktop quiet icons beside the bubble (Elanor's `Message.Actions`), on a phone a
 * menu a tap on the bubble opens, below it (no room beside a bubble there).
 */
export function UserMessage(props: {
	readonly sender: Sender;
	readonly text: string;
	/** Its mentions, at their places in `text` (none by default). */
	readonly mentions?: readonly SentMention[] | undefined;
	readonly images?: ReactNode;
	readonly sentAt?: EpochMs | undefined;
	readonly pending?: boolean;
	readonly footer?: string | undefined;
	readonly actions?: readonly MessageAction[] | undefined;
}) {
	const labels = useMessageLabels();
	const time = useMessageTime();
	const { sender, actions } = props;
	const own = sender.kind === "reader";
	// Trust boundary: a stored entry may lack its time, and an invalid date throws in `toISOString` (Ramiz's).
	const sent = props.sentAt === undefined || !Number.isFinite(props.sentAt) ? undefined : time(props.sentAt);
	const content = (
		<>
			{sender.kind === "reader" ? null : <SenderLine sender={sender} />}
			{props.images}
			<Message.Text showLessLabel={labels.showLess} showMoreLabel={labels.showMore}>
				<SaidText mentions={props.mentions ?? NO_MENTIONS} text={props.text} />
			</Message.Text>
			{sent === undefined ? null : (
				<Message.Info>
					{/* Room for the "Not sent yet" clock on the reader's own: the time doesn't shift when it goes. */}
					{own ? <Message.Status /> : null}
					<Message.Time dateTime={sent.dateTime} />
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
			{actions === undefined ? (
				<Message.Bubble className={styles.bubble}>{content}</Message.Bubble>
			) : (
				<WithActions actions={actions}>{content}</WithActions>
			)}
			{props.footer === undefined ? null : <Message.Footer>{props.footer}</Message.Footer>}
		</Message.Root>
	);
}

/**
 * A bubble holding `children` with `actions`: on a desktop quiet icons beside it, on a phone a menu a tap on it opens
 * (`BubbleMenu`). Only messages with actions ask which (one media query each).
 */
function WithActions(props: { readonly actions: readonly MessageAction[]; readonly children: ReactNode }) {
	const narrow = useNarrowViewport();
	if (narrow) return <BubbleMenu actions={props.actions}>{props.children}</BubbleMenu>;
	return (
		<>
			<Message.Bubble className={styles.bubble}>{props.children}</Message.Bubble>
			<Message.Actions data-transcript-actions="">
				{props.actions.map((action) => (
					<IconButton
						aria-label={action.label}
						data-transcript-action={action.key}
						density="default"
						disabled={action.disabled}
						key={action.key}
						onClick={action.onPress}
					>
						{action.icon}
					</IconButton>
				))}
			</Message.Actions>
		</>
	);
}

/**
 * A phone's bubble with `actions`: a tap on it opens them as a menu below it (Elanor's `Menu`, `usePopup`: Back closes
 * it). The bubble gives under the finger, as it opens something.
 */
function BubbleMenu(props: { readonly actions: readonly MessageAction[]; readonly children: ReactNode }) {
	const popup = usePopup();
	return (
		<Menu.Root {...popup}>
			{/* A `div` as the bubble is, never a `button`: the bubble holds blocks (paragraphs, quotes). */}
			<Message.Bubble data-transcript-bubble-menu="" render={<Menu.Trigger nativeButton={false} render={<div />} />}>
				{props.children}
			</Message.Bubble>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup data-transcript-actions="">
						{props.actions.map((action) => (
							<Menu.Item
								data-transcript-action={action.key}
								disabled={action.disabled}
								icon={action.icon}
								key={action.key}
								onClick={action.onPress}
							>
								{action.label}
							</Menu.Item>
						))}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

const NO_MENTIONS: readonly SentMention[] = [];

/**
 * What a message said, as its bubble shows it: its own words as written (line breaks and spaces kept) with its mentions
 * as chips at their stored places, its quotes as references to what it answers, in plain text cut to two lines
 * (`Message.Quote`), not whole; a quote holding a mention shows its lines as written with the chip. The text sent
 * keeps them whole. Every run is cut from the said text by place, so the chips' words, as copied and read aloud, are
 * the said text's (`@<label>`).
 */
function SaidText({ text, mentions }: { readonly text: string; readonly mentions: readonly SentMention[] }) {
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
function inQuote(mention: SentMention, lines: readonly QuotedLine[]): boolean {
	return lines.some((line) => mention.at >= line.at && mention.end <= line.at + line.text.length);
}

/**
 * `text` (a run of the said text from `at`) with each mention whose words lie in it drawn as its chip: a mention whose
 * stored place no longer holds its words (`@<label>`) stays words.
 */
function WithMentions(props: {
	readonly text: string;
	readonly at: number;
	readonly mentions: readonly SentMention[];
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
