// A review's threads as the diff shows them (`ThreadCard`, Elanor's file card) and the form a comment is written in
// (`CommentForm`). A thread is its first comment and its replies: each says who wrote it (a person by name, "You" for
// the reader, the agent), its state (a draft until its person sends it, resolved) and what it says, as Markdown. Its
// author edits and removes it; anyone present replies, resolves and opens it again.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, FileCard, IconButton, Text, TextArea } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/pi-roam/v1";
import {
	CheckIcon,
	DeleteIcon,
	EditIcon,
	ErrorLine,
	PersonIcon,
	type PlainAccess,
	ReplyIcon,
	SmartToyIcon,
	UndoIcon,
	useAction,
	useMe,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { createContext, memo, use, useCallback, useRef, useState } from "react";
import type { Thread } from "./anchors.ts";
import { COMMENT_MAX, type Comment, type CommentId, type Vcs } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./vcs.module.css";

/** The review's methods as a page calls them. */
export type Review = PlainAccess<typeof Vcs>;

/** Disable actions, not the editor: making its ancestors inert would blur it on every background refresh. */
export const StaleReview = createContext(false);

/**
 * Where a thread shows apart from its lines: `outdated`, its file is in the diff but its lines are not any more;
 * `elsewhere`, its file is not in the range shown.
 */
export type Apart = "outdated" | "elsewhere";

/**
 * A thread under the lines it is on (see the file's head), or `apart` from them, saying where they were: Elanor's
 * `FileCard`, its header the thread's first comment (who, which lines, when, its state) with Reply, Resolve and its
 * author's Edit and Remove, its media the comment, its replies and the reply being written.
 */
export const ThreadCard = memo(function ThreadCard({
	thread,
	review,
	apart,
}: {
	readonly thread: Thread;
	readonly review: Review;
	readonly apart?: Apart;
}) {
	const { t } = useMessages(messages);
	const linesText = useLinesText();
	const action = useAction(review);
	const stale = use(StaleReview);
	const [replying, setReplying] = useState(false);
	const [editing, setEditing] = useState(false);
	const { start, replies } = thread;
	const resolved = start.state === "resolved";
	const author = useAuthor(start);
	const where = linesText(start.anchor.line, start.anchor.endLine);
	const state =
		start.state === "draft"
			? t("draft")
			: resolved
				? t("resolved")
				: apart === "outdated"
					? t("outdated")
					: undefined;
	return (
		<FileCard.Root
			className={styles.thread}
			data-author={start.author.kind}
			data-resolved={resolved || undefined}
			data-state={start.state}
			data-vcs-thread={start.comment}
			defaultExpanded={!resolved}
		>
			<FileCard.Icon>{start.author.kind === "agent" ? <SmartToyIcon /> : <PersonIcon />}</FileCard.Icon>
			<FileCard.Title>{author.name}</FileCard.Title>
			<FileCard.Description>
				{apart === "elsewhere" ? `${start.anchor.path} · ${where}` : where} · <TimeAgo at={start.at} />
				{state === undefined ? null : ` · ${state}`}
			</FileCard.Description>
			<FileCard.Actions>
				<IconButton
					aria-label={t("reply")}
					data-vcs-reply=""
					disabled={stale}
					density="default"
					hierarchy="tertiary"
					onClick={() => setReplying(true)}
				>
					<ReplyIcon />
				</IconButton>
				{start.state === "draft" ? null : (
					<IconButton
						aria-label={resolved ? t("reopen") : t("resolve")}
						data-vcs-resolve={resolved ? "reopen" : "resolve"}
						density="default"
						disabled={stale || action.pending}
						hierarchy="tertiary"
						onClick={() =>
							void action.run((ctx) => review.resolve({ comment: start.comment, resolved: !resolved }, ctx))
						}
					>
						{resolved ? <UndoIcon /> : <CheckIcon />}
					</IconButton>
				)}
				{author.mine ? <OwnActions comment={start} onEdit={() => setEditing(true)} review={review} /> : null}
			</FileCard.Actions>
			<FileCard.Media showLessLabel={t("showLess")} showMoreLabel={t("showMore")}>
				<div className={styles.threadBody}>
					{apart !== undefined && start.anchor.quote.length > 0 ? (
						<pre className={styles.quote}>{dedented(start.anchor.quote)}</pre>
					) : null}
					<CommentText comment={start} editing={editing} onDone={() => setEditing(false)} review={review} />
					{replies.map((reply) => (
						<Reply comment={reply} key={reply.comment} review={review} />
					))}
					{replying ? (
						<CommentForm
							label={t("replyLabel")}
							review={review}
							onClose={() => setReplying(false)}
							onSave={(body, ctx) => review.reply({ comment: start.comment, body }, ctx)}
						/>
					) : null}
					<ErrorLine text={action.error} />
				</div>
			</FileCard.Media>
		</FileCard.Root>
	);
});

/** Who wrote `comment` as the reader reads it ("You", their name, the agent), and whether it is the reader. */
function useAuthor(comment: Comment): { readonly name: string; readonly mine: boolean } {
	const { t } = useMessages(messages);
	const me = useMe();
	const { author } = comment;
	const mine = me?.kind === "person" && author.kind === "person" && author.person === me.person;
	return { name: author.kind === "agent" ? t("agent") : mine ? t("you") : comment.authorName, mine };
}

/** The author's Edit and Remove of `comment`, as the card's icon buttons. */
function OwnActions({
	comment,
	review,
	onEdit,
}: {
	readonly comment: Comment;
	readonly review: Review;
	readonly onEdit: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(review);
	const stale = use(StaleReview);
	return (
		<>
			<IconButton
				aria-label={t("edit")}
				data-vcs-edit=""
				disabled={stale}
				density="default"
				hierarchy="tertiary"
				onClick={onEdit}
			>
				<EditIcon />
			</IconButton>
			<IconButton
				aria-label={t("remove")}
				data-vcs-remove=""
				density="default"
				disabled={stale || action.pending}
				hierarchy="tertiary"
				onClick={() => void action.run((ctx) => review.remove({ comment: comment.comment }, ctx))}
			>
				<DeleteIcon />
			</IconButton>
		</>
	);
}

/** What a comment says, as Markdown, or the form that edits it. */
function CommentText({
	comment,
	review,
	editing,
	onDone,
}: {
	readonly comment: Comment;
	readonly review: Review;
	readonly editing: boolean;
	readonly onDone: () => void;
}) {
	const { t } = useMessages(messages);
	if (editing)
		return (
			<CommentForm
				initial={comment.body}
				label={t("commentLabel")}
				review={review}
				onClose={onDone}
				onSave={(body, ctx) => review.edit({ comment: comment.comment, body }, ctx)}
			/>
		);
	return (
		<div className={styles.commentBody} data-vcs-comment={comment.comment}>
			<Markdown text={comment.body} />
		</div>
	);
}

/** A reply in a thread: a line saying who and when (a draft marked), its author's Edit and Remove, what it says. */
const Reply = memo(function Reply({ comment, review }: { readonly comment: Comment; readonly review: Review }) {
	const { t } = useMessages(messages);
	const author = useAuthor(comment);
	const [editing, setEditing] = useState(false);
	return (
		<article className={styles.reply} data-author={comment.author.kind} data-state={comment.state}>
			<header className={styles.replyHead}>
				<span aria-hidden="true" className={styles.replyIcon}>
					{comment.author.kind === "agent" ? <SmartToyIcon /> : <PersonIcon />}
				</span>
				<Text className={styles.replyAuthor}>{author.name}</Text>
				<Text className={styles.replyMeta}>
					<TimeAgo at={comment.at} />
					{comment.state === "draft" ? ` · ${t("draft")}` : null}
				</Text>
				{author.mine && !editing ? (
					<span className={styles.replyTools}>
						<OwnActions comment={comment} onEdit={() => setEditing(true)} review={review} />
					</span>
				) : null}
			</header>
			<CommentText comment={comment} editing={editing} onDone={() => setEditing(false)} review={review} />
		</article>
	);
});

/** `lines` as one text, the indent they share taken off: a quote reads as the code it is from, at its left edge. */
export function dedented(lines: readonly string[]): string {
	const indents = lines.filter((line) => line.trim() !== "").map((line) => /^[\t ]*/.exec(line)![0]);
	let shared = indents[0] ?? "";
	for (const indent of indents) {
		let common = 0;
		while (common < shared.length && shared[common] === indent[common]) common++;
		shared = shared.slice(0, common);
	}
	return lines.map((line) => (line.startsWith(shared) ? line.slice(shared.length) : line.trimStart())).join("\n");
}

/** How lines are named: "line 12" or "lines 12–14". */
export function useLinesText(): (line: number, endLine: number) => string {
	const { t } = useMessages(messages);
	return useCallback((line, endLine) => (endLine > line ? t("lineSpan", line, endLine) : t("lineOne", line)), [t]);
}

/**
 * Each opening owns its text, pending save and refusal. Cancel closes just this opening;
 * an outstanding save can finish but must not close a later one.
 */
export function CommentForm({
	label,
	initial = "",
	heading,
	review,
	onSave,
	onClose,
}: {
	readonly label: string;
	readonly initial?: string;
	readonly heading?: string;
	readonly review: Review;
	readonly onSave: ((body: string, ctx: Context) => Promise<{ comment: CommentId } | null>) | undefined;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const [text, setText] = useState(initial);
	const action = useAction(review);
	const stale = use(StaleReview);
	const cancelled = useRef(false);
	const cancel = () => {
		cancelled.current = true;
		onClose();
	};
	const save = async () => {
		if (stale || !onSave) return;
		const done = await action.run((ctx) => onSave(text.trim(), ctx));
		if (done.kind === "done" && !cancelled.current) onClose();
	};
	return (
		<div className={styles.form} data-vcs-comment-form="">
			{heading === undefined ? null : <Text className={styles.formHeading}>{heading}</Text>}
			<TextArea
				aria-label={label}
				autoFocus
				data-vcs-comment-text=""
				maxLength={COMMENT_MAX}
				onValueChange={(value: string) => setText(value)}
				placeholder={label}
				value={text}
			/>
			<div className={styles.formActions}>
				<Button className={styles.cancel} disabled={stale} density="compact" hierarchy="tertiary" onClick={cancel}>
					{t("cancel")}
				</Button>
				<Button
					data-vcs-comment-save=""
					density="compact"
					disabled={stale || !onSave || action.pending || !text.trim()}
					onClick={() => void save()}
				>
					{t("save")}
				</Button>
			</div>
			<ErrorLine text={action.error} />
		</div>
	);
}
