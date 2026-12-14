// How a file attached in a session's composer uploads (the transcript's `attach` part, target §18): to the machine the
// composer's conversation works on (`ConversationStart`: its location, else This device's home), into the session's
// uploads folder there (`Files.attach`: `~/.pi/p4/uploads/<session>/`, made when missing, a random prefix before the
// file's name), sent whole (`putFile`); landed, it is a mention of the file (`FileMention`, labelled by the person's
// name of it, never the stored one), which a send expands for the agent as any file mention (an image as an image
// block). Outside a session, with nowhere to start, or for a reader without Use on that machine, nothing attaches.

import { BACKGROUND_CONTEXT, type FacetSelf, type SessionId, withAbortSignal } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { mentionPart } from "@earendil-works/p4/v1/mentions";
import { useErrorText, useMessages } from "@earendil-works/p4/v1/web";
import { type Attach, type AttacherProps, composerPart } from "@earendil-works/p4/v1/web/transcript";
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { FileMention } from "./file-mention.ts";
import { type FilesAccess, NO_READ, useMachineFiles } from "./machine-files.ts";
import { messages } from "./messages.ts";
import { filesPlugin } from "./plugin.ts";
import { putFile, SendFailed } from "./send.ts";
import { ConversationStart, type FilesStart } from "./start.tsx";

/** Registers the composer's `attach` part: files from the browser upload to the session's uploads folder. */
export function attachPart(self: FacetSelf): void {
	composerPart(self, { slot: "attach", part: filesPlugin.id("attach"), attacher: FilesAttacher });
}

/** The part's component: in a session's conversation, its machine's uploads; elsewhere nothing. */
function FilesAttacher({ where, report }: AttacherProps) {
	const { session, conversation } = where;
	const outside = session === undefined || conversation === undefined;
	useEffect(() => {
		if (outside) report(undefined);
	}, [outside, report]);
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
	const machine = start.kind === "at" ? start.machine : undefined;
	const hold = useMachineFiles(session, machine, NO_READ);
	const files = hold.kind === "ready" ? hold.held.plain : undefined;
	const why = useWhy();
	const attach = useMemo(
		() => (files === undefined || machine === undefined ? undefined : uploads(files, machine, why)),
		[files, machine, why],
	);
	useEffect(() => report(attach), [attach, report]);
	return null;
}

/** Why an upload failed, in the reader's words; one function for the component's life, reading the latest texts. */
function useWhy(): (error: unknown) => string {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	const latest = useRef({ t, errorText });
	useLayoutEffect(() => {
		latest.current = { t, errorText };
	});
	return useMemo(
		() => (error: unknown) => {
			const { t, errorText } = latest.current;
			if (!(error instanceof SendFailed)) return errorText(error);
			if (error.status === 0) return t("attachLost");
			return error.status === 403 ? t("attachRefused") : t("attachAnswered", error.status);
		},
		[],
	);
}

/** Uploads into the uploads folder of `files`' workspace on `machine`; a failure said by `why`. */
function uploads(files: FilesAccess, machine: MachineId, why: (error: unknown) => string): Attach {
	return {
		upload: async (file, progress, signal) => {
			try {
				const { url, path } = await files.attach({ name: file.name }, withAbortSignal(signal, BACKGROUND_CONTEXT));
				await putFile(url, file, progress, signal);
				return { kind: "landed", mention: mentionPart(FileMention, { machine, path }, file.name) };
			} catch (error) {
				// An abort is the composer's own: the chip is gone.
				if (signal.aborted) throw error;
				return { kind: "failed", why: why(error) };
			}
		},
	};
}
