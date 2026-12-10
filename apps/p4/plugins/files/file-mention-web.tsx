// The `file` mention type on the page (ERNDL-710, target §18 "Mentions on the page"): the `@` source lists files and
// folders below where the session works (`useFilesStart`: its location, else This device's home) through `Files.search`
// on the server, after a pause in typing and cancelled when the query changes (`useMentionSearch`: one listing per
// settled query), each labelled by its path relative to that folder, with a file or folder icon, dotted paths (a
// dotfile, anything in a dot folder) after the rest unless the query is dotted. A path-shaped query (`/…`, `~/…`,
// `../…`, or one holding a `/`) completes one folder at a time instead, as a shell does: the folder it names, read once
// on the server (`Files.complete`), its entries matching the name begun, dotted ones last, then folders first, after
// "Mention this folder"; a folder picked goes on inside it (`continueWith`, no chip yet), a file picked is mentioned;
// labels relative in the working folder, `~/…` in home, else full. Outside a session,
// with no start, or where the person may not use the machine, the source finds nothing. Its chip is the generic one; a
// click on a sent one opens the Files pane beside the conversation at the file (`OpenAt`'s `side`, where the session
// shows with a side pane).

import type { FacetSelf, MachineId, Reference, SessionId } from "@earendil-works/p4/v1";
import {
	DescriptionIcon,
	mentionType,
	type SourceProps,
	useHeldOutcome,
	useLive,
	useMentionSearch,
	useMessages,
	useRefState,
} from "@earendil-works/p4/v1/web";
import { useEffect, useMemo } from "react";
import { Files } from "./contract.ts";
import { FileMention, type FileSubject } from "./file-mention.ts";
import { fileOpenAt, isPathQuery } from "./file-open.ts";
import { fileSearch, homeLookup } from "./file-source.ts";
import { messages } from "./messages.ts";
import { useFilesStart } from "./start.ts";

/** Registers the `file` mention type's page side: its source, and the Files pane as where a click goes. */
export function fileMentionPage(self: FacetSelf): void {
	mentionType(self, FileMention, {
		title: messages.message("title"),
		Icon: DescriptionIcon,
		Source: FileSource,
		open: fileOpenAt,
		describe: () => messages.message("fileMention"),
	});
}

/** What the source's inner parts are rendered with. */
type Props = SourceProps<FileSubject>;

/** The files matching the query below where the session works; nothing outside a session. */
function FileSource(props: Props) {
	const { where, query, report } = props;
	useEffect(() => {
		if (where.session === undefined) report({ query, items: [], done: true });
	}, [where.session, query, report]);
	return where.session === undefined ? null : <SessionFiles {...props} session={where.session} />;
}

/** The source in session `session`, once its start is known; nothing where it has none. */
function SessionFiles(props: Props & { readonly session: SessionId }) {
	const { session, query, report } = props;
	const start = useFilesStart(session);
	useEffect(() => {
		// Not known yet: still looking (`done: false`); nowhere to start: nothing found.
		if (start.kind !== "at") report({ query, items: [], done: start.kind === "none" });
	}, [start.kind, query, report]);
	if (start.kind !== "at") return null;
	return <MachineFiles {...props} folder={start.folder} machine={start.machine} />;
}

/** The source on `machine` (from `folder`, else its home), once `Files` is live there; nothing when it is refused. */
function MachineFiles(
	props: Props & {
		readonly session: SessionId;
		readonly machine: MachineId;
		readonly folder: string | undefined;
	},
) {
	const { session, machine, folder, query, report } = props;
	const held = useHeldOutcome(Files, { workspace: session, machine });
	const ref = held.kind === "held" ? held.ref : undefined;
	const state = useRefState(ref);
	const files = useLive(ref);
	// No Use on the machine (refused, denied, withdrawn): the person can't list it, so nothing is found.
	const refused =
		held.kind === "refused" || state?.kind === "ended" || (state?.kind === "failed" && state.cause.kind === "denied");
	useEffect(() => {
		if (files === undefined) report({ query, items: [], done: refused });
	}, [files, refused, query, report]);
	return files === undefined ? null : <Searching {...props} files={files} folder={folder} machine={machine} />;
}

/**
 * The search itself, over a live `Files` (`fileSearch`): a path's step shown longer, a failure said in the list. The
 * machine's home folder is asked for only when a query needs it, kept once found.
 */
function Searching(props: {
	readonly query: string;
	readonly report: Props["report"];
	readonly files: Reference<typeof Files>;
	readonly machine: MachineId;
	readonly folder: string | undefined;
}) {
	const { t } = useMessages(messages);
	const { files, machine, folder } = props;
	const home = useMemo(() => homeLookup(files), [files]);
	const search = useMemo(
		() => fileSearch(files, machine, folder, home, t("mentionFolder")),
		[files, machine, folder, home, t],
	);
	useMentionSearch(props, search, STEPS);
	return null;
}

/** A path-shaped query answers one folder's step: shown longer. */
const STEPS = { step: isPathQuery };
