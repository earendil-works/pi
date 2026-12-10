// A subagent's header (`SubagentHeader`, target §9 "Subagents"; ERNDL-1428): above its transcript shown in place of
// the main conversation's, "‹ Fix deploy › reviewer": ‹ goes back to the main conversation (the host's
// `useOpenConversation`), then the session's name and the subagent's (neither editable here); at its end Files, which
// opens the folder it works in (its run's while one is under way, else its chosen one, archived or not) in the session's
// area's one Files pane, moved there (only in an area:
// `useSessionSide`), and ⋯ with Stop while it works and Archive (an archived one is restored by sending to it, the
// composer's note). Under it where it works (`SessionLocation` for its conversation: the folder picker with Configure,
// read only without).

import { IconButton } from "@earendil-works/elanor-react";
import { type ConversationKey, type SessionId, withTicks } from "@earendil-works/p4/v1";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	ErrorLine,
	FilesPane,
	FolderOpenIcon,
	SessionLocation,
	useAction,
	useConversationLocation,
	useMessages,
	useOpenConversation,
	useSessionSide,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { RowMenu } from "./agent-list.tsx";
import { useAgents } from "./agents.ts";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/** Subagent `conversation`'s header in session `session` (see the file's head). */
export function SubagentHeaderView({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const { t } = useMessages(messages);
	const agents = useAgents(session);
	const open = useOpenConversation();
	const side = useSessionSide();
	const action = useAction();
	const held = useWorkspace(session);
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const name = agents?.named.get(conversation)?.name;
	// Listed: not archived (an archived one is in A's fold, restored by a send).
	const listed = agents?.subagents.find(({ row }) => row.conversation === conversation)?.row;
	const archive = agents === undefined ? undefined : withTicks(agents.agent, "archive");
	// Where it works now: its run's place while one is under way, else its chosen one (an archived one's too).
	const where = useConversationLocation(session, conversation);
	const at = where?.running ?? where?.chosen ?? undefined;
	return (
		<div className={styles.header} data-subagent-header={conversation}>
			<div className={styles.titleRow}>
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
					<span className={styles.sessionName}>{info?.name}</span>
					<ChevronRightIcon aria-hidden className={styles.separator} />
					<span className={styles.agentName} data-subagent-name="">
						{name}
					</span>
				</span>
				{side === undefined || at === undefined ? null : (
					<IconButton
						aria-label={t("filesHere")}
						data-subagent-files=""
						hierarchy="tertiary"
						onClick={() => side.open(FilesPane, { machine: at.machine, path: at.folder })}
					>
						<FolderOpenIcon />
					</IconButton>
				)}
				{listed === undefined ||
				name === undefined ||
				(archive === undefined && listed.run.kind !== "busy") ? null : (
					<RowMenu
						name={name}
						onArchive={
							archive === undefined
								? undefined
								: () => action.run((ctx) => archive.archiveAgent({ conversation, archived: true }, ctx))
						}
						run={action.run}
						session={session}
						stoppable={listed.run.kind === "busy" ? conversation : undefined}
					/>
				)}
			</div>
			<SessionLocation conversation={conversation} session={session} />
			<ErrorLine text={action.error} />
		</div>
	);
}
