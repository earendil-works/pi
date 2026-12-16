// The document kind's view: a version rendered (Elanor's Markdown: raw HTML shows as text, only web and mail addresses
// become links), under a bar that steps through the versions; for a writer on the newest version, Edit opens its
// Markdown in a text area, and Save writes the next version from the version the edit started from (`base`), refused
// when another was written meanwhile, through the save route (`page-save.ts`). The edit is a stored draft (`draft.ts`):
// a switch of tabs or a reload finds it.
//
// Text selected in the version shown gets Comment; the comments not sent yet are listed above it, their words
// highlighted, until Send (`comments.tsx`). Each of Elanor's blocks is drawn after a hidden marker with its place in
// the Markdown (`source-range.ts`), which is how a selection becomes a place in the Markdown. A comment is made on the
// version it was started on, also when a newer one arrives while it is written.

import { MarkdownBlock, MarkdownRoot, useMarkdownBlocks } from "@earendil-works/elanor-markdown/react";
import { Button, IconButton, Text, TextArea } from "@earendil-works/elanor-react";
import {
	type Access,
	ChevronLeftIcon,
	ChevronRightIcon,
	ErrorLine,
	type SlotHandle,
	slotOf,
	type ThingViewProps,
	useAction,
	useHost,
	useMessages,
	usePageSlot,
} from "@earendil-works/p4/v1/web";
import { memo, type RefObject, useMemo, useRef, useState } from "react";
import { CommentDrafts, type DraftComments, draftsOf } from "./comment-drafts.ts";
import { CommentForm, CommentsPanel, useSelectedRange } from "./comments.tsx";
import { COMMENTS_MAX, type DocumentId, type DocumentKind } from "./contract.ts";
import type { ShownVersion } from "./document-route.ts";
import styles from "./documents.module.css";
import { DocumentDraft, type Draft } from "./draft.ts";
import { useCommentHighlights } from "./highlights.ts";
import { messages } from "./messages.ts";
import { savedVersion } from "./page-save.ts";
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
	const host = useHost();
	// The edit's draft: its value followed here, its handle for the reader and the editor to set it.
	const [draft] = usePageSlot(DocumentDraft, thing);
	const drafts = useMemo(() => slotOf(host, DocumentDraft, thing), [host, thing]);
	const write = held.can.write;
	// Read gives every reader a view; a hold let in without it (none today) shows nothing.
	if (read === undefined) return null;
	if (draft !== null && write !== undefined) return <Editor draft={draft} slot={drafts} write={write} />;
	return (
		<Reader
			document={thing}
			drafts={drafts}
			newest={newest.version}
			onGo={go}
			read={read}
			shown={shown}
			writable={write !== undefined}
		/>
	);
}

/** A comment being written: the version it is on and its place there. */
type Writing = { readonly version: number; readonly range: SourceRange };

/** A version rendered under the bar of versions, with Edit on the newest for a writer and Comment on a selection. */
function Reader({
	document,
	drafts,
	read,
	shown,
	newest,
	writable,
	onGo,
}: {
	readonly document: DocumentId;
	readonly drafts: SlotHandle<Draft | null>;
	readonly read: Read;
	readonly shown: number;
	readonly newest: number;
	readonly writable: boolean;
	readonly onGo: (version: number) => void;
}) {
	const { t } = useMessages(messages);
	const text = useVersionText(read, shown);
	const host = useHost();
	const [comments] = usePageSlot(CommentDrafts, document);
	const commentSlot = useMemo(() => slotOf(host, CommentDrafts, document), [host, document]);
	// The last write of the comments to browser storage failed: they last only as long as the page.
	const [unsaved, setUnsaved] = useState(false);
	const content = useRef<HTMLDivElement>(null);
	// What the bar names is what is drawn: the version read last while the next one loads.
	const drawn = text.kind === "text" ? text.version : shown;
	const selected = useSelectedRange(content, text.kind === "text" && !text.reading ? text.markdown : undefined);
	const [writing, setWriting] = useState<Writing>();
	// Comments go on one version at a time, at most what one send carries, none while a send of them is out.
	const takes = (version: number, now: DraftComments | null) =>
		now === null || (now.version === version && !now.sending && now.comments.length < COMMENTS_MAX);
	const commentable = selected !== undefined && writing === undefined && takes(drawn, comments);
	// Whether the comment being written couldn't be added (the comments changed in another pane meanwhile).
	const [refusedAdd, setRefusedAdd] = useState(false);
	const change = (next: (now: DraftComments | null) => DraftComments | null) =>
		setUnsaved(!commentSlot.set(next(commentSlot.read())));
	const add = ({ version, range }: Writing, words: string) => {
		// On the version it was started on, to the comments as they are now (another pane may have changed them): where
		// they can't take it, the form stays with its words and says why, and the comments stay as they are.
		const now = commentSlot.read();
		if (!takes(version, now)) {
			setRefusedAdd(true);
			return;
		}
		change(() => draftsOf(version, [...(now?.comments ?? []), { ...range, text: words }]));
		setRefusedAdd(false);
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
						onClick={() => setWriting({ version: drawn, range: selected })}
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
						onClick={() => drafts.set({ base: from.version, markdown: from.markdown })}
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
			{comments === null ? null : (
				<CommentsPanel drafts={comments} drawn={drawn} onChange={change} read={read} unsaved={unsaved} />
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
	useReadingPlace(content, text.kind === "text" ? text.version : undefined, text.kind === "text" && text.reading);
	const on = text.kind === "text" && comments?.version === text.version ? comments.comments : NO_COMMENTS;
	useCommentHighlights(content, on, text.kind === "text" ? text.version : undefined);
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
					data-selectable=""
					ref={content}
				>
					{text.markdown === "" ? (
						<Text className={styles.faded}>{t("empty")}</Text>
					) : (
						// Keyed by version: what Elanor keeps per text (a task's tick) is that version's alone.
						<Blocks key={text.version} markdown={text.markdown} />
					)}
				</div>
			);
	}
}

/** No comments on the version drawn: one array, so the highlights' effect keyed on it runs only when they change. */
const NO_COMMENTS: DraftComments["comments"] = [];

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

/** The edit not saved yet: its Markdown in a text area, Save and Cancel, the refusal's words under them. */
function Editor({
	draft,
	slot,
	write,
}: {
	readonly draft: Draft;
	readonly slot: SlotHandle<Draft | null>;
	readonly write: Write;
}) {
	const { t } = useMessages(messages);
	// The last write to browser storage failed: the draft lasts only as long as the page.
	const [unsaved, setUnsaved] = useState(false);
	const action = useAction(write);
	const save = async () => {
		const saved = await action.run((ctx) => savedVersion(write, draft, ctx));
		// Only the edit this save wrote (the text area takes nothing while it is out): one cancelled meanwhile and
		// started again is another draft, and stays.
		if (saved.kind === "done" && slot.read() === draft) slot.set(null);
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
