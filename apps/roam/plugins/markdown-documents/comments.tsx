// A person's comments on a document: the selection inside the rendered text followed as a place in its Markdown
// (`useSelectedRange`), the form a comment is written in (`CommentForm`), and the comments not sent yet with Send
// (`CommentsPanel`), which delivers them all to the session's agent as the person's input (`send`, as a widget's
// `pi.send`), each quoting the live text its anchor names at the send. The comments are a stored draft per document
// (`comment-drafts.ts`), each anchored to the live text (`placed-comments.ts`: one whose text was deleted says so).

import { Button, IconButton, Text, TextArea } from "@earendil-works/elanor-react";
import { type Context, isChordError, thingsMessages } from "@earendil-works/pi-roam/v1";
import { type Access, CloseIcon, ErrorLine, messageOf, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useEffect, useState } from "react";
import { type DraftComment, type DraftComments, draftsOf } from "./comment-drafts.ts";
import { COMMENT_MAX, type DocumentComment, type DocumentKind } from "./contract.ts";
import styles from "./documents.module.css";
import type { OpenText } from "./live-text.ts";
import { messages } from "./messages.ts";
import { committedAnchorOf, type Placement, textOnce } from "./placed-comments.ts";
import { type SourceRange, sourceRange } from "./source-range.ts";

/** How much of a comment's selected words its row and form show. */
const EXCERPT = 160;

/**
 * The person's selection inside `content`, `markdown` rendered, as a place in the Markdown; `undefined` while nothing
 * is selected there.
 */
export function useSelectedRange(
	content: RefObject<HTMLElement | null>,
	markdown: string | undefined,
): SourceRange | undefined {
	const [range, setRange] = useState<SourceRange>();
	useEffect(() => {
		const element = content.current;
		if (element === null || markdown === undefined) return;
		const page = element.ownerDocument;
		const changed = () => {
			const selection = page.getSelection();
			const next = selection === null ? undefined : sourceRange(element, selection, markdown);
			// Field by field: a selection grown by a character elsewhere renders nothing.
			setRange((now) =>
				now?.start === next?.start && now?.end === next?.end && now?.selected === next?.selected ? now : next,
			);
		};
		page.addEventListener("selectionchange", changed);
		// A text drawn anew under a selection (another's typing) moves its place in the Markdown: read it again now.
		changed();
		return () => {
			page.removeEventListener("selectionchange", changed);
			setRange(undefined);
		};
	}, [content, markdown]);
	return range;
}

/**
 * `drafts` without `gone` (each the same object as one of them), a send of their own (a new request id); `null` once
 * none is left.
 */
function without(drafts: DraftComments | null, gone: readonly DraftComment[]): DraftComments | null {
	if (drafts === null) return null;
	return draftsOf(drafts.comments.filter((comment) => !gone.includes(comment)));
}

/**
 * Each comment's row key: `keys`' own (its words and what it says), with how many alike came before it where the same
 * comment is there twice (a list's rows keep their elements by key, never by index).
 */
export function rowKeys(keys: readonly string[]): string[] {
	const seen = new Map<string, number>();
	return keys.map((key) => {
		const before = seen.get(key) ?? 0;
		seen.set(key, before + 1);
		return `${key}:${before}`;
	});
}

/** The start of `words` for a row: at most `EXCERPT` code units, never between a surrogate pair's halves. */
function excerpt(words: string): string {
	if (words.length <= EXCERPT) return words;
	const low = words.charCodeAt(EXCERPT);
	return `${words.slice(0, low >= 0xdc00 && low <= 0xdfff ? EXCERPT - 1 : EXCERPT)}…`;
}

/**
 * The form a comment on `range` is written in: its words quoted, Add (off while blank) and Cancel, and why it couldn't
 * be added (`refused`), its words kept.
 */
export function CommentForm({
	range,
	onAdd,
	onCancel,
	refused,
}: {
	readonly range: SourceRange;
	readonly onAdd: (text: string) => void;
	readonly onCancel: () => void;
	readonly refused: string | undefined;
}) {
	const { t } = useMessages(messages);
	const [text, setText] = useState("");
	const blank = text.trim() === "";
	return (
		<div className={styles.form} data-markdown-documents-comment-form="">
			<Text className={styles.quote} data-markdown-documents-quote="">
				{excerpt(range.selected)}
			</Text>
			<TextArea
				aria-label={t("commentLabel")}
				autoFocus
				data-markdown-documents-comment-text=""
				maxLength={COMMENT_MAX}
				onValueChange={(value: string) => setText(value)}
				placeholder={t("commentLabel")}
				value={text}
			/>
			<div className={styles.actions}>
				<Button className={styles.quiet} density="compact" hierarchy="tertiary" onClick={onCancel}>
					{t("cancel")}
				</Button>
				<Button
					data-markdown-documents-comment-add=""
					density="compact"
					disabled={blank}
					onClick={() => onAdd(text.trim())}
				>
					{t("add")}
				</Button>
			</div>
			<ErrorLine text={refused} />
		</div>
	);
}

/**
 * The comments not sent yet: each with its words (or that they were deleted) and what it says, removable; Send delivers
 * them all to the session's agent with their request id (a retry of the same comments is placed once) and clears those
 * it sent, Clear drops them. `placements` are where they are in the live text now; `unsaved`, that storage kept no copy
 * of them.
 */
