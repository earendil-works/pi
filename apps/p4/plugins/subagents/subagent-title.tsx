// A subagent's breadcrumb (`SubagentTitle`, target §9 "Subagents"): the title of a session view on its conversation.
// Neither name is editable here; stopping the subagent is its composer's, as for the main one. Its name and whether it
// is archived are its own conversation's (`ConversationChoice`), so another conversation's activity renders it not.

import { IconButton } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { ConversationChoice } from "@earendil-works/p4/v1/sessions";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	useAction,
	useHeld,
	useMessages,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useMainConversation, useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import { useOpenConversation } from "@earendil-works/p4/v1/web/transcript";
import { memo, useMemo } from "react";
import { ArchiveMenu } from "./agent-list.tsx";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/** What the breadcrumb reads of the session's workspace: its name. */
const INFO = ["info"] as const;

/** What the breadcrumb reads of its conversation's choice: the subagent's name, whether it is archived. */
const CHOICE = ["name", "archived"] as const;

const NO_READ = [] as const;

/** Subagent `conversation`'s breadcrumb in session `session` (see the file's head). */
export function SubagentTitleView({
	session,
	conversation,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
}) {
	const { t } = useMessages(messages);
	// A, for Archive and the calls' resource: no member read.
	const agent = useSessionAgent(session, NO_READ);
	// This conversation alone: its name and whether it is archived, never a list of the session's.
	const choice = useHeld(ConversationChoice, { session, conversation }, CHOICE);
	const mainHold = useMainConversation(session);
	const open = useOpenConversation();
	const held = useWorkspace(session, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const action = useAction(agent.kind === "ready" ? agent.held : undefined);
	const { run } = action;
	const name = choice.kind === "ready" ? (choice.held.data.name ?? undefined) : undefined;
	const archived = choice.kind === "ready" && choice.held.data.archived;
	const archiver = agent.kind === "ready" ? agent.held.can.archive : undefined;
	const main = mainHold.kind === "ready" ? mainHold.main : undefined;
	// One function each while what they act on stays: the memo crumb renders not at another conversation's activity.
	const back = useMemo(() => (open === undefined || main === undefined ? undefined : () => open(main)), [open, main]);
	const archive = useMemo(
		() =>
			archiver === undefined
				? undefined
				: () => void run((ctx) => archiver.archiveAgent({ conversation, archived: !archived }, ctx)),
		[archiver, run, conversation, archived],
	);
	// A refused or failed A (or this conversation's choice) says so in the heading, never a blank name for good.
	const refused = [agent, choice]
		.map((hold) =>
			hold.kind === "failed" ? hold.error : hold.kind === "unavailable" ? (hold.why ?? t("unavailable")) : undefined,
		)
		.find((words) => words !== undefined);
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
