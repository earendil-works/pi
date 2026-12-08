// The Files pane, a side entry of a session view (`SessionParts`): one machine's files as the person reaches them from
// the session (`Files { workspace: session, machine }`), at the spot its piece names, else at the session's start (its
// location, else This device's home). A bar with the path, each folder of it a step up; a folder's entries a page at a
// time (More), each opening where it leads, and uploads into it (`uploads.tsx`); a text file read-only, any file
// downloadable. A refused hold (no Use on
// the machine, or withdrawn) shows the refusal. A quick look from Elanor's parts.

import { Button, Text } from "@earendil-works/elanor-react";
import {
	BACKGROUND_CONTEXT,
	type Context,
	type MachineId,
	type Reference,
	type SessionId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import {
	DescriptionIcon,
	FolderIcon,
	LinkIcon,
	type SidePartProps,
	useAction,
	useErrorText,
	useHeldOutcome,
	useLive,
	useMessages,
	useRefState,
} from "@earendil-works/p4/v1/web";
import { memo, type ReactNode, useCallback, useEffect, useState } from "react";
import { type FileContent, type FileEntry, Files, type FilesCursor, type FilesPage } from "./contract.ts";
import styles from "./files.module.css";
import { messages } from "./messages.ts";
import type { FilesSpot } from "./spot.ts";
import { useFilesStart } from "./start.ts";
import { Uploads } from "./uploads.tsx";

/** The pane for session `session` at its route's spot (none: the start). */
export function FilesPane({ session, route }: SidePartProps<FilesSpot | undefined>) {
	// Keyed by the session: nothing it shows leaks into another session's pane.
	return <SessionFiles go={route.go} key={session} session={session} spot={route.value} />;
}

/** Where the pane goes: a step in the history. */
type Go = (spot: FilesSpot) => void;

/** The pane of one session: at `spot`, else at the session's start. */
function SessionFiles({
	session,
	spot,
	go,
}: {
	readonly session: SessionId;
	readonly spot: FilesSpot | undefined;
	readonly go: Go;
}) {
	const { t } = useMessages(messages);
	const start = useFilesStart(session);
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
	return path === undefined ? (
		<Home files={files} go={go} machine={machine} />
	) : (
		<Shown files={files} go={go} key={path} machine={machine} path={path} />
	);
}

/** Machine `machine`'s home folder, once the machine said where it is. */
function Home({
	files,
	machine,
	go,
}: {
	readonly files: Reference<typeof Files>;
	readonly machine: MachineId;
	readonly go: Go;
}) {
	const home = useAnswer(useCallback((ctx: Context) => files.home({}, ctx), [files]));
	return (
		<Answered answer={home}>
			{(path) => <Shown files={files} go={go} key={path} machine={machine} path={path} />}
		</Answered>
	);
}

/** What `path` names on the machine: a folder's entries or a file's content, below the path's bar. */
function Shown({
	files,
	machine,
	path,
	go,
}: {
	readonly files: Reference<typeof Files>;
	readonly machine: MachineId;
	readonly path: string;
	readonly go: Go;
}) {
	const info = useAnswer(useCallback((ctx: Context) => files.info({ path }, ctx), [files, path]));
	const open = useCallback((to: string) => go({ machine, path: to }), [go, machine]);
	return (
		<section className={styles.pane} data-files-path={path}>
			<PathBar onOpen={open} path={path} />
			<Answered answer={info}>
				{(entry) =>
					entry.kind === "directory" ? (
						<Folder files={files} onOpen={open} path={entry.path} />
					) : (
						<File files={files} path={entry.path} />
					)
				}
			</Answered>
		</section>
	);
}

/** The path's folders, each a step to it; the last, where the pane is, as text. */
function PathBar({ path, onOpen }: { readonly path: string; readonly onOpen: (path: string) => void }) {
	const names = path.split("/").filter((name) => name !== "");
	return (
		<nav className={styles.bar} data-files-bar="">
			<Button density="compact" hierarchy="tertiary" onClick={() => onOpen("/")}>
				/
			</Button>
			{names.map((name, at) => {
				const to = `/${names.slice(0, at + 1).join("/")}`;
				return at === names.length - 1 ? (
					<Text className={styles.here} key={to}>
						{name}
					</Text>
				) : (
					<Button data-files-step={to} density="compact" hierarchy="tertiary" key={to} onClick={() => onOpen(to)}>
						{name}
					</Button>
				);
			})}
		</nav>
	);
}

/** Folder `path`: its uploads around its entries, read again after each landing. */
function Folder({
	files,
	path,
	onOpen,
}: {
	readonly files: Reference<typeof Files>;
	readonly path: string;
	readonly onOpen: (path: string) => void;
}) {
	// A landing changes the folder: its entries are read again from the start (a new key: a new first page).
	const [read, setRead] = useState(0);
	const landed = useCallback(() => setRead((count) => count + 1), []);
	return (
		<Uploads files={files} folder={path} onLanded={landed}>
			<Entries files={files} key={read} onOpen={onOpen} path={path} />
		</Uploads>
	);
}

/** Folder `path`'s entries, a page at a time. */
function Entries({
	files,
	path,
	onOpen,
}: {
	readonly files: Reference<typeof Files>;
	readonly path: string;
	readonly onOpen: (path: string) => void;
}) {
	const { t } = useMessages(messages);
	const first = useAnswer(useCallback((ctx: Context) => files.entries({ path }, ctx), [files, path]));
	const [later, setLater] = useState<readonly FilesPage[]>([]);
	const action = useAction();
	if (first.kind !== "done") return <Answered answer={first}>{() => null}</Answered>;
	const pages = [first.value, ...later];
	const next = pages.at(-1)?.next;
	const more = (after: FilesCursor) =>
		action.run(async (ctx) => {
			const page = await files.entries({ path, after }, ctx);
			setLater((shown) => [...shown, page]);
		});
	if (first.value.entries.length === 0) return <Text className={styles.faded}>{t("empty")}</Text>;
	return (
		<>
			<ul className={styles.rows} data-files-entries="">
				{pages.flatMap((page) =>
					page.entries.map((entry) => <Row entry={entry} key={entry.path} onOpen={onOpen} />),
				)}
			</ul>
			{next !== undefined && (
				<Button
					className={styles.more}
					data-files-more=""
					density="compact"
					disabled={action.pending}
					hierarchy="tertiary"
					onClick={() => more(next)}
				>
					{t("more")}
				</Button>
			)}
			{action.error && (
				<Text className={styles.error} role="alert">
					{action.error}
				</Text>
			)}
		</>
	);
}

/** One entry, opening where it leads (a link: its target, resolved by the machine). */
const Row = memo(function Row({
	entry,
	onOpen,
}: {
	readonly entry: FileEntry;
	readonly onOpen: (path: string) => void;
}) {
	const Icon = entry.kind === "directory" ? FolderIcon : entry.kind === "symlink" ? LinkIcon : DescriptionIcon;
	return (
		<li>
			<button className={styles.row} data-files-entry={entry.name} onClick={() => onOpen(entry.path)} type="button">
				<Icon />
				<span className={styles.name}>{entry.name}</span>
			</button>
		</li>
	);
});

/** File `path`'s content, read-only, and its download. */
function File({ files, path }: { readonly files: Reference<typeof Files>; readonly path: string }) {
	const { t } = useMessages(messages);
	const content = useAnswer(useCallback((ctx: Context) => files.read({ path }, ctx), [files, path]));
	const action = useAction();
	const download = () =>
		action.run(async (ctx) => {
			const { url } = await files.download({ path }, ctx);
			// An attachment: the browser saves it and stays on the page.
			window.location.assign(url);
		});
	return (
		<>
			<div className={styles.fileBar}>
				<Button data-files-download="" density="compact" hierarchy="secondary" onClick={download}>
					{t("download")}
				</Button>
			</div>
			<Answered answer={content}>{(read) => <Content content={read} />}</Answered>
			{action.error && (
				<Text className={styles.error} role="alert">
					{action.error}
				</Text>
			)}
		</>
	);
}

/** A file's text, or why it isn't shown. */
function Content({ content }: { readonly content: FileContent }) {
	const { t } = useMessages(messages);
	if (content.kind === "download") return <Text className={styles.faded}>{t("tooLarge")}</Text>;
	return (
		<pre className={styles.text} data-files-text="">
			{content.text}
		</pre>
	);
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
