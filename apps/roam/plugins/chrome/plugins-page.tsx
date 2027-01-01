// The owner's Plugins page, the chrome's Plugins app (`PluginsApp`, target §21, "Plugins"): the plugins of
// `pi.control.plugins` in two groups: Yours (the owner's folders and what was installed from npm or git, its line
// naming the source) and Earendil. A plugin with a switch shows it
// (a disabled one for a locked plugin), the row's press (its ›) opening its plugin's view (`plugin-view.tsx`) at its own
// address (`plugins-route.ts`), only the switch turning it; a required plugin's row, and a refused or shadowed
// folder's, is a link to its view. A switch
// shows its new position at once while its call is out ("Turning off…"); a switch others depend on asks once, offering
// to switch them too (checked) or the plugin alone; a refusal's words stand in the row's line. The order never moves a
// row under the finger: failed first, then by title, whatever its switch. A plugin whose page code people's pages hit
// errors in says how many on its row's line (its state stays: it runs); its view lists them.
// The top of the page is Apply's and Restart's: while there is something to apply or restart, rows saying so open What
// changed (the plugins an Apply would take and why, read from the server as it opens; the base files, the plugins whose
// install only a restart loads and the device policy's change a restart loads), the last apply's row after them (alone
// while nothing is pending), Apply and Restart below them.
// The Restart button shows only where a supervisor runs the server (`pi-roam start`): a foreground `pi-roam server`
// only stops on a restart. After a restart the page comes back on the new base: Chord reloads a page whose base
// changed. Anyone but an owner is told it is not available: the object admits only an owner, so nobody else holds it.
// The plugin sources (target §21, "Plugin sources"): a plugin's row says when its source has an update; a source with
// no plugin to show it (installing, failed, missing, refused, needing another Pi Roam version) has a row of its own at
// the top of Yours, opening its Source section; Add plugin, Check
// for updates and the switch "Check automatically" (read only while the Pi's pi.json sets it) are Add and update,
// above the groups, Update all (while updates exist) below them; what a source change
// couldn't do stays above the list until dismissed (`SourceNotice`).

import { Button, Heading, InlineCode, Stack, Text } from "@earendil-works/elanor-react";
import {
	type ApplyRecord,
	type Context,
	NO_TIME,
	type PageError,
	type PluginMarks,
	type PluginName,
	type PluginOrigin,
} from "@earendil-works/pi-roam/v1";
import type {
	ApplyChange,
	ApplyWhy,
	ControlPlugins,
	PluginEntryState,
	PluginsStatus,
	SourceRow,
	UpdatesState,
} from "@earendil-works/pi-roam/v1/control";
import {
	type AppProps,
	ConfirmSheet,
	ErrorLine,
	type Held,
	HistoryIcon,
	NotAvailable,
	type PlainAccess,
	RefreshIcon,
	RowHeading,
	RowList,
	RowNote,
	ShapesIcon,
	SheetFrame,
	SwitchRow,
	useAction,
	useLinkHref,
	useLinks,
	useMe,
	useMessages,
	usePageSlot,
	useSheet,
	ValueRow,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import { pluginIcon, useDialog, usePluginWords } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useState } from "react";
import { AddPluginRow } from "./add-plugin.tsx";
import { type ChromeWords, messages } from "./messages.ts";
import { type Listed, lineOf, SwitchedRow } from "./plugin-switch.tsx";
import { Lines, PluginShown, rowWords } from "./plugin-view.tsx";
import { chipShort, PLUGINS_PAGE, useOwnerPlugins, usePluginsChip } from "./plugins-chip.tsx";
import styles from "./plugins-page.module.css";
import { idOfRow, type PluginsRoute, pluginsPath } from "./plugins-route.ts";
import { PolicyPage } from "./policy-page.tsx";
import {
	changeTrouble,
	NOTICE,
	SourceNotice,
	SourceNoticeLine,
	SourceSection,
	sourceStateText,
	updateLine,
} from "./source-section.tsx";
import { StateWord } from "./state-word.tsx";

/**
 * The chrome's Plugins app (`PluginsApp`, unlisted): the page (see the file's head) below the title bar. It shows no
 * target: an address focusing one here (a link made in the app keeps the drawing app, ⌘K's Go to among them) goes in
 * place to where the target's defaults show it.
 */
