// The subagents' list (target §9 "Subagents"), as the summary's popover shows it: the subagents grouped by what their
// runs came to (failed, running, done; a group alone without its heading), two lines a row (the name and its time,
// then what it does or how it ended), a row's press opening it (in a tab where the host has an area), Open in full view
// and Archive per row, Archive all for every done one, the archived ones' fold at the end. In a
// subagent's view Main is pinned on top, the way back, and the shown one's row is selected. All of it is A's own lists,
// read on the server: the list never wakes the session's worker. The archived ones' fold is open from the start while
// every subagent is archived, and opens when the last one is archived with the list open. Stopping is the subagent's
// own composer's, as for the main one.

import { Button, Collapsible, IconButton, type IconButtonProps, Tooltip } from "@earendil-works/elanor-react";
import { matchesWords, type SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey, ModelChoice } from "@earendil-works/p4/v1/harness";
import type { ProviderRows } from "@earendil-works/p4/v1/providers";
import type { ConversationInfo, SubagentRow } from "@earendil-works/p4/v1/sessions";
import {
	ArchiveIcon,
	CallSplitIcon,
	ChevronRightIcon,
	ErrorLine,
	Menu,
	MoreHorizIcon,
	NotAvailable,
	OpenInFullIcon,
	SearchField,
	useAction,
	useMessages,
	usePopup,
} from "@earendil-works/p4/v1/web";
import { useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { type SessionAgent, TimeAgo, useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import { WorkingMark } from "@earendil-works/p4/v1/web/transcript";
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

/** Opens a conversation from the list. */
type Open = (conversation: ConversationKey) => void;

/**
 * How the list opens a subagent: where the host has an area, a row's press in a tab (`tab`) and its Open in full view
 * in full view (`full`); else a row's press in full view. Main always opens in full view.
 */
export type ListOpens =
	| { readonly kind: "tab"; readonly tab: Open; readonly full: Open }
	| { readonly kind: "full"; readonly full: Open };

/**
 * The list: in a subagent's view Main pinned on top, then the subagents by group, the archived ones' fold; a row's
 * press opens its subagent as `opens` says, Main in full view; `shown` the conversation shown, its row selected. A's
 * refusal or failure says why.
 */
export function AgentList({
	session,
	shown,
	opens,
}: {
	readonly session: SessionId;
	readonly shown: ConversationKey;
	readonly opens: ListOpens;
}) {
	const hold = useSessionAgent(session, LIST_READ);
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return <Listed held={hold.held} opens={opens} session={session} shown={shown} />;
	}
}

/** The list over A as it reads it (see `AgentList`). */
function Listed({
	session,
	held,
	shown,
	opens,
}: {
	readonly session: SessionId;
	readonly held: SessionAgent<typeof LIST_READ>;
	readonly shown: ConversationKey;
	readonly opens: ListOpens;
}) {
	const { t } = useMessages(messages);
	// A row's press, and its Open in full view where the press opens a tab.
	const onOpen = opens.kind === "tab" ? opens.tab : opens.full;
	const onOpenFull = opens.kind === "tab" ? opens.full : undefined;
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
				{/* In a subagent's view the way back first, apart from the groups. */}
				{mainRow === undefined || shown === main ? null : (
					<ul className={styles.rows}>
						<MainRow onOpen={opens.full} row={mainRow} />
					</ul>
				)}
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
									onOpenFull={onOpenFull}
									pending={action.pending}
									row={row}
									selected={row.conversation === shown}
								/>
							))}
						</GroupRows>
					),
				)}
				{/* Open from the start while every subagent is archived: then they are what the list is for. Keyed by it, so
				the last one archived with the list open opens it too (`defaultOpen` is read only as the fold mounts). */}
				<Collapsible.Root
					className={styles.archivedFold}
					defaultOpen={ordered.length === 0}
					key={ordered.length === 0 ? "all-archived" : "some"}
				>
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
							shown={shown}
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

/**
 * One subagent's row: its press opens it; Open in full view and Archive beside it (each where offered: a full view
 * apart from the press, the reader's Archive); `selected` while its conversation shows. A memo row: its props are the
 * reported row (kept while unchanged), scalars and stable functions.
 */
