// The owner's Plugins page (`PluginsPage`'s component, target §21, "Plugins"): the plugins of `pi.control.plugins`.
// The Restart button shows only where a supervisor runs the server (`p4 start`): a foreground `p4 server` only stops on
// a restart. After a restart the page comes back on the new base: Chord reloads a page whose base changed.
// Anyone but an owner sees nothing: the object admits only an owner, so nobody else holds it.

import { Button, Heading, InlineCode, Stack, Text } from "@earendil-works/elanor-react";
import {
	type ApplyRecord,
	appendedPath,
	type Context,
	type PluginMarks,
	type PluginPath,
	type PluginsPolicy,
	type RunningHost,
} from "@earendil-works/p4/v1";
import type {
	ControlPlugins,
	FailingPlugin,
	PluginEntry,
	PluginEntryState,
	PluginsStatus,
} from "@earendil-works/p4/v1/control";
import {
	ConfirmSheet,
	ErrorLine,
	type Held,
	RowHeading,
	RowList,
	RowNote,
	ShapesIcon,
	SheetFrame,
	useAction,
	useLinkHref,
	useMessages,
	useMessageText,
	useRegistry,
	useSheet,
	ValueRow,
	WarningIcon,
} from "@earendil-works/p4/v1/web";
import { PluginTitles, useDialog } from "@earendil-works/p4/v1/web/kit";
import { type ComponentType, useCallback, useState } from "react";
import { type ChromeWords, messages } from "./messages.ts";
import { chipShort, PLUGINS_PAGE, useOwnerPlugins, usePluginsChip } from "./plugins-chip.tsx";
import styles from "./plugins-page.module.css";

/** The page (see the file's head); `titled: "host"`, without its icon and title (the host's header names it). */
export function PluginsPage({ titled }: { readonly titled?: "host" }) {
	const plugins = useOwnerPlugins(PLUGINS);
	switch (plugins.kind) {
		case "ready":
			return <Plugins held={plugins.held} titled={titled} />;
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
			return t("allRunning");
	}
}

/** What the page reads of the owner's plugins. */
const PLUGINS = ["status", "plugins", "problems", "marks", "failing", "lastApply", "supervised", "policy"] as const;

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

/** One plugin folder as the list shows it: its row, state, title and icon. */
type Listed = {
	readonly row: PluginEntry;
	readonly state: PluginEntryState;
	readonly title: string;
	readonly Icon: ComponentType;
};

