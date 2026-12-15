// A person's comments on the version shown: the selection inside the document followed as a place in its Markdown
// (`useSelectedRange`), the form a comment is written in (`CommentForm`), and the comments not sent yet with Send
// (`CommentsPanel`), which delivers them all to the session's agent as the person's input (`send`, as a widget's
// `pi.send`). The comments are a stored draft per document (`comment-drafts.ts`), on one version at a time.

import { Button, IconButton, Text, TextArea } from "@earendil-works/elanor-react";
import { uuidv7 } from "@earendil-works/p4/v1";
import { type Access, CloseIcon, ErrorLine, useAction, useMessages } from "@earendil-works/p4/v1/web";
import { type RefObject, useEffect, useState } from "react";
import type { DraftComment, DraftComments } from "./comment-drafts.ts";
import { COMMENT_MAX, type DocumentKind } from "./contract.ts";
import styles from "./documents.module.css";
import { messages } from "./messages.ts";
import { type SourceRange, sourceRange } from "./source-range.ts";

/** How much of a comment's selected words its row and form show. */
const EXCERPT = 160;

/**
 * The person's selection inside `content`, the drawn version of `markdown`, as a place in the Markdown; `undefined`
 * while nothing is selected there.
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
		return () => {
			page.removeEventListener("selectionchange", changed);
			setRange(undefined);
		};
	}, [content, markdown]);
	return range;
}

/** `drafts` without `gone` (each the same object as one of them): `null` once none is left. */
function without(drafts: DraftComments | null, gone: readonly DraftComment[]): DraftComments | null {
	if (drafts === null) return null;
	const comments = drafts.comments.filter((comment) => !gone.includes(comment));
	return comments.length === 0 ? null : { version: drafts.version, comments };
}

/** The start of `words` for a row: at most `EXCERPT` characters. */
function excerpt(words: string): string {
	return words.length > EXCERPT ? `${words.slice(0, EXCERPT)}…` : words;
}

/** The form a comment on `range` is written in: its words quoted, Add (off while blank) and Cancel. */
export function CommentForm({
	range,
	onAdd,
	onCancel,
}: {
	readonly range: SourceRange;
	readonly onAdd: (text: string) => void;
	readonly onCancel: () => void;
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
				<Button density="compact" hierarchy="tertiary" onClick={onCancel}>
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
		</div>
	);
}

/**
 * The comments not sent yet: each with its words and what it says, removable; Send delivers them all to the session's
 * agent and clears them, Clear drops them. `drawn` is the version shown, to say when they are on another.
 */
export function CommentsPanel({
	drafts,
	drawn,
	read,
	onChange,
}: {
	readonly drafts: DraftComments;
	readonly drawn: number;
	readonly read: Access<typeof DocumentKind.contract, "read">;
	readonly onChange: (next: (now: DraftComments | null) => DraftComments | null) => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(read);
	const remove = (gone: DraftComment) => onChange((now) => without(now, [gone]));
	const send = async () => {
		const sending = drafts.comments;
		const comments = sending.map(({ start, end, text }) => ({ start, end, text }));
		const sent = await action.run((ctx) =>
			read.send({ version: drafts.version, comments, requestId: uuidv7() }, ctx),
		);
		// Only those it sent: one written while it was out stays.
		if (sent.kind === "done") onChange((now) => without(now, sending));
	};
	return (
		<section className={styles.panel} data-markdown-documents-comments={drafts.comments.length}>
			<Text className={styles.faded}>
				{drafts.version === drawn
					? t("comments", drafts.comments.length)
					: t("otherVersion", drafts.comments.length, drafts.version)}
			</Text>
			<ul className={styles.drafts}>
				{drafts.comments.map((comment, index) => (
					<li
						className={styles.draft}
						data-markdown-documents-draft={index}
						key={`${comment.start}:${comment.end}:${index}`}
					>
						<div className={styles.draftBody}>
							<Text className={styles.quote}>{excerpt(comment.selected)}</Text>
							<Text>{comment.text}</Text>
						</div>
						<IconButton
							aria-label={t("remove")}
							data-markdown-documents-draft-remove={index}
							density="default"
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
					data-markdown-documents-comments-clear=""
					density="compact"
					disabled={action.pending}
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
		</section>
	);
}
