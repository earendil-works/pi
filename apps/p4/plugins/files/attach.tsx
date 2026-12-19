// How a file attached in a session's composer uploads (the transcript's `attach` part, target §18).
// `Files.attach` lands a file in the uploads folder of the workspace its `Files` are held from; this part holds them
// from the session, so the file lands in `<uploads>/<session>/` on the machine the conversation works on (its uploads
// folder, `MachineHost.uploads`: `~/Library/Application Support/Pi/uploads` on macOS).
// Landed, it is a file mention labelled by the person's name of the file, never the stored one.
// A new-session screen's composer holds its files and uploads them at its send through this part, rendered for the
// session the send made: never before a session exists, as the place and location may still change. Where nothing
// attaches (no session, no machine, no Use) it reports `none` with why.

import { type FacetSelf, type SessionId, withAbortSignal } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { mentionPart } from "@earendil-works/p4/v1/mentions";
import { type Action, type Hold, useAction, useMessages } from "@earendil-works/p4/v1/web";
import { type Attach, type AttacherProps, type AttachReport, composerPart } from "@earendil-works/p4/v1/web/transcript";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import type { Files } from "./contract.ts";
import { FileMention } from "./file-mention.ts";
import { type FilesAccess, NO_READ, useMachineFiles } from "./machine-files.ts";
import { messages } from "./messages.ts";
import { filesPlugin } from "./plugin.ts";
import { LANDED, putFile } from "./send.ts";
import { ConversationStart, type FilesStart } from "./start.tsx";

/** Registers the composer's `attach` part: files from the browser upload to the uploads folder of the session. */
export function attachPart(self: FacetSelf): void {
	composerPart(self, { slot: "attach", part: filesPlugin.id("attach"), component: FilesAttacher });
}

/** The part's component: in a session's conversation, its machine's uploads; elsewhere nothing. */
function FilesAttacher({ where, report }: AttacherProps) {
	const { t } = useMessages(messages);
	const { session, conversation } = where;
	const outside = session === undefined || conversation === undefined;
	const nowhere = t("attachNowhere");
	useEffect(() => {
		if (outside) report({ kind: "none", why: nowhere });
	}, [outside, report, nowhere]);
	if (session === undefined || conversation === undefined) return null;
	return <ConversationAttacher conversation={conversation} report={report} session={session} />;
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
			{(start) => <StartedAttacher report={report} session={session} start={start} />}
		</ConversationStart>
	);
}

/** Uploads where the conversation starts (`start`), once its machine's `Files` are live for the reader. */
function StartedAttacher(props: {
	readonly session: SessionId;
	readonly start: FilesStart;
	readonly report: AttacherProps["report"];
}) {
	const { session, start, report } = props;
	const { t } = useMessages(messages);
	const machine = start.kind === "at" ? start.machine : undefined;
	const hold = useMachineFiles(session, machine, NO_READ);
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
	const none = noneWhy(start, hold, t("attachNowhere"), t("attachRefused"));
	useEffect(
		() =>
			report(
				attach !== undefined
					? { kind: "attach", attach }
					: none !== undefined
						? { kind: "none", why: none }
						: LOADING,
			),
		[attach, none, report],
	);
	return null;
}

const LOADING: AttachReport = { kind: "loading" };

/**
 * Why nothing attaches where the conversation starts, once that is known (`undefined`: it attaches, or isn't known
 * yet): nowhere to start, the start or the machine's files failed, or refused.
 */
function noneWhy(
	start: FilesStart,
	hold: Hold<typeof Files, typeof NO_READ>,
	nowhere: string,
	refused: string,
): string | undefined {
	switch (start.kind) {
		case "none":
			return nowhere;
		case "failed":
			return start.error;
		case "loading":
			return undefined;
	}
	switch (hold.kind) {
		case "failed":
			return hold.error;
		case "unavailable":
			return hold.why ?? refused;
		default:
			return undefined;
	}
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
