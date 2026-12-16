// The owner's Plugins page, the chrome's Plugins app (`PluginsApp`, target §21, "Plugins"): the plugins of
// `pi.control.plugins`, each row a link to its plugin's view (`plugin-view.tsx`) at its own address
// (`plugins-route.ts`).
// The Restart button shows only where a supervisor runs the server (`p4 start`): a foreground `p4 server` only stops on
// a restart. After a restart the page comes back on the new base: Chord reloads a page whose base changed.
// Anyone but an owner sees nothing: the object admits only an owner, so nobody else holds it.

import { Button, Heading, InlineCode, Stack, Text } from "@earendil-works/elanor-react";
import type { ApplyRecord, Context, PluginMarks, PluginsPolicy } from "@earendil-works/p4/v1";
import type { ControlPlugins, PluginEntry, PluginEntryState, PluginsStatus } from "@earendil-works/p4/v1/control";
import {
	type AppProps,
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
	useSheet,
	ValueRow,
	WarningIcon,
} from "@earendil-works/p4/v1/web";
import { pluginIcon, usePluginWords } from "@earendil-works/p4/v1/web/kit";
import { type ComponentType, useState } from "react";
import { type ChromeWords, messages } from "./messages.ts";
import { Lines, PluginShown, rowWords } from "./plugin-view.tsx";
import { chipShort, PLUGINS_PAGE, useOwnerPlugins, usePluginsChip } from "./plugins-chip.tsx";
import styles from "./plugins-page.module.css";
import { idOfRow, type PluginsRoute, pluginsPath } from "./plugins-route.ts";
import { StateWord } from "./state-word.tsx";

/** The chrome's Plugins app (`PluginsApp`, unlisted): the page (see the file's head) below the title bar. */
export function PluginsAppView({ route }: AppProps<PluginsRoute>) {
	return (
		<div className={styles.app} data-chrome-plugins-app="">
			<PluginsPage route={route} />
		</div>
	);
}

/** The page at its address: the list, a plugin's view or one of its topics (see the file's head). */
export function PluginsPage({ route }: { readonly route: AppProps<PluginsRoute>["route"] }) {
	const { value } = route;
	return value.kind === "list" ? (
		<PluginsList />
	) : (
		<PluginShown id={value.id} route={route} topic={value.kind === "topic" ? value.topic : undefined} />
	);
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
			return t("allRunning");
	}
}

/** What the page reads of the owner's plugins. */
const PLUGINS = ["status", "plugins", "problems", "marks", "lastApply", "supervised", "policy"] as const;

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

/** One plugin folder as the list shows it: its row, state, title, icon and its view's address. */
type Listed = {
	readonly row: PluginEntry;
	readonly state: PluginEntryState;
	readonly title: string;
	readonly Icon: ComponentType;
	readonly href: string;
};

/** What the page shows of the held object (see the file's head). */
function Plugins({ held }: { readonly held: Held<typeof ControlPlugins, typeof PLUGINS> }) {
	const { t } = useMessages(messages);
	const words = usePluginWords();
	const { status, plugins, problems, marks, lastApply, supervised, policy } = held.data;
	const action = useAction(held);
	const more = useAction(held);
	const sheet = useSheet();
	const href = useLinkHref();
	const listed: Listed[] = plugins.rows
		.map((row) => ({
			row,
			state: row.state,
			title: rowWords(row, words).title,
			Icon: pluginIcon(row.manifest?.icon ?? null),
			href: href(pluginsPath({ kind: "view", id: idOfRow(row) })),
		}))
		.sort((a, b) => STATE_ORDER[a.state.kind] - STATE_ORDER[b.state.kind] || a.title.localeCompare(b.title));
	// What an apply would take, counted over the whole marks, never over the rows loaded so far or their verdicts: the
	// plugins changed or needing install (a failed build Chord keeps changed among them).
	const changes = new Set([...marks.dirty, ...marks.install]).size;
	// The device policy over plugins: a change applies at the next start; a problem makes the next start refuse, so no
	// restart is offered while it stands.
	const { change } = policy;
	const restartNeeded = marks.base.length > 0 || change.kind === "changed";
	const said = statusText(status, marks.base, t);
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
				{listed.map(({ row, state, title, Icon, href: to }) => (
					<ValueRow
						data={{ "data-chrome-plugin": row.plugin, "data-chrome-plugin-state": state.kind }}
						href={to}
						Icon={Icon}
						key={`${row.plugin}\0${row.root}`}
						label={title}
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
			{sheet.isOpen(LAST_APPLY) && lastApply !== null ? (
				<SheetFrame onClose={sheet.close} title={t("lastApply", lastApply.seq)}>
					<LastApply record={lastApply} />
				</SheetFrame>
			) : null}
		</div>
	);
}

/** The page's own sheet: the last apply (Restart needed's is its `RestartNeeded`'s). */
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