export function CommentsPanel({
	drafts,
	current,
	placements,
	session,
	read,
	onChange,
	unsaved,
}: {
	readonly drafts: DraftComments;
	/** The comments as the slot holds them now (another pane, the anchors kept meanwhile). */
	readonly current: () => DraftComments | null;
	readonly placements: readonly Placement[];
	readonly session: OpenText["session"];
	readonly read: Access<typeof DocumentKind.contract, "read">;
	readonly onChange: (next: (now: DraftComments | null) => DraftComments | null) => void;
	readonly unsaved: boolean;
}) {
	const { t } = useMessages(messages);
	const action = useAction(read);
	const keys = rowKeys(drafts.comments.map(({ selected, text }) => `${selected}\n${text}`));
	// While a send of them is out (here or before a reload), the comments don't change: only Send again, the same send.
	const frozen = drafts.sending || action.pending;
	const remove = (gone: DraftComment) => onChange((now) => without(now, [gone]));
	const send = async () => {
		const { requestId } = drafts;
		onChange((now) => (now?.requestId === requestId ? { ...now, sending: true } : now));
		const sent = await action.run((ctx) => sentComments(read, session, drafts, current, ctx));
		// These comments, as they were sent (nothing changes them while it is out but their anchors named anew): placed,
		// they go; refused, they stay to change.
		onChange((now) =>
			now?.requestId !== requestId ? now : sent.kind === "done" ? null : { ...now, sending: false },
		);
	};
	return (
		<section className={styles.panel} data-markdown-documents-comments={drafts.comments.length}>
			<Text className={styles.faded}>{t("comments", drafts.comments.length)}</Text>
			<ul className={styles.drafts}>
				{drafts.comments.map((comment, index) => (
					<li className={styles.draft} data-markdown-documents-draft={index} key={keys[index]}>
						<div className={styles.draftBody}>
							<Text className={styles.quote}>{excerpt(comment.selected)}</Text>
							{placements[index]?.kind === "deleted" ? (
								<Text className={styles.faded} data-markdown-documents-draft-deleted="">
									{t("deleted")}
								</Text>
							) : null}
							<Text>{comment.text}</Text>
						</div>
						<IconButton
							aria-label={t("remove")}
							data-markdown-documents-draft-remove={index}
							density="default"
							disabled={frozen}
							hierarchy="tertiary"
							onClick={() => remove(comment)}
						>
							<CloseIcon />
						</IconButton>
					</li>
				))}
			</ul>
			<div className={styles.actions}>
				<Button
					className={styles.quiet}
					data-markdown-documents-comments-clear=""
					density="compact"
					disabled={frozen}
					hierarchy="tertiary"
					onClick={() => onChange(() => null)}
				>
					{t("clear")}
				</Button>
				<Button
					data-markdown-documents-comments-send=""
					density="compact"
					disabled={action.pending}
					onClick={() => void send()}
				>
					{t("send")}
				</Button>
			</div>
			<ErrorLine text={action.error} />
			{unsaved ? <Text className={styles.faded}>{t("unsaved")}</Text> : null}
		</section>
	);
}

/**
 * Sends the comments of `drafts`' request through `read` once the person's own edits are the owner's (an anchor names
 * only characters the owner has). The comments are read again then (`current`, the slot): while the flush waited their
 * anchors may have been named anew or found deleted (`null`) under the same request; where the slot holds that request
 * no more (cleared or replaced in another pane meanwhile), they go as clicked: the person pressed Send, and the request
 * id places a retry, or a send of the same comments from the other pane, once. Each is placed in the committed text
 * (`committedOf`). Refused because the owner folded the text's ids before this page saw it (`textMoved`, and only then),
 * they are read and placed again and sent once more, when that names them otherwise: the fold's row came before the
 * refusal. Any other refusal is the person's to read.
 */
async function sentComments(
	read: Access<typeof DocumentKind.contract, "read">,
	session: OpenText["session"],
	drafts: DraftComments,
	current: () => DraftComments | null,
	ctx: Context,
): Promise<null> {
	await session.flush();
	const placed = () => {
		const now = current();
		return committedOf(session, now?.requestId === drafts.requestId ? now : drafts);
	};
	const first = placed();
	try {
		return await read.send({ comments: first, requestId: drafts.requestId }, ctx);
	} catch (error) {
		if (!isTextMoved(error)) throw error;
		const again = placed();
		if (sameAnchors(first, again)) throw error;
		return read.send({ comments: again, requestId: drafts.requestId }, ctx);
	}
}

/** `drafts`' comments as a send takes them: each anchored as the committed text names it (`committedAnchorOf`). */
function committedOf(session: OpenText["session"], drafts: DraftComments): DocumentComment[] {
	const text = textOnce(session.text);
	return drafts.comments.map((comment) => {
		const anchor = committedAnchorOf(session, comment, text);
		// Every character of it deleted in the committed text: it goes without an anchor.
		if (anchor === null) return { text: comment.text };
		// Not to be told yet (typing since the flush): the anchor kept, which the owner quotes as it has it.
		if (anchor === undefined)
			return comment.anchor === null ? { text: comment.text } : { anchor: comment.anchor, text: comment.text };
		return { anchor, text: comment.text };
	});
}

/** Whether `a` and `b` anchor each comment on the same anchor object (none on none). */
function sameAnchors(a: readonly DocumentComment[], b: readonly DocumentComment[]): boolean {
	return a.length === b.length && a.every((comment, index) => comment.anchor === b[index]!.anchor);
}

/** Whether `error` is the text's refusal of an anchor of a lineage it has left (`textMoved`, the things layer's words). */
function isTextMoved(error: unknown): boolean {
	if (!isChordError(error) || error.code !== "invalid") return false;
	const message = messageOf(error);
	return message?.namespace === thingsMessages.namespace && message.key === "textMoved";
}
