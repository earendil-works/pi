// The `file` mention type on the page (ERNDL-710, target §18 "Mentions on the page"): the `@` source looks in the
// place it is rendered for (the list renders it once per place: the composer's own, then those its chips add; an item
// two places find shows once, keyed by its machine and path, `fileKey`). In a place it searches one machine's folder
// through `Files { workspace, machine }` held at the place's workspace (Use on the machine there): the composer's own
// place inside a session where its conversation works (`ConversationStart`, the session's `useFilesStart` for
// cmd+K), a place with a location there (`null`: This device at its home), any other where a session made there would
// work (`usePlaceStart`: the nearest session defaults' location, else This device at its home). So the start screen,
// before any session exists, finds files where its pill says the session will work. Searched through `Files.search`
// on the server after a short pause in typing and cancelled when the query changes (`useMentionSearch`), with a file
// or folder icon, dotted paths (a dotfile, anything in a dot folder) after the rest unless the query is dotted; the
// composer's own place labels them relative to its working folder and completes a path-shaped query (`/…`, `~/…`,
// `../…`, or one holding a `/`) one folder at a time, as a shell does; another place says them `~/…` or full, beside
// its place's name where it is another workspace (`fileSearch`, `FileScope`). A place with no machine to search, or
// where the person may not use the machine, finds nothing. A folder's chip adds its folder as a place (`scope`: a
// folder's label ends in a slash), so "@~/notes/ @todo" finds `todo.md` there. Its chip is the generic one; a click on
// a sent one opens the File pane beside the conversation at the file, a folder's the Files pane at the folder
// (`OpenAt`'s `side`, where the session shows with a side pane).
// The paths a conversation's answers write are read where it works (`PathReader`, once per conversation: its start,
// its machine's `Files`): a path is a file mention once the machine says it names a file or a folder (`filePathRead`);
// until then, and outside a session, it shows as written.

