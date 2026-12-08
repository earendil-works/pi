// The owner's Plugins tab (target §21, "Super Admin", Plugins): the control plugin's
// `p4.control.plugins`, for the owner only. Each plugin with its root and state (`pluginState` over
// `failingPlugins`: needs install, failed with changed since, changed, loaded), Apply, what fails now on each running
// host with each failure's lines as Chord gives them, the last apply's outcome per host, discovery's problems, and the
// "Restart needed" banner with the changed base files. Anyone else sees "Not available" (the object admits only an
// owner, so nobody else holds it). The banner is a stand-in built from Elanor's Card until Elanor has a banner.

import { Button, Card, Chip, Collapsible, Heading, InlineCode, Stack, Text } from "@earendil-works/elanor-react";
import {
	type ApplyRecord,
	ControlPlugins,
	failingPlugins,
	type HostFailures,
	type PluginPath,
	type PluginState,
	pluginState,
	type Reference,
} from "@earendil-works/p4/v1";
import {
	ChevronRightIcon,
	useAction,
	useHeld,
	useLive,
	useMessages,
	useWatch,
	WarningIcon,
} from "@earendil-works/p4/v1/web";
import { useState } from "react";
import styles from "./admin.module.css";
import { useAdmin } from "./admin-context.ts";
import { messages } from "./messages.ts";
import { NotAvailable } from "./not-available.tsx";

/** The Plugins tab: the owner's live view of plugins and Apply. */
export function PluginsTab() {
	const { owner } = useAdmin();
	// Only an owner asks: the object admits nobody else. The tab reads the followed plugins and problems: the hold
	// names them, so the first answer carries them.
	const held = useHeld(ControlPlugins, owner ? {} : undefined, { follow: ["plugins", "problems"] });
	const ref = useLive(held);
	// Nothing while the person loads: an owner's cold load never shows "Not available" first.
	if (owner === undefined) return null;
	if (!owner) return <NotAvailable />;
	if (ref === undefined) return null;
	return <Plugins plugins={ref} />;
}