export function PluginsAppView({ route, focus }: AppProps<PluginsRoute>) {
	const links = useLinks();
	const me = useMe();
	useLayoutEffect(() => {
		if (focus !== null) links.replace(focus, DEFAULTS);
	}, [focus, links]);
	if (focus !== null) return null;
	// Only an owner's: anyone else is told it isn't theirs, never shown an empty page.
	if (me?.kind === "person" && !me.owner) return <NotAvailable />;
	return (
		<div className={styles.app} data-chrome-plugins-app="">
			<PluginsPage route={route} />
		</div>
	);
}

/** Where a target focused in the app goes: its own defaults, whatever draws. */
const DEFAULTS = { kind: "default" } as const;

/** The page at its address: the list, a plugin's view or one of its topics, or the Policy page (see the file's head). */
export function PluginsPage({ route }: { readonly route: AppProps<PluginsRoute>["route"] }) {
	const { value } = route;
	switch (value.kind) {
		case "list":
			return <PluginsList />;
		case "policy":
			return <PolicyPage />;
		case "view":
		case "topic":
			return <PluginShown id={value.id} route={route} topic={value.kind === "topic" ? value.topic : undefined} />;
	}
}

/** The list (see the file's head), once the owner's plugins are held. */
function PluginsList() {
	const plugins = useOwnerPlugins(PLUGINS);
	switch (plugins.kind) {
		case "ready":
			return <Plugins held={plugins.held} />;
		case "failed":
			return <ErrorLine text={plugins.error} />;
		// Loading, or anyone but an owner (who holds nothing, so it stays loading), or the object refusing them.
		default:
			return null;
	}
}

/**
 * The server's status in the page's words: the chip's, a restart naming its base files (else the installs only it
 * loads, else the policy's change).
 */
function statusText(status: PluginsStatus, marks: PluginMarks, t: ChromeWords): string {
	switch (status.kind) {
		case "failed":
			return t("pluginsFailed", status.count);
		case "policy":
			return t("policyProblem");
		case "restart":
			// Base files changed, else an install only a restart loads, else the device policy over plugins did.
			return restartWhy(marks, t);
		case "changed":
			return t("changesToApply", status.count);
		case "updates":
			return t("updatesAvailable", status.count);
		case "none":
			return t("noChanges");
	}
}

/** What the page reads of the owner's plugins. */
const PLUGINS = [
	"status",
	"plugins",
	"problems",
	"marks",
	"toApply",
	"lastApply",
	"supervised",
	"policy",
	"sources",
	"updates",
	"pageErrors",
] as const;

/**
 * Pi's "This Pi → Plugins" row (`PiSettings`, the owners' group of Pi's Settings face): its state in a few words when
 * there is something to say, opening the Plugins page.
 */
export function PluginsSettingRow() {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	const state = usePluginsChip();
	const value = state.kind === "none" ? undefined : chipShort(state, t);
	return (
		<ValueRow
			data={{ "data-chrome-plugins-row": "" }}
			Icon={ShapesIcon}
			href={href(PLUGINS_PAGE)}
			label={t("plugins")}
			value={value}
		/>
	);
}

