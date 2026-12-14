// A subagent's breadcrumb (`SubagentTitle`, target §9 "Subagents"): the title of a session view on its conversation.
// Neither name is editable here; stopping the subagent is its composer's, as for the main one.

import { IconButton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { ChevronLeftIcon, ChevronRightIcon, useAction, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import { useOpenConversation } from "@earendil-works/p4/v1/web/transcript";
import { memo, useMemo } from "react";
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
	const hold = useAgents(session);
	const agents = hold.kind === "ready" ? hold.agents : undefined;
	const open = useOpenConversation();
	const held = useWorkspace(session, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const action = useAction(agents?.agent);
	const { run } = action;
	const name = agents?.named.get(conversation)?.name;
	const archiver = agents?.agent.can.archive;
	// Listed: not archived (an archived one is in A's fold). Known only once A's lists are.
	const archived = agents?.subagents.every(({ row }) => row.conversation !== conversation) === true;
	const main = agents?.main;
	// One function each while what they act on stays: the memo crumb renders not at another conversation's activity.
	const back = useMemo(() => (open === undefined || main === undefined ? undefined : () => open(main)), [open, main]);
	const archive = useMemo(
		() =>
			archiver === undefined
				? undefined
				: () => void run((ctx) => archiver.archiveAgent({ conversation, archived: !archived }, ctx)),
		[archiver, run, conversation, archived],
	);
	// A refused or failed A says so in the heading, never a blank name for good.
	const refused =
		hold.kind === "failed" ? hold.error : hold.kind === "unavailable" ? (hold.why ?? t("unavailable")) : undefined;
	return (
		<Crumb
			archive={archive}
			archived={archived}
			back={back}
			conversation={conversation}
			error={refused ?? action.error}
			name={name}
			pending={action.pending}
			sessionName={info?.name}
		/>
	);
}

/**
 * The breadcrumb as drawn (see the file's head): `back` where the host opens conversations, `archive` with the
 * reader's Archive. A memo: it renders only when what it shows changes.
 */
const Crumb = memo(function Crumb({
	conversation,
	sessionName,
	name,
	archived,
	back,
	archive,
	error,
	pending,
}: {
	readonly conversation: ConversationKey;
	readonly sessionName: string | undefined;
	readonly name: string | undefined;
	readonly archived: boolean;
	readonly back: (() => void) | undefined;
	readonly archive: (() => void) | undefined;
	readonly error: string | undefined;
	/** An archive or restore under way: its menu waits. */
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	return (
		<span className={styles.crumb} data-subagent-title={conversation}>
			{back === undefined ? null : (
				<IconButton aria-label={t("back")} data-subagent-back="" hierarchy="tertiary" onClick={back}>
					<ChevronLeftIcon />
				</IconButton>
			)}
			<span className={styles.title}>
				{back === undefined ? (
					<span className={styles.sessionName}>{sessionName}</span>
				) : (
					<button
						className={`${styles.sessionName} ${styles.crumbLink}`}
						data-subagent-session=""
						onClick={back}
						type="button"
					>
						{sessionName}
					</button>
				)}
				<ChevronRightIcon aria-hidden className={styles.separator} />
				<span className={styles.agentName} data-subagent-name="">
					{name}
				</span>
			</span>
			{archive === undefined || name === undefined ? null : (
				<ArchiveMenu archived={archived} name={name} onChoose={archive} pending={pending} />
			)}
			{/* A refusal in the heading's own type: no block of its own inside it. */}
			{error === undefined ? null : (
				<span className={styles.refused} role="alert">
					{error}
				</span>
			)}
		</span>
	);
});
