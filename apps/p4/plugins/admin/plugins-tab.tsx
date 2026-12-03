// The owner's Plugins tab (target §21, "Super Admin", Plugins): the control plugin's `control.plugins`, for the owner
// only. Each plugin with its root and state (`pluginState` over `failingPlugins`: needs install, failed with changed
// since, changed, loaded), Apply, what fails now on each running host with each failure's lines as Chord gives them,
// the last apply's outcome per host, discovery's problems, and the "Restart needed" banner with the changed base files.
// Anyone else sees "Not available" (the object admits only an owner, so nobody else holds it). The banner is a stand-in
// built from Elanor's Card until Elanor has a banner.

import { Button, Card, Heading, InlineCode, List, Stack, Text } from "@earendil-works/elanor-react";
import {
	type ApplyRecord,
	ControlPlugins,
	failingPlugins,
	type HostFailures,
	type PluginState,
	pluginState,
	type Reference,
	type RunningHost,
} from "@earendil-works/p4/v1";
import { type LiveRef, useAction, useHeld, useLive, useMessages, useWatch } from "@earendil-works/p4/v1/web";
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
	const ref = useLive(held as (Reference<typeof ControlPlugins> & LiveRef) | undefined);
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
	return (
		<Stack className={styles.plugins} data-admin-plugins="" gap="medium">
			{marks.base.length > 0 ? (
				<Card data-admin-restart="">
					<Stack gap="xSmall">
						<Heading level={3}>{t("restartNeeded")}</Heading>
						<Text>{t("restartFiles")}</Text>
						<List.Root>
							{marks.base.map((file) => (
								<List.Item key={file}>
									<InlineCode>{file}</InlineCode>
								</List.Item>
							))}
						</List.Root>
					</Stack>
				</Card>
			) : null}
			<Stack align="center" direction="row" gap="small">
				<Button
					data-admin-apply=""
					disabled={action.pending}
					onClick={() => action.run((ctx) => plugins.apply({}, ctx))}
				>
					{action.pending ? t("applying") : t("apply")}
				</Button>
				{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
			</Stack>
			<List.Root>
				{[...rows]
					.sort((a, b) => (a.plugin < b.plugin ? -1 : a.plugin > b.plugin ? 1 : 0))
					.map((row) => (
						<List.Item data-admin-plugin={row.plugin} key={row.plugin}>
							<Stack gap="xSmall">
								<Text>
									<strong>{row.plugin}</strong> · <StateText state={pluginState(row.plugin, marks, failing)} />
								</Text>
								<Text>
									<InlineCode>{row.root}</InlineCode>
								</Text>
							</Stack>
						</List.Item>
					))}
			</List.Root>
			<Failing failures={failures} />
			<LastApply record={lastApply} />
			{problems !== undefined && problems.length > 0 ? (
				<Stack gap="xSmall" data-admin-problems="">
					<Heading level={3}>{t("problems")}</Heading>
					{problems.map((problem) => (
						<Text key={problem.path}>
							<InlineCode>{problem.path}</InlineCode>: {problem.error}
						</Text>
					))}
				</Stack>
			) : null}
		</Stack>
	);
}

/** What fails now on each running host, each failure's lines as Chord gives them. */
function Failing({ failures }: { readonly failures: readonly HostFailures[] }) {
	const { t } = useMessages(messages);
	const failing = failures.filter(({ failed }) => failed.length > 0);
	if (failing.length === 0) return null;
	return (
		<Stack gap="xSmall" data-admin-failing="">
			<Heading level={3}>{t("failingNow")}</Heading>
			{failing.map(({ host, failed }) => (
				<Stack gap="xSmall" key={host.kind === "session" ? `session:${host.session}` : host.kind}>
					<Text>
						<HostText host={host} />
					</Text>
					{failed.map(({ plugin, lines }) => (
						<Lines key={plugin} title={plugin} lines={lines} />
					))}
				</Stack>
			))}
		</Stack>
	);
}

/** The last apply as recorded: each step's hosts and their outcome, the step that stopped it, what needs a restart. */
function LastApply({ record }: { readonly record: ApplyRecord | null }) {
	const { t } = useMessages(messages);
	if (record === null) return <Text>{t("noApplyYet")}</Text>;
	return (
		<Stack gap="xSmall" data-admin-last-apply={record.seq}>
			<Heading level={3}>{t("lastApply", record.seq)}</Heading>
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
		</Stack>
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

/** A running host in words. */
function HostText({ host }: { readonly host: RunningHost }) {
	const { t } = useMessages(messages);
	switch (host.kind) {
		case "server":
			return t("hostServer");
		case "web":
			return t("hostWeb");
		case "session":
			return t("hostSession", host.session);
	}
}