/** What the page shows of the held object (see the file's head). */
function Plugins({ held }: { readonly held: Held<typeof ControlPlugins, typeof PLUGINS> }) {
	const { t } = useMessages(messages);
	const words = usePluginWords();
	const { status, plugins, problems, marks, toApply, lastApply, supervised, policy, sources, updates, pageErrors } =
		held.data;
	const more = useAction(held);
	const sheet = useSheet();
	const href = useLinkHref();
	// Each plugin's source by its declared name; the sources with no plugin to show them get rows of their own.
	const bySource = useMemo(() => sourcesByPlugin(sources.rows), [sources.rows]);
	const errorsBy = useMemo(() => pageErrorsByPlugin(pageErrors.rows), [pageErrors.rows]);
	const listed: Listed[] = plugins.rows
		.map((row) => {
			const { title, description } = rowWords(row, words);
			const path = pluginsPath({ kind: "view", id: idOfRow(row) });
			// An installed plugin's line says where it comes from: Yours holds folders and npm and git alike.
			const source = row.manifest === null ? undefined : bySource.get(row.manifest.name);
			return {
				row,
				state: row.state,
				title,
				description:
					row.origin === "installed" && source !== undefined ? `${source.label} · ${description}` : description,
				Icon: pluginIcon(row.manifest?.icon ?? null),
				path,
				href: href(path),
			};
		})
		.sort((a, b) => STATE_ORDER[a.state.kind] - STATE_ORDER[b.state.kind] || a.title.localeCompare(b.title));
	// The device policy over plugins: a change applies at the next start; a problem makes the next start refuse, so no
	// restart is offered while it stands.
	const { change } = policy;
	const restartNeeded = marks.base.length > 0 || marks.restart.length > 0 || change.kind === "changed";
	const said = statusText(status, marks, t);
	const pluginless = sources.rows.filter((source) => source.plugins.length === 0);
	const updatable = sources.rows.filter((source) => source.update?.result.kind === "available").length;
	// A plugin's title by its declared name (a proposal's names), its name where no loaded row has it.
	const byName = new Map<string, string>();
	for (const { row, title } of listed) if (row.manifest !== null) byName.set(row.manifest.name, title);
	const titleOf = (name: string) => byName.get(name) ?? name;
	// A plugin folder's title by its Chord name, where a loaded row has it.
	const byPlugin = new Map<string, string>();
	for (const { row, title } of listed) byPlugin.set(row.plugin, title);
	const titleOfPlugin = (plugin: string) => byPlugin.get(plugin);
	// The last apply's row ends the top's rows, with Restart needed and What changed while they show.
	const lastApplyRow =
		lastApply === null ? null : (
			<ValueRow
				data={{ "data-chrome-plugins-last-apply": String(lastApply.seq) }}
				Icon={HistoryIcon}
				label={t("lastApplyLabel")}
				onChoose={() => sheet.open(LAST_APPLY)}
				value={t("lastApplyValue", lastApply.seq, lastApply.appliedAt)}
			/>
		);
	return (
		<div className={styles.page} data-chrome-plugins="">
			<div className={styles.head}>
				<span className={styles.icon}>
					<ShapesIcon />
				</span>
				<div className={styles.headText}>
					<Heading className={styles.title} level={2}>
						{t("plugins")}
					</Heading>
					<Text className={styles.status} data-chrome-plugins-status="">
						{said}
					</Text>
				</div>
			</div>
			<SourceNoticeLine />
			{change.kind === "invalid" ? (
				<RowNote data={{ "data-chrome-plugins-policy-problem": "" }}>
					<Stack gap="xSmall">
						<Text>{t("policyInvalid")}</Text>
						<Lines lines={change.problems} />
						<Text>{t("policyCheck")}</Text>
					</Stack>
				</RowNote>
			) : null}
			{toApply === 0 && !restartNeeded ? (
				lastApplyRow === null ? null : (
					<RowList>{lastApplyRow}</RowList>
				)
			) : (
				<Pending
					held={held}
					restart={
						restartNeeded && supervised === true && change.kind !== "invalid"
							? (ctx) => held.plain.restart({}, ctx)
							: undefined
					}
					restartNeeded={restartNeeded}
					titles={{ plugin: titleOfPlugin, name: titleOf }}
				>
					{lastApplyRow}
				</Pending>
			)}
			{policy.ownFolder.on ? null : (
				<RowNote data={{ "data-chrome-plugins-own-folder": "" }}>
					{t("ownFolderOff", policy.ownFolder.origin ?? "")}
				</RowNote>
			)}
			<RowHeading>{t("addAndUpdate")}</RowHeading>
			<SourcesRows plugins={held.plain} updates={updates} />
			{updatable === 0 ? null : <UpdateAll count={updatable} plugins={held.plain} />}
			{GROUPS.map((origin) => {
				const group = listed.filter(({ row }) => groupOf(row.origin) === origin);
				// A source with no plugin to show it is the owner's: from npm, git or a folder.
				const sourceRows = origin === "yours" ? pluginless : [];
				if (group.length === 0 && sourceRows.length === 0) return null;
				return (
					<div data-chrome-plugins-group={origin} key={origin}>
						<RowHeading>{t(GROUP_WORDS[origin])}</RowHeading>
						{sourceRows.length === 0 ? null : (
							<RowList data={{ "data-chrome-plugins-source-rows": origin }}>
								{sourceRows.map((source) => (
									<SourceListRow key={source.source} plugins={held.plain} row={source} />
								))}
							</RowList>
						)}
						{group.length === 0 ? null : (
							<RowList data={{ "data-chrome-plugins-list": "" }}>
								{group.map((each) => (
									<PluginRowV2
										held={held}
										key={`${each.row.plugin}\0${each.row.root}`}
										listed={each}
										// A copy shadowed under its winner's Chord name runs nothing: the errors are the winner's.
										pageErrors={each.state.kind === "shadowed" ? 0 : (errorsBy.get(each.row.plugin) ?? 0)}
										titleOf={titleOf}
										update={updateLine(
											each.row.manifest === null ? undefined : bySource.get(each.row.manifest.name),
											t,
										)}
									/>
								))}
							</RowList>
						)}
					</div>
				);
			})}
			{plugins.moreAfter ? (
				<div className={styles.apply}>
					<Button
						data-chrome-plugins-more=""
						disabled={more.pending}
						hierarchy="tertiary"
						onClick={() => more.run((ctx) => held.plain.more(ctx))}
					>
						{t("morePlugins")}
					</Button>
					<ErrorLine text={more.error} />
				</div>
			) : null}
			{problems.rows.length === 0 ? null : (
				<>
					<RowHeading>{t("problems")}</RowHeading>
					{problems.rows.map((problem) => (
						<RowNote data={{ "data-chrome-plugins-problem": problem.path }} key={problem.path}>
							<InlineCode>{problem.path}</InlineCode>
							<span className={styles.problem}>: {problem.error}</span>
						</RowNote>
					))}
				</>
			)}
			{sheet.isOpen(LAST_APPLY) && lastApply !== null ? (
				<SheetFrame onClose={sheet.close} title={t("lastApply", lastApply.seq)}>
					<LastApply record={lastApply} />
				</SheetFrame>
			) : null}
		</div>
	);
}

