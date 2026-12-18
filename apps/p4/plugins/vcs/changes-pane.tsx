// The Changes pane, a side entry of a session view (`SessionParts`): the repository the view's conversation works in,
// as a pull request shows it. Its head says the branch and its base, with Refresh, the layout and Send (the reader's
// drafts to the agent); under it the revisions (all changes, the uncommitted ones, each commit since the base: a click
// shows one alone, Shift-click a span); then the range's files, a summary and a list to jump through (kept short: the
// diffs are what is read), and each file's diff with its comments, a folder the range made with many files as one entry
// (`file-entries.tsx`). The pane reads the repository as it opens, on Refresh and at each end of the agent's turn.

import { Button, IconButton, SegmentedControl, Text, Tooltip } from "@earendil-works/elanor-react";
import { type SessionId, uuidv7 } from "@earendil-works/p4/v1";
import type { ConversationKey, Location } from "@earendil-works/p4/v1/harness";
import {
	CallSplitIcon,
	ErrorLine,
	NotAvailable,
	RefreshIcon,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useWarmCodeColors,
	ViewAgendaIcon,
	ViewColumn2Icon,
} from "@earendil-works/p4/v1/web";
import { TimeAgo, useConversationLocation } from "@earendil-works/p4/v1/web/sessions";
import type { SidePartProps } from "@earendil-works/p4/v1/web/transcript";
import { memo, useCallback, useMemo, useState } from "react";
import { type Thread, threadsOf } from "./anchors.ts";
import { type Review, ThreadCard } from "./comments.tsx";
import { type ChangedFile, type Comment, type Revision, type Stack, Vcs, type VcsRange } from "./contract.ts";
import type { Layout } from "./diff-lines.tsx";
import { type EntriesShared, type Entry, entriesOf, FileEntries, pathOf } from "./file-entries.tsx";
import { FolderPathText, PathText, type SectionPlace, StatusLetter, sectionId } from "./file-section.tsx";
import { LoadSlots, useLoad } from "./load.ts";
import { messages } from "./messages.ts";
import { useTurnEnds } from "./turns.ts";
import styles from "./vcs.module.css";

/** The pane for session `session`'s view of `conversation`. */
export function ChangesPane({ session, conversation }: SidePartProps<undefined>) {
	const { t } = useMessages(messages);
	const where = useConversationLocation(session, conversation);
	switch (where.kind) {
		case "loading":
			return <Text className={styles.note}>{t("loading")}</Text>;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={where.error} />;
		case "ready":
			if (where.chosen === null) return <Text className={styles.note}>{t("nowhere")}</Text>;
			// Keyed by the session and the place: nothing it shows leaks into another.
			return (
				<RepositoryReview
					conversation={where.key}
					key={`${session}\n${where.chosen.machine}\n${where.chosen.folder}`}
					location={where.chosen}
					session={session}
				/>
			);
	}
}

/** What the pane reads of the review: its comments. */
const COMMENTS = ["comments"] as const;

/** The review of the repository at `location` (see the file's head). */
function RepositoryReview({
	session,
	conversation,
	location,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly location: Location;
}) {
	const { t } = useMessages(messages);
	// Shiki and the common grammars load while the stack does: the first diff colors on its first paint.
	useWarmCodeColors();
	const hold = useHeld(Vcs, { session }, COMMENTS);
	const turns = useTurnEnds(session, conversation);
	const [refreshes, setRefreshes] = useState(0);
	const generation = turns + refreshes;
	const review = hold.kind === "ready" ? hold.held.plain : undefined;
	const stack = useLoad(review === undefined ? undefined : `${generation}`, (ctx) =>
		review!.stack({ at: location }, ctx),
	);
	switch (hold.kind) {
		case "loading":
			return <Text className={styles.note}>{t("loading")}</Text>;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			break;
	}
	const refresh = () => setRefreshes((count) => count + 1);
	switch (stack.kind) {
		case "loading":
			return <Text className={styles.note}>{t("loading")}</Text>;
		case "failed":
			return (
				<div className={styles.pane}>
					<ErrorLine text={stack.error} />
					<Button hierarchy="secondary" onClick={refresh}>
						{t("refresh")}
					</Button>
				</div>
			);
		case "ready":
			break;
	}
	if (stack.value.kind === "none") return <Text className={styles.note}>{t("noRepository", location.folder)}</Text>;
	return (
		<StackView
			comments={hold.held.data.comments.rows}
			generation={generation}
			location={location}
			onRefresh={refresh}
			review={hold.held.plain}
			stack={stack.value.stack}
		/>
	);
}