const AgentRow = memo(function AgentRow({
	row,
	selected,
	modelWords,
	onOpen,
	onOpenFull,
	archive,
	pending,
}: {
	readonly row: SubagentRow;
	readonly selected: boolean;
	readonly modelWords: ModelWords;
	readonly onOpen: Open;
	readonly onOpenFull: Open | undefined;
	readonly archive: Archive | undefined;
	/** An archive or restore of the list under way: the controls wait. */
	readonly pending: boolean;
}) {
	const { t } = useMessages(messages);
	const { run, name } = row;
	const model = modelWords(row.model);
	return (
		<li className={styles.row} data-subagents-row={name}>
			<button
				aria-current={selected ? "true" : undefined}
				className={styles.open}
				onClick={() => onOpen(row.conversation)}
				type="button"
			>
				<span className={styles.name}>
					<span className={styles.cut}>{name}</span>
					{row.forked ? (
						<CallSplitIcon aria-label={t("forked")} className={styles.forked}>
							<title>{t("forked")}</title>
						</CallSplitIcon>
					) : null}
				</span>
				<RowTime row={row} />
				<span className={styles.what} data-subagents-state={run.kind} title={row.location?.folder}>
					<StateWords row={row} />
					{model === undefined ? null : ` · ${model}`}
				</span>
			</button>
			{(onOpenFull === undefined || selected) && archive === undefined ? null : (
				<span className={styles.rowActions}>
					{/* None on the row shown: its full view is what shows. */}
					{onOpenFull === undefined || selected ? null : (
						<RowAction
							button={<IconButton data-subagents-full={name} onClick={() => onOpenFull(row.conversation)} />}
							label={t("openFullView", name)}
						>
							<OpenInFullIcon />
						</RowAction>
					)}
					{archive === undefined ? null : (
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
					)}
				</span>
			)}
		</li>
	);
});

/**
 * One of a row's icon actions: Elanor's tertiary icon button (`button`, its press and hooks), named by `label`, which
 * its tooltip shows too, so a pointer tells Open in full view from the row's own press.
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
 * The main conversation's row, in a subagent's view: "Main", its time, what it does; its press goes back to it. No
 * Archive: the main conversation is never archived.
 */
function MainRow({
	row,
	onOpen,
}: {
	readonly row: ConversationInfo;
	readonly onOpen: (conversation: ConversationKey) => void;
}) {
	const { t } = useMessages(messages);
	return (
		<li className={styles.row} data-subagents-row="main">
			<button className={styles.open} onClick={() => onOpen(row.conversation)} type="button">
				<span className={styles.name}>
					<span className={styles.cut}>{t("main")}</span>
				</span>
				<RowTime row={row} />
				<span className={styles.what} data-subagents-state={row.run.kind}>
					{row.run.kind === "idle" ? t("idle") : <StateWords row={row} />}
				</span>
			</button>
		</li>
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

/**
 * What a subagent does, in words: its step and step count while it works; starting before its worker first reported
 * it; answered once it did; failed, with Durable's reason; stopped.
 */
function StateWords({ row }: { readonly row: ConversationInfo }) {
	const { t } = useMessages(messages);
	const { run } = row;
	switch (run.kind) {
		case "busy": {
			const work = run.work;
			if (work === undefined) return t("working");
			return (
				<>
					<StepWords step={work.step} />
					{work.rounds === 0 ? null : ` · ${t("steps", work.rounds)}`}
				</>
			);
		}
		case "failed":
			return <span className={styles.failed}>{run.reason}</span>;
		case "stopped":
			return t("stopped");
		case "idle":
			return groupOf(row) === "running" ? t("starting") : t("answered");
	}
}

/** A busy run's step. */
type Step = NonNullable<Extract<ConversationInfo["run"], { kind: "busy" }>["work"]>["step"];

/** What a busy run does now, in words. */
function StepWords({ step }: { readonly step: Step }) {
	const { t } = useMessages(messages);
	switch (step.kind) {
		case "thinking":
			return t("thinking");
		case "compacting":
			return t("compacting");
		case "tools":
			return t("usingTools", step.names.join(", "));
		case "working":
			return t("working");
	}
}

/**
 * A subagent's ⋯ (its breadcrumb's): Archive, or Restore for an `archived` one (`onChoose`). A memo: given a stable
 * `onChoose`, it renders only when its subagent's name or state changes.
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
		<Menu.Root popup={popup}>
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

/** What the fold reads of A: the archived subagents (the summary holds them too: one reference). */
const ARCHIVED = ["archivedSubagents"] as const;

/**
 * The archived subagents (A's `archivedSubagents`), each opening and with Restore; a list that can't be read says why.
 */
function ArchivedRows({
	session,
	shown,
	modelWords,
	onOpen,
	archive,
	pending,
}: {
	readonly session: SessionId;
	readonly shown: ConversationKey;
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
					selected={row.conversation === shown}
				/>
			))}
		</ul>
	);
}

/** One archived subagent: its press opens it, Restore with the reader's Archive. A memo row, as `AgentRow`. */
const ArchivedRow = memo(function ArchivedRow({
	row,
	selected,
	modelWords,
	onOpen,
	archive,
	pending,
}: {
	readonly row: SubagentRow;
	readonly selected: boolean;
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
			<button
				aria-current={selected ? "true" : undefined}
				className={styles.open}
				onClick={() => onOpen(row.conversation)}
				type="button"
			>
				<span className={styles.name}>
					<span className={styles.cut}>{name}</span>
				</span>
				<TimeAgo at={row.lastActivityAt} className={styles.when} />
				<span className={styles.what}>
					{t("archived")}
					{model === undefined ? null : ` · ${model}`}
				</span>
			</button>
			{archive === undefined ? null : (
				<span className={styles.rowActions}>
					<Button
						data-subagents-restore={name}
						density="compact"
						hierarchy="tertiary"
						onClick={() => archive(row.conversation, false)}
						pending={pending}
					>
						{t("restore")}
					</Button>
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
