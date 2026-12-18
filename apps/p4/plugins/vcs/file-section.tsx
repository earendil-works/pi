// One changed file in the Changes pane (`FileSection`): its head (how it changed, its path, its added and removed
// lines, its comments, All lines, Viewed, collapse) over its diff. The patch is asked only once the open section stayed
// near the screen for a moment, through the pane's slots (`LoadSlots`), so a range of many files asks for the ones read
// and a scroll past them asks for none; a patch too large to draw fast shows on request. A line number selects lines
// for a comment (Shift extends); the form shows under the selection's last line, the file's threads under theirs, and
// the threads whose lines are gone above the diff, marked outdated. The path opens the file in the File pane.

import { Button, IconButton, Text } from "@earendil-works/elanor-react";
import { appendedPath, type FolderPath } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { LocationInput } from "@earendil-works/p4/v1/harness";
import {
	CheckIcon,
	ChevronRightIcon,
	codeLanguage,
	createPortal,
	ErrorLine,
	ExpandMoreIcon,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { FilePane } from "@earendil-works/p4/v1/web/files";
import { useSessionSide } from "@earendil-works/p4/v1/web/transcript";
import { memo, type ReactNode, use, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { placeThreads, type Thread } from "./anchors.ts";
import { CommentForm, dedented, type Review, StaleReview, ThreadCard, useLinesText } from "./comments.tsx";
import {
	type ChangedFile,
	type CommentId,
	type FilePatch,
	type FileStatus,
	QUOTE_LINES_MAX,
	type VcsRange,
} from "./contract.ts";
import { DiffLines, type Layout, type Selection } from "./diff-lines.tsx";
import { type Loaded, type LoadSlots, useLoad } from "./load.ts";
import { messages } from "./messages.ts";
import { type DiffRow, type ParsedPatch, parsePatch } from "./patch.ts";
import styles from "./vcs.module.css";

/** Where a section's file is: the location asked from, the repository's root and machine, the range shown. */
export type SectionPlace = {
	readonly at: LocationInput;
	readonly machine: MachineId;
	readonly root: FolderPath;
	readonly range: VcsRange;
	/** Counts the pane's reads: a new one asks the patch again. */
	readonly generation: number;
	/** The pane's slots its patches load through. */
	readonly slots: LoadSlots;
};

/** Whether two reads show the same revisions, even after a refresh. */
export function sameRange(a: VcsRange, b: VcsRange): boolean {
	return a.from === b.from && a.to === b.to;
}

/** One changed file (see the file's head). */
export const FileSection = memo(function FileSection({
	file,
	stale,
	place,
	review,
	threads,
	layout,
	viewed,
	onViewed,
	opened,
	onOpen,
}: {
	readonly file: ChangedFile;
	readonly stale: boolean;
	readonly place: SectionPlace;
	readonly review: Review;
	readonly threads: readonly Thread[];
	readonly layout: Layout;
	readonly viewed: boolean;
	readonly onViewed: (path: string, viewed: boolean) => void;
	/** The section shows its diff (unless viewed): the reader's choice, else the pane's default for the file. */
	readonly opened: boolean;
	readonly onOpen: (path: string, open: boolean) => void;
}) {
	const { t } = useMessages(messages);
	const [whole, setWhole] = useState(false);
	const near = useNear();
	const open = opened && !viewed;
	const side = useSessionSide();
	const commentCount = threads.reduce((sum, thread) => sum + 1 + thread.replies.length, 0);
	const { path, previous } = file;
	const request = useMemo(() => ({ place, path, previous, whole }), [place, path, previous, whole]);
	const patch = useLoad(
		near.seen && !file.binary ? request : undefined,
		async ({ place: { at, range, slots }, path, previous, whole }, ctx) => {
			const patch = await slots.run(
				() => review.patch({ at, range, path, ...(previous === undefined ? {} : { previous }), full: whole }, ctx),
				ctx.abortSignal,
			);
			return { ...patch, range };
		},
		open && !stale,
	);
	// The header stays when the body closes. Only a complete, current patch can rule out context
	// for a mode change or rename; even a one-sided change can still have unchanged lines.
	const text = patch.kind === "ready" ? patch.value.text : undefined;
	const parsed = useMemo(
		() => (text !== undefined && text.length <= LARGE_PATCH ? parsePatch(text) : undefined),
		[text],
	);
	const metadataOnly =
		patch.kind === "ready" &&
		!patch.stale &&
		!patch.value.cut &&
		parsed !== undefined &&
		parsed.rows.length === 0 &&
		parsed.notes.length > 0;
	const canShowContext = !file.binary && file.status !== "added" && file.status !== "deleted" && !metadataOnly;
	const added = file.additions > 0 ? `+${file.additions}` : "";
	const removed = file.deletions > 0 ? `−${file.deletions}` : "";
	const openFile = () =>
		// The root is placed, so it has a system to join by; a deleted file opens to say it is gone.
		side?.open(FilePane, { machine: place.machine, path: appendedPath(place.root, path)! });
	return (
		<section className={styles.file} data-vcs-file={path} id={sectionId(path)} ref={near.ref}>
			<header className={styles.fileHead}>
				<IconButton
					aria-expanded={open}
					aria-label={open ? t("collapse") : t("expand")}
					className={styles.chevron}
					disabled={stale}
					hierarchy="tertiary"
					onClick={() => (viewed ? onViewed(path, false) : onOpen(path, !open))}
				>
					{open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
				</IconButton>
				<StatusLetter status={file.status} />
				<span className={styles.fileLabel} data-long={added.length + removed.length > 10 || undefined}>
					<button
						className={styles.filePath}
						data-vcs-open-file=""
						disabled={stale}
						onClick={openFile}
						title={`${t("openFile")}: ${path}`}
						type="button"
					>
						<PathText path={path} />
					</button>
					<span className={styles.counts}>
						{added && <span className={styles.added}>{added}</span>}
						{removed && <span className={styles.removed}>{removed}</span>}
					</span>
					{commentCount > 0 ? <span className={styles.commentCount}>{commentCount}</span> : null}
				</span>
				<span className={styles.fileTools}>
					{canShowContext ? (
						<Button
							aria-label={t("allLinesFor", path)}
							aria-pressed={whole}
							className={styles.allLines}
							disabled={stale}
							data-vcs-whole={whole ? "on" : "off"}
							density="compact"
							hierarchy="tertiary"
							iconStart={whole ? <CheckIcon /> : undefined}
							onClick={() => setWhole(!whole)}
						>
							{t("allLines")}
						</Button>
					) : null}
					<label className={styles.viewed}>
						<input
							checked={viewed}
							data-vcs-viewed=""
							disabled={stale}
							onChange={(event) => onViewed(path, event.target.checked)}
							type="checkbox"
						/>
						{t("viewed")}
					</label>
				</span>
			</header>
			{previous === undefined || !open ? null : <Text className={styles.note}>{t("renamedFrom", previous)}</Text>}
			{open ? (
				<StaleReview value={stale || (patch.kind === "ready" && patch.stale)}>
					<FileBody
						file={file}
						preview={parsed}
						patch={patch}
						place={place}
						review={review}
						threads={threads}
						layout={layout}
					/>
				</StaleReview>
			) : null}
		</section>
	);
});

/** The element id of a file's section: what the file list scrolls to. */
export function sectionId(path: string): string {
	return `vcs-file-${encodeURIComponent(path)}`;
}

/** A file's diff, its threads and the comment being written, once its patch came. */
function FileBody({
	file,
	preview,
	patch,
	place,
	review,
	threads,
	layout,
}: {
	readonly file: ChangedFile;
	readonly preview: ParsedPatch | undefined;
	readonly patch: Loaded<FilePatch & { readonly range: VcsRange }>;
	readonly place: SectionPlace;
	readonly review: Review;
	readonly threads: readonly Thread[];
	readonly layout: Layout;
}) {
	const { t } = useMessages(messages);
	const stale = use(StaleReview);
	const [draft, setDraft] = useState<Draft>();
	const [large, setLarge] = useState<"held" | "shown">("held");
	const text = patch.kind === "ready" ? patch.value.text : undefined;
	const held = text !== undefined && text.length > LARGE_PATCH && large === "held";
	const parsed = useMemo(
		() => preview ?? (text === undefined || held ? undefined : parsePatch(text)),
		[preview, text, held],
	);
	const placed = useMemo(
		() => (parsed === undefined ? undefined : placeThreads(parsed.rows, threads)),
		[parsed, threads],
	);
	const cards = useThreadContainers(threads, parsed);
	const rows = parsed?.rows;
	// The draft belongs to the range and the actual lines the reader picked, not whatever
	// happens to be at the same line numbers when the next patch arrives.
	const { at, range } = place;
	const here = draft !== undefined && sameRange(draft.range, range);
	const selectionRow = useMemo(
		() => (rows && draft && draft.previous === file.previous ? matchingEnd(rows, draft) : undefined),
		[rows, draft, file.previous],
	);
	if (draft && !here && !stale) setDraft(undefined);
	// A stale-only change must not redraw every block of code. Check the last committed
	// state when a line is pressed instead of changing the handler passed to DiffLines.
	const blocked = useRef(stale);
	const body = useRef<HTMLDivElement>(null);
	// biome-ignore lint/correctness/useExhaustiveDependencies: a layout switch replaces the gutter buttons.
	useLayoutEffect(() => {
		blocked.current = stale;
		// Browsers without CSS interactivity need native disabled buttons instead.
		if (!stale || !rows || window.CSS.supports("interactivity: inert")) return;
		const buttons = body.current!.querySelectorAll<HTMLButtonElement>("[data-vcs-line]");
		for (const button of buttons) button.disabled = true;
		return () => {
			for (const button of buttons) button.disabled = false;
		};
	}, [stale, rows, layout]);
	const onSelect = useCallback(
		(next: Selection, extend: boolean) => {
			if (blocked.current || rows === undefined) return;
			const now = selectionRow === undefined || !here ? undefined : draft;
			const extending = extend && now?.side === next.side;
			const selection = extending
				? { side: next.side, from: Math.min(now.from, next.from), to: Math.max(now.to, next.to) }
				: next;
			if (now?.side === selection.side && now.from === selection.from && now.to === selection.to) return;
			setDraft({
				...selection,
				at,
				range,
				path: file.path,
				previous: file.previous,
				lines: selectedLines(rows, selection),
				container: extending ? now.container : document.createElement("div"),
			});
		},
		[draft, at, range, file.path, file.previous, rows, selectionRow, here],
	);
	const under = useCallback(
		(row: number): ReactNode => (
			<>
				{placed?.at.get(row)?.map(({ start }) => (
					<Slot key={start.comment} container={cards.get(start.comment)!} />
				))}
				{row === selectionRow && draft !== undefined ? <Slot container={draft.container} /> : null}
			</>
		),
		[placed, cards, selectionRow, draft],
	);
	const underRows = useMemo(() => {
		const found = new Set<number>(placed?.at.keys() ?? []);
		if (selectionRow !== undefined) found.add(selectionRow);
		return found;
	}, [placed, selectionRow]);
	let notice: ReactNode;
	if (file.binary) notice = <Text className={styles.note}>{t("binary")}</Text>;
	else if (patch.kind === "loading") notice = <Text className={styles.note}>{t("loading")}</Text>;
	else if (patch.kind === "failed") notice = <ErrorLine text={patch.error} />;
	else if (held)
		notice = (
			<div className={styles.largeLine}>
				<Text className={styles.note}>{t("largeDiff", Math.round(patch.value.text.length / 1024))}</Text>
				<Button
					data-vcs-show-large=""
					disabled={stale}
					density="compact"
					hierarchy="secondary"
					onClick={() => setLarge("shown")}
				>
					{t("showDiff")}
				</Button>
			</div>
		);

	const apart = new Set(placed?.outdated);
	const outdated = draft !== undefined && selectionRow === undefined;
	const binary = parsed?.notes.some((note) => note.kind === "binary");
	return (
		<div
			className={styles.fileBody}
			data-stale={(patch.kind === "ready" && patch.stale) || undefined}
			inert={patch.kind === "ready" && !sameRange(patch.value.range, range)}
			ref={body}
		>
			{apart.size === 0 && !outdated ? null : (
				<div className={styles.apart}>
					{placed?.outdated.map(({ start }) => (
						<Slot key={start.comment} container={cards.get(start.comment)!} />
					))}
					{outdated ? <Slot container={draft.container} /> : null}
				</div>
			)}
			{parsed === undefined ? (
				notice
			) : binary ? (
				<Text className={styles.note}>{t("binary")}</Text>
			) : parsed.rows.length === 0 ? (
				<Text className={styles.note}>{t("noTextChange")}</Text>
			) : (
				<DiffLines
					language={codeLanguage(file.path)}
					layout={layout}
					onSelect={onSelect}
					parsed={parsed}
					selection={selectionRow === undefined ? undefined : draft}
					under={under}
					underRows={underRows}
				/>
			)}
			{/* After the rows: the first render of a form can focus its field in place. */}
			{threads.map((thread) => {
				const container = cards.get(thread.start.comment);
				return (
					container &&
					createPortal(
						<ThreadCard apart={apart.has(thread) ? "outdated" : undefined} review={review} thread={thread} />,
						container,
						thread.start.comment,
					)
				);
			})}
			{draft &&
				createPortal(
					<NewComment
						draft={draft}
						review={review}
						outdated={outdated}
						close={() => setDraft((now) => (now === draft ? undefined : now))}
					/>,
					draft.container,
				)}
			{patch.kind === "ready" && parsed !== undefined && patch.value.cut ? (
				<Text className={styles.note}>{t("patchCut")}</Text>
			) : null}
		</div>
	);
}

/** A form and its save belong to one draft, even when it moves between rows or its lines disappear. */
function NewComment({
	draft,
	review,
	outdated,
	close,
}: {
	readonly draft: Draft;
	readonly review: Review;
	readonly outdated: boolean;
	readonly close: () => void;
}) {
	const { t } = useMessages(messages);
	const linesText = useLinesText();
	const quote = draft.lines.slice(0, QUOTE_LINES_MAX).map((line) => line.text);
	const anchor = {
		path: draft.path,
		side: draft.side,
		line: draft.from,
		endLine: draft.to,
		quote,
		range: draft.range,
	};
	return (
		<>
			{outdated ? (
				<>
					<Text>{t("outdated")}</Text>
					<pre className={styles.quote}>{dedented(quote)}</pre>
				</>
			) : null}
			<CommentForm
				heading={t("commentOn", linesText(draft.from, draft.to))}
				label={t("commentLabel")}
				review={review}
				onClose={close}
				onSave={outdated ? undefined : (body, ctx) => review.comment({ at: draft.at, anchor, body }, ctx)}
			/>
		</>
	);
}

/**
 * As for panes moving between groups, a change of layout moves only the containers.
 * Keep one per thread while it is here; a render React drops changes none.
 */
function useThreadContainers(threads: readonly Thread[], parsed: ParsedPatch | undefined) {
	const previous = useRef<ReadonlyMap<CommentId, HTMLElement>>(undefined);
	const visible = parsed !== undefined;
	const containers = useMemo(() => {
		const next = new Map<CommentId, HTMLElement>();
		for (const { start } of threads) {
			const kept = previous.current?.get(start.comment);
			if (kept) next.set(start.comment, kept);
			else if (visible) next.set(start.comment, document.createElement("div"));
		}
		return next;
	}, [threads, visible]);
	useLayoutEffect(() => {
		previous.current = containers;
	}, [containers]);
	return containers;
}

/**
 * The longest patch drawn as it comes: a longer one (generated data, a minified file) is parsed, colored and drawn on
 * request, so one file never holds up the page.
 */
const LARGE_PATCH = 256 * 1024;

/** A thread or form's place under a line or above the diff. */
function Slot({ container }: { readonly container: HTMLElement }) {
	const attach = useCallback(
		(node: HTMLDivElement | null) => {
			// Strict Mode replays refs. Re-attaching an already mounted form loses focus.
			if (node && container.parentElement !== node) node.replaceChildren(container);
		},
		[container],
	);
	return <div ref={attach} />;
}

type Line = Extract<DiffRow, { kind: "line" }>;

type Draft = Selection & {
	readonly at: LocationInput;
	readonly path: string;
	readonly range: VcsRange;
	readonly previous: string | undefined;
	readonly lines: readonly Line[];
	readonly container: HTMLElement;
};

function selectedLines(rows: readonly DiffRow[], selection: Selection): Line[] {
	return rows.filter((row): row is Line => {
		if (row.kind !== "line") return false;
		const number = row[selection.side];
		return number !== undefined && number >= selection.from && number <= selection.to;
	});
}

/** Match the full selection, including line numbers across hunk gaps, not just its capped quote. */
function matchingEnd(rows: readonly DiffRow[], draft: Draft): number | undefined {
	const lines = selectedLines(rows, draft);
	if (lines.length !== draft.lines.length) return undefined;
	for (const [index, line] of lines.entries()) {
		const old = draft.lines[index]!;
		if (line[draft.side] !== old[draft.side] || line.text !== old.text) return undefined;
	}
	return rows.indexOf(lines.at(-1)!);
}

/** A file's status as a letter, its word as its title. */
export function StatusLetter({ status }: { readonly status: FileStatus }) {
	const { t } = useMessages(messages);
	return (
		<span className={styles.status} data-status={status} title={t(STATUS_WORDS[status])}>
			{STATUS_LETTERS[status]}
		</span>
	);
}

const STATUS_LETTERS: Readonly<Record<FileStatus, string>> = {
	added: "A",
	modified: "M",
	deleted: "D",
	renamed: "R",
	copied: "C",
	typechange: "T",
};

const STATUS_WORDS = {
	added: "statusAdded",
	modified: "statusModified",
	deleted: "statusDeleted",
	renamed: "statusRenamed",
	copied: "statusCopied",
	typechange: "statusTypechange",
} as const;

/** A path with its folder quiet and its name plain. */
export function PathText({ path }: { readonly path: string }) {
	// machine-paths: a repository's own `/`-separated path (git's form on every system), never a machine's.
	const cut = path.lastIndexOf("/");
	return (
		<>
			{cut === -1 ? null : <span className={styles.folder}>{path.slice(0, cut + 1)}</span>}
			<span className={styles.name}>{path.slice(cut + 1)}</span>
		</>
	);
}

/**
 * Whether a section stayed near the screen (a screen's height above or below) for `NEAR_DWELL_MS` once: then its
 * patch is asked. A section a scroll only passes (a jump through the file list) asks for nothing.
 */
function useNear(): { readonly ref: (element: HTMLElement | null) => void; readonly seen: boolean } {
	const [seen, setSeen] = useState(false);
	const [mounted, setMounted] = useState<HTMLElement | null>(null);
	const ref = useCallback((node: HTMLElement | null) => setMounted(node), []);
	useEffect(() => {
		if (mounted === null || seen) return;
		let dwell: ReturnType<typeof setTimeout> | undefined;
		const observer = new IntersectionObserver(
			(entries) => {
				const near = entries.at(-1)?.isIntersecting ?? false;
				if (near && dwell === undefined) dwell = setTimeout(() => setSeen(true), NEAR_DWELL_MS);
				if (!near && dwell !== undefined) {
					clearTimeout(dwell);
					dwell = undefined;
				}
			},
			{ rootMargin: "100% 0px" },
		);
		observer.observe(mounted);
		return () => {
			observer.disconnect();
			clearTimeout(dwell);
		};
	}, [mounted, seen]);
	return useMemo(() => ({ ref, seen }), [ref, seen]);
}

/** How long a section stays near the screen before its patch is asked. */
const NEAR_DWELL_MS = 150;
