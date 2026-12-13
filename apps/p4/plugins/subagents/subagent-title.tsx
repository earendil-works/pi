// A subagent's breadcrumb (`SubagentTitle`, target §9 "Subagents"; ERNDL-1428): the title of a session view bound to a
// subagent's conversation, "‹ Fix deploy › reviewer": ‹ goes back to the main conversation (the host's
// `useOpenConversation`), then the session's name (a press on it goes back too) and the subagent's (neither editable
// here). It names what the view
// shows (in the coding app's session header in place of the session's name, as its heading; in the session's own view
// on the line above the transcript), with the conversation's location beside or under it and, in the coding app, the
// session's header items as for the main one. Its ⋯ archives it, or restores an archived one, with the reader's
// Archive; stopping it is its composer's, as for the main one.

import { IconButton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	useAction,
	useMessages,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useOpenConversation } from "@earendil-works/p4/v1/web/transcript";
import { ArchiveMenu } from "./agent-list.tsx";
import { useAgents } from "./agents.ts";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/** What the breadcrumb reads of the session's workspace: its name. */
const INFO = ["info"] as const;

/** Subagent `conversation`'s breadcrumb in session `session` (see the file's head). */
export function SubagentTitleView({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const { t } = useMessages(messages);
	const agents = useAgents(session);
	const open = useOpenConversation();
	const held = useWorkspace(session, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const action = useAction(agents?.agent);
	const name = agents?.named.get(conversation)?.name;
	const archiver = agents?.agent.can.archive;
	// Listed: not archived (an archived one is in A's fold).
	const archived = agents?.subagents.every(({ row }) => row.conversation !== conversation) ?? false;
	return (
		<span className={styles.crumb} data-subagent-title={conversation}>
			{agents === undefined || open === undefined ? null : (
				<IconButton
					aria-label={t("back")}
					data-subagent-back=""
					hierarchy="tertiary"
					onClick={() => open(agents.main)}
				>
					<ChevronLeftIcon />
				</IconButton>
			)}
			<span className={styles.title}>
				{agents === undefined || open === undefined ? (
					<span className={styles.sessionName}>{info?.name}</span>
				) : (
					<button
						className={`${styles.sessionName} ${styles.crumbLink}`}
						data-subagent-session=""
						onClick={() => open(agents.main)}
						type="button"
					>
						{info?.name}
					</button>
				)}
				<ChevronRightIcon aria-hidden className={styles.separator} />
				<span className={styles.agentName} data-subagent-name="">
					{name}
				</span>
			</span>
			{archiver === undefined || name === undefined ? null : (
				<ArchiveMenu
					archived={archived}
					name={name}
					onChoose={() =>
						void action.run((ctx) => archiver.archiveAgent({ conversation, archived: !archived }, ctx))
					}
				/>
			)}
			{/* A refusal in the heading's own type: no block of its own inside it. */}
			{action.error === undefined ? null : (
				<span className={styles.refused} role="alert">
					{action.error}
				</span>
			)}
		</span>
	);
}
