// The owner's Plugins page, the chrome's Plugins app (`PluginsApp`, target §21, "Plugins"): the plugins of
// `pi.control.plugins`, grouped by where they come from (Earendil, Installed, Yours). A plugin with a switch shows it
// (a disabled one for a locked plugin), its ⋯ opening its plugin's view (`plugin-view.tsx`) at its own address
// (`plugins-route.ts`); a required plugin's row, and a refused or shadowed folder's, is a link to its view. A switch
// shows its new position at once while its call is out ("Turning off…"); a switch others depend on asks once, offering
// to switch them too (checked) or the plugin alone; a refusal's words stand in the row's line. The order never moves a
// row under the finger: failed first, then by title, whatever its switch.
// The Restart button shows only where a supervisor runs the server (`p4 start`): a foreground `p4 server` only stops on
// a restart. After a restart the page comes back on the new base: Chord reloads a page whose base changed.
// Anyone but an owner is told it is not available: the object admits only an owner, so nobody else holds it.
// The plugin sources (target §21, "Plugin sources"): a plugin's row says when its source has an update; a source with no
// plugin to show it (installing, failed, missing, refused, needing another p4) has a row of its own at the list's top,
// opening its Source section; Update all (while updates exist) sits beside Apply; Add plugin, Check for updates and
// the switch "Check automatically" (read only while the Pi's pi.json sets it) end the list; what a source change
// couldn't do stays above the list until dismissed (`SourceNotice`).

import { Button, Heading, InlineCode, Stack, Text } from "@earendil-works/elanor-react";
import {
	type ApplyRecord,
	type Blocker,
	type Context,
	configSourceText,
	NO_TIME,
	type PluginMarks,
	type PluginName,
	type PluginOrigin,
	type PluginSwitch,
	type PluginsPolicy,
	type RequiredWhy,
	type SwitchLock,
	type SwitchRefusal,
	type SwitchRequest,
} from "@earendil-works/p4/v1";
import type {
	ControlPlugins,
	PluginEntry,
	PluginEntryState,
	PluginsStatus,
	SourceRow,
	SwitchedAnswer,
	UpdatesState,
} from "@earendil-works/p4/v1/control";
import {
	type AppProps,
	CheckRow,
	ConfirmSheet,
	ErrorLine,
	type Held,
	homePath,
	NotAvailable,
	navigate,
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
} from "@earendil-works/p4/v1/web";
import { type More, pluginIcon, useDialog, usePluginWords } from "@earendil-works/p4/v1/web/kit";
import { type ComponentType, useCallback, useLayoutEffect, useMemo, useState } from "react";
import { AddPluginRow } from "./add-plugin.tsx";
import { type ChromeWords, messages } from "./messages.ts";
import { Lines, PluginShown, rowWords, Up } from "./plugin-view.tsx";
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

/** Home's address: where the list goes up to. */
const HOME = homePath([]);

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

