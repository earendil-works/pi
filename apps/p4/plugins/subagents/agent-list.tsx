// The subagents' list (target §9 "Subagents"; ERNDL-1428), as the bar opens it: Main pinned on top, then the subagents,
// the running ones first, then by last activity, newest first; once there are more than `FILTER_FROM` a name filter at
// the top. One compact line a row: its status mark, its name (⑂ when forked), its model, what it does (starting before
// its worker first reported it, thinking, its tools, answered, failed with Durable's reason, stopped) and its last
// activity; ⋯ offers Archive (A's Archive tick). Stopping is the subagent's own composer's, as for the main one. The
// rows scroll on their own under the filter, the popover's or sheet's height the room there is. The archived ones are a
// fold at the bottom, A's `archivedConversations` held only while it is open (its failure said), each with Restore.
// Archive and Restore wait while one is under way. All of it is A's, read on the server: the list never wakes the
// session's worker.

import { Collapsible, IconButton, Menu } from "@earendil-works/elanor-react";
import { matchesWords, NO_TIME, type SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey, ModelChoice } from "@earendil-works/p4/v1/harness";
import type { ProviderRows } from "@earendil-works/p4/v1/providers";
import {
	ChevronRightIcon,
	ErrorLine,
	MoreHorizIcon,
	SearchField,
	useAction,
	useMessages,
	usePopup,
} from "@earendil-works/p4/v1/web";
import { useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { type RowStatus, SessionMark, TimeAgo, useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import { memo, useMemo, useState } from "react";
import type { Agents, ConversationRow } from "./agents.ts";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/** A working conversation's mark, as a session's (no read marks: the list never says unread). */
const WORKING: RowStatus = { attention: "working", summary: null, marks: {} };

/**
 * How many subagents the list shows before it offers a name filter: about the rows that fit without scrolling in the
 * popover above a laptop's composer (eight rows of the desktop's 2.5rem, 20rem, under the popover's usual room), and a
 * phone's sheet's first screen; past them a name is quicker to type than to find.
 */
const FILTER_FROM = 8;

/** The list: Main, the subagents, the archived ones' fold; a row's press opens its transcript (`onOpen`). */
export function AgentList({
	session,
	agents,
	onOpen,
}: {
	readonly session: SessionId;
	readonly agents: Agents;
	readonly onOpen: (conversation: ConversationKey) => void;
}) {
	const { t } = useMessages(messages);
	// The model names: none while the models load, are refused or fail (a row then shows the model's id).
	const offered = useSessionModels(session, "own");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const action = useAction(agents.agent);
	const { run } = action;
	// Archive's snapshot: one object while the grant stays.
	const archiver = agents.agent.can.archive;
	// Archives or restores a subagent, refusals on the list's error line; none without the reader's Archive. One
	// function while Archive and the action stay, so the memo rows don't render for a list change not theirs.
	const archive = useMemo(
		() =>
			archiver &&
			((conversation: ConversationKey, archived: boolean) =>
				void run((ctx) => archiver.archiveAgent({ conversation, archived }, ctx))),
		[archiver, run],
	);
	const [query, setQuery] = useState("");
	const [archivedOpen, setArchivedOpen] = useState(false);
	const shown = query === "" ? agents.subagents : agents.subagents.filter(({ name }) => matchesWords(name, query));
	return (
		<div className={styles.list}>
			{/* Shown while a name is typed too: a filter that filters is never hidden. */}
			{agents.subagents.length > FILTER_FROM || query !== "" ? (
				<SearchField
					data={{ "data-subagents-filter": "" }}
					onChange={setQuery}
					placeholder={t("filter")}
					value={query}
				/>
			) : null}
			<ul className={styles.rows} data-subagents-rows="">
				{agents.mainRow === undefined ? null : (
					<AgentRow main models={models} name={t("main")} onOpen={onOpen} row={agents.mainRow} />
				)}
				{shown.map(({ name, own, row }) => (
					<AgentRow
						archive={archive}
						folder={own.location?.folder}
						forked={own.forkedAt !== undefined}
						key={row.conversation}
						models={models}
						name={name}
						onOpen={onOpen}
						pending={action.pending}
						row={row}
					/>
				))}
			</ul>
			<Collapsible.Root onOpenChange={setArchivedOpen} open={archivedOpen}>
				<Collapsible.Trigger className={styles.fold} data-subagents-archived-fold="">
					<ChevronRightIcon className={styles.chevron} />
					{t("archived")}
				</Collapsible.Trigger>
				<Collapsible.Panel>
					{archivedOpen ? (
						<ArchivedRows
							archive={archive}
							models={models}
							named={agents.named}
							onOpen={onOpen}
							pending={action.pending}
							session={session}
						/>
					) : null}
				</Collapsible.Panel>
			</Collapsible.Root>
			<ErrorLine text={action.error} />
		</div>
	);
}

/** Archives (`archived`) or restores a subagent: the list's, with the reader's Archive. */
type Archive = (conversation: ConversationKey, archived: boolean) => void;

/**
 * One conversation's row: its press opens it; a subagent's ⋯ archives it (with the reader's Archive). A memo row: its
 * props are the reported row (kept while unchanged), scalars and stable functions.
 */
const AgentRow = memo(function AgentRow({
	row,
	name,
	main,
	forked,
	folder,
	models,
	onOpen,
	archive,
	pending,
}: {
	readonly row: ConversationRow;
	readonly name: string;
	readonly main?: boolean;
	readonly forked?: boolean;
	readonly folder?: string | undefined;
	readonly models: readonly ProviderRows[] | undefined;
	readonly onOpen: (conversation: ConversationKey) => void;
	readonly archive?: Archive | undefined;
	/** An archive or restore of the list under way: the controls wait. */
	readonly pending?: boolean;
}) {
	const { t } = useMessages(messages);
	return (
		<li className={styles.row} data-subagents-row={main === true ? "main" : name}>
			<button className={styles.open} onClick={() => onOpen(row.conversation)} type="button">
				<SessionMark row={runMark(row.run)} />
				<span className={styles.name}>
					<span className={styles.cut}>{name}</span>
					{forked === true ? (
						<span aria-label={t("forked")} className={styles.forked} role="img" title={t("forked")}>
							⑂
						</span>
					) : null}
				</span>
				<span className={styles.meta} title={folder}>
					{modelName(row.model, models)}
				</span>
				<span className={styles.state} data-subagents-state={row.run.kind}>
					<StateWords main={main === true} row={row} />
				</span>
				<TimeAgo at={row.lastActivityAt} className={styles.ago} />
			</button>
			{main === true || archive === undefined ? null : (
				<ArchiveMenu
					archived={false}
					name={name}
					onChoose={() => archive(row.conversation, true)}
					pending={pending === true}
				/>
			)}
		</li>
	);
});

/**
 * A subagent's ⋯ (a list row's, its breadcrumb's): Archive, or Restore for an `archived` one (`onChoose`). A memo: given
 * a stable `onChoose`, it renders only when its subagent's name or state changes.
 */
export const ArchiveMenu = memo(function ArchiveMenu({
	name,
	archived,
	onChoose,
	pending,
}: {
	readonly name: string;
	readonly archived: boolean;
	readonly onChoose: () => void;
	/** An archive or restore under way: the item waits. */
	readonly pending: boolean;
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
						<Menu.Item
							data-subagents-archive={archived ? "restore" : "archive"}
							disabled={pending}
							onClick={onChoose}
						>
							{archived ? t("restore") : t("archive")}
						</Menu.Item>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
});

/** What the fold reads of A: the archived subagents, followed while it shows them. */
const ARCHIVED = ["archivedConversations"] as const;

/**
 * The archived subagents (A's `archivedConversations`, held while the fold shows them), each opening and with Restore;
 * a list that can't be read says why.
 */
function ArchivedRows({
	session,
	named,
	models,
	onOpen,
	archive,
	pending,
}: {
	readonly session: SessionId;
	readonly named: Agents["named"];
	readonly models: readonly ProviderRows[] | undefined;
	readonly onOpen: (conversation: ConversationKey) => void;
	readonly archive: Archive | undefined;
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	const hold = useSessionAgent(session, ARCHIVED);
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <p className={styles.empty}>{hold.why ?? t("unavailable")}</p>;
		case "failed":
			return <ErrorLine text={hold.error} />;
	}
	const archived = hold.held.data.archivedConversations;
	if (archived.rows.length === 0) return <p className={styles.empty}>{t("noArchived")}</p>;
	return (
		<ul className={styles.rows} data-subagents-archived="">
			{archived.rows.map((row) => {
				const name = named.get(row.conversation)?.name;
				return name === undefined ? null : (
					<ArchivedRow
						archive={archive}
						key={row.conversation}
						models={models}
						name={name}
						onOpen={onOpen}
						pending={pending}
						row={row}
					/>
				);
			})}
		</ul>
	);
}

/** One archived subagent: its press opens it, Restore with the reader's Archive. A memo row, as `AgentRow`. */
const ArchivedRow = memo(function ArchivedRow({
	row,
	name,
	models,
	onOpen,
	archive,
	pending,
}: {
	readonly row: ConversationRow;
	readonly name: string;
	readonly models: readonly ProviderRows[] | undefined;
	readonly onOpen: (conversation: ConversationKey) => void;
	readonly archive: Archive | undefined;
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	return (
		<li className={styles.row} data-subagents-row={name}>
			<button className={styles.open} onClick={() => onOpen(row.conversation)} type="button">
				<SessionMark row={IDLE} />
				<span className={styles.name}>
					<span className={styles.cut}>{name}</span>
				</span>
				<span className={styles.meta}>{modelName(row.model, models)}</span>
				<span className={styles.state} />
				<TimeAgo at={row.lastActivityAt} className={styles.ago} />
			</button>
			{archive === undefined ? null : (
				<button
					className={styles.restore}
					data-subagents-restore={name}
					disabled={pending}
					onClick={() => archive(row.conversation, false)}
					type="button"
				>
					{t("restore")}
				</button>
			)}
		</li>
	);
});

/** An idle conversation's mark: an empty slot, so names line up. */
const IDLE: RowStatus = { attention: "none", summary: null, marks: {} };

/** A conversation's run as a status mark: working, failed with its reason, else nothing. */
export function runMark(run: ConversationRow["run"]): RowStatus {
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
