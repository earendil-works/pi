// The subagents' list (target §9 "Subagents"; ERNDL-1428), as the bar opens it: Main pinned on top, then the subagents,
// the running ones first, then by last activity, newest first; once there are more than `FILTER_FROM` a name filter at
// the top. One compact line a row: its status mark, its name (⑂ when forked), its model, what it does (starting before
// its worker first reported it, thinking, its tools, answered, failed with Durable's reason, stopped) and its last
// activity; ⋯ offers Archive (A's Archive tick). Stopping is the subagent's own composer's, as for the main one. The
// rows scroll on their own under the filter, the popover's or sheet's height the room there is. The archived ones are a
// fold at the bottom, A's `archivedConversations` followed only while it is open, each with Restore. A row renders again
// only when its own data changes (rows are memoized over A's row objects, which a list keeps while they don't change).
// All of it is A's, read on the server: the list never wakes the session's worker.

import { Collapsible, IconButton, Menu } from "@earendil-works/elanor-react";
import {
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
	matchesWords,
	type RowStatus,
	SearchField,
	SessionMark,
	TimeAgo,
	useAction,
	useMessages,
	usePopup,
	useSessionModels,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Agents, ConversationRow, Subagent } from "./agents.ts";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/** A working conversation's mark, as a session's (no read marks: the list never says unread). */
export const WORKING: RowStatus = { attention: "working", summary: null, marks: {} };

/**
 * How many subagents the list shows before it offers a name filter: about the rows that fit without scrolling in the
 * popover above a laptop's composer (eight rows of the desktop's 2.5rem, 20rem, under the popover's usual room), and a
 * phone's sheet's first screen; past them a name is quicker to type than to find.
 */
export const FILTER_FROM = 8;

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
	const acts = useActs(agents, action.run, onOpen);
	const [query, setQuery] = useState("");
	const [archivedOpen, setArchivedOpen] = useState(openAtFirst);
	const ordered = useMemo(() => [...agents.subagents].sort(byWork), [agents.subagents]);
	const shown = query === "" ? ordered : ordered.filter(({ name }) => matchesWords(name, query));
	return (
		<div className={styles.list}>
			{agents.subagents.length > FILTER_FROM ? (
				<SearchField
					data={{ "data-subagents-filter": "" }}
					onChange={setQuery}
					placeholder={t("filter")}
					value={query}
				/>
			) : null}
			<ul className={styles.rows} data-subagents-rows="">
				{agents.mainRow === undefined ? null : (
					<AgentRow acts={acts} main models={models} name={t("main")} row={agents.mainRow} />
				)}
				{shown.map(({ name, own, row }) => (
					<AgentRow
						acts={acts}
						folder={own.location?.folder}
						forked={own.forkedAt !== undefined}
						key={row.conversation}
						models={models}
						name={name}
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
					{archivedOpen ? <ArchivedRows acts={acts} agents={agents} models={models} /> : null}
				</Collapsible.Panel>
			</Collapsible.Root>
			<ErrorLine text={action.error} />
		</div>
	);
}

/** Running first, then the newest activity first. */
function byWork(a: Subagent, b: Subagent): number {
	const busy = Number(b.row.run.kind === "busy") - Number(a.row.run.kind === "busy");
	return busy !== 0 ? busy : b.row.lastActivityAt - a.row.lastActivityAt;
}

/** What a row does, one object for the list's life: a row renders again only for its own data. */
type Acts = {
	readonly open: (conversation: ConversationKey) => void;
	/** Archives or restores a subagent; `undefined` without the reader's Archive. */
	readonly archive: ((conversation: ConversationKey, archived: boolean) => void) | undefined;
};

/** The rows' acts over `agents`' Archive tick, refusals through `run` (the list's error line), opening by `onOpen`. */
function useActs(
	agents: Agents,
	run: ReturnType<typeof useAction>["run"],
	onOpen: (conversation: ConversationKey) => void,
): Acts {
	const archiver = withTicks(agents.agent, "archive");
	// Read when pressed: `run` and `onOpen` may be new functions each render.
	const latest = useRef({ archiver, run, onOpen });
	useLayoutEffect(() => {
		latest.current = { archiver, run, onOpen };
	});
	const can = archiver !== undefined;
	return useMemo<Acts>(
		() => ({
			open: (conversation) => latest.current.onOpen(conversation),
			archive: can
				? (conversation, archived) =>
						latest.current.run((ctx) => latest.current.archiver!.archiveAgent({ conversation, archived }, ctx))
				: undefined,
		}),
		[can],
	);
}

/** One conversation's row: its press opens it; a subagent's ⋯ archives it (with the reader's Archive). */
const AgentRow = memo(function AgentRow({
	row,
	name,
	main,
	forked,
	folder,
	models,
	acts,
}: {
	readonly row: ConversationRow;
	readonly name: string;
	readonly main?: boolean;
	readonly forked?: boolean;
	readonly folder?: string | undefined;
	readonly models: readonly ProviderRows[] | undefined;
	readonly acts: Acts;
}) {
	const { t } = useMessages(messages);
	const { archive } = acts;
	return (
		<li className={styles.row} data-subagents-row={main === true ? "main" : name}>
			<button className={styles.open} onClick={() => acts.open(row.conversation)} type="button">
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
				<ArchiveMenu archived={false} name={name} onChoose={() => archive(row.conversation, true)} />
			)}
		</li>
	);
});