/** A range as the reader picked it: all changes, or revisions by id (`anchor` where Shift extends from). */
type Picked =
	| { readonly kind: "all" }
	| { readonly kind: "revisions"; readonly anchor: string; readonly other: string };

const ALL: Picked = { kind: "all" };

/** A repository's review: its head, revisions, files and their diffs. */
function StackView({
	stack,
	location,
	review,
	comments,
	generation,
	onRefresh,
}: {
	readonly stack: Stack;
	readonly location: Location;
	readonly review: Review;
	readonly comments: readonly Comment[];
	readonly generation: number;
	readonly onRefresh: () => void;
}) {
	const { t } = useMessages(messages);
	const [picked, setPicked] = useState<Picked>(ALL);
	const [layout, setLayout] = useState<Layout>("unified");
	const [viewed, setViewed] = useState<ReadonlySet<string>>(EMPTY);
	const [opened, setOpened] = useState<ReadonlyMap<string, boolean>>(NOTHING_OPENED);
	const [slots] = useState(() => new LoadSlots(PATCHES_AT_ONCE));
	const range = useMemo(() => rangeOf(stack.revisions, picked), [stack.revisions, picked]);
	const files = useLoad(range === undefined ? undefined : `${generation}\n${range.from}\n${range.to}`, (ctx) =>
		review.files({ at: location, range: range! }, ctx),
	);
	// The comments of this repository, as threads by file.
	const byFile = useMemo(() => threadsByFile(comments, stack), [comments, stack]);
	const place = useMemo(
		(): SectionPlace | undefined =>
			range === undefined
				? undefined
				: { at: location, machine: location.machine, root: stack.root, range, generation, slots },
		[location, stack.root, range, generation, slots],
	);
	const onViewed = useCallback(
		(path: string, on: boolean) =>
			setViewed((now) => {
				const next = new Set(now);
				if (on) next.add(path);
				else next.delete(path);
				return next;
			}),
		[],
	);
	const onOpen = useCallback((path: string, open: boolean) => setOpened((now) => new Map(now).set(path, open)), []);
	const pick = useCallback(
		(revision: string, extend: boolean) =>
			setPicked((now) =>
				extend && now.kind === "revisions"
					? { kind: "revisions", anchor: now.anchor, other: revision }
					: { kind: "revisions", anchor: revision, other: revision },
			),
		[],
	);
	const changed = files.kind === "ready" ? files.value : undefined;
	const entries = useMemo(() => (changed === undefined ? [] : entriesOf(changed)), [changed]);
	const elsewhere = useMemo(() => {
		if (changed === undefined) return [];
		const paths = new Set(changed.files.map((file) => file.path));
		// A thread in a new folder is in this range: its file shows once the folder opens.
		// machine-paths: a repository's own `/`-separated path (git's form on every system), never a machine's.
		const folders = changed.folders.map((folder) => `${folder.path}/`);
		return [...byFile]
			.filter(([path]) => !paths.has(path) && !folders.some((folder) => path.startsWith(folder)))
			.flatMap(([, threads]) => threads);
	}, [byFile, changed]);
	const shared = useMemo(
		(): EntriesShared | undefined =>
			place === undefined ? undefined : { place, review, layout, byFile, viewed, onViewed, opened, onOpen },
		[place, review, layout, byFile, viewed, onViewed, opened, onOpen],
	);
	return (
		<div className={styles.pane} data-vcs-pane="">
			<Head
				layout={layout}
				onLayout={setLayout}
				onRefresh={onRefresh}
				review={review}
				comments={comments}
				stack={stack}
			/>
			<Revisions onAll={() => setPicked(ALL)} onPick={pick} picked={picked} range={range} stack={stack} />
			{/* No revisions (a clean working copy at its base): no range, so no files to wait for. */}
			{range === undefined ? <Text className={styles.note}>{t("noChanges")}</Text> : null}
			{range !== undefined && files.kind === "loading" ? <Text className={styles.note}>{t("loading")}</Text> : null}
			{files.kind === "failed" ? <ErrorLine text={files.error} /> : null}
			{files.kind === "ready" && shared !== undefined ? (
				<div className={styles.files} data-stale={files.stale || undefined}>
					<FileList byFile={byFile} entries={entries} onOpen={onOpen} viewed={viewed} />
					{files.value.cut ? <Text className={styles.note}>{t("filesCut")}</Text> : null}
					{entries.length === 0 ? <Text className={styles.note}>{t("noChanges")}</Text> : null}
					<FileEntries entries={entries} shared={shared} within={undefined} />
					{elsewhere.length > 0 ? (
						<section className={styles.elsewhere} data-vcs-elsewhere="">
							<Text className={styles.sectionTitle}>{t("elsewhere")}</Text>
							{elsewhere.map((thread) => (
								<ThreadCard apart="elsewhere" key={thread.start.comment} review={review} thread={thread} />
							))}
						</section>
					) : null}
				</div>
			) : null}
		</div>
	);
}

