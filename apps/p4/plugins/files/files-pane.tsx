// The Files pane, a side entry of a session view (`SessionParts`): one machine's files as the person reaches them from
// the session (`Files { workspace: session, machine }`), at the spot its piece names, else where the view's conversation
// starts (the session's location, a subagent's own, else This device's home). A refused hold (no Use on the machine, or withdrawn) shows the refusal.
// - A folder: its path as crumbs (`~ › code`, `crumbs.tsx`), a step each (a push). On a desktop the folder is the root
//   of a tree (`files-tree.tsx`): folders expand in place; on a phone one folder at a time as rows
//   (`files-rows.tsx`), a folder a step deeper.
// - A file: a tap opens it (a push): its card and text (`file-view.tsx`). On a desktop the tree stays above it (its
//   root as before when the file is in it, else the file's folder), the file the tree's current row.
// - Uploads (`useUploads`, their bytes through `send.ts`): on a desktop a drop from the device onto a folder's row (it
//   highlights) or onto the tree's free space (its root), and every folder's menu "Upload here…"; on a phone "Upload
//   here…" first in the folder. Each upload a card under its folder until it landed; a landing reads its folder again.
// The tree's open folders, their listings and its root stay while the pane moves between its spots.

import { Text } from "@earendil-works/elanor-react";
import {
	BACKGROUND_CONTEXT,
	type Context,
	type ConversationKey,
	type MachineId,
	type Reference,
	type SessionId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import {
	type SidePartProps,
	useErrorText,
	useHeldOutcome,
	useLive,
	useMessages,
	useNarrowViewport,
	useRefState,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { type FileEntry, Files } from "./contract.ts";
import { Crumbs } from "./crumbs.tsx";
import { FileView } from "./file-view.tsx";
import styles from "./files.module.css";
import { FilesRows } from "./files-rows.tsx";
import { FilesTree, FolderMenu } from "./files-tree.tsx";
import { type Folders, useFolders } from "./folders.ts";
import { messages } from "./messages.ts";
import type { FilesSpot } from "./spot.ts";
import { useConversationStart } from "./start.ts";
import { type Uploads, useUploads } from "./uploads.ts";

/** The pane for session `session`'s view of `conversation` at its route's spot (none: the conversation's start). */
export function FilesPane({ session, conversation, route }: SidePartProps<FilesSpot | undefined>) {
	// Keyed by the session: nothing it shows leaks into another session's pane.
	return <SessionFiles conversation={conversation} go={route.go} key={session} session={session} spot={route.value} />;
}

/** Where the pane goes: a step in the history. */
type Go = (spot: FilesSpot) => void;

/** The pane of one session's view of `conversation`: at `spot`, else at the conversation's start. */
function SessionFiles({
	session,
	conversation,
	spot,
	go,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly spot: FilesSpot | undefined;
	readonly go: Go;
}) {
	const { t } = useMessages(messages);
	const start = useConversationStart(session, conversation);
	const machine = spot?.machine ?? (start.kind === "at" ? start.machine : undefined);
	if (machine === undefined && start.kind === "none") {
		return (
			<Text className={styles.error} data-files-refused="" role="alert">
				{t("noMachine")}
			</Text>
		);
	}
	if (machine === undefined) return <Text className={styles.faded}>{t("loading")}</Text>;
	const path = spot === undefined ? (start.kind === "at" ? start.folder : undefined) : spot.path;
	return <MachineFiles go={go} key={machine} machine={machine} path={path} session={session} />;
}

/** Machine `machine`'s files from session `session`, at `path` (`undefined`: its home folder). */
function MachineFiles({
	session,
	machine,
	path,
	go,
}: {
	readonly session: SessionId;
	readonly machine: MachineId;
	readonly path: string | undefined;
	readonly go: Go;
}) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const held = useHeldOutcome(Files, { workspace: session, machine });
	const ref = held.kind === "held" ? held.ref : undefined;
	const state = useRefState(ref);
	const files = useLive(ref);
	const refusal =
		held.kind === "refused"
			? held.error
			: state?.kind === "ended"
				? state.error
				: state?.kind === "failed" && (state.cause.kind === "denied" || state.cause.kind === "broken")
					? state.cause.error
					: undefined;
	if (refusal !== undefined) {
		return (
			<Text className={styles.error} data-files-refused="" role="alert">
				{errorText(refusal)}
			</Text>
		);
	}
	if (files === undefined) return <Text className={styles.faded}>{t("loading")}</Text>;
	return <Browser files={files} go={(to) => go({ machine, path: to })} path={path} />;
}

/** The machine's files at `path` (`undefined`: its home), with what stays while the pane moves (see the file's head). */
function Browser({
	files,
	path,
	go,
}: {
	readonly files: Reference<typeof Files>;
	readonly path: string | undefined;
	readonly go: (path: string) => void;
}) {
	const narrow = useNarrowViewport();
	const home = useAnswer(useCallback((ctx: Context) => files.home({}, ctx), [files]));
	const folders = useFolders(files);
	const { reload } = folders;
	const uploads = useUploads(files, reload);
	const [expanded, setExpanded] = useState<readonly string[]>([]);
	// The folder shown (on a desktop the tree's root, kept while a file in it is shown): where a pick without a folder
	// named goes.
	const [kept, setKept] = useState<string>();
	// The device's file picker, one for the pane: "Upload here…" names the folder it fills.
	const input = useRef<HTMLInputElement>(null);
	const target = useRef<string | undefined>(undefined);
	const known = home.kind === "done" ? home.value : undefined;
	const at = path ?? known;
	// An upload's folder opens in the tree (its card shows under it) and is listed.
	const { open } = folders;
	const upload = useCallback(
		(picked: readonly File[], folder: string) => {
			uploads.start(picked, folder);
			open(folder);
			setExpanded((shown) => (shown.includes(folder) ? shown : [...shown, folder]));
		},
		[uploads.start, open],
	);
	const pickInto = useCallback((folder: string) => {
		target.current = folder;
		input.current?.click();
	}, []);
	return (
		<>
			<input
				className={styles.picker}
				data-files-upload-input=""
				multiple
				onChange={(event) => {
					const folder = target.current ?? kept;
					target.current = undefined;
					if (folder !== undefined) upload([...(event.target.files ?? [])], folder);
					event.target.value = "";
				}}
				ref={input}
				type="file"
			/>
			{at === undefined ? (
				<Answered answer={home}>{() => null}</Answered>
			) : (
				<Spot files={files} path={at}>
					{(entry) =>
						narrow ? (
							<PhoneSpot
								entry={entry}
								files={files}
								folders={folders}
								go={go}
								home={known}
								onRoot={setKept}
								onUpload={pickInto}
								uploads={uploads}
							/>
						) : (
							<DesktopSpot
								entry={entry}
								expanded={expanded}
								files={files}
								folders={folders}
								go={go}
								home={known}
								kept={kept}
								onExpanded={setExpanded}
								onFiles={upload}
								onRoot={setKept}
								onUpload={pickInto}
								uploads={uploads}
							/>
						)
					}
				</Spot>
			)}
		</>
	);
}

/** What a spot draws with. */
type SpotProps = {
	readonly files: Reference<typeof Files>;
	readonly entry: FileEntry;
	readonly home: string | undefined;
	readonly folders: Folders;
	readonly uploads: Uploads;
	readonly go: (path: string) => void;
	readonly onUpload: (folder: string) => void;
	/** Tells the pane the folder shown. */
	readonly onRoot: (folder: string) => void;
};

/** A spot on a phone: its crumbs, then a folder's rows or a file's card. */
function PhoneSpot({ files, entry, home, folders, uploads, go, onUpload, onRoot }: SpotProps) {
	const folder = entry.kind === "directory" ? entry.path : undefined;
	useEffect(() => {
		if (folder !== undefined) onRoot(folder);
	}, [folder, onRoot]);
	return (
		<section className={styles.pane} data-files-path={entry.path}>
			<Crumbs folder={entry.path} home={home} onGo={go} />
			{folder === undefined ? (
				<FileView entry={entry} files={files} />
			) : (
				<FilesRows folder={folder} folders={folders} onOpen={go} onUpload={onUpload} uploads={uploads} />
			)}
		</section>
	);
}

/** A spot on a desktop: the tree's root as crumbs with its menu, the tree, and a file's card below it. */
function DesktopSpot({
	files,
	entry,
	home,
	folders,
	uploads,
	go,
	onUpload,
	onRoot,
	kept,
	expanded,
	onExpanded,
	onFiles,
}: SpotProps & {
	readonly kept: string | undefined;
	readonly expanded: readonly string[];
	readonly onExpanded: (expanded: readonly string[]) => void;
	readonly onFiles: (picked: readonly File[], folder: string) => void;
}) {
	const file = entry.kind === "directory" ? undefined : entry;
	const root = rootOf(entry, kept);
	useEffect(() => onRoot(root), [root, onRoot]);
	return (
		<section className={styles.pane} data-files-path={entry.path}>
			<div className={styles.head}>
				<Crumbs folder={root} home={home} onGo={go} />
				<FolderMenu folder={root} name={root} onUpload={onUpload} />
			</div>
			<FilesTree
				current={file?.path}
				expanded={expanded}
				folders={folders}
				key={root}
				onExpanded={onExpanded}
				onFiles={onFiles}
				onOpen={go}
				onUpload={onUpload}
				root={root}
				short={file !== undefined}
				uploads={uploads}
			/>
			{file === undefined ? null : <FileView entry={file} files={files} />}
		</section>
	);
}

/** The tree's root for `entry`: a folder itself; a file's the root kept when the file is below it, else its folder. */
function rootOf(entry: FileEntry, kept: string | undefined): string {
	if (entry.kind === "directory") return entry.path;
	if (kept !== undefined && entry.path.startsWith(kept === "/" ? "/" : `${kept}/`)) return kept;
	const slash = entry.path.lastIndexOf("/");
	return slash <= 0 ? "/" : entry.path.slice(0, slash);
}

/** What `path` names on the machine (resolved through `info`), drawn by `children`; loading and failure as the pane's. */
function Spot({
	files,
	path,
	children,
}: {
	readonly files: Reference<typeof Files>;
	readonly path: string;
	readonly children: (entry: FileEntry) => ReactNode;
}) {
	const info = useAnswer(useCallback((ctx: Context) => files.info({ path }, ctx), [files, path]));
	return <Answered answer={info}>{children}</Answered>;
}

/** A call's answer as the pane waits for it: under way, its value, or its failure. */
type Answer<T> =
	| { readonly kind: "loading" }
	| { readonly kind: "done"; readonly value: T }
	| { readonly kind: "failed"; readonly error: unknown };

const LOADING = { kind: "loading" } as const;

/**
 * The answer of `call` (made once per what it reads: a `useCallback`), asked again for a new `call`, each answer shown
 * only while its call stands (a later one aborts it). For what a pane shows, not for actions: those go through
 * `useAction`.
 */
function useAnswer<T>(call: (context: Context) => Promise<T>): Answer<T> {
	const [answer, setAnswer] = useState<{ readonly call: typeof call; readonly answer: Answer<T> }>();
	useEffect(() => {
		const aborted = new AbortController();
		call(withAbortSignal(aborted.signal, BACKGROUND_CONTEXT)).then(
			(value) => aborted.signal.aborted || setAnswer({ call, answer: { kind: "done", value } }),
			(error: unknown) => aborted.signal.aborted || setAnswer({ call, answer: { kind: "failed", error } }),
		);
		return () => aborted.abort();
	}, [call]);
	return answer?.call === call ? answer.answer : LOADING;
}

/** `answer`'s value drawn by `children`; loading and failed as the pane draws them. */
function Answered<T>({ answer, children }: { readonly answer: Answer<T>; readonly children: (value: T) => ReactNode }) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	switch (answer.kind) {
		case "loading":
			return <Text className={styles.faded}>{t("loading")}</Text>;
		case "failed":
			return (
				<Text className={styles.error} data-files-failed="" role="alert">
					{errorText(answer.error)}
				</Text>
			);
		case "done":
			return children(answer.value);
	}
}