/** The server's status in the page's words: the chip's, a restart naming its base files (else the policy's change). */
function statusText(status: PluginsStatus, base: readonly string[], t: ChromeWords): string {
	switch (status.kind) {
		case "failed":
			return t("pluginsFailed", status.count);
		case "policy":
			return t("policyProblem");
		case "restart":
			// Base files changed, else the device policy over plugins did.
			return base.length > 0 ? t("restartWhy", restartWhy(base)) : t("restartPolicyWhy");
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

/**
 * One plugin folder as the list shows it: its row, state, title, description, icon and its view's address (a page path,
 * and as a link).
 */
type Listed = {
	readonly row: PluginEntry;
	readonly state: PluginEntryState;
	readonly title: string;
	readonly description: string;
	readonly Icon: ComponentType;
	readonly path: string;
	readonly href: string;
};

/** What the page shows of the held object (see the file's head). */
function Plugins({ held }: { readonly held: Held<typeof ControlPlugins, typeof PLUGINS> }) {
	const { t } = useMessages(messages);
	const words = usePluginWords();
	const { status, plugins, problems, marks, toApply, lastApply, supervised, policy, sources, updates } = held.data;
	const action = useAction(held);
	const more = useAction(held);
	const sheet = useSheet();
	const href = useLinkHref();
	const listed: Listed[] = plugins.rows
		.map((row) => {
			const { title, description } = rowWords(row, words);
			const path = pluginsPath({ kind: "view", id: idOfRow(row) });
			return {
				row,
				state: row.state,
				title,
				description,
				Icon: pluginIcon(row.manifest?.icon ?? null),
				path,
				href: href(path),
			};
		})
		.sort((a, b) => STATE_ORDER[a.state.kind] - STATE_ORDER[b.state.kind] || a.title.localeCompare(b.title));
	// What an apply would take, as the server counts it over every row and debt (`toApply`), never over the rows a page
	// loaded: also owed work no row shows (a source published and never installed).
	const changes = toApply;
	// The device policy over plugins: a change applies at the next start; a problem makes the next start refuse, so no
	// restart is offered while it stands.
	const { change } = policy;
	const restartNeeded = marks.base.length > 0 || change.kind === "changed";
	const said = statusText(status, marks.base, t);
	// Each plugin's source by its declared name; the sources with no plugin to show them get rows of their own.
	const bySource = useMemo(() => sourcesByPlugin(sources.rows), [sources.rows]);
	const pluginless = sources.rows.filter((source) => source.plugins.length === 0);
	const updatable = sources.rows.filter((source) => source.update?.result.kind === "available").length;
	// A plugin's title by its declared name (a proposal's names), its name where no loaded row has it.
	const byName = new Map<string, string>();
	for (const { row, title } of listed) if (row.manifest !== null) byName.set(row.manifest.name, title);
	const titleOf = (name: string) => byName.get(name) ?? name;
	return (
		<div className={styles.page} data-chrome-plugins="">
			{/* Up to Home: the app has no rail, and an app on a phone's home screen has no Back of its own. */}
			<Up href={href(HOME)} label={t("home")} />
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
			{changes === 0 ? null : (
				<div className={styles.apply}>
					<Button
						data-chrome-plugins-apply=""
						disabled={action.pending}
						onClick={() => action.run((ctx) => held.plain.apply({}, ctx))}
					>
						{action.pending ? t("applying") : t("applyChanges", changes)}
					</Button>
					<ErrorLine text={action.error} />
				</div>
			)}
			{updatable === 0 ? null : <UpdateAll count={updatable} plugins={held.plain} />}
			{change.kind === "invalid" ? (
				<RowNote data={{ "data-chrome-plugins-policy-problem": "" }}>
					<Stack gap="xSmall">
						<Text>{t("policyInvalid")}</Text>
						<Lines lines={change.problems} />
						<Text>{t("policyCheck")}</Text>
					</Stack>
				</RowNote>
			) : null}
			{!restartNeeded ? null : (
				<RestartNeeded
					change={change}
					marks={marks}
					restart={
						supervised === true && change.kind !== "invalid" ? (ctx) => held.plain.restart({}, ctx) : undefined
					}
				/>
			)}
			{policy.ownFolder.on ? null : (
				<RowNote data={{ "data-chrome-plugins-own-folder": "" }}>
					{t("ownFolderOff", policy.ownFolder.origin ?? "")}
				</RowNote>
			)}
			{pluginless.length === 0 ? null : (
				<RowList data={{ "data-chrome-plugins-sources": "" }}>
					{pluginless.map((source) => (
						<SourceListRow key={source.source} plugins={held.plain} row={source} />
					))}
				</RowList>
			)}
			{ORIGINS.map((origin) => {
				const group = listed.filter(({ row }) => row.origin === origin);
				return group.length === 0 ? null : (
					<div data-chrome-plugins-group={origin} key={origin}>
						<RowHeading>{t(GROUP_WORDS[origin])}</RowHeading>
						<RowList data={{ "data-chrome-plugins-list": "" }}>
							{group.map((each) => (
								<PluginRow
									held={held}
									key={`${each.row.plugin}\0${each.row.root}`}
									listed={each}
									titleOf={titleOf}
									update={updateLine(
										each.row.manifest === null ? undefined : bySource.get(each.row.manifest.name),
										t,
									)}
								/>
							))}
						</RowList>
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
			<SourcesRows plugins={held.plain} updates={updates} />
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
			{lastApply === null ? null : (
				<RowList>
					<ValueRow
						data={{ "data-chrome-plugins-last-apply": String(lastApply.seq) }}
						label={t("lastApply", lastApply.seq)}
						onChoose={() => sheet.open(LAST_APPLY)}
					/>
				</RowList>
			)}
			{sheet.isOpen(LAST_APPLY) && lastApply !== null ? (
				<SheetFrame onClose={sheet.close} title={t("lastApply", lastApply.seq)}>
					<LastApply record={lastApply} />
				</SheetFrame>
			) : null}
		</div>
	);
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

/** The rows ending the list: Add plugin, Check for updates (its last run, or under way) and Check automatically. */
function SourcesRows({ plugins, updates }: { readonly plugins: Sources; readonly updates: UpdatesState }) {
	const { t } = useMessages(messages);
	const check = useAction(plugins);
	// The switch's own action: a check out never makes it busy.
	const automatic = useAction(plugins);
	const checking = updates.running || check.pending;
	return (
		<>
			<RowList data={{ "data-chrome-plugins-sources": "" }}>
				<AddPluginRow plugins={plugins} />
				<ValueRow
					data={{ "data-chrome-plugins-check": checking ? "running" : "" }}
					Icon={RefreshIcon}
					label={t("checkForUpdates")}
					onChoose={checking ? undefined : () => void check.run((ctx) => plugins.checkUpdates({}, ctx))}
					value={
						checking
							? t("checking")
							: updates.lastRunAt === NO_TIME
								? t("notChecked")
								: t("checkedAt", updates.lastRunAt)
					}
				/>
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
			<ErrorLine text={check.error ?? automatic.error} />
		</>
	);
}

/** The page's own sheet: the last apply (Restart needed's is its `RestartNeeded`'s). */
const LAST_APPLY = "last-apply";

/**
 * "Restart needed" while there is a reason (base files changed, the device policy over plugins changed): its row and
 * the sheet listing each reason apart, and Restart while one is offered (`restart`: a supervisor runs the server and
 * the next start wouldn't refuse). Each part is mounted only while it applies, so a sheet or a confirm whose reason
 * went goes with its history entry, and a Restart withdrawn and offered again asks afresh.
 */
function RestartNeeded({
	change,
	marks,
	restart,
}: {
	readonly change: PluginsPolicy["change"];
	readonly marks: PluginMarks;
	readonly restart: ((ctx: Context) => Promise<unknown>) | undefined;
}) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	return (
		<>
			<RowList data={{ "data-chrome-plugins-restart": "" }}>
				<ValueRow
					data={{ "data-chrome-plugins-restart-row": "" }}
					Icon={WarningIcon}
					label={t("restartNeeded")}
					onChoose={() => sheet.open(RESTART)}
					value={marks.base.length > 0 ? t("restartFileCount", marks.base.length) : t("restartPolicy")}
				/>
			</RowList>
			{restart === undefined ? null : <RestartControl marks={marks} restart={restart} />}
			{sheet.isOpen(RESTART) ? (
				<SheetFrame onClose={sheet.close} title={t("restartNeeded")}>
					<Stack data-chrome-plugins-restart-sheet="" gap="small">
						{marks.base.length === 0 ? null : (
							<>
								<Text>{t("restartFiles")}</Text>
								<Lines lines={marks.base} />
							</>
						)}
						{change.kind === "changed" ? (
							<Text data-chrome-plugins-policy-changed="">
								{t("policyChanged", change.fields.join(", "), change.origins.join(", "))}
							</Text>
						) : null}
					</Stack>
				</SheetFrame>
			) : null}
		</>
	);
}

/** Restart needed's own sheet: the reasons. */
const RESTART = "restart";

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

/** The groups in their order: where a plugin comes from, by its root. */
const ORIGINS: readonly PluginOrigin[] = ["earendil", "installed", "yours"];

/** Each group's heading. */
const GROUP_WORDS = { earendil: "groupEarendil", installed: "groupInstalled", yours: "groupYours" } as const;

/**
 * A plugin folder's row: its switch with its ⋯ opening the plugin's view (free, or locked: disabled); a required
 * plugin's, or a refused or shadowed folder's, the whole row a link to its view.
 */
function PluginRow({
	listed,
	held,
	titleOf,
	update,
}: {
	readonly listed: Listed;
	readonly held: Held<typeof ControlPlugins, typeof PLUGINS>;
	readonly titleOf: (name: string) => string;
	/** Its source's update in words, when one is available. */
	readonly update: string | undefined;
}) {
	const { t } = useMessages(messages);
	const { row, state, title, Icon, href } = listed;
	const data = { "data-chrome-plugin": row.plugin, "data-chrome-plugin-state": state.kind };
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
	// The row's press turns its switch: its view opens from its ⋯, a target of its own.
	const more: More = {
		label: t("aboutPlugin", title),
		onChoose: () => navigate(listed.path),
		data: { "data-chrome-plugin-more": row.plugin },
	};
	return (
		<SwitchedRow
			current={current}
			data={data}
			held={held}
			listed={listed}
			more={more}
			name={row.manifest.name}
			titleOf={titleOf}
			update={update}
		/>
	);
}

/** A switch that isn't required's: on or off by the app, the manifest, pi.json, the device policy or the base. */
type Switchable = Exclude<PluginSwitch, { readonly kind: "required" }>;

/** A proposal the switch asked about: the request and the plugins it would switch with it. */
type Asked = { readonly request: SwitchRequest; readonly also: readonly PluginName[] };

/**
 * A plugin's switch: its new position shown at once while its call is out (its own guess, dropped once the call answered), "Turning off…" in its line; an answer that
 * asks to switch others too opens the one confirm; a refusal's or an owed answer's words stand in its line until the
 * next switch.
 */
function SwitchedRow({
	listed,
	current,
	name,
	held,
	more,
	data,
	titleOf,
	update,
}: {
	readonly listed: Listed;
	readonly current: Switchable;
	readonly name: PluginName;
	readonly held: Held<typeof ControlPlugins, typeof PLUGINS>;
	readonly more: More;
	readonly data: Record<`data-${string}`, string>;
	readonly titleOf: (name: string) => string;
	readonly update: string | undefined;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	// The position asked while its call is out; the server's once it answered (a call settles after its changes
	// reached the page).
	const [guess, setGuess] = useState<boolean | undefined>(undefined);
	const on = guess ?? current.on;
	const [asked, setAsked] = useState<Asked | undefined>(undefined);
	const [said, setSaid] = useState<string | undefined>(undefined);
	/** What `answer` says on this row: the confirm for a proposal, else its words (none when delivered). */
	const take = (request: SwitchRequest, answer: SwitchedAnswer) => {
		if (answer.kind === "delivered") return setSaid(undefined);
		if (answer.kind === "owed") return setSaid(t("switchOwed", answer.why));
		const [only, ...rest] = answer.refusals;
		// A proposal alone is asked; with a blocker beside it, it can't succeed: both are said.
		if (only?.kind === "also" && rest.length === 0)
			return setAsked({ request, also: request.on ? only.on : only.off });
		setSaid(answer.refusals.map((refusal) => refusalWords(refusal, t, titleOf)).join(" "));
	};
	const send = async (next: boolean) => {
		setGuess(next);
		setSaid(undefined);
		const request: SwitchRequest = { plugins: [name], on: next };
		const answered = await action.run((ctx) => held.plain.switch(request, ctx));
		setGuess(undefined);
		if (answered.kind === "done") take(request, answered.value);
	};
	const turning = guess !== undefined;
	const line = turning
		? t(on ? "turningOn" : "turningOff")
		: (said ?? action.error ?? lineOf(listed, current, update, t, titleOf));
	return (
		<>
			<SwitchRow
				checked={on}
				data={data}
				description={line}
				disabled={current.kind === "locked" || turning}
				Icon={listed.Icon}
				label={listed.title}
				more={more}
				onChange={send}
			/>
			{asked === undefined ? null : (
				<AlsoConfirm
					asked={asked}
					onAnswer={take}
					onClose={() => setAsked(undefined)}
					switchPlugins={(request, ctx) => held.plain.switch(request, ctx)}
					title={listed.title}
					titleOf={titleOf}
				/>
			)}
		</>
	);
}

/**
 * The one confirm of a switch others depend on (turning off) or that needs plugins that are off (turning on): its
 * checked row switches them too; unchecked, the plugin alone (`others: "leave"`).
 */
function AlsoConfirm({
	asked,
	title,
	titleOf,
	switchPlugins,
	onAnswer,
	onClose,
}: {
	readonly asked: Asked;
	readonly title: string;
	readonly titleOf: (name: string) => string;
	readonly switchPlugins: (request: SwitchRequest, ctx: Context) => Promise<SwitchedAnswer>;
	readonly onAnswer: (request: SwitchRequest, answer: SwitchedAnswer) => void;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const [all, setAll] = useState(true);
	const { request, also } = asked;
	const others = also.map(titleOf).join(", ");
	const count = request.plugins.length + also.length;
	const act = request.on
		? all
			? t("onAct", count)
			: t("onOne", title)
		: all
			? t("offAct", count)
			: t("offOne", title);
	return (
		<ConfirmSheet
			act={act}
			danger={!request.on}
			data={{ "data-chrome-plugins-also": "" }}
			onClose={onClose}
			onConfirm={async (ctx) => {
				const sent: SwitchRequest = all
					? { plugins: [...request.plugins, ...also], on: request.on }
					: { ...request, others: "leave" };
				onAnswer(sent, await switchPlugins(sent, ctx));
			}}
			text={request.on ? t("alsoOnWhat") : t("alsoOffWhat")}
			title={request.on ? t("alsoOnAsk", title) : t("alsoOffAsk", title)}
		>
			<CheckRow
				checked={all}
				data={{ "data-chrome-plugins-also-row": "" }}
				label={request.on ? t("alsoOnRow", others) : t("alsoOffRow", others)}
				onChange={setAll}
			/>
		</ConfirmSheet>
	);
}

/**
 * A plugin's muted line, the first that applies: its state when not simply on or off, its source's update, what locks
 * or requires it, how many of its requirements are off while it is on, else its description.
 */
function lineOf(
	{ row, state, description }: Listed,
	current: PluginSwitch,
	update: string | undefined,
	t: ChromeWords,
	titleOf: (name: string) => string,
): string {
	switch (state.kind) {
		case "failed":
			return t("lineFailed");
		case "changed":
			return t("lineChanged");
		case "needs_install":
			return t("lineInstall");
		case "off_pending":
			return t("lineOffPending");
		case "on_pending":
			return t("lineOnPending");
		default:
			break;
	}
	if (update !== undefined) return update;
	if (current.kind === "required") return requiredLine(current.why, t, titleOf);
	if (current.kind === "locked") return lockLine(current.by, t);
	if (current.on && row.needs > 0) return t("needs", row.needs);
	return description;
}

/** Why a plugin is required, in its line's words. */
function requiredLine(why: RequiredWhy, t: ChromeWords, titleOf: (name: string) => string): string {
	switch (why.kind) {
		case "base":
			return t("required");
		case "admin":
			return t("requiredByPolicy", configSourceText(why.origin));
		case "admin_source":
			return t("requiredBySource", why.source, configSourceText(why.origin));
		case "required_by":
			return t("requiredBy", titleOf(why.parent));
	}
}

/** What locks a switch, in its line's words. */
function lockLine(by: SwitchLock, t: ChromeWords): string {
	switch (by.kind) {
		case "file":
			return t("setInFile");
		case "denied":
			return t("offPolicy", configSourceText(by.origin));
		case "base":
			return t("lockedByBase", by.reason);
	}
}

/** Why a plugin a switch reaches can't be switched, in a line's words. */
function blockerLine(reason: Blocker, t: ChromeWords, titleOf: (name: string) => string): string {
	switch (reason.kind) {
		case "denied":
			return t("offPolicy", configSourceText(reason.origin));
		case "locked":
			return lockLine(reason.by, t);
		case "required":
			return requiredLine(reason.why, t, titleOf);
		case "missing":
			return t("notInstalled");
	}
}

/** A refusal in the row's words (a proposal alone is asked instead: `AlsoConfirm`). */
function refusalWords(refusal: SwitchRefusal, t: ChromeWords, titleOf: (name: string) => string): string {
	switch (refusal.kind) {
		case "unknown":
			return t("refusedUnknown", refusal.name);
		case "required":
			return t("cantSwitch", titleOf(refusal.plugin), requiredLine(refusal.why, t, titleOf));
		case "locked":
			return t("cantSwitch", titleOf(refusal.plugin), lockLine(refusal.by, t));
		case "also":
			return t("refusedAlso", [...refusal.off, ...refusal.on].map(titleOf).join(", "));
		case "blocked":
			return t(
				"cantSwitch",
				titleOf(refusal.through.at(-1) ?? refusal.plugin),
				blockerLine(refusal.reason, t, titleOf),
			);
		case "identity":
			return refusal.words;
	}
}

/** Why a restart is needed: the one base file changed, or the first and how many more. */
function restartWhy(files: readonly string[]): string {
	const name = (file: string) => file.split("/").slice(-2).join("/");
	const [first] = files;
	if (first === undefined) return "";
	return files.length === 1 ? name(first) : `${name(first)} +${files.length - 1}`;
}

/** The last apply as recorded: each step's hosts and their outcome, the step that stopped it, what needs a restart. */
function LastApply({ record }: { readonly record: ApplyRecord }) {
	const { t } = useMessages(messages);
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
		</Stack>
	);
}
