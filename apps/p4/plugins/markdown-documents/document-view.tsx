// The document kind's view: a version rendered (Elanor's Markdown: raw HTML shows as text, only web and mail addresses
// become links), under a bar that steps through the versions; for a writer on the newest version, Edit opens its
// Markdown in a text area, and Save writes the next version from the version the edit started from (`base`), refused
// when another was written meanwhile. The edit is a stored draft (`draft.ts`): a switch of tabs or a reload finds it.
//
// Text selected in the version shown gets Comment; the comments not sent yet are listed above it, their words
// highlighted, until Send (`comments.tsx`). Each of Elanor's blocks is drawn after a hidden marker with its place in
// the Markdown (`source-range.ts`), which is how a selection becomes a place in the Markdown.

import { MarkdownBlock, MarkdownRoot, useMarkdownBlocks } from "@earendil-works/elanor-markdown/react";
import { Button, IconButton, Text, TextArea } from "@earendil-works/elanor-react";
import {
	type Access,
	ChevronLeftIcon,
	ChevronRightIcon,
	ErrorLine,
	slotOf,
	type ThingViewProps,
	useAction,
	useHost,
	useMessages,
	usePageSlot,
} from "@earendil-works/p4/v1/web";
import { type RefObject, useMemo, useRef, useState } from "react";
import { CommentDrafts, type DraftComments } from "./comment-drafts.ts";
import { CommentForm, CommentsPanel, useSelectedRange } from "./comments.tsx";
import { COMMENTS_MAX, type DocumentId, type DocumentKind } from "./contract.ts";
import type { ShownVersion } from "./document-route.ts";
import styles from "./documents.module.css";
import { DocumentDraft, type Draft } from "./draft.ts";
import { useCommentHighlights } from "./highlights.ts";
import { messages } from "./messages.ts";
import { useReadingPlace } from "./reading-place.ts";
import { BLOCK, BLOCK_END, type SourceRange } from "./source-range.ts";
import { type ShownText, useVersionText } from "./version-text.ts";

/** What the view reads: the newest version, in the hold's first answer. */
export const DOCUMENT_READ = ["newest"] as const;

/** A document's Read and Write, as the view acts on them. */
type Read = Access<typeof DocumentKind.contract, "read">;
type Write = Access<typeof DocumentKind.contract, "write">;

/** The document view (`DocumentView`). */
export function DocumentScreen({
	thing,
	held,
	route,
}: ThingViewProps<typeof DocumentKind, typeof DOCUMENT_READ, ShownVersion>) {
	const { newest } = held.data;
	const read = held.can.read;
	// A version past the newest (an address from elsewhere, a document written again) shows the newest.
	const shown = route.value === "newest" || route.value >= newest.version ? newest.version : route.value;
	const go = (version: number) => route.go(version === newest.version ? "newest" : version);
	const [draft] = usePageSlot(DocumentDraft, thing);
	const write = held.can.write;
	// Read gives every reader a view; a hold let in without it (none today) shows nothing.
	if (read === undefined) return null;
	if (draft !== null && write !== undefined) return <Editor document={thing} draft={draft} write={write} />;
	return (
		<Reader
			document={thing}
			newest={newest.version}
			onGo={go}
			read={read}
			shown={shown}
			writable={write !== undefined}
		/>
	);
}

/** A version rendered under the bar of versions, with Edit on the newest for a writer. */
function Reader({
	document,
	read,
	shown,
	newest,
	writable,
	onGo,
}: {
	readonly document: DocumentId;
	readonly read: Read;
	readonly shown: number;
	readonly newest: number;
	readonly writable: boolean;
	readonly onGo: (version: number) => void;
}) {
	const { t } = useMessages(messages);
	const text = useVersionText(read, shown);
	const host = useHost();
	const draft = useMemo(() => slotOf(host, DocumentDraft, document), [host, document]);
	const [comments, setComments] = usePageSlot(CommentDrafts, document);
	const content = useRef<HTMLDivElement>(null);
	// What the bar names is what is drawn: the version read last while the next one loads.
	const drawn = text.kind === "text" ? text.version : shown;
	const selected = useSelectedRange(content, text.kind === "text" && !text.reading ? text.markdown : undefined);
	const [writing, setWriting] = useState<SourceRange>();
	// Comments go on one version at a time, at most what one send carries.
	const commentable =
		selected !== undefined &&
		writing === undefined &&
		(comments === null || (comments.version === drawn && comments.comments.length < COMMENTS_MAX));
	const add = (range: SourceRange, words: string) => {
		setComments((now) => ({
			version: drawn,
			comments: [...(now?.version === drawn ? now.comments : []), { ...range, text: words }],
		}));
		setWriting(undefined);
		content.current?.ownerDocument.getSelection()?.removeAllRanges();
	};
	// Edit starts from the newest version's text, once that is what is drawn.
	const from = writable && text.kind === "text" && !text.reading && text.version === newest ? text : undefined;
	return (
		<div
			className={styles.view}
			data-markdown-documents-selected={selected === undefined ? undefined : ""}
			data-markdown-documents-view={drawn}
		>
			<div className={styles.bar}>
				<IconButton
					aria-label={t("version", shown - 1)}
					data-markdown-documents-older=""
					disabled={shown <= 1}
					onClick={() => onGo(shown - 1)}
				>
					<ChevronLeftIcon />
				</IconButton>
				<Text data-markdown-documents-version={drawn}>{t("version", drawn)}</Text>
				<IconButton
					aria-label={t("version", shown + 1)}
					data-markdown-documents-newer=""
					disabled={shown >= newest}
					onClick={() => onGo(shown + 1)}
				>
					<ChevronRightIcon />
				</IconButton>
				{shown === newest ? null : (
					<Button
						data-markdown-documents-newest=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => onGo(newest)}
					>
						{t("newest")}
					</Button>
				)}
				{commentable ? (
					<Button
						className={styles.end}
						data-markdown-documents-comment=""
						density="compact"
						hierarchy="secondary"
						onClick={() => setWriting(selected)}
						// The selection stays while the button is pressed: a press would collapse it first.
						onMouseDown={keepSelection}
						onPointerDown={keepSelection}
					>
						{t("comment")}
					</Button>
				) : null}
				{from === undefined ? null : (
					<Button
						className={commentable ? undefined : styles.end}
						data-markdown-documents-edit=""
						density="compact"
						hierarchy="secondary"
						onClick={() => draft.set({ base: from.version, markdown: from.markdown })}
					>
						{t("edit")}
					</Button>
				)}
			</div>
			{writing === undefined ? null : (
				<CommentForm
					onAdd={(words) => add(writing, words)}
					onCancel={() => setWriting(undefined)}
					range={writing}
				/>
			)}
			{comments === null ? null : (
				<CommentsPanel drafts={comments} drawn={drawn} onChange={setComments} read={read} />
			)}
			<Body comments={comments} content={content} text={text} />
		</div>
	);
}