import type { FacetSelf, SessionId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import type { MentionScope, MentionWhere } from "@earendil-works/p4/v1/mentions";
import { DescriptionIcon, useMessages, useNames, useWorkspace } from "@earendil-works/p4/v1/web";
import {
	mentionType,
	type PathReaderProps,
	type SourceProps,
	useMentionSearch,
} from "@earendil-works/p4/v1/web/mentions";
import { useEffect, useMemo } from "react";
import { FileMention, type FileSubject } from "./file-mention.ts";
import { fileOpenAt, folderScope, isPathQuery } from "./file-open.ts";
import { filePathRead } from "./file-path.ts";
import { type FileScope, fileSearch, homeLookup } from "./file-source.ts";
import { type FilesAccess, useMachineFiles } from "./machine-files.ts";
import { messages } from "./messages.ts";
import { ConversationStart, type FilesStart, useFilesStart, useHomeStart, usePlaceStart } from "./start.tsx";

/** Registers the `file` mention type's page side: its source, a folder chip's scope, the pane a click opens. */
export function fileMentionPage(self: FacetSelf): void {
	mentionType(self, FileMention, {
		title: messages.message("title"),
		icon: DescriptionIcon,
		source: FileSource,
		open: fileOpenAt,
		describe: () => messages.message("fileMention"),
		scope: folderScope,
		pathReader: FilePathReader,
	});
}

/** What the source's parts are rendered with. */
type Props = SourceProps<FileSubject>;

/** The files matching the query in one place: where it searches, by what the place says (see the file's head). */
function FileSource(props: Props) {
	const { scope, base, where } = props;
	const hint = usePlaceHint(scope, where);
	if (base && where.session !== undefined)
		return where.conversation === undefined ? (
			<SessionScope {...props} hint={hint} session={where.session} />
		) : (
			<ConversationScope {...props} conversation={where.conversation} hint={hint} session={where.session} />
		);
	if (scope.location === null) return <HomeScope {...props} hint={hint} />;
	if (scope.location === undefined) return <DefaultsScope {...props} hint={hint} />;
	return <MachineFiles {...props} folder={scope.location.folder} hint={hint} machine={scope.location.machine} />;
}

/** A scope's items' hint: its place's name where that is another workspace than the composer's; else none. */
function usePlaceHint(scope: MentionScope, where: MentionWhere): string | undefined {
	const names = useNames();
	const elsewhere = scope.workspace !== where.workspace;
	const place = useWorkspace(elsewhere ? scope.workspace : undefined, INFO);
	if (place.kind !== "ready") return undefined;
	const { info } = place.held.data;
	return names.place(info.kind, info.name);
}

/** What a hint reads of its place. */
const INFO = ["info"] as const;

/** What a scope's parts take besides the scope: the hint its items show. */
type Hinted = Props & { readonly hint: string | undefined };

/** The scope of session `session`, where it works (cmd+K's, with no conversation). */
function SessionScope(props: Hinted & { readonly session: SessionId }) {
	return <Started {...props} start={useFilesStart(props.session)} />;
}

/** The composer's own scope in `session`'s `conversation`: where that conversation works. */
function ConversationScope(props: Hinted & { readonly session: SessionId; readonly conversation: ConversationKey }) {
	return (
		<ConversationStart conversation={props.conversation} session={props.session}>
			{(start) => <Started {...props} start={start} />}
		</ConversationStart>
	);
}

/** A scope at This device's home, as its workspace sees This device. */
function HomeScope(props: Hinted) {
	return <Started {...props} start={useHomeStart(props.scope.workspace)} />;
}

/** A scope whose workspace's settings say where: where a session made there would work (`usePlaceStart`). */
function DefaultsScope(props: Hinted) {
	return <Started {...props} start={usePlaceStart(props.scope.workspace)} />;
}

/** A scope once where it starts is known: its machine's files; nothing where it has none. */
function Started(props: Hinted & { readonly start: FilesStart }) {
	const { start, query, report } = props;
	useEffect(() => {
		// Not known yet: still looking (`done: false`); nowhere to start: nothing found.
		if (start.kind !== "at") report({ query, items: [], done: start.kind === "none" });
	}, [start.kind, query, report]);
	if (start.kind !== "at") return null;
	return <MachineFiles {...props} folder={start.folder} machine={start.machine} />;
}

/** The scope on `machine` (from `folder`, else its home), once `Files` is live there; nothing when it is refused. */
function MachineFiles(props: Hinted & { readonly machine: MachineId; readonly folder: string | undefined }) {
	const { scope, machine, query, report } = props;
	const hold = useMachineFiles(scope.workspace, machine);
	const files = hold.kind === "ready" ? hold.held.plain : undefined;
	// No Use on the machine (denied, withdrawn), or the hold refused: the person can't list it, so nothing is found.
	const refused = hold.kind === "unavailable" || hold.kind === "failed";
	useEffect(() => {
		if (files === undefined) report({ query, items: [], done: refused });
	}, [files, refused, query, report]);
	return files === undefined ? null : <Searching {...props} files={files} />;
}

/**
 * The search itself, over a live `Files` (`fileSearch`): in the composer's own place a path's step shown longer, a
 * failure said in the list. The machine's home folder is asked for only when a query needs it, kept once found.
 */
function Searching(
	props: Hinted & {
		readonly files: FilesAccess;
		readonly machine: MachineId;
		readonly folder: string | undefined;
	},
) {
	const { t } = useMessages(messages);
	const { files, machine, folder, base, hint } = props;
	const home = useMemo(() => homeLookup(files), [files]);
	const scope = useMemo(
		(): FileScope => (base ? { kind: "base", working: folder } : { kind: "other", folder, hint }),
		[base, folder, hint],
	);
	const search = useMemo(
		() => fileSearch(files, machine, scope, home, t("mentionFolder")),
		[files, machine, scope, home, t],
	);
	useMentionSearch(props, search, base ? STEPS : NO_STEPS);
	return null;
}

/** A path-shaped query answers one folder's step in the composer's own place: shown longer. */
const STEPS = { step: isPathQuery };

/** Another place answers no path's step. */
const NO_STEPS = {};

/** What the reader's inner parts are rendered with. */
type ReaderProps = PathReaderProps<FileSubject>;

/** The paths of a conversation's answers, read where it works; nothing to read outside a session. */
function FilePathReader(props: ReaderProps) {
	const { where, report } = props;
	const inSession = where.session !== undefined && where.conversation !== undefined;
	useEffect(() => {
		if (!inSession) report(undefined);
	}, [inSession, report]);
	if (where.session === undefined || where.conversation === undefined) return null;
	return <ConversationReader {...props} session={where.session} conversation={where.conversation} />;
}

/** The reader in session `session`'s `conversation`, once where it works is known. */
function ConversationReader(
	props: ReaderProps & { readonly session: SessionId; readonly conversation: ConversationKey },
) {
	return (
		<ConversationStart conversation={props.conversation} session={props.session}>
			{(start) => <StartedReader {...props} start={start} />}
		</ConversationStart>
	);
}

/** The reader once where the conversation starts is known (or not yet). */
function StartedReader(props: ReaderProps & { readonly session: SessionId; readonly start: FilesStart }) {
	const { report, start } = props;
	useEffect(() => {
		if (start.kind !== "at") report(undefined);
	}, [start.kind, report]);
	if (start.kind !== "at") return null;
	return <MachineReader {...props} folder={start.folder} machine={start.machine} />;
}

/** The reader on `machine` (relative paths in `folder`, else its home), once `Files` is live there. */
function MachineReader(
	props: ReaderProps & {
		readonly session: SessionId;
		readonly machine: MachineId;
		readonly folder: string | undefined;
	},
) {
	const { session, machine, folder, report } = props;
	const hold = useMachineFiles(session, machine);
	const files = hold.kind === "ready" ? hold.held.plain : undefined;
	useEffect(
		() => report(files === undefined ? undefined : filePathRead(files, machine, folder)),
		[files, machine, folder, report],
	);
	return null;
}
