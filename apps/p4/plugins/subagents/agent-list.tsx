// The subagents' list (target §9 "Subagents"; ERNDL-1428), as the bar opens it: Main, then each subagent newest first,
// each with its status mark, its name (⑂ when forked), its model and its own folder, what it does (starting before its
// worker first reported it, thinking, its tools, answered, failed with Durable's reason, stopped) and its last activity;
// ⋯ offers Stop while it works (Stop on its conversation) and Archive (A's Archive). The archived ones are a fold, A's
// `archivedConversations` followed only while it is open, each with Restore. All of it is A's, read on the server: the
// list never wakes the session's worker (a row's Stop holds its conversation only while its menu is open).

import { Collapsible, IconButton, Menu } from "@earendil-works/elanor-react";
import {
	AgentConversation,
	type ConversationKey,
	type ModelChoice,
	NO_TIME,
	type ProviderRows,
	type SessionId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	ChevronRightIcon,
	ErrorLine,
	MoreHorizIcon,
	type RowStatus,
	SessionMark,
	TimeAgo,
	useAction,
	useHeld,
	useLive,
	useMessages,
	usePopup,
	useSessionModels,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import type { Agents, ConversationRow } from "./agents.ts";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/** A working conversation's mark, as a session's (no read marks: the list never says unread). */
export const WORKING: RowStatus = { attention: "working", summary: null, marks: {} };

/** The list: Main, the subagents, the archived ones' fold; a row's press opens its transcript (`onOpen`). */
export function AgentList({
	session,
	agents,
	archivedOpen: openAtFirst,
	onOpen,
}: {
	readonly session: SessionId;
	readonly agents: Agents;
	/** Whether the Archived fold starts open (every subagent archived). */
	readonly archivedOpen: boolean;
	readonly onOpen: (conversation: ConversationKey) => void;
}) {
	const { t } = useMessages(messages);
	const models = useSessionModels(session);
	const action = useAction();
	const archive = withTicks(agents.agent, "archive");
	const onArchive =
		archive === undefined
			? undefined
			: (conversation: ConversationKey) =>
					action.run((ctx) => archive.archiveAgent({ conversation, archived: true }, ctx));
	const [archivedOpen, setArchivedOpen] = useState(openAtFirst);
	return (
		<div className={styles.list}>
			<ul className={styles.rows}>
				{agents.mainRow === undefined ? null : (
					<AgentRow
						main
						models={models}
						name={t("main")}
						onOpen={onOpen}
						row={agents.mainRow}
						run={action.run}
						session={session}
					/>
				)}
				{agents.subagents.map(({ name, own, row }) => (
					<AgentRow
						folder={own.location?.folder}
						forked={own.forkedAt !== undefined}
						key={row.conversation}
						models={models}
						name={name}
						onArchive={onArchive}
						onOpen={onOpen}
						row={row}
						run={action.run}
						session={session}
					/>
				))}
			</ul>
			<Collapsible.Root onOpenChange={setArchivedOpen} open={archivedOpen}>
				<Collapsible.Trigger className={styles.fold} data-subagents-archived-fold="">
					<ChevronRightIcon className={styles.chevron} />
					{t("archived")}
				</Collapsible.Trigger>
				<Collapsible.Panel>
					{archivedOpen ? <ArchivedRows agents={agents} models={models} onOpen={onOpen} run={action.run} /> : null}
				</Collapsible.Panel>
			</Collapsible.Root>
			<ErrorLine text={action.error} />
		</div>
	);
}

/** Runs an act the way `useAction` does: its refusal is the list's error line. */
export type Run = ReturnType<typeof useAction>["run"];

/** One conversation's row: its press opens it; a subagent's ⋯ stops or archives it (`onArchive`, with Archive). */
function AgentRow({
	session,
	row,
	name,
	main,
	forked,
	folder,
	models,
	onOpen,
	onArchive,
	run,
}: {
	readonly session: SessionId;
	readonly row: ConversationRow;
	readonly name: string;
	readonly main?: boolean;
	readonly forked?: boolean;
	readonly folder?: string | undefined;
	readonly models: readonly ProviderRows[] | undefined;
	readonly onOpen: (conversation: ConversationKey) => void;
	readonly onArchive?: ((conversation: ConversationKey) => void) | undefined;
	readonly run: Run;
}) {
	const { t } = useMessages(messages);
	const busy = row.run.kind === "busy";
	return (
		<li className={styles.row} data-subagents-row={main === true ? "main" : name}>
			<button className={styles.open} onClick={() => onOpen(row.conversation)} type="button">
				<SessionMark row={runMark(row.run)} />
				<span className={styles.name}>
					{name}
					{forked === true ? (
						<span aria-label={t("forked")} className={styles.forked} role="img" title={t("forked")}>
							⑂
						</span>
					) : null}
				</span>
				<span className={styles.meta}>
					{[modelName(row.model, models), folder].filter((part) => part !== undefined).join(" · ")}
				</span>
				<span className={styles.state} data-subagents-state={row.run.kind}>
					<StateWords main={main === true} row={row} />
				</span>
				<TimeAgo at={row.lastActivityAt} className={styles.ago} />
			</button>
			{main === true || (onArchive === undefined && !busy) ? null : (
				<RowMenu
					name={name}
					onArchive={onArchive === undefined ? undefined : () => onArchive(row.conversation)}
					run={run}
					session={session}
					stoppable={busy ? row.conversation : undefined}
				/>
			)}
		</li>
	);
}

/**
 * A subagent's ⋯: Stop while it works (`stoppable`, its conversation: held only while the menu is open, offered with
 * Stop on it) and Archive (`onArchive`, with the reader's Archive).
 */
export function RowMenu({
	session,
	name,
	stoppable,
	onArchive,
	run,
}: {
	readonly session: SessionId;
	readonly name: string;
	readonly stoppable: ConversationKey | undefined;
	readonly onArchive: (() => void) | undefined;
	readonly run: Run;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	return (
		<Menu.Root {...popup}>
			<Menu.Trigger
				render={<IconButton aria-label={t("more", name)} data-subagents-more={name} hierarchy="tertiary" />}
			>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup data-subagents-menu="">
						{stoppable === undefined ? null : <StopItem conversation={stoppable} run={run} session={session} />}
						{onArchive === undefined ? null : (
							<Menu.Item data-subagents-archive="" onClick={onArchive}>
								{t("archive")}
							</Menu.Item>
						)}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** Stop for `conversation`, offered while the reader holds Stop on it (a person's Stop: its report says so). */
function StopItem({
	session,
	conversation,
	run,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly run: Run;
}) {
	const { t } = useMessages(messages);
	const stopper = withTicks(useLive(useHeld(AgentConversation, { session, conversation })), "stop");
	if (stopper === undefined) return null;
	return (
		<Menu.Item data-subagents-stop="" onClick={() => run((ctx) => stopper.abort(ctx))}>
			{t("stop")}
		</Menu.Item>
	);
}

/** The archived subagents (A's `archivedConversations`, followed while shown), each opening and with Restore. */
function ArchivedRows({
	agents,
	models,
	onOpen,
	run,
}: {
	readonly agents: Agents;
	readonly models: readonly ProviderRows[] | undefined;
	readonly onOpen: (conversation: ConversationKey) => void;
	readonly run: Run;
}) {
	const { t } = useMessages(messages);
	const read = withTicks(agents.agent, "read");
	const archived = useWatch(read?.archivedConversations);
	const archive = withTicks(agents.agent, "archive");
	if (archived === undefined) return null;
	if (archived.rows.length === 0) return <p className={styles.empty}>{t("noArchived")}</p>;
	return (
		<ul className={styles.rows} data-subagents-archived="">
			{archived.rows.map((row) => {
				const name = agents.named.get(row.conversation)?.name;
				return name === undefined ? null : (
					<li className={styles.row} data-subagents-row={name} key={row.conversation}>
						<button className={styles.open} onClick={() => onOpen(row.conversation)} type="button">
							<SessionMark row={IDLE} />
							<span className={styles.name}>{name}</span>
							<span className={styles.meta}>{modelName(row.model, models)}</span>
							<TimeAgo at={row.lastActivityAt} className={styles.ago} />
						</button>
						{archive === undefined ? null : (
							<button
								className={styles.restore}
								data-subagents-restore={name}
								onClick={() =>
									run((ctx) => archive.archiveAgent({ conversation: row.conversation, archived: false }, ctx))
								}
								type="button"
							>
								{t("restore")}
							</button>
						)}
					</li>
				);
			})}
		</ul>
	);
}

/** An idle conversation's mark: an empty slot, so names line up. */
const IDLE: RowStatus = { attention: "none", summary: null, marks: {} };

/** A conversation's run as a status mark: working, failed with its reason, else nothing. */
function runMark(run: ConversationRow["run"]): RowStatus {
	if (run.kind === "busy") return WORKING;
	if (run.kind === "failed") return { attention: "failed", summary: { reason: run.reason }, marks: {} };
	return IDLE;
}

/**
 * What a conversation does, in words: its step while it works; idle for the main one, starting for a subagent its
 * worker never reported (no activity seen), answered once it did; failed; stopped.
 */
function StateWords({ row, main }: { readonly row: ConversationRow; readonly main: boolean }) {
	const { t } = useMessages(messages);
	const { run } = row;
	switch (run.kind) {
		case "busy": {
			const step = run.work?.step;
			if (step === undefined || step.kind === "working") return t("working");
			if (step.kind === "thinking") return t("thinking");
			if (step.kind === "compacting") return t("compacting");
			return t("usingTools", step.names.join(", "));
		}
		case "failed":
			return t("failedWhy", run.reason);
		case "stopped":
			return t("stopped");
		case "idle":
			if (main) return t("idle");
			return row.lastActivityAt === NO_TIME ? t("starting") : t("answered");
	}
}

/**
 * A model's name as the session's providers list it, else its id (a model no provider here offers any more): short,
 * as a row shows it.
 */
function modelName(choice: ModelChoice | null, models: readonly ProviderRows[] | undefined): string | undefined {
	if (choice === null) return undefined;
	const offered = models
		?.find((row) => row.provider === choice.provider)
		?.models.find((m) => m.model === choice.model);
	return offered?.name ?? choice.model;
}
