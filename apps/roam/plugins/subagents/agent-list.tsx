// The subagents' list (target §9 "Subagents"), as the summary's popover shows it: the subagents grouped by what their
// runs came to (failed, running, done; a group alone without its heading), one line a row (the name, its model where
// it differs from the main one's, its time or how long it runs; why it failed under a failed one), a row's press
// opening it in its tab, Archive per row (Restore for an archived one), Archive all for every done one, the archived
// ones' fold at the end. All of it is A's own lists,
// read on the server: the list never wakes the session's worker. The archived ones' fold starts closed (the summary,
// and with it the list, shows only while one is not archived). Stopping is the subagent's own composer's, as for the
// main one.

import { Button, Collapsible, IconButton, type IconButtonProps, Tooltip } from "@earendil-works/elanor-react";
import { type MessagesOf, matchesWords, type SessionId, type Translator } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import type { ConversationInfo, SubagentRow } from "@earendil-works/pi-roam/v1/sessions";
import {
	ArchiveIcon,
	CallSplitIcon,
	ChevronRightIcon,
	ErrorLine,
	NotAvailable,
	SearchField,
	UnarchiveIcon,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { type SessionAgent, TimeAgo, useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	cloneElement,
	memo,
	type ReactElement,
	type ReactNode,
	useId,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { byWork, type Group, groupOf } from "./agents.ts";
import { Elapsed } from "./elapsed.tsx";
import { messages } from "./messages.ts";
import styles from "./subagents.module.css";

/**
 * How many subagents the list shows before it offers a name filter: about the rows that fit without scrolling in the
 * popover above a laptop's composer, and a phone's first screen of it; past them a name is quicker to type than to
 * find.
 */
const FILTER_FROM = 8;

/** The groups in the order the list shows them: what needs the reader first. */
const GROUPS: readonly Group[] = ["failed", "running", "done"];

/** A subagent's model in words where it differs from the main conversation's, else nothing (`Listed`). */
type ModelWords = (choice: ModelChoice | null) => string | undefined;

/** What the list reads of A: its subagents, its conversations (the main one's row) and which one is main. */
const LIST_READ = ["subagents", "conversations", "main"] as const;

/** The plugin's texts in the reader's language. */
type Texts = Translator<(typeof messages)["namespace"], MessagesOf<typeof messages>>;

/** Opens a subagent from the list: in its tab. */
type Open = (conversation: ConversationKey) => void;

/**
 * The list: the subagents by group, the archived ones' fold; a row's press opens its subagent (`onOpen`). A's refusal
 * or failure says why.
 */
export function AgentList({ session, onOpen }: { readonly session: SessionId; readonly onOpen: Open }) {
	const hold = useSessionAgent(session, LIST_READ);
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return <Listed held={hold.held} onOpen={onOpen} session={session} />;
	}
}

/** The list over A as it reads it (see `AgentList`). */
function Listed({
	session,
	held,
	onOpen,
}: {
	readonly session: SessionId;
	readonly held: SessionAgent<typeof LIST_READ>;
	readonly onOpen: Open;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const { run } = action;
	// Archive's snapshot: one object while the grant stays.
	const archiver = held.can.archive;
	// Archives or restores a subagent, refusals on the list's error line; none without the reader's Archive. One
	// function while Archive and the action stay, so the memo rows don't render for a list change not theirs.
	const archive = useMemo(
		() =>
			archiver &&
			((conversation: ConversationKey, archived: boolean) =>
				void run((ctx) => archiver.archiveAgent({ conversation, archived }, ctx))),
		[archiver, run],
	);
	const { subagents, conversations, main } = held.data;
	const ordered = useMemo(() => byWork(subagents.rows), [subagents]);
	const mainRow = useMemo(() => conversations.rows.find((row) => row.conversation === main), [conversations, main]);
	const [query, setQuery] = useState("");
	const groups = useMemo(
		() => grouped(query === "" ? ordered : ordered.filter(({ name }) => matchesWords(name, query))),
		[ordered, query],
	);
	// Every done one, in one call out whose pending state holds the controls until the last is in; not while a name is
	// typed, as it would archive only those shown.
	const done = groups.done;
	const archiveDone = useMemo(
		() =>
			archiver === undefined || done.length < 2 || query !== ""
				? undefined
				: () =>
						void run(async (ctx) => {
							for (const row of done)
								await archiver.archiveAgent({ conversation: row.conversation, archived: true }, ctx);
						}),
		[archiver, run, done, query],
	);
	const modelWords = useModelWords(session, mainRow?.model ?? null);
	const alone = GROUPS.filter((group) => groups[group].length > 0).length === 1;
	const element = useRef<HTMLDivElement>(null);
	// A row archived takes its focused button with it: the focus stays in the list, so Escape still closes it.
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs at each change of the rows, which take the focus away.
	useLayoutEffect(() => {
		const list = element.current;
		if (list !== null && (document.activeElement === document.body || document.activeElement === null)) list.focus();
	}, [subagents]);
	return (
		<div className={styles.list} ref={element} tabIndex={-1}>
			{/* Shown while a name is typed too: a filter that filters is never hidden. */}
			{ordered.length > FILTER_FROM || query !== "" ? (
				<SearchField
					data={{ "data-subagents-filter": "" }}
					onChange={setQuery}
					placeholder={t("filter")}
					value={query}
				/>
			) : null}
			<div className={styles.groups} data-subagents-rows="">
				{GROUPS.map((group) =>
					groups[group].length === 0 ? null : (
						<GroupRows
							action={
								group === "done" && archiveDone !== undefined ? (
									<Button
										data-subagents-archive-done=""
										density="compact"
										hierarchy="tertiary"
										onClick={archiveDone}
										pending={action.pending}
									>
										{t("archiveDone")}
									</Button>
								) : null
							}
							alone={alone}
							group={group}
							key={group}
						>
							{groups[group].map((row) => (
								<AgentRow
									archive={archive}
									key={row.conversation}
									modelWords={modelWords}
									onOpen={onOpen}
									pending={action.pending}
									row={row}
								/>
							))}
						</GroupRows>
					),
				)}
				<Collapsible.Root className={styles.archivedFold}>
					<Collapsible.Trigger className={styles.fold} data-subagents-archived-fold="">
						{/* The word first, on the list's line as every section's; the chevron after it. */}
						{t("archived")}
						<ChevronRightIcon className={styles.chevron} />
					</Collapsible.Trigger>
					{/* Its content mounts only while open. */}
					<Collapsible.Panel>
						<ArchivedRows
							archive={archive}
							modelWords={modelWords}
							onOpen={onOpen}
							pending={action.pending}
							session={session}
						/>
					</Collapsible.Panel>
				</Collapsible.Root>
			</div>
			<ErrorLine text={action.error} />
		</div>
	);
}

/** The subagents by group, each in the list's order (running first, then by last activity). */
function grouped(rows: readonly SubagentRow[]): Readonly<Record<Group, readonly SubagentRow[]>> {
	const groups: Record<Group, SubagentRow[]> = { failed: [], running: [], done: [] };
	for (const row of rows) groups[groupOf(row)].push(row);
	return groups;
}

/**
 * A model's words for a row where it differs from `main` (the main conversation's): there it says something. One
 * function while the main model and the session's model names stay, so the memo rows render not at the main one's
 * reports.
 */
function useModelWords(session: SessionId, main: ModelChoice | null): ModelWords {
	// The model names: none while the models load, are refused or fail (a row then shows the model's id).
	const offered = useSessionModels(session, "own");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const provider = main?.provider;
	const model = main?.model;
	return useMemo(
		() => (choice) =>
			choice === null || (choice.provider === provider && choice.model === model)
				? undefined
				: modelName(choice, models),
		[provider, model, models],
	);
}

/** The heading of each group (see `Group`). */
const GROUP_TITLES = { failed: "groupFailed", running: "groupRunning", done: "groupDone" } as const;

/**
 * One group's rows under its heading: none when it is the list's only group, unless it has an `action` (Archive all),
 * which keeps its heading beside it on one line.
 */
function GroupRows({
	group,
	alone,
	action,
	children,
}: {
	readonly group: Group;
	readonly alone: boolean;
	readonly action: ReactNode;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const title = useId();
	return (
		// A group of the list, not of a form's fields: a `fieldset` would say otherwise.
		// biome-ignore lint/a11y/useSemanticElements: the rows aren't a form's.
		<div
			aria-label={alone && action === null ? t(GROUP_TITLES[group]) : undefined}
			aria-labelledby={alone && action === null ? undefined : title}
			className={styles.group}
			data-subagents-group={group}
			role="group"
		>
			{alone && action === null ? null : (
				<div className={styles.groupHead}>
					<span id={title}>{t(GROUP_TITLES[group])}</span>
					{action}
				</div>
			)}
			<ul className={styles.rows}>{children}</ul>
		</div>
	);
}

/** Archives (`archived`) or restores a subagent: the list's, with the reader's Archive. */
type Archive = (conversation: ConversationKey, archived: boolean) => void;

/** Durable's reasons for a run that failed (`RunFailureReason`; a stopped one is none), each in a person's words. */
const FAILURES = {
	model_error: "failedModel",
	no_model: "failedNoModel",
	reset: "failedReset",
	faulted: "failedFault",
	orphaned: "failedOrphaned",
	interrupted: "failedInterrupted",
	restart_limit: "failedRestarts",
	nothing_to_answer: "failedNothing",
	turn_limit: "failedTurns",
} as const;

/** The reasons whose detail says nothing to a person: another code ("missing_task"), a bare count ("3 turns"). */
const WORDLESS: ReadonlySet<string> = new Set(["orphaned", "turn_limit"]);

/** What a person reads of the failure `run`: the words that came with it, else its reason's. */
function failureWords(run: Extract<SubagentRow["run"], { kind: "failed" }>, t: Texts): string {
	if (run.detail !== undefined && run.detail !== "" && !WORDLESS.has(run.reason)) return run.detail;
	// The reason travels as text: one this page doesn't know is none of these.
	return t(FAILURES[run.reason as keyof typeof FAILURES] ?? "failedOther");
}

/**
 * One subagent's row: its press opens it; Archive beside it with the reader's Archive. A memo row: its props are the
 * reported row (kept while unchanged), scalars and stable functions.
 */
const AgentRow = memo(function AgentRow({
	row,
	modelWords,
	onOpen,
	archive,
	pending,
}: {
	readonly row: SubagentRow;
	readonly modelWords: ModelWords;
	readonly onOpen: Open;
	readonly archive: Archive | undefined;
	/** An archive or restore of the list under way: the controls wait. */
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	const { run, name } = row;
	const model = modelWords(row.model);
	return (
		<li className={styles.row} data-subagents-row={name} data-subagents-state={run.kind}>
			<button className={styles.open} onClick={() => onOpen(row.conversation)} type="button">
				<span className={styles.name}>
					<span className={styles.cut}>{name}</span>
					{row.forked ? (
						<CallSplitIcon aria-label={t("forked")} className={styles.forked}>
							<title>{t("forked")}</title>
						</CallSplitIcon>
					) : null}
					{model === undefined ? null : <span className={styles.model}>{model}</span>}
				</span>
				<RowTime row={row} />
				{/* Why it failed is the one state worth a line: the group says the rest. */}
				{run.kind === "failed" ? (
					<span className={styles.what} title={row.location?.folder}>
						<span className={styles.failed} data-subagents-failure="">
							{failureWords(run, t)}
						</span>
					</span>
				) : null}
			</button>
			{archive === undefined ? null : (
				<span className={styles.rowActions}>
					<RowAction
						button={
							<IconButton
								data-subagents-archive={name}
								disabled={pending}
								focusableWhenDisabled
								onClick={() => archive(row.conversation, true)}
							/>
						}
						label={t("archiveOne", name)}
					>
						<ArchiveIcon />
					</RowAction>
				</span>
			)}
		</li>
	);
});

/**
 * One of a row's icon actions: Elanor's tertiary icon button (`button`, its press and hooks), named by `label`, which
 * its tooltip shows too, so a pointer tells it from the row's own press.
 */
function RowAction({
	label,
	button,
	children,
}: {
	readonly label: string;
	readonly button: ReactElement<IconButtonProps>;
	readonly children: ReactNode;
}) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger render={cloneElement(button, { "aria-label": label, hierarchy: "tertiary" })}>
				{children}
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup>{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}

/**
 * A row's time, at its end: while it runs the agents' working mark (as the summary and a run's line draw it) and how
 * long the run has gone on (just the mark while it starts); else how long ago it was last active. The group says the
 * rest: no mark before the name, so every name starts on the list's one line.
 */
function RowTime({ row }: { readonly row: ConversationInfo }) {
	const { run } = row;
	if (groupOf(row) !== "running") return <TimeAgo at={row.lastActivityAt} className={styles.when} />;
	return (
		<span className={styles.when}>
			<WorkingMark working />
			{run.kind === "busy" && run.work !== undefined ? <Elapsed from={run.work.startedAt} /> : null}
		</span>
	);
}

/** What the fold reads of A: the archived subagents. */
const ARCHIVED = ["archivedSubagents"] as const;

/**
 * The archived subagents (A's `archivedSubagents`), each opening and with Restore; a list that can't be read says why.
 */
function ArchivedRows({
	session,
	modelWords,
	onOpen,
	archive,
	pending,
}: {
	readonly session: SessionId;
	readonly modelWords: ModelWords;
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
	const archived = hold.held.data.archivedSubagents;
	if (archived.rows.length === 0) return <p className={styles.empty}>{t("noArchived")}</p>;
	return (
		<ul className={styles.rows} data-subagents-archived="">
			{archived.rows.map((row) => (
				<ArchivedRow
					archive={archive}
					key={row.conversation}
					modelWords={modelWords}
					onOpen={onOpen}
					pending={pending}
					row={row}
				/>
			))}
		</ul>
	);
}

/** One archived subagent: its press opens it, Restore with the reader's Archive. A memo row, as `AgentRow`. */
const ArchivedRow = memo(function ArchivedRow({
	row,
	modelWords,
	onOpen,
	archive,
	pending,
}: {
	readonly row: SubagentRow;
	readonly modelWords: ModelWords;
	readonly onOpen: (conversation: ConversationKey) => void;
	readonly archive: Archive | undefined;
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	const { name } = row;
	const model = modelWords(row.model);
	return (
		<li className={styles.row} data-subagents-row={name}>
			<button className={styles.open} onClick={() => onOpen(row.conversation)} type="button">
				<span className={styles.name}>
					<span className={styles.cut}>{name}</span>
					{model === undefined ? null : <span className={styles.model}>{model}</span>}
				</span>
				<TimeAgo at={row.lastActivityAt} className={styles.when} />
			</button>
			{archive === undefined ? null : (
				<span className={styles.rowActions}>
					<RowAction
						button={
							<IconButton
								data-subagents-restore={name}
								disabled={pending}
								focusableWhenDisabled
								onClick={() => archive(row.conversation, false)}
							/>
						}
						label={t("restoreOne", name)}
					>
						<UnarchiveIcon />
					</RowAction>
				</span>
			)}
		</li>
	);
});

/**
 * A model's name as the session's providers list it, else its id (a model no provider here offers): short, as a row
 * shows it.
 */
function modelName(choice: ModelChoice, models: readonly ProviderRows[] | undefined): string {
	const offered = models
		?.find((row) => row.provider === choice.provider)
		?.models.find((m) => m.model === choice.model);
	return offered?.name ?? choice.model;
}
