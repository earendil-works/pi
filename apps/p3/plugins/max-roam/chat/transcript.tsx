// The presentational layer of the transcript: the conversation pane and its rows (a person's message, a run of the
// agent's work, its notes and its answer), ported from the source app's web.tsx. The data wiring around it (routes,
// outbox, drafts, uploads, session screens) stayed behind: a wiring layer renders `ConversationPane` with the
// transcript's items and callbacks.

import { Button, CopyButton, Heading, Message, Prose, SkeletonText, Stack, Text } from "@earendil-works/elanor-react";
import {
	ArrowDownwardIcon,
	AutorenewIcon,
	CompressIcon,
	EditIcon,
	EditSquareIcon,
	MenuIcon,
	MoveUpIcon,
	ReplyIcon,
	RestartAltIcon,
	StopCircleIcon,
	useComponent,
	WarningIcon,
} from "@earendil-works/p3/v1/web";
import {
	type ComponentType,
	createContext,
	Fragment,
	memo,
	type ReactElement,
	type ReactNode,
	type Ref,
	type RefObject,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	MessagePictures,
	type MessagePicturesProps,
	type MessageSender,
	type PersonNameOf,
	SenderLine,
	type SenderLineProps,
	useMessageLabels,
	useMessageTime,
} from "../../transcript/contract.web.tsx";
import type { ChatItem, Item, QueuedMessage, ToolActivityTable } from "../model/index.ts";
import {
	IconButton,
	Markdown,
	type MarkdownComponents,
	Marker,
	Notice,
	ScrollArea,
	SelectionMenu,
	Tooltip,
	tokenTime,
	useLoading,
	VirtualList,
	type VirtualListHandle,
} from "../ui/index.ts";
import { ActivityRow, CaughtUpAt } from "./activity.tsx";
import styles from "./chat.module.css";
import { ErrorNotice } from "./error-detail.tsx";
import { useTouchOnly } from "./media.ts";
import { messageParts, plainText } from "./quote-text.ts";
import { ResultsView } from "./results.tsx";
import { useReveal, useRevealing } from "./reveal.ts";

/** An answer to quote: its row's key (which names it) and its text. */
type QuotedAnswer = { readonly key: string; readonly text: string };

/** The composer's quoting actions, provided by the wiring layer (session-view.tsx). */
export type Quoting = {
	/** A finished answer, quoted whole. */
	readonly answer: (answer: QuotedAnswer) => void;
	/** Markdown, quoted in the text. */
	readonly text: (markdown: string) => void;
	/** Text selected in the agent's prose, quoted in the text as Markdown, its code fenced. */
	readonly selection: (selection: SelectionMenu.SelectionMenuSelection) => void;
};

/**
 * Markdown in a message: a message is a part of the page, below its title, so `#` is a second-level heading, and
 * headings are small (an answer is not a document).
 */
const HEADING_LEVELS = [2, 3, 4, 5, 6, 6] as const;
const HEADING_SIZES = [4, 5, 6, 6, 6, 6] as const;
export const messageMarkdown: Partial<MarkdownComponents> = {
	heading: ({ depth, children }) => (
		<Heading level={HEADING_LEVELS[depth - 1] ?? 6} size={HEADING_SIZES[depth - 1] ?? 6}>
			{children}
		</Heading>
	),
};

export type GapItem = Extract<ChatItem, { type: "gap" }>;

/**
 * Whether the web page shows a transcript item: not shell commands a person ran from the terminal interface (`!cmd`),
 * for now (owner): the web page does not run them, and a bare `$ command` without its output said little.
 */
export const inWebTranscript = (item: Item): boolean => !(item.type === "marker" && item.kind === "shell");
type AnswerItem = Extract<ChatItem, { type: "answer" }>;