/** What the page shows of the held object (see the file's head). */
function Plugins({
	held,
	titled,
}: {
	readonly held: Held<typeof ControlPlugins, typeof PLUGINS>;
	readonly titled: "host" | undefined;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const titles = useRegistry(PluginTitles);
	const { status, plugins, problems, marks, failing, lastApply, supervised, policy } = held.data;
	const action = useAction(held);
	const more = useAction(held);
	const sheet = useSheet();
	// The folder whose sheet is open, by its row's key: its sheet is its own `PluginDialog`'s, so a folder gone from the
	// list takes its sheet (and the sheet's history entry) with it.
	const [shown, setShown] = useState<RowKey | undefined>(undefined);
	const closeShown = useCallback(() => setShown(undefined), []);
	const listed: Listed[] = plugins.rows
		.map((row) => {
			// A chosen plugin's own page titles it; a refused or shadowed folder (also one whose old code still runs, which
			// that page's title would name) its manifest's title; else its folder in words.
			const chosen =
				row.state.kind !== "refused" && row.state.kind !== "refused_running" && row.state.kind !== "shadowed";
			const titled = chosen ? titles?.byPath.get(row.plugin) : undefined;
			return {
				row,
				state: row.state,
				title: titled === undefined ? (row.manifest?.title ?? inWords(row.plugin)) : text(titled.title),
				Icon: titled?.icon ?? ShapesIcon,
			};
		})
		.sort((a, b) => STATE_ORDER[a.state.kind] - STATE_ORDER[b.state.kind] || a.title.localeCompare(b.title));
	// What an apply would take, counted over the whole marks, never over the rows loaded so far or their verdicts: the
	// plugins changed or needing install (a failed build Chord keeps changed among them).
	const changes = new Set([...marks.dirty, ...marks.install]).size;
	// The device policy over plugins: a change applies at the next start; a problem makes the next start refuse, so no
	// restart is offered while it stands.
	const { change } = policy;
	const restartNeeded = marks.base.length > 0 || change.kind === "changed";
	const said = statusText(status, marks.base, t);
	const open = listed.find(({ row }) => row.plugin === shown?.plugin && row.root === shown.root);
	return (
		<div className={styles.page} data-chrome-plugins="">
			{titled === "host" ? (
				<Text className={styles.hostStatus} data-chrome-plugins-status="">
					{said}
				</Text>
			) : (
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
			)}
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
			<RowList data={{ "data-chrome-plugins-list": "" }}>
				{listed.map(({ row, state, title, Icon }) => (
					<ValueRow
						data={{ "data-chrome-plugin": row.plugin, "data-chrome-plugin-state": state.kind }}
						Icon={Icon}
						key={`${row.plugin}\0${row.root}`}
						label={title}
						onChoose={() => setShown({ plugin: row.plugin, root: row.root })}
						value={state.kind === "loaded" ? undefined : <StateWord state={state} />}
					/>
				))}
			</RowList>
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
			{lastApply === null ? null : (
				<RowList>
					<ValueRow
						data={{ "data-chrome-plugins-last-apply": String(lastApply.seq) }}
						label={t("lastApply", lastApply.seq)}
						onChoose={() => sheet.open(LAST_APPLY)}
					/>
				</RowList>
			)}
			{open === undefined ? null : (
				<PluginDialog
					failing={failing.rows}
					key={`${open.row.plugin}\0${open.row.root}`}
					listed={open}
					onClose={closeShown}
				/>
			)}
			{sheet.isOpen(LAST_APPLY) && lastApply !== null ? (
				<SheetFrame onClose={sheet.close} title={t("lastApply", lastApply.seq)}>
					<LastApply record={lastApply} />
				</SheetFrame>
			) : null}
		</div>
	);
}

/** The page's own sheet: the last apply (a plugin's is its `PluginDialog`'s, Restart needed's its `RestartNeeded`'s). */
const LAST_APPLY = "last-apply";

/**
 * "Restart needed" while there is a reason (base files changed, the device policy over plugins changed): its row and
 * the sheet listing each reason apart, and Restart while one is offered (`restart`: a supervisor runs the server and the
 * next start wouldn't refuse). Each part is mounted only while it applies, so a sheet or a confirm whose reason went
 * goes with its history entry, and a Restart withdrawn and offered again asks afresh.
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

/** A row's key: its Chord name and its root (a copy shadowed in a stack shares its winner's Chord name). */
type RowKey = { readonly plugin: PluginPath; readonly root: string };

/**
 * The order of the rows by state: failed first, then refused, needing install and changed, running (on or off), shadowed
 * last.
 */
const STATE_ORDER: Record<PluginEntryState["kind"], number> = {
	failed: 0,
	refused: 1,
	refused_running: 1,
	needs_install: 2,
	changed: 3,
	on_pending: 3,
	off_pending: 3,
	loaded: 4,
	off: 4,
	shadowed: 5,
};

/** A folder's name in words, for a plugin without a title: "host-bridge" is "Host bridge". */
function inWords(path: string): string {
	// machine-paths: a plugin's folder name in its root (`acme-suite/stats`), never a machine's path.
	const words = path.split("/").at(-1)?.replaceAll("-", " ") ?? path;
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Why a restart is needed: the one base file changed, or the first and how many more. */
function restartWhy(files: readonly string[]): string {
	const name = (file: string) => file.split("/").slice(-2).join("/");
	const [first] = files;
	if (first === undefined) return "";
	return files.length === 1 ? name(first) : `${name(first)} +${files.length - 1}`;
}

/** A plugin's state in a short word, at its row's end. */
function StateWord({ state }: { readonly state: PluginEntryState }) {
	const { t } = useMessages(messages);
	const word = stateWord(state, t);
	return (
		<span className={styles.state} data-state={state.kind}>
			{word}
		</span>
	);
}

/** `state` in a short word. */
function stateWord(state: PluginEntryState, t: ChromeWords): string {
	switch (state.kind) {
		case "failed":
			return state.changedSince ? t("stateFailedChanged") : t("stateFailed");
		case "changed":
			return t("stateChanged");
		case "needs_install":
			return t("stateInstall");
		case "loaded":
			return t("stateRunning");
		case "refused":
			return t("stateRefused");
		case "refused_running":
			return t("stateRefusedRunning");
		case "shadowed":
			return t("stateShadowed");
		case "off":
			return t("stateOff");
		case "off_pending":
			return t("stateOffPending");
		case "on_pending":
			return t("stateOnPending");
	}
}

/** A plugin's sheet while it is listed, open from its mount; `onClose` once it ended (closed, Back, the plugin gone). */
function PluginDialog({
	listed,
	failing,
	onClose,
}: {
	readonly listed: Listed;
	readonly failing: readonly FailingPlugin[];
	readonly onClose: () => void;
}) {
	const dialog = useDialog(onClose);
	if (!dialog.open) return null;
	return (
		<SheetFrame onClose={dialog.sheet.close} title={listed.title}>
			<PluginSheet failing={failing} listed={listed} />
		</SheetFrame>
	);
}

/** A plugin's sheet: where it is, its state (why refused, what shadows it), what fails of it on each host (of `failing`). */
function PluginSheet({ listed, failing }: { readonly listed: Listed; readonly failing: readonly FailingPlugin[] }) {
	const { t } = useMessages(messages);
	const { row, state } = listed;
	const hostName = (host: RunningHost) =>
		host.kind === "server" ? t("hostServer") : host.kind === "web" ? t("hostPage") : t("hostSession");
	const failed = failing.filter((each) => each.plugin === row.plugin);
	return (
		<div data-chrome-plugin-sheet={row.plugin}>
			<RowList>
				<ValueRow label={t("pluginState")} value={<StateWord state={state} />} />
			</RowList>
			{state.kind === "refused" || state.kind === "refused_running" ? (
				<Stack gap="xSmall">
					<RowHeading>{t("refusedWhy")}</RowHeading>
					<Lines lines={[state.reason]} />
				</Stack>
			) : null}
			{state.kind === "shadowed" ? (
				<Text data-chrome-plugin-shadowed="">
					{t(
						"shadowedBy",
						state.by.kind === "row"
							? (appendedPath(state.by.root, state.by.plugin) ?? state.by.plugin)
							: state.by.path,
					)}
				</Text>
			) : null}
			<RowHeading>{t("pluginFolder")}</RowHeading>
			<Text className={styles.root}>
				<InlineCode>{appendedPath(row.root, row.plugin)}</InlineCode>
			</Text>
			{failed.map(({ host, hostKey, lines }) => (
				<Stack gap="xSmall" key={hostKey}>
					<RowHeading>{t("failsOn", hostName(host))}</RowHeading>
					<Lines lines={lines} />
				</Stack>
			))}
		</div>
	);
}

/** Lines as given (Chord's failure lines, file names), each on its own, wrapping. */
function Lines({ lines }: { readonly lines: readonly string[] }) {
	return <pre className={styles.lines}>{lines.join("\n")}</pre>;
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