/** How many errors pages hit in each plugin, by its Chord name (the page's own, no plugin's, left out). */
function pageErrorsByPlugin(rows: readonly PageError[]): ReadonlyMap<string, number> {
	const counts = new Map<string, number>();
	for (const { plugin } of rows) if (plugin !== null) counts.set(plugin, (counts.get(plugin) ?? 0) + 1);
	return counts;
}

/** Each plugin's source by the plugin's declared name. */
function sourcesByPlugin(rows: readonly SourceRow[]): ReadonlyMap<PluginName, SourceRow> {
	const by = new Map<PluginName, SourceRow>();
	for (const row of rows) for (const name of row.plugins) by.set(name, row);
	return by;
}

/** The owner's plugins as the source parts call them. */
type Sources = PlainAccess<typeof ControlPlugins>;

/** Update all: every source with an update, in one change; what it couldn't do goes to the page's notice. */
function UpdateAll({ count, plugins }: { readonly count: number; readonly plugins: Sources }) {
	const { t } = useMessages(messages);
	const action = useAction(plugins);
	const [, setNotice] = usePageSlot(SourceNotice, NOTICE);
	return (
		<div className={styles.apply}>
			<Button
				data-chrome-plugins-update-all=""
				disabled={action.pending}
				hierarchy="secondary"
				onClick={() =>
					void action.run(async (ctx) => {
						const said = changeTrouble(await plugins.update({}, ctx), t);
						setNotice(said.length === 0 ? null : said);
					})
				}
			>
				{action.pending ? t("updatingAll") : t("updateAll", count)}
			</Button>
			<ErrorLine text={action.error} />
		</div>
	);
}

/**
 * A source with no plugin to show it: its label and how it stands, opening its own sheet with its Source section while
 * it is listed (the sheet goes with the row, and its history entry with it).
 */