/** What an icon button below a message does, in a tooltip over it: the same for each of them. */
export function ActionTip({ label, children }: { label: string; children: ReactElement }) {
	// On a touch screen no tooltip: it came at the tap and stayed after it.
	if (useTouchOnly()) return children;
	return (
		<Tooltip.Root>
			<Tooltip.Trigger delay={300} render={children} />
			<Tooltip.Portal>
				<Tooltip.Positioner side="top">
					<Tooltip.Popup>{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/**
 * A press on an action of an answer's foot leaves the focus where it is (the composer: on a phone the keyboard stays
 * up, which a copy closed), and the button does not keep it, nor look pressed after it. Both the pointer's press and
 * the mouse's: iOS moves the focus at the mouse event it makes after a tap, which a pointer's leaves alone.
 */
export const keepFocus = (event: { preventDefault(): void }): void => event.preventDefault();

/** The icon of each point from which a conversation is different (a marker). */
export const MARKER_ICONS = { compaction: CompressIcon, reset: RestartAltIcon } as const;

/** Who a message said to the model is from, as its item's fields say: a person, another agent, or neither. */
type SenderFields = Pick<UserItem, "key" | "author" | "agent" | "peer">;

/** Who sent a message, as its reader sees it: the reader, or someone its sender line names. */
type Sender = { readonly kind: "reader" } | MessageSender;

/**
 * Who sent the message with `fields`, read by person `reader` (`undefined` while not known: every person's message is
 * the reader's), with the people's names (`nameOf`). A message sent from this page (`outgoing-…`) is the reader's.
 */
function senderOf(fields: SenderFields, reader: string | undefined, nameOf: PersonNameOf): Sender {
	if (fields.key.startsWith("outgoing-")) return { kind: "reader" };
	if (fields.agent) return { kind: "subagent", name: fields.agent.from.name, intent: fields.agent.intent };
	// The page does not look up another session's title yet (`inputItem` leaves it empty).
	if (fields.peer) return { kind: "agent", title: fields.peer.title || undefined };
	if (!fields.author) return { kind: "agent", title: undefined };
	// p2's `owner` and `guest` authors reach p3 only as `EARLIER_INPUT`, an input placed before authors were recorded:
	// the reader's own.
	if (fields.author.kind !== "person" || reader === undefined || fields.author.id === reader)
		return { kind: "reader" };
	return { kind: "person", name: nameOf(fields.author.id) };
}

const NO_NAMES: PersonNameOf = () => undefined;

/** The names of the people writing in the conversation, for its sender lines (`ConversationPane` provides them). */
const PersonNames = createContext<PersonNameOf>(NO_NAMES);

/** The transcript plugin's components a bubble places; each `undefined` while no plugin offers it. */
type PlacedParts = {
	readonly SenderLine: ComponentType<SenderLineProps> | undefined;
	readonly Pictures: ComponentType<MessagePicturesProps> | undefined;
};

/** Read once in `ConversationPane`, not per row: the registry subscriptions are per transcript, not per message. */
const Placed = createContext<PlacedParts>({ SenderLine: undefined, Pictures: undefined });

/** Whether two messages are from one sender: a subagent by its conversation, a session by its id, a person by id. */
function sameSender(one: SenderFields, other: SenderFields): boolean {
	if (one.agent || other.agent) return one.agent?.from.conversationId === other.agent?.from.conversationId;
	if (one.peer || other.peer) return one.peer?.id === other.peer?.id;
	return one.author?.kind === other.author?.kind && one.author?.id === other.author?.id;
}

/** What a message said to the model shows: who it is from, its text, its pictures and its files' names. */
type SaidMessage = SenderFields & Pick<UserItem, "text" | "images" | "files">;

/**
 * How a message stands: sent (at `at`, `undefined` for one shown without a time), with what the page says about it
 * (`note`, such as "Not sent yet" or "Uploading…", which p3 never sets yet); or queued, with its run's mode as its note
 * (`undefined` where the next message of the run carries it), and Edit for the reader's own (`onEdit`).
 */
type Said =
	| { readonly kind: "sent"; readonly at: number | undefined; readonly note: string | undefined }
	| {
			readonly kind: "queued";
			readonly note: QueuedMessage["mode"] | undefined;
			readonly onEdit: (() => void) | undefined;
	  };

/**
 * A message said to the model, sent or queued, as Elanor's `Message` (Max's Message spec): the reader's own at the end
 * side, anyone else's at the start side under its sender line. One component for both, so a message keeps its look
 * when the run takes it from the queue.
 */
function PersonMessage({ message, reader, said }: { message: SaidMessage; reader: string | undefined; said: Said }) {
	const labels = useMessageLabels();
	const time = useMessageTime();
	const names = useContext(PersonNames);
	const sender = senderOf(message, reader, names);
	const own = sender.kind === "reader";
	const { SenderLine: PlacedSenderLine, Pictures: PlacedPictures } = useContext(Placed);
	// Trust boundary: a stored entry may lack its time, and an invalid date throws in `toISOString`.
	const sent = said.kind === "sent" && said.at !== undefined && Number.isFinite(said.at) ? time(said.at) : undefined;
	const note = said.kind === "sent" ? said.note : said.note === undefined ? undefined : labels.queued(said.note);
	return (
		<Message.Root
			align={own ? "end" : "start"}
			pending={said.kind === "queued"}
			time={sent?.label}
			className={own ? styles.hangEnd : styles.hangStart}
			aria-label={own ? labels.you : undefined}
			aria-roledescription={labels.role}
		>
			<Message.Bubble className={styles.bubble}>
				{sender.kind === "reader" || PlacedSenderLine === undefined ? null : <PlacedSenderLine sender={sender} />}
				{message.images.length === 0 || PlacedPictures === undefined ? null : (
					<PlacedPictures images={message.images} />
				)}
				{/* Show more is forgotten when VirtualList draws the row again (owner, D7: ERNDL-1471). */}
				<Message.Text showMoreLabel={labels.showMore} showLessLabel={labels.showLess}>
					<SaidText text={message.text} />
					{/* PORT: a line of names until files are chips in the text (the Chip spec). */}
					{message.files.length === 0 ? null : <p className={styles.files}>{message.files.join(", ")}</p>}
				</Message.Text>
				{sent === undefined ? null : (
					<Message.Info>
						{/* Room for the "Not sent yet" clock on the reader's own, so the time does not shift when it goes. */}
						{own ? <Message.Status /> : null}
						<Message.Time dateTime={sent.dateTime} />
					</Message.Info>
				)}
			</Message.Bubble>
			{/* Edit takes it back into the composer, to change or delete it before the run takes it. */}
			{said.kind === "queued" && own && said.onEdit !== undefined ? (
				<Message.Actions className={styles.queuedActions}>
					<ActionTip label="Edit">
						<IconButton size="medium" aria-label="Edit" onClick={said.onEdit}>
							<EditIcon />
						</IconButton>
					</ActionTip>
				</Message.Actions>
			) : null}
			{note === undefined ? null : <Message.Footer>{note}</Message.Footer>}
		</Message.Root>
	);
}

/**
 * What a message said, as its bubble shows it: Markdown, its quotes as references to what it answers, in plain text
 * cut to two lines (`Message.Quote`), not as an article's blockquotes. The text sent keeps them whole.
 */
function SaidText({ text }: { text: string }) {
	const parts = messageParts(text);
	if (!parts.some((part) => part.kind === "quote"))
		return <Markdown text={text} components={messageMarkdown} breaks />;
	return parts.map((part, index) =>
		part.kind === "text" ? (
			// biome-ignore lint/suspicious/noArrayIndexKey: a message's parts do not change.
			<Markdown key={index} text={part.text} components={messageMarkdown} breaks />
		) : (
			// biome-ignore lint/suspicious/noArrayIndexKey: a message's parts do not change.
			<Message.Quote key={index}>{plainText(part.text)}</Message.Quote>
		),
	);
}

/**
 * The messages waiting for the run's next boundary, below the transcript's rows, each on the side of whom it is from,
 * as it will be. Several in a row from one sender, queued the same way, share one note, below the last. Memoized: the
 * list stays the same while the inbox does (`buildTranscript`), so a streamed piece of an answer does not render it.
 */
const QueuedMessages = memo(function QueuedMessages({
	queued,
	reader,
	folding,
	onEdit,
}: {
	queued: readonly Queued[];
	reader: string | undefined;
	folding: ReadonlySet<string> | undefined;
	onEdit: ((key: string) => void) | undefined;
}) {
	return queued.map((message, index) => {
		const next = queued[index + 1];
		const shared = next !== undefined && next.mode === message.mode && sameSender(next, message);
		return (
			<div
				key={message.key}
				className={`${styles.row} ${styles.queuedSlot}`}
				// Taken back to the composer: it folds away towards it before it goes (`queuedSlot`).
				data-leaving={folding?.has(message.key) || undefined}
			>
				<PersonMessage
					message={message}
					reader={reader}
					said={{
						kind: "queued",
						note: shared ? undefined : message.mode,
						onEdit: onEdit === undefined ? undefined : () => onEdit(message.key),
					}}
				/>
			</div>
		);
	});
});

export const itemKey = (item: ChatItem): string => item.key;
/**
 * How long (ms) the button back to the end stays after it was pressed: until its press has played out (Elanor's
 * `movement.press` and `movement.release`).
 */
const toEndHold = (): number =>
	tokenTime("--semantic-transition-movement-press-duration") +
	tokenTime("--semantic-transition-movement-release-duration");
export const NO_ITEMS: readonly ChatItem[] = [];

/**
 * The turn's last text, and how the answer ended if not by being finished: stopped by the reader, cut off at the
 * model's limit, or with an error (the provider's own words as the detail).
 *
 * A turn with nothing but its answer (`alone`) has it where the wheel waited for it: the wheel's height is kept for
 * it, and it grows past that as it is written, so nothing below moves when one replaces the other. Arriving while it
 * is written, the answer fades in over the wheel fading out, instead of the one being swapped for the other.
 */
export function AnswerView({
	item,
	tools,
	onRetry,
	quoting,
}: {
	item: AnswerItem;
	tools: ToolActivityTable;
	/** Asks the model again, when the answer ended in an error and nothing came after it. */
	onRetry?: (() => void) | undefined;
	/** Quotes the answer, or text in it, in the composer; absent where the reader may not write. */
	quoting?: Quoting | undefined;
}) {
	// As if written there, word by word, while it comes in (`useReveal`); what follows it (how it ended, its foot)
	// waits for its last word.
	const words = useRef<HTMLElement>(null);
	const { shown, done } = useReveal(item.key, item.text, item.streaming, words);
	const ended = item.streaming || !done ? undefined : item.message.stopReason;
	const failed = ended === "error" || Boolean(item.message.errorMessage);
	// Written and finished: not while it is written, nor a turn that was stopped, cut off or failed, nor one without
	// words.
	const finished =
		ended !== undefined && ended !== "aborted" && ended !== "length" && !failed && item.text.trim() !== "";
	// The wheel it replaces is on screen until this commit: the answer came while the reader watched.
	const [handover] = useState(() => item.alone !== undefined && waiting.has(item.alone));
	return (
		<div className={item.alone !== undefined ? styles.alone : undefined} data-handover={handover ? "" : undefined}>
			{handover && (
				<div className={styles.handover} aria-hidden="true">
					<ActivityRow item={WAITING} tools={tools} />
				</div>
			)}
			<Stack gap="small" align="stretch">
				{shown && (
					<AgentText
						ref={words}
						text={shown}
						answer={finished ? { key: item.key, text: item.text } : undefined}
						quoting={quoting}
						className={item.alone !== undefined ? styles.aloneText : undefined}
					/>
				)}
				<AnswerEnding item={item} ended={ended} failed={failed} onRetry={onRetry} />
			</Stack>
			{finished && <AnswerFoot item={item} onQuote={quoting?.answer} />}
		</div>
	);
}

/** How an answer ended if not by being finished: stopped by the reader, cut off at the model's limit, or failed. */
function AnswerEnding({
	item,
	ended,
	failed,
	onRetry,
}: {
	item: AnswerItem;
	/** Why it ended, once it is written; `undefined` while it is. */
	ended: AnswerItem["message"]["stopReason"] | undefined;
	/** It ended with an error, or carries one. */
	failed: boolean;
	onRetry: (() => void) | undefined;
}) {
	if (ended === "aborted")
		return (
			// As far from the words above it as from what comes after it (`stopped`): a line between the two, not the
			// words' last line. With no words above it, where the wheel's line was (`stoppedAlone`).
			<Notice.Root
				variant="line"
				className={`${styles.notice} ${
					item.text.trim() ? styles.stopped : item.alone !== undefined ? styles.stoppedAlone : ""
				}`}
			>
				<StopCircleIcon />
				<Notice.Title>Stopped</Notice.Title>
			</Notice.Root>
		);
	if (ended === "length")
		return (
			<Notice.Root semantic="warning">
				<WarningIcon />
				<Notice.Trigger>The answer was cut off</Notice.Trigger>
				<Notice.Panel>
					<p>It reached the longest answer the model can give. Ask it to go on.</p>
				</Notice.Panel>
			</Notice.Root>
		);
	if (!failed) return null;
	return (
		<ErrorNotice
			text={item.message.errorMessage}
			happened="The answer ended with an error"
			lead={item.tries ? `Failed after ${item.tries} tries` : undefined}
			onRetry={onRetry}
		/>
	);
}

/**
 * Below an answer the agent wrote and finished, one line: what can be done with it (copy its Markdown, reply quoting
 * it), each saying so in a tooltip, and when it was sent. Chat's own, not Elanor's `Message.Footer`: the answer is
 * not a Message (owner, D8; Max's Message spec: "For the agent's answer: use Markdown instead").
 */
function AnswerFoot({
	item,
	onQuote,
}: {
	item: AnswerItem;
	/** Quotes the answer in the composer; absent where the reader may not write. */
	onQuote: ((answer: QuotedAnswer) => void) | undefined;
}) {
	const format = useMessageTime();
	const at = item.message.timestamp;
	// Trust boundary: a stored entry may lack its time, and an invalid date throws in `toISOString`.
	const time = Number.isFinite(at) ? format(at) : undefined;
	return (
		<div className={styles.answerFoot}>
			<div className={styles.answerActions}>
				{/* Named for the answer: a code block in it has a copy button of its own. */}
				<ActionTip label="Copy answer">
					<CopyButton
						value={item.text}
						aria-label="Copy answer"
						onPointerDown={keepFocus}
						onMouseDown={keepFocus}
						copiedLabel="Copied"
						// Without Elanor's `title`: the tooltip says it, and both showed at once.
						render={(props) => <IconButton {...props} hierarchy="quiet" title={undefined} />}
					/>
				</ActionTip>
				{onQuote && (
					<ActionTip label="Reply with quote">
						<IconButton
							hierarchy="quiet"
							aria-label="Reply with quote"
							onPointerDown={keepFocus}
							onMouseDown={keepFocus}
							onClick={() => onQuote({ key: item.key, text: item.text })}
						>
							<ReplyIcon />
						</IconButton>
					</ActionTip>
				)}
			</div>
			{time === undefined ? null : (
				<time className={styles.answerTime} dateTime={time.dateTime}>
					{time.label}
				</time>
			)}
		</div>
	);
}

/**
 * What the agent wrote between its calls. It was the answer while it was written (the turn's last text then), and
 * goes on coming in where that left off (`useReveal`).
 */
function NoteView({ item, quoting }: { item: Extract<ChatItem, { type: "text" }>; quoting: Quoting | undefined }) {
	const words = useRef<HTMLElement>(null);
	const { shown } = useReveal(item.key, item.text, false, words);
	return <AgentText ref={words} text={shown} answer={undefined} quoting={quoting} />;
}

/**
 * The agent's own prose (an answer, or a note between its steps), with a menu of its own at a right click on it
 * (`AgentTextMenu` around the transcript): for the text selected in it, or for all of it. Markdown in an article of
 * its own, not a Message (owner, D8): a Message is what was said to the model.
 */
function AgentText({
	ref,
	text,
	answer,
	quoting,
	className,
}: {
	ref: Ref<HTMLElement>;
	/** Its Markdown, as shown. */
	text: string;
	/** The finished answer it is, which the menu copies and quotes as the row below it does; else a text. */
	answer: QuotedAnswer | undefined;
	quoting: Quoting | undefined;
	className?: string | undefined;
}) {
	return (
		<SelectionMenu.Trigger
			render={<article ref={ref} />}
			className={className === undefined ? styles.agentText : `${styles.agentText} ${className}`}
			items={(selection) => <AgentTextItems selection={selection} text={text} answer={answer} quoting={quoting} />}
		>
			<Markdown text={text} components={messageMarkdown} breaks />
		</SelectionMenu.Trigger>
	);
}

/**
 * The menu's items for the agent's prose, each with its icon after its words, the icons of the row below an answer.
 * With a selection in it: Copy it (as the browser's Copy does) and Quote it. Without one, for all of it, saying so:
 * a finished answer has the row's own actions, with the row's names (Copy answer copies its Markdown; Reply with
 * quote quotes it, a long one as a chip); any other text (a note) is copied as its Markdown and quoted in the text.
 * Quote only where the reader may write. Copying gives no word of its own, as the browser's Copy gives none.
 */
function AgentTextItems({
	selection,
	text,
	answer,
	quoting,
}: {
	selection: SelectionMenu.SelectionMenuSelection | undefined;
	text: string;
	answer: QuotedAnswer | undefined;
	quoting: Quoting | undefined;
}) {
	// Copied, the menu closes; not copied, it stays (the item's promise rejects) and says so on the item, which tries
	// again, as Elanor's copy button says so on itself. The selection stays for the keyboard's copy.
	const [copyFailed, setCopyFailed] = useState(false);
	const copy = selection
		? { label: "Copy", what: selection }
		: { label: answer ? "Copy answer" : "Copy text", what: { text } };
	const quote =
		quoting &&
		(selection
			? { label: "Quote", run: () => quoting.selection(selection) }
			: answer
				? { label: "Reply with quote", run: () => quoting.answer(answer) }
				: { label: "Quote text", run: () => quoting.text(text) });
	return (
		<>
			<SelectionMenu.Item
				onClick={() =>
					SelectionMenu.copy(copy.what).catch((error: unknown) => {
						setCopyFailed(true);
						throw error;
					})
				}
			>
				{copyFailed ? "Could not copy. Try again" : copy.label}
			</SelectionMenu.Item>
			{quote && (
				// Once the menu has gone: the composer takes the focus, which the open menu keeps to itself.
				<SelectionMenu.Item afterClose={quote.run}>{quote.label}</SelectionMenu.Item>
			)}
		</>
	);
}

/** The keys of the wheels on screen that wait for a run's first step (`AnswerView` takes the place of one). */
const waiting = new Set<string>();

/** Keeps `key` in `waiting` while the caller is on screen (`undefined`: nothing). */
function useWaiting(key: string | undefined): void {
	useLayoutEffect(() => {
		if (key === undefined) return;
		waiting.add(key);
		return () => {
			waiting.delete(key);
		};
	}, [key]);
}

/** The wheel of a run before its first step, as it stood until its answer came (`AnswerView`). */
const WAITING: Extract<ChatItem, { type: "activity" }> = {
	type: "activity",
	key: "waiting",
	steps: [],
	working: true,
};

export const ItemView = memo(function ItemView({
	item,
	tools,
	reader,
	open = false,
	onDetail,
	quoting,
	onFillGap,
	onRetry,
}: {
	item: ChatItem;
	tools: ToolActivityTable;
	/** Asks the model again for an answer that did not come: given to the transcript's last row only. */
	onRetry?: (() => void) | undefined;
	/** More about this item is showing beside or over the conversation. */
	open?: boolean;
	/** Shows more about an item (a run of work), by its key; again for the one showing, closes it. */
	onDetail?: ((key: string, step: string | undefined) => void) | undefined;
	/** Quotes the agent's prose, or text in it, in the composer; absent where the reader may not write. */
	quoting?: Quoting | undefined;
	/** Who is reading, their person id (`senderOf`): their own messages are at the end side, unnamed. */
	reader: string | undefined;
	onFillGap: (item: GapItem) => void;
}) {
	useWaiting(item.type === "activity" && item.working && item.steps.length === 0 ? item.key : undefined);
	switch (item.type) {
		case "user":
			return <PersonMessage message={item} reader={reader} said={{ kind: "sent", at: item.at, note: item.note }} />;
		// The agent's thinking and tool calls between its texts: a wheel.
		case "activity":
			return (
				<ActivityRow
					item={item}
					tools={tools}
					open={open}
					onOpen={onDetail ? (step) => onDetail(item.key, step) : undefined}
				/>
			);
		// What the agent wrote between its calls.
		case "text":
			return <NoteView item={item} quoting={quoting} />;
		// The turn's last text, and how the answer ended if not by being finished: stopped by the reader, cut off at the
		// model's limit, or with an error (the provider's own words as the detail).
		case "answer":
			return <AnswerView item={item} tools={tools} onRetry={onRetry} quoting={quoting} />;
		// A turn that got no answer, or a compaction that failed: in the error's own words when it has any (a
		// compaction's after "Compaction failed", since the words alone would read as the turn's), else what happened.
		case "failure":
			return (
				<ErrorNotice
					text={item.error}
					happened={item.title}
					lead={item.title === "Compaction failed" ? item.title : undefined}
					note={item.detail}
					onRetry={item.title === "Compaction failed" ? undefined : onRetry}
				/>
			);
		// A point from which the conversation is different (its context was summarized, a new one began): a line
		// across it that says so. What the model was given there (the summary, a handoff note) is not shown.
		case "marker": {
			// Shell commands are left out of the transcript (`inWebTranscript`); one that came through anyway shows
			// nothing.
			if (item.kind === "shell") return null;
			// A new context that was given a note to start from is a handoff: the work goes on in it. One without is a
			// fresh start.
			const handoff = item.kind === "reset" && Boolean(item.detail);
			const Icon = handoff ? MoveUpIcon : MARKER_ICONS[item.kind];
			return (
				<Marker>
					<Icon />
					{handoff ? "Context handed off" : item.label}
				</Marker>
			);
		}
		case "gap":
			return (
				<Button hierarchy="tertiary" pending={item.loading} onClick={() => onFillGap(item)}>
					Load missing messages
				</Button>
			);
		// What tools made for the person (an artifact, a sent file): their cards.
		case "results":
			return <ResultsView item={item} tools={tools} />;
		// Thinking outside the wheels is not shown yet.
		case "thought":
			return null;
	}
});

export type UserItem = Extract<Item, { type: "user" }>;

/** Messages as they show while the page has no connection to send them over, by the message: the same object again. */
const held = new WeakMap<UserItem, UserItem>();

export function heldItem(item: UserItem): UserItem {
	let made = held.get(item);
	if (!made) {
		made = { ...item, note: "Not sent yet: waiting for the connection" };
		held.set(item, made);
	}
	return made;
}

/** Messages as they show while their files upload, by the message and how many: the same object again. */
const uploadingItems = new WeakMap<UserItem, { count: number; item: UserItem }>();

export function uploadingItem(item: UserItem, count: number): UserItem {
	const made = uploadingItems.get(item);
	if (made?.count === count) return made.item;
	const next = { ...item, note: `Uploading ${count === 1 ? "1 file" : `${count} files`}…` };
	uploadingItems.set(item, { count, item: next });
	return next;
}

/**
 * How long a disclosure takes to open or close (Elanor's movement token, in ms; 0 where the reader asked for less
 * motion, as the token is then): what a folding queued message waits for before it goes.
 */
export function disclosureTime(): number {
	return tokenTime("--semantic-transition-movement-disclosure-duration");
}

/** A message waiting for its turn while the agent works: the server's queued input, keyed for its row. */
export type Queued = QueuedMessage & { readonly key: string };

/**
 * A conversation in its simplest shape, for the transcript's place while it loads: a question of one line, then an
 * answer of this many lines, three times. The last rows are the ones in view (the transcript opens at its end), so it
 * ends with an answer.
 */
const LOADING_ANSWERS = [3, 4, 3] as const;

/**
 * The transcript while it loads: the shapes of a conversation, filling the room above the composer from its lower
 * end, as the loaded transcript will. A question is a loading bubble at the end side, hanging out as a sent one does
 * (`hangEnd`); an answer is lines of text across the column, not a bubble (owner, D5; Max's Message spec: "For a
 * conversation that is still loading: use Skeleton instead").
 */
export const TranscriptSkeleton = memo(function TranscriptSkeleton({ ref }: { ref?: Ref<HTMLDivElement> }) {
	return (
		// A progress bar, not a live region: Elanor's skeletons are hidden from assistive technology, and "Loading…"
		// is no announcement (the viewport says it is busy instead).
		<div ref={ref} className={styles.loading} role="progressbar" aria-label="Loading the conversation">
			{LOADING_ANSWERS.map((lines, index) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: the rows are a fixed list.
				<Fragment key={index}>
					<div className={`${styles.row} ${styles.hangEnd}`}>
						<Message.Skeleton align="end" lines={1} />
					</div>
					<div className={styles.row}>
						<Prose>
							<Text>
								<SkeletonText lines={lines} />
							</Text>
						</Prose>
					</div>
				</Fragment>
			))}
		</div>
	);
});

/**
 * The model's request failed and is being tried again: when, counted down, and the error's own words. It is still
 * going on, so it is said where the answer will come, and goes when the request got through.
 */
function Retrying({ retry }: { retry: { readonly at: number; readonly error: string } }) {
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);
	const seconds = Math.ceil((retry.at - now) / 1000);
	const again = seconds > 0 ? `Trying again in ${seconds}s` : "Trying again…";
	return (
		<ErrorNotice text={retry.error} happened={again} lead={again} semantic="warning" active icon={AutorenewIcon} />
	);
}

/** Where the skeleton stood in the transcript's area. */
type Place =
	| { readonly top: number; readonly left: number; readonly width: number; readonly height: number }
	| undefined;

/** How long the skeleton stays to fade out (ms): a little longer than its fade (`fade.content`, chat.module.css's `leaving`). */
const leaveTime = (): number => tokenTime("--semantic-transition-fade-content-duration", undefined, 300) + 100;

/**
 * A conversation that opens waits this long (ms) for the server's word on whether the device's copy of it is current,
 * and, when it is behind, this long for its worker's transcript, before it shows the device's copy after all.
 */
export const ASK_AT_MOST = 1500;
export const WAIT_AT_MOST = 3000;

/** How long (ms) a sent message's wheel waits for the run it starts to show (see `startingRun`). */
export const RUN_WAIT = 5000;

/** The open conversation: its title, and its transcript in a scroll area of its own. */
export const ConversationPane = memo(function ConversationPane({
	title,
	loading,
	empty,
	items,
	queued,
	compacting,
	working = false,
	resyncedAt,
	retrying,
	tools,
	reader,
	names,
	list,
	heights,
	detail,
	onDetail,
	quoting,
	onLoadEarlier,
	onFillGap,
	onRetry,
	onEditQueued,
	folding,
}: {
	/** For assistive technology: the conversation region is named by it. Not shown. */
	title: string;
	/** Nothing of the transcript is known yet. */
	loading: boolean;
	/** The transcript is known and has nothing. */
	empty: boolean;
	items: readonly ChatItem[];
	queued: readonly Queued[];
	/** The conversation's context is being summarized now. */
	compacting: boolean;
	/** The agent is at work: what it writes glides into view as it comes (VirtualList's `growing`). */
	working?: boolean;
	/** When the transcript was last taken whole (opened, the connection back): no glide for what came with it. */
	resyncedAt?: number | undefined;
	/** The model's request failed and is tried again: when (ms), and why. */
	retrying: { readonly at: number; readonly error: string } | undefined;
	tools: ToolActivityTable;
	/** Who is reading, their person id (`senderOf`); `undefined` while not known, or for an agent. */
	reader: string | undefined;
	/** People's names for the sender lines; a new function redraws the pane and every sender line. */
	names: PersonNameOf;
	list: RefObject<VirtualListHandle | null>;
	/** The rows' heights as measured, kept with the conversation: it is laid out at once as it was. */
	heights: Map<string, number>;
	/** The item more is showing about (its key), and what shows more about one. */
	detail?: string | undefined;
	onDetail?: ((key: string, step: string | undefined) => void) | undefined;
	/** Quotes an answer, or text selected in one, in the composer; absent where the reader may not write. */
	quoting?: Quoting | undefined;
	/** Loads the messages before the first loaded one; absent when there are none. */
	onLoadEarlier: (() => void) | undefined;
	onFillGap: (item: GapItem) => void;
	/**
	 * Asks the model again for the answer that did not come, offered on the last row when that is the error (absent:
	 * nothing to ask again, or something came after it).
	 */
	onRetry?: (() => void) | undefined;
	/**
	 * Takes one of the reader's queued messages out of the queue and back into the composer, to be edited (its key).
	 * Absent where the reader may not write.
	 */
	onEditQueued?: ((key: string) => void) | undefined;
	/** The queued messages on their way back to the composer (their keys): they fold away. */
	folding?: ReadonlySet<string> | undefined;
}) {
	// Words still coming in (`useReveal`) are part of the turn as the reader sees it.
	const revealing = useRevealing();
	// Whether the reader is at the transcript's end (the list says); away from it, a button takes them back.
	const [atEnd, setAtEnd] = useState(true);
	// Pressed, the button back to the end stays a moment before it goes (the end is reached at once): long enough to
	// be seen answering the press.
	const [holding, setHolding] = useState(false);
	useEffect(() => {
		if (!holding) return;
		const timer = setTimeout(() => setHolding(false), toEndHold());
		return () => clearTimeout(timer);
	}, [holding]);
	// The transcript arrives: the skeleton fades out where it stood, over the messages fading in. `stood` is that
	// place in the transcript's area, measured while the skeleton shows; `leaving` holds it for as long as the fade
	// lasts. The skeleton leaves from outside the scrolled content: the transcript opens at its end, and would take
	// it out of view.
	const area = useRef<HTMLDivElement>(null);
	const skeleton = useRef<HTMLDivElement>(null);
	const stood = useRef<Place>(undefined);
	// The skeleton shows only for a transcript that has been loading for a moment: one read from this device, or
	// answered at once, just appears, with neither skeleton nor fade.
	const { waiting } = useLoading(loading);
	const [was, setWas] = useState(waiting);
	const [leaving, setLeaving] = useState<Place>();
	if (was !== waiting) {
		setWas(waiting);
		setLeaving(waiting ? undefined : stood.current);
	}
	useLayoutEffect(() => {
		if (!waiting || !area.current || !skeleton.current) return;
		const outer = area.current.getBoundingClientRect();
		const inner = skeleton.current.getBoundingClientRect();
		stood.current = {
			top: inner.top - outer.top,
			left: inner.left - outer.left,
			width: inner.width,
			height: inner.height,
		};
	});
	useEffect(() => {
		if (!leaving) return;
		const timer = setTimeout(() => setLeaving(undefined), leaveTime());
		return () => clearTimeout(timer);
	}, [leaving]);
	const PlacedSenderLine = useComponent(SenderLine);
	const PlacedPictures = useComponent(MessagePictures);
	const placed = useMemo(
		() => ({ SenderLine: PlacedSenderLine, Pictures: PlacedPictures }),
		[PlacedSenderLine, PlacedPictures],
	);
	const drawItem = useCallback(
		(item: ChatItem, last: boolean) => (
			<div className={styles.row}>
				<ItemView
					item={item}
					tools={tools}
					reader={reader}
					open={item.key === detail}
					onDetail={onDetail}
					quoting={quoting}
					onFillGap={onFillGap}
					onRetry={last ? onRetry : undefined}
				/>
			</div>
		),
		[tools, reader, detail, onDetail, quoting, onFillGap, onRetry],
	);
	return (
		<AgentTextMenu>
			<ScrollArea.Root ref={area} className={styles.transcript}>
				<ScrollArea.Viewport
					className={styles.viewport}
					role="region"
					aria-label={title || "Conversation"}
					aria-busy={waiting || undefined}
				>
					{/* The column may be narrower than its longest word, which wraps. */}
					<ScrollArea.Content
						className={styles.column}
						data-loading={waiting ? "" : undefined}
						style={{ minWidth: 0 }}
					>
						<Stack gap="medium" align="stretch" className={waiting ? styles.filling : undefined}>
							{/* No heading: the conversation starts with its first message (the title is in the list). For
							    assistive technology the region says which conversation it is. */}
							{/* The messages' place while they load. */}
							{waiting && <TranscriptSkeleton ref={skeleton} />}
							{empty && <Text className={styles.muted}>No messages yet.</Text>}
							{/* Only the rows near what the reader sees are drawn, however long the conversation. Its wheels
						    roll only for what the reader sees happen. */}
							<CaughtUpAt.Provider value={resyncedAt}>
								<PersonNames.Provider value={names}>
									<Placed.Provider value={placed}>
										<VirtualList
											ref={list}
											className={leaving ? styles.arriving : undefined}
											items={items}
											itemKey={itemKey}
											heights={heights}
											followEnd
											growing={working || revealing}
											holdEnd={working || revealing}
											resyncedAt={resyncedAt}
											onEndChange={setAtEnd}
											onStartReached={onLoadEarlier}
											startPlaceholder={
												<div className={`${styles.row} ${styles.loadingEarlier}`}>
													<Text className={styles.marker}>Loading earlier messages…</Text>
												</div>
											}
											footer={
												<>
													{/* The marker the compaction will leave, already in its place and saying that it is going on. */}
													{compacting && (
														<div className={styles.row}>
															<Marker active>
																<CompressIcon />
																Compacting context…
															</Marker>
														</div>
													)}
													<QueuedMessages
														queued={queued}
														reader={reader}
														folding={folding}
														onEdit={onEditQueued}
													/>
													{retrying && (
														<div className={styles.row}>
															<Retrying retry={retrying} />
														</div>
													)}
												</>
											}
										>
											{drawItem}
										</VirtualList>
									</Placed.Provider>
								</PersonNames.Provider>
							</CaughtUpAt.Provider>
						</Stack>
					</ScrollArea.Content>
				</ScrollArea.Viewport>
				{/* PORT: the installed Elanor's Scrollbar types do not declare `visibility` yet; passed by spread so the
				    runtime (which knows it) still gets it. */}
				<ScrollArea.Scrollbar {...{ visibility: "scrolling" }} className={styles.scrollbar}>
					<ScrollArea.Thumb />
				</ScrollArea.Scrollbar>
				{leaving && (
					<div className={styles.leaving} style={leaving} aria-hidden="true">
						<TranscriptSkeleton />
					</div>
				)}
				{/* Over the transcript's lower edge, in the middle of the column, while the reader is away from the end: back
			    to it, and to following the answer. Pressing it leaves the focus where it is (the composer: on a phone the
			    keyboard stays up). */}
				<div className={styles.toEnd} data-shown={atEnd && !holding ? undefined : ""}>
					<IconButton
						size="medium"
						hierarchy="secondary"
						aria-label="Scroll to the end"
						onPointerDown={(event) => event.preventDefault()}
						onClick={() => {
							setHolding(true);
							list.current?.scrollToEnd({ glide: true });
						}}
					>
						<ArrowDownwardIcon />
					</IconButton>
				</div>
				{quoting && <QuoteDock onQuote={quoting.selection} raised={!atEnd || holding} />}
			</ScrollArea.Root>
		</AgentTextMenu>
	);
});

/**
 * The menu of the agent's prose in the transcript (each text an `AgentText`, with its items), at a right click on it or
 * the keyboard's menu key, in place of the browser's. Off on a screen worked by touch alone, where the system's menu
 * stays the one at a long press (it has Copy), and quoting is the button docked over the transcript's lower edge
 * (`QuoteDock`).
 */
function AgentTextMenu({ children }: { children: ReactNode }) {
	return (
		<SelectionMenu.Root disabled={useTouchOnly()}>
			{children}
			<SelectionMenu.Portal>
				<SelectionMenu.Positioner>
					<SelectionMenu.Popup />
				</SelectionMenu.Positioner>
			</SelectionMenu.Portal>
		</SelectionMenu.Root>
	);
}

/**
 * On a screen worked by touch alone, the button quoting text selected in the agent's prose (`SelectionMenu.Bar`):
 * docked over the transcript's lower edge, in the middle of the column, where the button back to the end is, and
 * above that one while it shows (`raised`). Not by the selection: the system's menu goes above or below it as the
 * system decides, and would cover it.
 */
function QuoteDock({
	onQuote,
	raised,
}: {
	onQuote: (selection: SelectionMenu.SelectionMenuSelection) => void;
	raised: boolean;
}) {
	if (!useTouchOnly()) return null;
	return (
		<div className={styles.quoteDock} data-raised={raised ? "" : undefined}>
			<SelectionMenu.Bar>
				{(selection) => (
					// As a menu's item: the text's own colour, no icon (a tertiary button's is the link colour).
					<Button hierarchy="tertiary" className={styles.quoteButton} onClick={() => onQuote(selection)}>
						Quote selection
					</Button>
				)}
			</SelectionMenu.Bar>
		</div>
	);
}

/**
 * On a phone, above the views' tabs: the sessions list (menu), the session's title in the middle, cut short when long,
 * and a new session. The list is also a swipe away; this says where it is, and the title which session this is.
 */
// PORT: in the source this read the route itself (`useRoute`) and navigated (`navigate`); here the wiring layer says
// where the buttons go (`onSessions`, `onNewSession`; the latter absent on the new-session screen, where none shows).
export function PhoneHeader({
	title,
	onSessions,
	onNewSession,
}: {
	title: string;
	onSessions: () => void;
	onNewSession?: (() => void) | undefined;
}) {
	return (
		<header className={styles.phoneHeader}>
			<IconButton size="medium" aria-label="Sessions" onClick={onSessions}>
				<MenuIcon />
			</IconButton>
			<Heading level={1} size={6} className={styles.phoneTitle}>
				{title}
			</Heading>
			{/* None on the new-session screen: it is the one to write in. */}
			{onNewSession === undefined ? (
				<span aria-hidden="true" />
			) : (
				<IconButton size="medium" aria-label="New session" onClick={onNewSession}>
					<EditSquareIcon />
				</IconButton>
			)}
		</header>
	);
}
