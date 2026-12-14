// The `file` mention type on the page (target §18 "Mentions on the page"): the `@` source, the chip, the path reader.
// Each place searches one machine's folder through `Files` held at the place's workspace (Use on the machine there).
// A place with no conversation or location searches where a session made there would work, so the start screen,
// before any session exists, finds files where its pill says the session will work.
//
// A path an answer writes is a file mention only once the machine says it names a file or a folder; until then, and
// outside a session, it shows as written.

import type { FacetSelf, SessionId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import type { MentionScope, MentionWhere } from "@earendil-works/p4/v1/mentions";
import { DescriptionIcon, useAction, useMessages, useNames, useWorkspace } from "@earendil-works/p4/v1/web";
import {
	mentionType,
	type PathReaderProps,
	type SourceProps,
	useMentionSearch,
} from "@earendil-works/p4/v1/web/mentions";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFailureText } from "./failure-text.ts";
import { fileDragFile } from "./file-drag.ts";
import { FileMention, type FileSubject } from "./file-mention.ts";
import { fileOpenAt, folderScope, isPathQuery } from "./file-open.ts";
import { filePathRead } from "./file-path.ts";
import { type FileScope, fileSearch } from "./file-source.ts";
import { type FilesAccess, HOME, useMachineFiles } from "./machine-files.ts";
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
		dragText: ({ path }) => path,
		dragFile: fileDragFile,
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
	const failed = start.kind === "failed" ? start.error : undefined;
	useEffect(() => {
		// Not known yet: still looking (`done: false`); nowhere to start: nothing found; a failed read: why.
		if (start.kind === "at") return;
		report({ query, items: [], done: start.kind !== "loading", ...(failed === undefined ? {} : { error: failed }) });
	}, [start.kind, failed, query, report]);
	if (start.kind !== "at") return null;
	return <MachineFiles {...props} folder={start.folder} machine={start.machine} />;
}

/**
 * The scope on `machine` (from `folder`, else its home), once `Files` is live there: nothing found where the person may
 * not use the machine, a failure (the hold, or its home's read) said.
 */
function MachineFiles(props: Hinted & { readonly machine: MachineId; readonly folder: string | undefined }) {
	const { scope, machine, query, report } = props;
	const failureText = useFailureText();
	const hold = useMachineFiles(scope.workspace, machine, HOME);
	const home = hold.kind === "ready" ? hold.held.data.home : undefined;
	const files = home?.kind === "found" && hold.kind === "ready" ? hold.held.plain : undefined;
	const failed = hold.kind === "failed" ? hold.error : home?.kind === "failed" ? failureText(home) : undefined;
	useEffect(() => {
		if (files !== undefined) return;
		// No Use on the machine (denied, withdrawn): the person can't list it, so nothing is found.
		const done = hold.kind !== "loading";
		report({ query, items: [], done, ...(failed === undefined ? {} : { error: failed }) });
	}, [files, hold.kind, failed, query, report]);
	return files === undefined || home?.kind !== "found" ? null : (
		<Searching {...props} files={files} home={home.home} />
	);
}

/**
 * The search itself, over a live `Files` with its machine's home `home` (`fileSearch`): in the composer's own place a
 * path's step shown longer, a failure said in the list.
 */
function Searching(
	props: Hinted & {
		readonly files: FilesAccess;
		readonly home: string;
		readonly machine: MachineId;
		readonly folder: string | undefined;
	},
) {
	const { t } = useMessages(messages);
	const { files, home, machine, folder, base, hint } = props;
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
	const hold = useMachineFiles(session, machine, HOME);
	const files = hold.kind === "ready" ? hold.held.plain : undefined;
	const read = hold.kind === "ready" ? hold.held.data.home : undefined;
	const home = read?.kind === "found" ? read.home : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	// The run of the language now, for a path asked later: one read while what it reads with stays.
	const run = useRef(action.overlap);
	useLayoutEffect(() => {
		run.current = action.overlap;
	});
	useEffect(
		() =>
			report(
				files === undefined || home === undefined
					? undefined
					: filePathRead(files, machine, folder, home, () => run.current),
			),
		[files, home, machine, folder, report],
	);
	return null;
}