const EMPTY: ReadonlySet<string> = new Set();

const NOTHING_OPENED: ReadonlyMap<string, boolean> = new Map();

/**
 * How many patches a pane asks for at once. Many at once (a refresh of every file read) would send the page more than
 * it reads while it draws them, and the server cuts a connection that far behind.
 */
const PATCHES_AT_ONCE = 4;

const NO_THREADS: readonly Thread[] = [];

/** The pane's head: branch and base, Send, the layout, Refresh. */
function Head({
	stack,
	review,
	comments,
	layout,
	onLayout,
	onRefresh,
}: {
	readonly stack: Stack;
	readonly review: Review;
	readonly comments: readonly Comment[];
	readonly layout: Layout;
	readonly onLayout: (layout: Layout) => void;
	readonly onRefresh: () => void;
}) {
	const { t } = useMessages(messages);
	const me = useMe();
	const action = useAction(review);
	const drafts = comments.filter(
		(comment) =>
			comment.state === "draft" &&
			comment.author.kind === "person" &&
			me?.kind === "person" &&
			comment.author.person === me.person,
	).length;
	const branch = stack.branch === "" ? t("detached") : stack.branch;
	return (
		<header className={styles.head}>
			<div className={styles.headLine}>
				<span aria-hidden="true" className={styles.headIcon}>
					<CallSplitIcon />
				</span>
				<Text className={styles.branch} data-vcs-branch="">
					{stack.base === null ? branch : t("branchOnBase", branch, stack.base.name)}
				</Text>
				<div className={styles.headTools}>
					<SegmentedControl.Root<Layout>
						aria-label={t("layout")}
						density="compact"
						value={[layout]}
						onValueChange={([next]) => {
							if (next !== undefined) onLayout(next);
						}}
					>
						{(["unified", "split"] as const).map((each) => (
							<Tooltip.Root key={each}>
								<Tooltip.Trigger
									render={
										<SegmentedControl.Item
											aria-label={t(each)}
											className={styles.layoutItem}
											data-vcs-layout={each}
											value={each}
										/>
									}
								>
									{each === "unified" ? <ViewAgendaIcon /> : <ViewColumn2Icon />}
								</Tooltip.Trigger>
								<Tooltip.Portal>
									<Tooltip.Positioner>
										<Tooltip.Popup>{t(each)}</Tooltip.Popup>
									</Tooltip.Positioner>
								</Tooltip.Portal>
							</Tooltip.Root>
						))}
					</SegmentedControl.Root>
					<IconButton aria-label={t("refresh")} data-vcs-refresh="" hierarchy="tertiary" onClick={onRefresh}>
						<RefreshIcon />
					</IconButton>
				</div>
			</div>
			{stack.base === null ? <Text className={styles.note}>{t("noBase")}</Text> : null}
			{drafts > 0 ? (
				<div className={styles.sendLine}>
					<Text className={styles.note}>{t("sendHint")}</Text>
					<Button
						data-vcs-send={drafts}
						disabled={action.pending}
						onClick={() => void action.run((ctx) => review.send({ requestId: uuidv7() }, ctx))}
					>
						{t("send", drafts)}
					</Button>
				</div>
			) : null}
			<ErrorLine text={action.error} />
		</header>
	);
}

