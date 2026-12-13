// The owner's Plugins page (`PluginsPage`'s component, target §21, "Plugins"): the plugins of the owner's
// `pi.control.plugins` as one list on the thing Settings frame, opened by the Plugins chip and Pi's "This Pi → Plugins"
// (the coding app hosts it under its own header).
// - The head: its icon, "Plugins", one status line (titled by its host: the status line alone): the failed plugins' count, else Restart needed and why (the base
//   files changed), else the changes an Apply would take, else all running.
// - One primary Apply row while there is something to apply ("Apply 1 change"), its refusal under it; while the base
//   changed, a Restart needed row naming the files (a restart applies them), and under it, where a supervisor runs the
//   server (`p4 start`; `supervised`), a Restart button asking first in the one confirm (`ConfirmSheet`): the server
//   answers, restarts, and the page comes back on the new base (Chord reloads a page whose base changed; else the link
//   reconnects and the banner goes). A foreground server (`p4 server`) only stops on a restart: no button.
// - One row per plugin: its icon and title (its `pluginTitle`, the built-ins' named `pi.<folder>`; one without a title
//   its folder's name in words), and at the end its state only when it isn't simply running ("failed", "changed",
//   "to install"), then ›. Failed and changed first, then by title. A press opens its sheet: its state, its facets,
//   its folder (its root's path and its own), and what fails of it on each host that runs it (Chord's lines,
//   `file:line:column: text`).
// - Discovery's problems, and the last apply (its sheet: each step's hosts and their outcome) after the list.
// Anyone but an owner sees nothing (the object admits only an owner, so nobody else holds it); an owner's hold that
// failed says why. Pi's "This Pi → Plugins" row is a link to it.

import { Button, Heading, InlineCode, Stack, Text } from "@earendil-works/elanor-react";
import type { ApplyRecord, HostFailures, PluginMarks, PluginPath, PluginRow, RunningHost } from "@earendil-works/p4/v1";
import { type ControlPlugins, failingPlugins, type PluginState, pluginState } from "@earendil-works/p4/v1/control";
import {
	ConfirmSheet,
	ErrorLine,
	type Held,
	PluginTitles,
	RowHeading,
	RowList,
	RowNote,
	ShapesIcon,
	SheetFrame,
	useAction,
	useDialog,
	useLinkHref,
	useMessages,
	useMessageText,
	useRegistry,
	useSheet,
	ValueRow,
	WarningIcon,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, useCallback, useState } from "react";
import { messages } from "./messages.ts";
import { PLUGINS_PAGE, useOwnerPlugins, usePluginsChip } from "./plugins-chip.tsx";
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

/** What the page reads of the owner's plugins. */
const PLUGINS = ["plugins", "problems", "marks", "failures", "lastApply", "supervised"] as const;

/**
 * Pi's "This Pi → Plugins" row (`PiSettings`, the owners' group of Pi's Settings face): its state in a few words when
 * there is something to say, opening the Plugins page.
 */
