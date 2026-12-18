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
	ErrorLine,
	ExpandMoreIcon,
	useAction,
	useMessages,
} from "@earendil-works/p4/v1/web";
import { FilePane } from "@earendil-works/p4/v1/web/files";
import { useSessionSide } from "@earendil-works/p4/v1/web/transcript";
import { memo, type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { placeThreads, type Thread } from "./anchors.ts";
import { CommentForm, type Review, ThreadCard, useLinesText } from "./comments.tsx";
import type { ChangedFile, FileStatus, VcsRange } from "./contract.ts";
import { DiffLines, type Layout, type Selection } from "./diff-lines.tsx";
import { type LoadSlots, useLoad } from "./load.ts";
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

/** One changed file (see the file's head). */
export const FileSection = memo(function FileSection({
	file,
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
	const { at, range, generation, slots } = place;
	const key =
		near.seen && !file.binary
			? `${generation}\n${range.from}\n${range.to}\n${path}\n${previous ?? ""}\n${whole}`
			: undefined;
	const patch = useLoad(
		key,
		(ctx) =>
			slots.run(
				() => review.patch({ at, range, path, ...(previous === undefined ? {} : { previous }), full: whole }, ctx),
				ctx.abortSignal,
			),
		open,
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
							onChange={(event) => onViewed(path, event.target.checked)}
							type="checkbox"
						/>
						{t("viewed")}
					</label>
				</span>
			</header>
			{previous === undefined || !open ? null : <Text className={styles.note}>{t("renamedFrom", previous)}</Text>}
			{open ? (
				<FileBody
					file={file}
					preview={parsed}
					patch={patch}
					place={place}
					review={review}
					threads={threads}
					layout={layout}
				/>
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
	readonly patch: ReturnType<typeof useLoad<{ readonly text: string; readonly cut: boolean }>>;
	readonly place: SectionPlace;
	readonly review: Review;
	readonly threads: readonly Thread[];
	readonly layout: Layout;
}) {
	const { t } = useMessages(messages);
	const linesText = useLinesText();
	const action = useAction(review);
	const [selection, setSelection] = useState<Selection>();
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
	const rows = parsed?.rows;
	const selectionRow = useMemo(
		() => (rows === undefined || selection === undefined ? undefined : endRow(rows, selection)),
		[rows, selection],
	);
	const onSelect = useCallback((next: Selection, extend: boolean) => {
		setSelection((now) =>
			extend && now !== undefined && now.side === next.side
				? { side: now.side, from: Math.min(now.from, next.from), to: Math.max(now.to, next.to) }
				: next,
		);
	}, []);
	const save = useCallback(
		async (body: string) => {
			if (rows === undefined || selection === undefined) return;
			const anchor = {
				path: file.path,
				side: selection.side,
				line: selection.from,
				endLine: selection.to,
				quote: quoteOf(rows, selection),
				range: place.range,
			};
			const done = await action.run((ctx) => review.comment({ at: place.at, anchor, body }, ctx));
			if (done.kind === "done") setSelection(undefined);
		},
		[rows, selection, file.path, place, review, action],
	);
	const under = useCallback(
		(row: number): ReactNode => (
			<>
				{(placed?.at.get(row) ?? []).map((thread) => (
					<ThreadCard key={thread.start.comment} review={review} thread={thread} />
				))}
				{row === selectionRow && selection !== undefined ? (
					<CommentForm
						heading={t("commentOn", linesText(selection.from, selection.to))}
						label={t("commentLabel")}
						onCancel={() => setSelection(undefined)}
						onSave={save}
						pending={action.pending}
						refused={action.error}
					/>
				) : null}
			</>
		),
		[placed, review, selectionRow, selection, save, action.pending, action.error, t, linesText],
	);
	const underRows = useMemo(() => {
		const found = new Set<number>(placed?.at.keys() ?? []);
		if (selectionRow !== undefined) found.add(selectionRow);
		return found;
	}, [placed, selectionRow]);
	if (file.binary) return <Text className={styles.note}>{t("binary")}</Text>;
	switch (patch.kind) {
		case "loading":
			return <Text className={styles.note}>{t("loading")}</Text>;
		case "failed":
			return <ErrorLine text={patch.error} />;
		case "ready":
			break;
	}
	if (held)
		return (
			<div className={styles.largeLine}>
				<Text className={styles.note}>{t("largeDiff", Math.round(patch.value.text.length / 1024))}</Text>
				<Button data-vcs-show-large="" density="compact" hierarchy="secondary" onClick={() => setLarge("shown")}>
					{t("showDiff")}
				</Button>
			</div>
		);
	if (parsed === undefined || placed === undefined) return null;
	const binary = parsed.notes.some((note) => note.kind === "binary");
	return (
		<div className={styles.fileBody} data-stale={patch.stale || undefined}>
			{placed.outdated.length === 0 ? null : (
				<div className={styles.apart}>
					{placed.outdated.map((thread) => (
						<ThreadCard apart="outdated" key={thread.start.comment} review={review} thread={thread} />
					))}
				</div>
			)}
			{binary ? (
				<Text className={styles.note}>{t("binary")}</Text>
			) : parsed.rows.length === 0 ? (
				<Text className={styles.note}>{t("noTextChange")}</Text>
			) : (
				<DiffLines
					language={codeLanguage(file.path)}
					layout={layout}
					onSelect={onSelect}
					parsed={parsed}
					selection={selection}
					under={under}
					underRows={underRows}
				/>
			)}
			{patch.value.cut ? <Text className={styles.note}>{t("patchCut")}</Text> : null}
		</div>
	);
}

/**
 * The longest patch drawn as it comes: a longer one (generated data, a minified file) is parsed, colored and drawn on
 * request, so one file never holds up the page.
 */
const LARGE_PATCH = 256 * 1024;

/** The row the selection's last line is on, on its side. */
function endRow(rows: readonly DiffRow[], selection: Selection): number | undefined {
	for (let index = 0; index < rows.length; index++) {
		const row = rows[index]!;
		if (row.kind === "line" && row[selection.side] === selection.to) return index;
	}
	return undefined;
}

/** The text of the selected lines, in order. */
function quoteOf(rows: readonly DiffRow[], selection: Selection): string[] {
	const found: string[] = [];
	for (const row of rows) {
		if (row.kind !== "line") continue;
		const number = row[selection.side];
		if (number !== undefined && number >= selection.from && number <= selection.to) found.push(row.text);
	}
	return found.slice(0, 50);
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
