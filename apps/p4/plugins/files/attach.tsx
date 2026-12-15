// How a file attached in a composer uploads (the transcript's `attach` part, target §18): into the uploads folder of the
// composer's workspace on the machine where its work happens. In a session's conversation, where that conversation
// works (`ConversationStart`); on a new-session screen, where the session made from it will work, as the `@` file
// completion finds it (`file-mention-web.tsx`): the location its host chose, This device's home for `null`, else the
// place's session defaults' (`usePlaceStart`). So the first message's files are on the machine its tools run on.
// Landed, it is a file mention labelled by the person's name of the file, never the stored one.

import { type FacetSelf, type SessionId, type WorkspaceId, withAbortSignal } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { ConversationKey, LocationInput } from "@earendil-works/p4/v1/harness";
import { mentionPart } from "@earendil-works/p4/v1/mentions";
import { type Action, useAction, useMessages } from "@earendil-works/p4/v1/web";
import { type Attach, type AttacherProps, composerPart } from "@earendil-works/p4/v1/web/transcript";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { FileMention } from "./file-mention.ts";
import { type FilesAccess, NO_READ, useMachineFiles } from "./machine-files.ts";
import { messages } from "./messages.ts";
import { filesPlugin } from "./plugin.ts";
import { LANDED, putFile } from "./send.ts";
import { ConversationStart, type FilesStart, useHomeStart, usePlaceStart } from "./start.tsx";

/** Registers the composer's `attach` part: files from the browser upload to the composer's workspace's uploads folder. */
export function attachPart(self: FacetSelf): void {
	composerPart(self, { slot: "attach", part: filesPlugin.id("attach"), attacher: FilesAttacher });
}

/**
 * The part's component: in a session's conversation, its machine's uploads; in a session's composer bound to no
 * conversation, nothing; elsewhere (a new-session screen), the uploads where its scope says work will happen.
 */
function FilesAttacher({ where, scope, report }: AttacherProps) {
	const { session, conversation } = where;
	const unbound = session !== undefined && conversation === undefined;
	useEffect(() => {
		if (unbound) report(undefined);
	}, [unbound, report]);
	if (session !== undefined)
		return conversation === undefined ? null : (
			<ConversationAttacher conversation={conversation} report={report} session={session} />
		);
	if (scope.location === null) return <HomeAttacher report={report} workspace={scope.workspace} />;
	if (scope.location === undefined) return <DefaultsAttacher report={report} workspace={scope.workspace} />;
	return <LocationAttacher location={scope.location} report={report} workspace={scope.workspace} />;
}

/** Uploads where `session`'s `conversation` works, once its machine's `Files` are live for the reader. */
function ConversationAttacher(props: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly report: AttacherProps["report"];
}) {
	const { session, conversation, report } = props;
	return (
		<ConversationStart conversation={conversation} session={session}>
			{(start) => <StartedAttacher report={report} start={start} workspace={session} />}
		</ConversationStart>
	);
}

/** What a place's attacher takes: the composer's workspace, and the part's report. */
type PlaceProps = { readonly workspace: WorkspaceId; readonly report: AttacherProps["report"] };

/** Uploads on This device at its home, as `workspace` sees This device (the host chose no folder: `null`). */
function HomeAttacher(props: PlaceProps) {
	return <StartedAttacher {...props} start={useHomeStart(props.workspace)} />;
}

/** Uploads where a session made at `workspace` would work: its session defaults' location, else This device's home. */
function DefaultsAttacher(props: PlaceProps) {
	return <StartedAttacher {...props} start={usePlaceStart(props.workspace)} />;
}

/** Uploads on the machine of the location the host chose. */
function LocationAttacher(props: PlaceProps & { readonly location: LocationInput }) {
	const { machine, folder } = props.location;
	const start = useMemo((): FilesStart => ({ kind: "at", machine, folder }), [machine, folder]);
	return <StartedAttacher report={props.report} start={start} workspace={props.workspace} />;
}

/**
 * Uploads into `workspace`'s uploads folder on the machine where work starts (`start`), once that machine's `Files` are
 * live for the reader; nothing while it is not known, nowhere or failed.
 */
function StartedAttacher(props: {
	readonly workspace: WorkspaceId;
	readonly start: FilesStart;
	readonly report: AttacherProps["report"];
}) {
	const { workspace, start, report } = props;
	const machine = start.kind === "at" ? start.machine : undefined;
	const hold = useMachineFiles(workspace, machine, NO_READ);
	const files = hold.kind === "ready" ? hold.held.plain : undefined;
	const action = useAction(hold.kind === "ready" ? hold.held : undefined);
	// The run of the language now, for an upload started later: one `Attach` while the machine's files stay.
	const run = useRef(action.overlap);
	useLayoutEffect(() => {
		run.current = action.overlap;
	});
	const why = useWhy();
	const attach = useMemo(
		() =>
			files === undefined || machine === undefined ? undefined : uploads(files, machine, () => run.current, why),
		[files, machine, why],
	);
	useEffect(() => report(attach), [attach, report]);
	return null;
}

/** Why the route answered `status` instead of landing, in the reader's words; one function for the component's life. */
function useWhy(): (status: number) => string {
	const { t } = useMessages(messages);
	const latest = useRef(t);
	useLayoutEffect(() => {
		latest.current = t;
	});
	return useMemo(
		() => (status: number) => {
			if (status === 0) return latest.current("attachLost");
			return status === 403 ? latest.current("attachRefused") : latest.current("attachAnswered", status);
		},
		[],
	);
}

/**
 * Uploads into the uploads folder of `files`' workspace on `machine`, the address asked through the caller's latest run,
 * `runOf()` (its refusal in the reader's words); a route that doesn't land the bytes said by `why`.
 */
function uploads(
	files: FilesAccess,
	machine: MachineId,
	runOf: () => Action["overlap"],
	why: (status: number) => string,
): Attach {
	return {
		upload: async (file, progress, signal) => {
			const attached = await runOf()((ctx) => files.attach({ name: file.name }, withAbortSignal(signal, ctx)));
			// An abort is the composer's own: the chip is gone.
			signal.throwIfAborted();
			if (attached.kind === "failed") return { kind: "failed", why: attached.error };
			const { url, path } = attached.value;
			const status = await putFile(url, file, progress, signal);
			if (status !== LANDED) return { kind: "failed", why: why(status) };
			return { kind: "landed", mention: mentionPart(FileMention, { machine, path }, file.name) };
		},
	};
}