export function PluginsSettingRow() {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	const state = usePluginsChip();
	const value =
		state.kind === "none"
			? undefined
			: state.kind === "failed"
				? t("applyFailedShort")
				: state.kind === "restart"
					? t("restartShort")
					: t("changesShort", state.count);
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

/** One plugin as the list shows it: its row, state, title and icon. */
type Listed = {
	readonly row: PluginRow;
	readonly state: PluginState;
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
	const { plugins: rows, problems, marks, failures, lastApply, supervised } = held.data;
	const action = useAction(held);
	// Whether the restart's confirm is open.
	const [asking, setAsking] = useState(false);
	// The marks when a restart answered: "Restarting…" until the server back sends its own (a page whose base changed
	// reloads instead).
	const [restartedAt, setRestartedAt] = useState<PluginMarks | undefined>(undefined);
	const sheet = useSheet();
	// The plugin whose sheet is open: its sheet is its own `PluginDialog`'s, so a plugin gone from the list takes its
	// sheet (and the sheet's history entry) with it.
	const [shown, setShown] = useState<PluginPath | undefined>(undefined);
	const closeShown = useCallback(() => setShown(undefined), []);
	const failing = failingPlugins(failures);
	const listed: Listed[] = rows
		.map((row) => {
			const titled = titles?.get(`p4.${row.plugin}` as never) ?? titles?.get(row.plugin as never);
			return {
				row,
				state: pluginState(row.plugin, marks, failing),
				title: titled === undefined ? inWords(row.plugin) : text(titled.title),
				Icon: titled?.icon ?? ShapesIcon,
			};
		})
		.sort((a, b) => STATE_ORDER[a.state.kind] - STATE_ORDER[b.state.kind] || a.title.localeCompare(b.title));
	// What an apply would take: the plugins changed, needing install, or failed and changed since.
	const changes = listed.filter(({ state }) => applies(state)).length;
	const failed = listed.filter(({ state }) => state.kind === "failed").length;
	const status =
		failed > 0
			? t("pluginsFailed", failed)
			: marks.base.length > 0
				? t("restartWhy", restartWhy(marks.base))
				: changes > 0
					? t("changesToApply", changes)
					: t("allRunning");
	const open = listed.find((each) => each.row.plugin === shown);
	return (
		<div className={styles.page} data-chrome-plugins="">
			{titled === "host" ? (
				<Text className={styles.hostStatus} data-chrome-plugins-status="">
					{status}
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
							{status}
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
			{marks.base.length === 0 ? null : (
				<RowList data={{ "data-chrome-plugins-restart": "" }}>
					<ValueRow
						Icon={WarningIcon}
						label={t("restartNeeded")}
						onChoose={() => sheet.open(RESTART)}
						value={t("restartFileCount", marks.base.length)}
					/>
				</RowList>
			)}
			{marks.base.length === 0 || supervised !== true ? null : (
				<div className={styles.apply}>
					<Button
						data-chrome-plugins-restart-go=""
						disabled={asking || restartedAt === marks}
						onClick={() => setAsking(true)}
					>
						{restartedAt === marks ? t("restarting") : t("restart")}
					</Button>
				</div>
			)}
			{asking ? (
				<ConfirmSheet
					act={t("restart")}
					danger={false}
					data={{ "data-chrome-plugins-restart-confirm": "" }}
					onClose={() => setAsking(false)}
					onConfirm={async (ctx) => {
						await held.plain.restart({}, ctx);
						setRestartedAt(marks);
					}}
					text={t("restartWhat")}
					title={t("restartAsk")}
				/>
			) : null}
			<RowList data={{ "data-chrome-plugins-list": "" }}>
				{listed.map(({ row, state, title, Icon }) => (
					<ValueRow
						data={{ "data-chrome-plugin": row.plugin, "data-chrome-plugin-state": state.kind }}
						Icon={Icon}
						key={row.plugin}
						label={title}
						onChoose={() => setShown(row.plugin)}
						value={state.kind === "loaded" ? undefined : <StateWord state={state} />}
					/>
				))}
			</RowList>
			{problems === undefined || problems.length === 0 ? null : (
				<>
					<RowHeading>{t("problems")}</RowHeading>
					{problems.map((problem) => (
						<RowNote data={{ "data-chrome-plugins-problem": problem.path }} key={problem.path}>
							<InlineCode>{problem.path}</InlineCode>: {problem.error}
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
				<PluginDialog failures={failures} key={open.row.plugin} listed={open} onClose={closeShown} />
			)}
			{sheet.isOpen(RESTART) ? (
				<SheetFrame onClose={sheet.close} title={t("restartNeeded")}>
					<Stack gap="small">
						<Text>{t("restartFiles")}</Text>
						<Lines lines={marks.base} />
					</Stack>
				</SheetFrame>
			) : null}
			{sheet.isOpen(LAST_APPLY) && lastApply !== null ? (
				<SheetFrame onClose={sheet.close} title={t("lastApply", lastApply.seq)}>
					<LastApply record={lastApply} />
				</SheetFrame>
			) : null}
		</div>
	);
}

/** The page's own sheets: Restart needed's files, the last apply (a plugin's is its `PluginDialog`'s). */
const RESTART = "restart";
const LAST_APPLY = "last-apply";

/** The order of the rows by state: failed first, then needing install and changed, running last. */
const STATE_ORDER: Record<PluginState["kind"], number> = { failed: 0, needs_install: 1, changed: 2, loaded: 3 };

/** Whether an apply takes a plugin in `state`. */
function applies(state: PluginState): boolean {
	return state.kind === "changed" || state.kind === "needs_install" || (state.kind === "failed" && state.changedSince);
}

/** A folder's name in words, for a plugin without a title: "host-bridge" is "Host bridge". */
function inWords(path: string): string {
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
function StateWord({ state }: { readonly state: PluginState }) {
	const { t } = useMessages(messages);
	const word =
		state.kind === "failed"
			? state.changedSince
				? t("stateFailedChanged")
				: t("stateFailed")
			: state.kind === "changed"
				? t("stateChanged")
				: t("stateInstall");
	return (
		<span className={styles.state} data-state={state.kind}>
			{word}
		</span>
	);
}

/** A plugin's sheet while it is listed, open from its mount; `onClose` once it ended (closed, Back, the plugin gone). */
function PluginDialog({
	listed,
	failures,
	onClose,
}: {
	readonly listed: Listed;
	readonly failures: readonly HostFailures[];
	readonly onClose: () => void;
}) {
	const dialog = useDialog(onClose);
	if (!dialog.open) return null;
	return (
		<SheetFrame onClose={dialog.sheet.close} title={listed.title}>
			<PluginSheet failures={failures} listed={listed} />
		</SheetFrame>
	);
}

/** A plugin's sheet: where it is, its state, what fails of it on each host, its facets. */
function PluginSheet({ listed, failures }: { readonly listed: Listed; readonly failures: readonly HostFailures[] }) {
	const { t } = useMessages(messages);
	const { row, state } = listed;
	const hostName = (host: RunningHost) =>
		host.kind === "server" ? t("hostServer") : host.kind === "web" ? t("hostPage") : t("hostSession");
	const failed = failures.flatMap(({ host, failed }) =>
		failed.filter((each) => each.plugin === row.plugin).map(({ lines }) => ({ host, lines })),
	);
	return (
		<div data-chrome-plugin-sheet={row.plugin}>
			<RowList>
				<ValueRow
					label={t("pluginState")}
					value={state.kind === "loaded" ? t("stateRunning") : <StateWord state={state} />}
				/>
				<ValueRow label={t("pluginRuns")} value={row.facets.join(", ")} />
			</RowList>
			<RowHeading>{t("pluginFolder")}</RowHeading>
			<Text className={styles.root}>
				<InlineCode>{`${row.root}/${row.plugin}`}</InlineCode>
			</Text>
			{failed.map(({ host, lines }) => (
				<Stack gap="xSmall" key={hostKey(host)}>
					<RowHeading>{t("failsOn", hostName(host))}</RowHeading>
					<Lines lines={lines} />
				</Stack>
			))}
		</div>
	);
}

/** A running host's key among its siblings. */
function hostKey(host: RunningHost): string {
	return host.kind === "session" ? `session:${host.session}` : host.kind;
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