/** The revisions to pick a range from: all changes, then each revision, newest first. */
function Revisions({
	stack,
	picked,
	range,
	onAll,
	onPick,
}: {
	readonly stack: Stack;
	readonly picked: Picked;
	readonly range: VcsRange | undefined;
	readonly onAll: () => void;
	readonly onPick: (revision: string, extend: boolean) => void;
}) {
	const { t } = useMessages(messages);
	const { revisions } = stack;
	const inRange = useMemo(() => {
		if (range === undefined) return new Set<string>();
		const from = revisions.findIndex((revision) => revision.revision === range.from);
		const to = revisions.findIndex((revision) => revision.revision === range.to);
		return new Set(revisions.slice(to, from + 1).map((revision) => revision.revision));
	}, [revisions, range]);
	const commits = revisions.filter((revision) => revision.kind === "commit").length;
	return (
		<nav className={styles.revisions} aria-label={t("commits", commits)}>
			<button
				aria-pressed={picked.kind === "all"}
				className={styles.revision}
				data-picked={picked.kind === "all" || undefined}
				data-vcs-all=""
				onClick={onAll}
				type="button"
			>
				<span className={styles.revisionTitle}>{t("allChanges")}</span>
				<span className={styles.revisionMeta}>{t("commits", commits)}</span>
			</button>
			{revisions.map((revision) => (
				<RevisionRow
					key={revision.revision}
					onPick={onPick}
					picked={picked.kind === "revisions" && inRange.has(revision.revision)}
					revision={revision}
				/>
			))}
			{stack.cut ? <Text className={styles.note}>{t("stackCut")}</Text> : null}
			{revisions.length > 1 ? <Text className={styles.hint}>{t("pickHint")}</Text> : null}
		</nav>
	);
}

/** One revision to pick: the working copy, or a commit with its short id, title, author and age. */
const RevisionRow = memo(function RevisionRow({
	revision,
	picked,
	onPick,
}: {
	readonly revision: Revision;
	readonly picked: boolean;
	readonly onPick: (revision: string, extend: boolean) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<button
			aria-pressed={picked}
			className={styles.revision}
			data-kind={revision.kind}
			data-picked={picked || undefined}
			data-vcs-revision={revision.revision}
			onClick={(event) => onPick(revision.revision, event.shiftKey)}
			type="button"
		>
			{revision.kind === "working" ? (
				<span className={styles.revisionTitle}>{t("uncommitted")}</span>
			) : (
				<>
					<code className={styles.sha}>{revision.short}</code>
					<span className={styles.revisionTitle}>{revision.title}</span>
					<span className={styles.revisionMeta}>
						{revision.author} · <TimeAgo at={revision.at} />
					</span>
				</>
			)}
		</button>
	);
});

/**
 * The range's files: a summary line, then a row each to open its diff and jump to it, a new folder's with its count;
 * the rows scroll in a box of their own, so the diffs start right below however many there are.
 */