/** A subagent's ⋯ (a list row's, its breadcrumb's): Archive, or Restore for an `archived` one (`onChoose`). */
export function ArchiveMenu({
	name,
	archived,
	onChoose,
}: {
	readonly name: string;
	readonly archived: boolean;
	readonly onChoose: () => void;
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
						<Menu.Item data-subagents-archive={archived ? "restore" : "archive"} onClick={onChoose}>
							{archived ? t("restore") : t("archive")}
						</Menu.Item>
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/** The archived subagents (A's `archivedConversations`, followed while shown), each opening and with Restore. */
function ArchivedRows({
	agents,
	models,
	acts,
}: {
	readonly agents: Agents;
	readonly models: readonly ProviderRows[] | undefined;
	readonly acts: Acts;
}) {
	const { t } = useMessages(messages);
	const read = withTicks(agents.agent, "read");
	const archived = useWatch(read?.archivedConversations);
	if (archived === undefined) return null;
	if (archived.rows.length === 0) return <p className={styles.empty}>{t("noArchived")}</p>;
	return (
		<ul className={styles.rows} data-subagents-archived="">
			{archived.rows.map((row) => {
				const name = agents.named.get(row.conversation)?.name;
				return name === undefined ? null : (
					<ArchivedRow acts={acts} key={row.conversation} models={models} name={name} row={row} />
				);
			})}
		</ul>
	);
}

/** One archived subagent: its press opens it, Restore with the reader's Archive. */
const ArchivedRow = memo(function ArchivedRow({
	row,
	name,
	models,
	acts,
}: {
	readonly row: ConversationRow;
	readonly name: string;
	readonly models: readonly ProviderRows[] | undefined;
	readonly acts: Acts;
}) {
	const { t } = useMessages(messages);
	const { archive } = acts;
	const restore = useCallback(() => archive?.(row.conversation, false), [archive, row.conversation]);
	return (
		<li className={styles.row} data-subagents-row={name}>
			<button className={styles.open} onClick={() => acts.open(row.conversation)} type="button">
				<SessionMark row={IDLE} />
				<span className={styles.name}>
					<span className={styles.cut}>{name}</span>
				</span>
				<span className={styles.meta}>{modelName(row.model, models)}</span>
				<span className={styles.state} />
				<TimeAgo at={row.lastActivityAt} className={styles.ago} />
			</button>
			{archive === undefined ? null : (
				<button className={styles.restore} data-subagents-restore={name} onClick={restore} type="button">
					{t("restore")}
				</button>
			)}
		</li>
	);
});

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
