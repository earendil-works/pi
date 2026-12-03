// The session frame (ERNDL-1278, target §20): the main area for a session inside the coding app: its header (name,
// status mark, model chip, gear, the contributed header items), then the transcript and the composer the coding app's
// registry picks (`frameParts`), the transcript's `onShown` marking the session read. Archived or gone for the reader,
// it is "Not available" in place, the address kept.

import { Skeleton } from "@earendil-works/elanor-react";
import { MAIN_CONVERSATION } from "@earendil-works/p4/v1";
import { useMessages, useRegistry, useWorkspace } from "@earendil-works/p4/v1/web";
import styles from "./coding.module.css";
import { CodingSessionParts } from "./contract.web.ts";
import { Empty } from "./empty.tsx";
import { useMarkRead } from "./mark-read.ts";
import { messages } from "./messages.ts";
import { SessionHeader } from "./session-header.tsx";
import { frameParts } from "./session-parts.ts";

/** Session `session`'s frame. */
export function SessionFrame({ session }: { readonly session: string }) {
	const { t } = useMessages(messages);
	const held = useWorkspace(session);
	const entries = useRegistry(CodingSessionParts);
	const onShown = useMarkRead(session);
	if (held.kind === "denied") return <Empty data="not-available" text={t("notAvailable")} />;
	if (entries === undefined) return <Skeleton data-coding-frame-loading="" />;
	const { Transcript, Composer, header } = frameParts(entries);
	return (
		<div className={styles.frame} data-coding-session={session}>
			<SessionHeader items={header} session={session} workspace={held} />
			<Transcript conversation={MAIN_CONVERSATION} onShown={onShown} session={session} />
			<Composer conversation={MAIN_CONVERSATION} session={session} />
		</div>
	);
}