function FileList({
	entries,
	byFile,
	viewed,
	onOpen,
}: {
	readonly entries: readonly Entry[];
	readonly byFile: ReadonlyMap<string, readonly Thread[]>;
	readonly viewed: ReadonlySet<string>;
	readonly onOpen: (path: string, open: boolean) => void;
}) {
	const { t } = useMessages(messages);
	let count = 0;
	let additions = 0;
	let deletions = 0;
	for (const entry of entries) {
		if (entry.kind === "folder") {
			count += entry.folder.files;
			continue;
		}
		count++;
		additions += entry.file.additions;
		deletions += entry.file.deletions;
	}
	const jump = (path: string) => {
		onOpen(path, true);
		document.getElementById(sectionId(path))?.scrollIntoView({ block: "start", behavior: "smooth" });
	};
	return (
		<section className={styles.fileList} data-vcs-file-list="">
			<div className={styles.summary}>
				<Text>{t("filesChanged", count)}</Text>
				<span className={styles.added}>{`+${additions}`}</span>
				<span className={styles.removed}>{`−${deletions}`}</span>
			</div>
			<ul className={styles.fileRows}>
				{entries.map((entry) => (
					<li key={pathOf(entry)}>
						{entry.kind === "folder" ? (
							<button className={styles.fileRow} onClick={() => jump(entry.folder.path)} type="button">
								<StatusLetter status="added" />
								<span className={styles.fileRowPath}>
									<FolderPathText path={entry.folder.path} />
								</span>
								<span className={styles.folderCount}>{t("newFolder", entry.folder.files)}</span>
							</button>
						) : (
							<FileRow
								file={entry.file}
								onJump={jump}
								threads={byFile.get(entry.file.path) ?? NO_THREADS}
								viewed={viewed.has(entry.file.path)}
							/>
						)}
					</li>
				))}
			</ul>
		</section>
	);
}

/** A changed file's row in the list: how it changed, its path, its comments and its lines. */
function FileRow({
	file,
	threads,
	viewed,
	onJump,
}: {
	readonly file: ChangedFile;
	readonly threads: readonly Thread[];
	readonly viewed: boolean;
	readonly onJump: (path: string) => void;
}) {
	const comments = threads.reduce((sum, thread) => sum + 1 + thread.replies.length, 0);
	return (
		<button
			className={styles.fileRow}
			data-viewed={viewed || undefined}
			onClick={() => onJump(file.path)}
			type="button"
		>
			<StatusLetter status={file.status} />
			<span className={styles.fileRowPath}>
				<PathText path={file.path} />
			</span>
			{comments > 0 ? <span className={styles.commentCount}>{comments}</span> : null}
			<span className={styles.counts}>
				{file.additions > 0 ? <span className={styles.added}>{`+${file.additions}`}</span> : null}
				{file.deletions > 0 ? <span className={styles.removed}>{`−${file.deletions}`}</span> : null}
			</span>
		</button>
	);
}

/** The range `picked` names in `revisions` (all of them for `all`, or a pick no longer there); none without any. */
function rangeOf(revisions: readonly Revision[], picked: Picked): VcsRange | undefined {
	const newest = revisions[0];
	const oldest = revisions.at(-1);
	if (newest === undefined || oldest === undefined) return undefined;
	if (picked.kind === "revisions") {
		const a = revisions.findIndex((revision) => revision.revision === picked.anchor);
		const b = revisions.findIndex((revision) => revision.revision === picked.other);
		// Newest first: the larger index is the older end.
		if (a !== -1 && b !== -1)
			return { from: revisions[Math.max(a, b)]!.revision, to: revisions[Math.min(a, b)]!.revision };
	}
	return { from: oldest.revision, to: newest.revision };
}

/** The threads of `stack`'s repository, by file. */
function threadsByFile(comments: readonly Comment[], stack: Stack): ReadonlyMap<string, readonly Thread[]> {
	const byFile = new Map<string, Thread[]>();
	const here = comments.filter((comment) => comment.anchor.root === stack.root);
	for (const thread of threadsOf(here)) {
		const list = byFile.get(thread.start.anchor.path) ?? [];
		list.push(thread);
		byFile.set(thread.start.anchor.path, list);
	}
	return byFile;
}