function SourceListRow({ row, plugins }: { readonly row: SourceRow; readonly plugins: Sources }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const close = useCallback(() => setOpen(false), []);
	const said = sourceStateText(row.state, row.label, t);
	return (
		<>
			<ValueRow
				data={{ "data-chrome-source-row": row.source, "data-chrome-source-row-state": row.state.kind }}
				description={said === "" ? undefined : said}
				Icon={row.state.kind === "working" || row.state.kind === "ready" ? ShapesIcon : WarningIcon}
				label={row.label}
				onChoose={() => setOpen(true)}
			/>
			{open ? <SourceDialog onClose={close} plugins={plugins} row={row} /> : null}
		</>
	);
}

/** A pluginless source's sheet, open from its mount; `onClose` once it ended. */
function SourceDialog({
	row,
	plugins,
	onClose,
}: {
	readonly row: SourceRow;
	readonly plugins: Sources;
	readonly onClose: () => void;
}) {
	const dialog = useDialog(onClose);
	if (!dialog.open) return null;
	return (
		<SheetFrame onClose={dialog.sheet.close} title={row.label}>
			<SourceSection plugins={plugins} row={row} />
		</SheetFrame>
	);
}

/** Add and update's rows: Add plugin, Check for updates (its last run, or under way) and Check automatically. */
function SourcesRows({ plugins, updates }: { readonly plugins: Sources; readonly updates: UpdatesState }) {
	const { t } = useMessages(messages);
	const check = useAction(plugins);
	// The switch's own action: a check out never makes it busy.
	const automatic = useAction(plugins);
	const checking = updates.running || check.pending;
	return (
		<div data-chrome-plugins-sources="">
			<RowList>
				<AddPluginRow plugins={plugins} />
				<ValueRow
					data={{ "data-chrome-plugins-check": checking ? "running" : "" }}
					Icon={RefreshIcon}
					label={t("pluginUpdates")}
					description={updates.lastRunAt === NO_TIME ? t("notChecked") : t("checkedAt", updates.lastRunAt)}
					control={
						<Button
							density="compact"
							hierarchy="secondary"
							onClick={() => check.run((ctx) => plugins.checkUpdates({}, ctx))}
							pending={checking}
						>
							{checking ? t("checking") : t("checkNow")}
						</Button>
					}
				/>
			</RowList>
			<ErrorLine text={check.error} />
			<RowList>
				<SwitchRow
					checked={updates.automatic}
					data={{ "data-chrome-plugins-automatic": "" }}
					description={updates.setIn === null ? undefined : t("setIn", updates.setIn)}
					disabled={automatic.pending}
					label={t("checkAutomatically")}
					onChange={
						updates.setIn === null
							? (on) => void automatic.overlap((ctx) => plugins.setAutomatic({ on }, ctx))
							: undefined
					}
				/>
			</RowList>
			<ErrorLine text={automatic.error} />
		</div>
	);
}

/** The page's own sheet: the last apply (What changed is its `Pending`'s). */
const LAST_APPLY = "last-apply";

/** How What changed names a change's plugin: by its Chord name where a loaded row has it, by its declared name. */
type ChangeTitles = {
	readonly plugin: (plugin: string) => string | undefined;
	readonly name: (name: string) => string;
};

/**
 * The top of the page while there is something to apply or restart (see the file's head): "Restart needed" while there
 * is a reason (base files changed, an install only a restart loads, the device policy over plugins changed) and "What
 * changed" while an Apply would take something, each opening the one What changed sheet; Apply, and Restart while one
 * is offered (`restart`: a supervisor runs the server and the next start wouldn't refuse). Each part is mounted only
 * while it applies, so a sheet or a confirm whose reason went goes with its history entry, and a Restart withdrawn and
 * offered again asks afresh.
 */