/** What the tab shows of the held object (see the file's head). */
function Plugins({ plugins }: { readonly plugins: Reference<typeof ControlPlugins> }) {
	const { t } = useMessages(messages);
	const rows = useWatch(plugins.plugins);
	const problems = useWatch(plugins.problems);
	const marks = useWatch(plugins.marks);
	const failures = useWatch(plugins.failures);
	const lastApply = useWatch(plugins.lastApply);
	const action = useAction();
	if (rows === undefined || marks === undefined || failures === undefined || lastApply === undefined) return null;
	const failing = failingPlugins(failures);
	const listed = [...rows]
		.map((row) => ({ row, state: pluginState(row.plugin, marks, failing) }))
		.sort((a, b) => STATE_ORDER[a.state.kind] - STATE_ORDER[b.state.kind] || compare(a.row.plugin, b.row.plugin));
	// What an apply would take: the plugins changed, needing install, or failed and changed since.
	const changes = listed.filter(({ state }) => applies(state)).length;
	return (
		<Stack align="stretch" className={styles.plugins} data-admin-plugins="" gap="medium">
			{marks.base.length > 0 ? <RestartBanner files={marks.base} /> : null}
			{changes === 0 ? null : (
				<Stack align="center" direction="row" gap="small">
					<Button
						data-admin-apply=""
						disabled={action.pending}
						onClick={() => action.run((ctx) => plugins.apply({}, ctx))}
					>
						{action.pending ? t("applying") : t("applyChanges", changes)}
					</Button>
					{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
				</Stack>
			)}
			<ul className={styles.pluginRows}>
				{listed.map(({ row, state }) => (
					<PluginRowView failures={failures} key={row.plugin} plugin={row.plugin} root={row.root} state={state} />
				))}
			</ul>
			<LastApply record={lastApply} />
			{problems !== undefined && problems.length > 0 ? (
				<Stack gap="xSmall" data-admin-problems="">
					<Heading level={3}>{t("problems")}</Heading>
					{problems.map((problem) => (
						<Text className={styles.wrap} key={problem.path}>
							<InlineCode>{problem.path}</InlineCode>: {problem.error}
						</Text>
					))}
				</Stack>
			) : null}
		</Stack>
	);
}

/** The order of the rows by state: failed first, then needing install and changed, loaded last. */
const STATE_ORDER: Record<PluginState["kind"], number> = { failed: 0, needs_install: 1, changed: 2, loaded: 3 };

/** Whether an apply takes a plugin in `state`. */
function applies(state: PluginState): boolean {
	return state.kind === "changed" || state.kind === "needs_install" || (state.kind === "failed" && state.changedSince);
}

/** Code-unit order (plugin names). */
function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** "Restart needed" with the files, folded: a restart applies them (the server has no Restart of its own here). */
function RestartBanner({ files }: { readonly files: readonly string[] }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	return (
		<Card data-admin-restart="">
			<Collapsible.Root onOpenChange={setOpen} open={open}>
				<Collapsible.Trigger className={styles.fold}>
					<WarningIcon />
					<span className={styles.foldTitle}>{t("restartNeeded")}</span>
					<span className={styles.quiet}>{t("restartFileCount", files.length)}</span>
					<ChevronRightIcon />
				</Collapsible.Trigger>
				<Collapsible.Panel>
					<Text>{t("restartFiles")}</Text>
					<ul className={styles.files}>
						{files.map((file) => (
							<li className={styles.wrap} key={file}>
								<InlineCode>{file}</InlineCode>
							</li>
						))}
					</ul>
				</Collapsible.Panel>
			</Collapsible.Root>
		</Card>
	);
}

/** A plugin's one row: its name and state; its root and what fails of it behind a tap. */
function PluginRowView({
	plugin,
	root,
	state,
	failures,
}: {
	readonly plugin: PluginPath;
	readonly root: string;
	readonly state: PluginState;
	readonly failures: readonly HostFailures[];
}) {
	const [open, setOpen] = useState(false);
	const failed = failures.flatMap(({ failed }) => failed.filter((each) => each.plugin === plugin));
	return (
		<li data-admin-plugin={plugin} data-admin-plugin-state={state.kind}>
			<Collapsible.Root onOpenChange={setOpen} open={open}>
				<Collapsible.Trigger className={styles.pluginRow}>
					<span className={styles.foldTitle}>{plugin}</span>
					<StateChip state={state} />
					<ChevronRightIcon />
				</Collapsible.Trigger>
				<Collapsible.Panel className={styles.pluginDetails}>
					<Text className={styles.wrap}>
						<InlineCode>{root}</InlineCode>
					</Text>
					{failed.map(({ lines }, at) => (
						// One failure per host it fails on, in the hosts' order.
						// biome-ignore lint/suspicious/noArrayIndexKey: the failures have no identity of their own.
						<pre className={styles.lines} key={at}>
							{lines.join("\n")}
						</pre>
					))}
				</Collapsible.Panel>
			</Collapsible.Root>
		</li>
	);
}

/** A plugin's state as a short status: quiet while loaded, a warning while changed, an error while failed. */
function StateChip({ state }: { readonly state: PluginState }) {
	const text = <StateText state={state} />;
	if (state.kind === "loaded") return <span className={styles.quiet}>{text}</span>;
	return (
		<Chip.Root density="compact" semantic={state.kind === "failed" ? "negative" : "warning"} variant="soft">
			<Chip.Label>{text}</Chip.Label>
		</Chip.Root>
	);
}

/** The last apply as recorded: each step's hosts and their outcome, the step that stopped it, what needs a restart. */
function LastApply({ record }: { readonly record: ApplyRecord | null }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	if (record === null) return <Text className={styles.quiet}>{t("noApplyYet")}</Text>;
	return (
		<Collapsible.Root data-admin-last-apply={record.seq} onOpenChange={setOpen} open={open}>
			<Collapsible.Trigger className={styles.fold}>
				<span className={styles.foldTitle}>{t("lastApply", record.seq)}</span>
				<ChevronRightIcon />
			</Collapsible.Trigger>
			<Collapsible.Panel className={styles.pluginDetails}>
				{record.steps.map((step) => (
					<Stack gap="xSmall" key={step.name}>
						<Text>
							<strong>{step.name}</strong>
						</Text>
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
									host.failed.map(({ plugin, lines }) => <Lines key={plugin} title={plugin} lines={lines} />)
								) : host.kind === "failed" ? (
									<Lines title={host.host} lines={host.lines} />
								) : null}
							</Stack>
						))}
					</Stack>
				))}
				{record.stopped === null ? null : (
					<Lines title={t("stoppedAt", record.stopped.step)} lines={record.stopped.lines} />
				)}
				{record.restartNeeded.length > 0 ? <Lines title={t("restartNeeded")} lines={record.restartNeeded} /> : null}
				{record.comparison.kind === "not_compared" ? (
					<Lines
						title={t("notCompared")}
						lines={record.comparison.failed.map(({ base, error }) => `${base}: ${error}`)}
					/>
				) : null}
			</Collapsible.Panel>
		</Collapsible.Root>
	);
}

/** A failure's or a list's lines under its title, as given. */
function Lines({ title, lines }: { readonly title: string; readonly lines: readonly string[] }) {
	return (
		<Stack gap="xSmall">
			<Text>{title}</Text>
			<pre className={styles.lines}>{lines.join("\n")}</pre>
		</Stack>
	);
}

/** A plugin's state in words. */
function StateText({ state }: { readonly state: PluginState }) {
	const { t } = useMessages(messages);
	switch (state.kind) {
		case "needs_install":
			return t("stateNeedsInstall");
		case "failed":
			return state.changedSince ? t("stateFailedChanged") : t("stateFailed");
		case "changed":
			return t("stateChanged");
		case "loaded":
			return t("stateLoaded");
	}
}
