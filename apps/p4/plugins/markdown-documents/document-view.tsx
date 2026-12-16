// The document kind's view: the document's live text, read or edited, as one toggle (`DocumentEditing`). Read, it is
// rendered (Elanor's Markdown: raw HTML shows as text, only web and mail addresses become links) and follows the text
// as others write, the reader's place kept (`reading-place.ts`); for a writer, Edit opens the text in the live editor
// (`TextEditor`: everyone's typing and cursors at once), and Done goes back once every edit made is the owner's
// (`session.flush()`). Every edit is kept as it is made: there is no Save.
//
// Text selected in the rendered text gets Comment; the comments not sent yet are listed above it in both modes, their
// words highlighted while read (`comments.tsx`). Each of Elanor's blocks is drawn after a hidden marker with its place
// in the Markdown (`source-range.ts`), which is how a selection becomes a place in the Markdown, and that place an
// anchor in the live text (`rendered-text.ts`: the renderer reads `\r\n` as `\n`), which moves with the edits.

import { MarkdownBlock, MarkdownRoot, useMarkdownBlocks } from "@earendil-works/elanor-markdown/react";
import { Button, Text } from "@earendil-works/elanor-react";
import type { TextAnchor } from "@earendil-works/p4/v1";
import {
	type Access,
	ErrorLine,
	slotOf,
	TextEditor,
	type ThingViewProps,
	useAction,
	useCollabText,
	useErrorText,
	useHost,
	useMessages,
	usePageSlot,
} from "@earendil-works/p4/v1/web";
import {
	memo,
	type ReactNode,
	type RefObject,
	useDeferredValue,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { CommentDrafts, type DraftComments, draftsOf } from "./comment-drafts.ts";
import { CommentForm, CommentsPanel, useSelectedRange } from "./comments.tsx";
import { COMMENTS_MAX, type DocumentId, type DocumentKind, DocumentText } from "./contract.ts";
import styles from "./documents.module.css";
import { DocumentEditing } from "./editing.ts";
import { type Mark, useCommentHighlights } from "./highlights.ts";
import { type OpenText, type Shown, useShownText } from "./live-text.ts";
import { messages } from "./messages.ts";
import { type Placement, usePlacedComments } from "./placed-comments.ts";
import { useReadingPlace } from "./reading-place.ts";
import { type RenderedText, renderedText } from "./rendered-text.ts";
import { BLOCK, BLOCK_END, type SourceRange } from "./source-range.ts";

/** What the view reads in the hold's first answer: nothing; the text opens as a session of its own. */
export const DOCUMENT_READ = [] as const;

/** A document's Read and Write, as the view acts on them. */
type Read = Access<typeof DocumentKind.contract, "read">;
type Write = Access<typeof DocumentKind.contract, "write">;

/** The document view (`DocumentView`). */
export function DocumentScreen({ thing, held }: ThingViewProps<typeof DocumentKind, typeof DOCUMENT_READ>) {
	const text = useCollabText(DocumentText, held.can.read, held.can.write);
	const errorText = useErrorText();
	const read = held.can.read;
	// Read gives every reader a view; a hold let in without it (none today) shows nothing.
	if (read === undefined) return null;
	switch (text.kind) {
		case "none":
		case "loading":
			return null;
		case "failed":
			return <ErrorLine text={errorText(text.error)} />;
		case "open":
			return <Document document={thing} read={read} text={text} write={held.can.write} />;
	}
}

/** The open document: read or edited, the comments not sent yet above it in both modes. */
function Document({
	document,
	read,
	write,
	text,
}: {
	readonly document: DocumentId;
	readonly read: Read;
	readonly write: Write | undefined;
	readonly text: OpenText;
}) {
	const { session, writable } = text;
	const host = useHost();
	// Every change of the text renders the view once: the comments' places and the rendered text follow it.
	const shown = useShownText(session);
	const [editing] = usePageSlot(DocumentEditing, document);
	const modes = useMemo(() => slotOf(host, DocumentEditing, document), [host, document]);
	const [comments] = usePageSlot(CommentDrafts, document);
	const commentSlot = useMemo(() => slotOf(host, CommentDrafts, document), [host, document]);
	const placements = usePlacedComments(session, shown, comments, commentSlot);
	// The last write of the comments to browser storage failed: they last only as long as the page.
	const [unsaved, setUnsaved] = useState(false);
	const change = (next: (now: DraftComments | null) => DraftComments | null) =>
		setUnsaved(!commentSlot.set(next(commentSlot.read())));
	const panel =
		comments === null ? null : (
			<CommentsPanel
				current={commentSlot.read}
				drafts={comments}
				onChange={change}
				placements={placements}
				read={read}
				session={session}
				unsaved={unsaved}
			/>
		);
	// Write withdrawn while editing reads the text again; the mode is kept for when it comes back.
	if (editing && writable && write !== undefined)
		return <Editing onDone={() => modes.set(false)} panel={panel} text={text} write={write} />;
	return (
		<Reader
			comments={comments}
			onChange={change}
			onEdit={writable ? () => modes.set(true) : undefined}
			panel={panel}
			placements={placements}
			session={session}
			shown={shown}
		/>
	);
}

/** A comment being written: its anchor in the live text and its place in the Markdown drawn when it was started. */
type Writing = { readonly anchor: TextAnchor; readonly range: SourceRange };

/** The live text rendered, Comment on a selection, Edit for a writer (`onEdit`). */
function Reader({
	session,
	shown,
	comments,
	placements,
	panel,
	onChange,
	onEdit,
}: {
	readonly session: OpenText["session"];
	readonly shown: Shown;
	readonly comments: DraftComments | null;
	readonly placements: readonly Placement[];
	readonly panel: ReactNode;
	readonly onChange: (next: (now: DraftComments | null) => DraftComments | null) => void;
	readonly onEdit: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	// A run of changes (another's typing on a long text) renders the text once it settles, not at each.
	const settled = useDeferredValue(shown);
	const latest = useMemo(() => renderedText(settled.text.toString()), [settled]);
	// What is drawn: the text before `latest` for one layout, so the reader's place is noted on it first.
	const [drawn, setDrawn] = useState(latest);
	const reading = drawn !== latest;
	const content = useRef<HTMLDivElement>(null);
	useReadingPlace(content, drawn.markdown, reading);
	useLayoutEffect(() => {
		if (reading) setDrawn(latest);
	}, [reading, latest]);
	const selected = useSelectedRange(content, reading ? undefined : drawn.markdown);
	const [writing, setWriting] = useState<Writing>();
	// Comments go on the text drawn only while it is the session's text now (its offsets are the anchor's), at most what
	// one send carries, none while a send of them is out.
	const takes = (now: DraftComments | null) => now === null || (!now.sending && now.comments.length < COMMENTS_MAX);
	const current = !reading && settled === shown;
	const commentable = current && selected !== undefined && writing === undefined && takes(comments);
	// Whether the comment being written couldn't be added (the comments changed in another pane meanwhile).
	const [refusedAdd, setRefusedAdd] = useState(false);
	const start = (range: SourceRange) =>
		setWriting({ anchor: session.anchor(drawn.source(range.start), drawn.source(range.end)), range });
	const add = ({ anchor, range }: Writing, words: string) => {
		// To the comments as they are now (another pane may have changed them): where they can't take it, the form stays
		// with its words and says why, and the comments stay as they are.
		let added = false;
		onChange((now) => {
			if (!takes(now)) return now;
			added = true;
			const comment = { anchor, selected: range.selected, text: words };
			return draftsOf([...(now?.comments ?? []), comment]);
		});
		setRefusedAdd(!added);
		if (!added) return;
		setWriting(undefined);
		content.current?.ownerDocument.getSelection()?.removeAllRanges();
	};
	const marks = useMemo(() => marksOf(comments, placements, drawn), [comments, placements, drawn]);
	return (
		<div
			className={styles.view}
			data-markdown-documents-selected={selected === undefined ? undefined : ""}
			data-markdown-documents-view=""
		>
			<div className={styles.bar}>
				{commentable ? (
					<Button
						className={styles.end}
						data-markdown-documents-comment=""
						density="compact"
						hierarchy="secondary"
						onClick={() => start(selected)}
						// The selection stays while the button is pressed: a press would collapse it first.
						onMouseDown={keepSelection}
						onPointerDown={keepSelection}
					>
						{t("comment")}
					</Button>
				) : null}
				{onEdit === undefined ? null : (
					<Button
						className={commentable ? undefined : styles.end}
						data-markdown-documents-edit=""
						density="compact"
						hierarchy="secondary"
						onClick={onEdit}
					>
						{t("edit")}
					</Button>
				)}
			</div>
			{writing === undefined ? null : (
				<CommentForm
					onAdd={(words) => add(writing, words)}
					onCancel={() => {
						setRefusedAdd(false);
						setWriting(undefined);
					}}
					range={writing.range}
					refused={refusedAdd ? t("cannotAdd") : undefined}
				/>
			)}
			{panel}
			<Body content={content} drawn={drawn} marks={marks} reading={reading} />
		</div>
	);
}

/** Keeps the page's selection as a control is pressed. */
function keepSelection(event: { preventDefault(): void }): void {
	event.preventDefault();
}

/** The comments placed in the live text, as highlighted in `drawn`: their places in its Markdown. */
function marksOf(
	comments: DraftComments | null,
	placements: readonly Placement[],
	drawn: RenderedText,
): readonly Mark[] {
	if (comments === null) return NO_MARKS;
	return comments.comments.flatMap(({ selected }, index) => {
		const placement = placements[index];
		if (placement?.kind !== "range") return [];
		return [{ start: drawn.rendered(placement.from), end: drawn.rendered(placement.to), selected }];
	});
}

/** No comments highlighted: one array, so the highlights' effect keyed on it runs only when they change. */
const NO_MARKS: readonly Mark[] = [];

/** The text drawn into `content`: its Markdown rendered, the words of the comments not sent yet highlighted. */
function Body({
	drawn,
	reading,
	content,
	marks,
}: {
	readonly drawn: RenderedText;
	readonly reading: boolean;
	readonly content: RefObject<HTMLDivElement | null>;
	readonly marks: readonly Mark[];
}) {
	const { t } = useMessages(messages);
	useCommentHighlights(content, marks, drawn.markdown);
	return (
		<div aria-busy={reading} className={styles.text} data-markdown-documents-text="" data-selectable="" ref={content}>
			{drawn.markdown === "" ? (
				<Text className={styles.faded}>{t("empty")}</Text>
			) : (
				<Blocks markdown={drawn.markdown} />
			)}
		</div>
	);
}

/**
 * `markdown` rendered with Elanor's blocks, each after a hidden marker with its place in the Markdown: the blocks'
 * sources add up to the text, so a block's place is its `start` and its source's length. Memoized: a selection's
 * change renders the reader, never the blocks.
 */
const Blocks = memo(function Blocks({ markdown }: { readonly markdown: string }) {
	const { settled, open } = useMarkdownBlocks(markdown);
	return (
		<MarkdownRoot>
			{[...settled, ...open].flatMap((block) => [
				<span
					hidden
					key={`at:${block.start}`}
					{...{ [BLOCK]: block.start, [BLOCK_END]: block.start + block.source.length }}
				/>,
				<MarkdownBlock block={block} key={block.start} />,
			])}
		</MarkdownRoot>
	);
});

/**
 * The live editor over the text, the comments not sent yet above it, and Done: back to reading once every edit made is
 * the owner's (an edit refused for good says why under the editor, taken back, and Done stays).
 */
function Editing({
	text,
	write,
	panel,
	onDone,
}: {
	readonly text: OpenText;
	readonly write: Write;
	readonly panel: ReactNode;
	readonly onDone: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(write);
	// The refusal's words show under the editor (`TextEditor`): the action's error would say them twice.
	const done = async () => {
		if ((await action.run(() => text.session.flush())).kind === "done") onDone();
	};
	return (
		<div className={styles.view} data-markdown-documents-editing="">
			<div className={styles.bar}>
				<Button
					className={styles.end}
					data-markdown-documents-done=""
					density="compact"
					disabled={action.pending}
					onClick={() => void done()}
				>
					{t("done")}
				</Button>
			</div>
			{panel}
			<TextEditor className={styles.source} label={t("source")} language="markdown" text={text} />
		</div>
	);
}