function Pending({
	held,
	restartNeeded,
	restart,
	titles,
	children,
}: {
	readonly held: Held<typeof ControlPlugins, typeof PLUGINS>;
	readonly restartNeeded: boolean;
	readonly restart: ((ctx: Context) => Promise<unknown>) | undefined;
	readonly titles: ChangeTitles;
	/** The rows after its own (the last apply's). */
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const { marks, toApply, policy } = held.data;
	const { change } = policy;
	const action = useAction(held);
	const sheet = useSheet();
	const open = () => sheet.open(CHANGES);
	return (
		<>
			<RowList data={{ "data-chrome-plugins-pending": "" }}>
				{restartNeeded ? (
					<ValueRow
						data={{ "data-chrome-plugins-restart": "", "data-chrome-plugins-restart-row": "" }}
						Icon={WarningIcon}
						label={t("restartNeeded")}
						onChoose={open}
						value={
							marks.base.length > 0
								? t("restartFileCount", marks.base.length)
								: marks.restart.length > 0
									? t("restartInstallCount", marks.restart.length)
									: t("restartPolicy")
						}
					/>
				) : null}
				{toApply === 0 ? null : (
					<ValueRow
						data={{ "data-chrome-plugins-changes-row": "" }}
						label={t("whatChanged")}
						onChoose={open}
						value={t("changesShort", toApply)}
					/>
				)}
				{children}
			</RowList>
			{/* What an apply would take, as the server counts it over every row and debt, never the rows a page loaded. */}
			{toApply === 0 ? null : (
				<div className={styles.apply}>
					<Button
						data-chrome-plugins-apply=""
						disabled={action.pending}
						onClick={() => action.run((ctx) => held.plain.apply({}, ctx))}
					>
						{action.pending ? t("applying") : t("applyChanges", toApply)}
					</Button>
					<ErrorLine text={action.error} />
				</div>
			)}
			{restart === undefined ? null : <RestartControl marks={marks} restart={restart} />}
			{sheet.isOpen(CHANGES) ? (
				<SheetFrame onClose={sheet.close} title={t("whatChanged")}>
					<Stack align="stretch" data-chrome-plugins-changes-sheet="" gap="small">
						{toApply === 0 ? null : <ApplyChanges held={held} titles={titles} />}
						{restartNeeded ? (
							<Stack align="stretch" data-chrome-plugins-restart-sheet="" gap="xSmall">
								<RowHeading>{t("restartNeeded")}</RowHeading>
								{marks.base.length === 0 ? null : (
									<>
										<Text>{t("restartFiles")}</Text>
										<Lines lines={marks.base} />
									</>
								)}
								{marks.restart.length === 0 ? null : (
									<Stack data-chrome-plugins-restart-installs="" gap="xxSmall">
										<Text>{t("restartInstalls")}</Text>
										<Lines lines={marks.restart.map((plugin) => titles.plugin(plugin) ?? plugin)} />
									</Stack>
								)}
								{change.kind === "changed" ? (
									<Text data-chrome-plugins-policy-changed="">
										{t("policyChanged", change.fields, change.origins)}
									</Text>
								) : null}
							</Stack>
						) : null}
					</Stack>
				</SheetFrame>
			) : null}
		</>
	);
}

/** The page's What changed sheet. */
const CHANGES = "changes";

/**
 * What an Apply would take, read from the server as What changed opens and again whenever the count, the marks or the
 * rows change (a change with the same count included); each plugin with why. The last answer stays while the next is
 * out; a superseded answer is dropped.
 */
function ApplyChanges({
	held,
	titles,
}: {
	readonly held: Held<typeof ControlPlugins, typeof PLUGINS>;
	readonly titles: ChangeTitles;
}) {
	const { t } = useMessages(messages);
	const { toApply, marks, plugins, sources } = held.data;
	const action = useAction(held);
	const [changes, setChanges] = useState<readonly ApplyChange[]>();
	const ask = useEffectEvent(action.overlap);
	const read = useEffectEvent((ctx: Context) => held.plain.changes({}, ctx));
	// biome-ignore lint/correctness/useExhaustiveDependencies: each of these says what an Apply would take changed.
	useEffect(() => {
		let current = true;
		void ask(read).then((result) => {
			if (current && result.kind === "done") setChanges(result.value);
		});
		return () => {
			current = false;
		};
	}, [toApply, marks, plugins.rows]);
	const labelOf = (source: string) => sources.rows.find((row) => row.source === source)?.label;
	return (
		<Stack align="stretch" data-chrome-plugins-changes="" gap="xSmall">
			<RowHeading>{t("toApplyHeading")}</RowHeading>
			<ErrorLine text={action.error} />
			{changes === undefined ? null : (
				<RowList>
					{changes.map((each) => {
						const key = changeKey(each);
						const label =
							each.kind === "plugin"
								? (titles.plugin(each.plugin) ?? (each.name === null ? each.plugin : titles.name(each.name)))
								: each.kind === "named"
									? titles.name(each.name)
									: (labelOf(each.source) ?? each.repository);
						const why = each.kind === "repository" ? [WHY_WORDS.source] : each.why.map((one) => WHY_WORDS[one]);
						return (
							<ValueRow
								data={{ "data-chrome-plugins-change": key }}
								description={why.map((word) => t(word)).join(" · ")}
								key={key}
								label={label}
							/>
						);
					})}
				</RowList>
			)}
		</Stack>
	);
}

/** A change's key, the server's: a plugin folder's Chord name, `name:` an owed name, `repository:` a repository. */
function changeKey(change: ApplyChange): string {
	switch (change.kind) {
		case "plugin":
			return change.plugin;
		case "named":
			return `name:${change.name}`;
		case "repository":
			return `repository:${change.repository}`;
	}
}

/** Each reason's words. */
const WHY_WORDS = {
	files: "whyFiles",
	install: "whyInstall",
	on: "whyOn",
	off: "whyOff",
	source: "whySource",
} as const satisfies Record<ApplyWhy, string>;

/** Restart, asking first in the one confirm; "Restarting…" once it answered, until the server back sends new marks. */
function RestartControl({
	marks,
	restart,
}: {
	readonly marks: PluginMarks;
	readonly restart: (ctx: Context) => Promise<unknown>;
}) {
	const { t } = useMessages(messages);
	// Whether the restart's confirm is open.
	const [asking, setAsking] = useState(false);
	// The marks when a restart answered: "Restarting…" until the server back sends its own (a page whose base changed
	// reloads instead).
	const [restartedAt, setRestartedAt] = useState<PluginMarks | undefined>(undefined);
	return (
		<>
			<div className={styles.apply}>
				<Button
					data-chrome-plugins-restart-go=""
					disabled={asking || restartedAt === marks}
					onClick={() => setAsking(true)}
				>
					{restartedAt === marks ? t("restarting") : t("restart")}
				</Button>
			</div>
			{asking ? (
				<ConfirmSheet
					act={t("restart")}
					danger={false}
					data={{ "data-chrome-plugins-restart-confirm": "" }}
					onClose={() => setAsking(false)}
					onConfirm={async (ctx) => {
						await restart(ctx);
						setRestartedAt(marks);
					}}
					text={t("restartWhat")}
					title={t("restartAsk")}
				/>
			) : null}
		</>
	);
}

/**
 * The order of the rows by state: failed first, then refused, needing install, the rest (on, off, changed or pending:
 * one rank, so a switched row never moves under the finger), shadowed last.
 */
const STATE_ORDER: Record<PluginEntryState["kind"], number> = {
	failed: 0,
	refused: 1,
	refused_running: 1,
	needs_install: 2,
	changed: 3,
	on_pending: 3,
	off_pending: 3,
	loaded: 3,
	off: 3,
	shadowed: 4,
};

/** The groups in their order: the owner's plugins (from a folder, npm or git), then Earendil's. */
const GROUPS = ["yours", "earendil"] as const;

/** A plugin's group by where it comes from: installed from npm or git is the owner's too. */
function groupOf(origin: PluginOrigin): (typeof GROUPS)[number] {
	return origin === "earendil" ? "earendil" : "yours";
}

/** Each group's heading. */
const GROUP_WORDS = { earendil: "groupEarendil", yours: "groupYours" } as const;

/**
 * A plugin folder's row, a link to the plugin's view: with its switch (free, or locked: disabled) a target of its own;
 * a required plugin's, or a refused or shadowed folder's, without one.
 */
function PluginRowV2({
	listed,
	held,
	pageErrors,
	titleOf,
	update: available,
}: {
	readonly listed: Listed;
	readonly held: Held<typeof ControlPlugins, typeof PLUGINS>;
	/** How many errors pages hit in its page code: its line says so before an update (its state stays: it runs). */
	readonly pageErrors: number;
	readonly titleOf: (name: string) => string;
	/** Its source's update in words, when one is available. */
	readonly update: string | undefined;
}) {
	const { t } = useMessages(messages);
	const { row, state, title, Icon, href } = listed;
	const data = {
		"data-chrome-plugin": row.plugin,
		"data-chrome-plugin-state": state.kind,
		"data-chrome-plugin-page-errors": String(pageErrors),
	};
	const update = pageErrors > 0 ? t("pageErrorsCount", pageErrors) : available;
	const current = row.switch;
	if (current === null || row.manifest === null)
		return (
			<ValueRow
				data={data}
				description={update}
				href={href}
				Icon={Icon}
				label={title}
				value={state.kind === "loaded" ? undefined : <StateWord state={state} />}
			/>
		);
	if (current.kind === "required")
		return (
			<ValueRow
				data={data}
				description={lineOf(listed, current, update, t, titleOf)}
				href={href}
				Icon={Icon}
				label={title}
			/>
		);
	return (
		<SwitchedRow
			current={current}
			data={data}
			held={held}
			href={href}
			listed={listed}
			name={row.manifest.name}
			titleOf={titleOf}
			update={update}
		/>
	);
}

/**
 * Why a restart is needed: the first base file changed (its folder and name) and how many more, else how many plugins'
 * installs only a restart loads, else the policy.
 */
function restartWhy(marks: PluginMarks, t: ChromeWords): string {
	const [first] = marks.base;
	if (first !== undefined) return t("restartWhy", first.split("/").slice(-2).join("/"), marks.base.length - 1);
	return marks.restart.length > 0 ? t("restartInstallsWhy", marks.restart.length) : t("restartPolicyWhy");
}

/**
 * The last apply as recorded: each step's hosts and their outcome, the step that stopped it, what needs a restart, the
 * installs it left.
 */
function LastApply({ record }: { readonly record: ApplyRecord }) {
	const { t } = useMessages(messages);
	const { waiting = [], restart = [] } = record.installs ?? {};
	return (
		<Stack data-chrome-plugins-last-apply-sheet={record.seq} gap="small">
			{record.steps.map((step) => (
				<Stack gap="xSmall" key={step.name}>
					<RowHeading>{step.name}</RowHeading>
					{step.hosts.map((host) => (
						<Stack gap="xSmall" key={host.host}>
							<Text>
								{host.host} ·{" "}
								{host.kind === "reloaded"
									? t("hostReloaded")
									: host.kind === "stopped"
										? t("hostStopped")
										: t("hostFailed")}
							</Text>
							{host.kind === "reloaded" ? (
								host.failed.map(({ plugin, lines }) => (
									<Stack gap="xxSmall" key={plugin}>
										<Text>{plugin}</Text>
										<Lines lines={lines} />
									</Stack>
								))
							) : host.kind === "failed" ? (
								<Lines lines={host.lines} />
							) : null}
						</Stack>
					))}
					{(step.unreported ?? []).map(({ plugin, lines }) => (
						<Stack data-chrome-plugins-unreported={plugin} gap="xxSmall" key={plugin}>
							<Text>{t("buildFailedNoHost", plugin)}</Text>
							<Lines lines={lines} />
						</Stack>
					))}
				</Stack>
			))}
			{record.stopped === null ? null : (
				<Stack gap="xxSmall">
					<RowHeading>{t("stoppedAt", record.stopped.step)}</RowHeading>
					<Lines lines={record.stopped.lines} />
				</Stack>
			)}
			{record.restartNeeded.length === 0 ? null : (
				<Stack gap="xxSmall">
					<RowHeading>{t("restartNeeded")}</RowHeading>
					<Lines lines={record.restartNeeded} />
				</Stack>
			)}
			{record.comparison.kind === "not_compared" ? (
				<Stack gap="xxSmall">
					<RowHeading>{t("notCompared")}</RowHeading>
					<Lines lines={record.comparison.failed.map(({ base, error }) => `${base}: ${error}`)} />
				</Stack>
			) : null}
			{waiting.length === 0 ? null : (
				<Text data-chrome-plugins-installs-waiting="">{t("applyInstallsWaiting", waiting.join(", "))}</Text>
			)}
			{restart.length === 0 ? null : (
				<Text data-chrome-plugins-installs-restart="">{t("applyInstallsRestart", restart.join(", "))}</Text>
			)}
		</Stack>
	);
}