/** Keeps the page's selection as a control is pressed. */
function keepSelection(event: { preventDefault(): void }): void {
	event.preventDefault();
}

/**
 * The version drawn into `content`: its Markdown rendered, the reader's place kept across versions, the words of the
 * comments not sent yet on it highlighted.
 */
function Body({
	text,
	content,
	comments,
}: {
	readonly text: ShownText;
	readonly content: RefObject<HTMLDivElement | null>;
	readonly comments: DraftComments | null;
}) {
	const { t } = useMessages(messages);
	useReadingPlace(content, text.kind === "text" ? text.version : undefined);
	const on = text.kind === "text" && comments?.version === text.version ? comments.comments : NO_COMMENTS;
	useCommentHighlights(content, on);
	switch (text.kind) {
		case "loading":
			return null;
		case "failed":
			return <ErrorLine text={text.error} />;
		case "text":
			return (
				<div
					aria-busy={text.reading}
					className={styles.text}
					data-markdown-documents-text={text.version}
					ref={content}
				>
					{text.markdown === "" ? (
						<Text className={styles.faded}>{t("empty")}</Text>
					) : (
						<Blocks markdown={text.markdown} />
					)}
				</div>
			);
	}
}

/** No comments on the version drawn: one array, so the highlights' effect keyed on it runs only when they change. */
const NO_COMMENTS: DraftComments["comments"] = [];

/**
 * `markdown` rendered with Elanor's blocks, each after a hidden marker with its place in the Markdown: the blocks'
 * sources add up to the text, so a block's place is its `start` and its source's length.
 */
function Blocks({ markdown }: { readonly markdown: string }) {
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
}

/** The edit not saved yet: its Markdown in a text area, Save and Cancel, the refusal's words under them. */
function Editor({
	document,
	draft,
	write,
}: {
	readonly document: DocumentId;
	readonly draft: Draft;
	readonly write: Write;
}) {
	const { t } = useMessages(messages);
	const host = useHost();
	const slot = useMemo(() => slotOf(host, DocumentDraft, document), [host, document]);
	// The last write to browser storage failed: the draft lasts only as long as the page.
	const [unsaved, setUnsaved] = useState(false);
	const action = useAction(write);
	const save = async () => {
		const saved = await action.run((ctx) => write.writeVersion({ markdown: draft.markdown, base: draft.base }, ctx));
		// Only the edit this save wrote: one cancelled meanwhile and started again from a newer version stays.
		if (saved.kind === "done" && slot.read()?.base === draft.base) slot.set(null);
	};
	return (
		<div className={styles.view} data-markdown-documents-editing={draft.base}>
			<div className={styles.bar}>
				<Text>{t("version", draft.base)}</Text>
				<Button
					className={styles.end}
					data-markdown-documents-cancel=""
					density="compact"
					hierarchy="tertiary"
					onClick={() => slot.set(null)}
				>
					{t("cancel")}
				</Button>
				<Button
					data-markdown-documents-save=""
					density="compact"
					disabled={action.pending}
					onClick={() => void save()}
				>
					{t("save")}
				</Button>
			</div>
			<ErrorLine text={action.error} />
			{unsaved ? <Text className={styles.faded}>{t("unsaved")}</Text> : null}
			<TextArea
				aria-label={t("source")}
				className={styles.source}
				data-markdown-documents-source=""
				disabled={action.pending}
				monospace
				onValueChange={(markdown: string) => setUnsaved(!slot.set({ base: draft.base, markdown }))}
				value={draft.markdown}
			/>
		</div>
	);
}
