// A plugin source on the Plugins page (target §21, "Plugin sources"): its Source section, shown in its plugins' own
// view and in the sheet of a source with no plugin to show it (installing, failed, missing, refused, needing another Pi
// Roam version). The section says the source's label, the version running, whether it is pinned, where it is listed,
// the other plugins it holds, what it asks for when that differs from what runs, how it stands and its last update
// check; its acts are Update to the version that check found, Retry (after a failure, a folder come back, a change not
// on disk yet) and Remove (a source added here only: pi.json's is the file's to edit, the device policy's can't be). A
// removal asks first, naming the plugins that stop and who needs them; an update that does more than update its source
// (brings or updates others it requires, takes a plugin away) shows all of it and asks (`useInstallSheet`); a source
// removed from a plugin's own view goes back to the list. What a change couldn't do (a removal's, an update's, a
// retry's), and the plugins needing the removed ones, stay on the Plugins page and in a plugin's view as a notice
// (`SourceNotice`: the section and its buttons go with its source and its offers); a removal that didn't go through
// says why under its button. In a plugin's own view the section ends with What's new: "Updated from 1.2.0" and the
// plugin's CHANGELOG entries above that version's `## [1.2.0]` heading (`changelogSince`; with no such heading the
// whole CHANGELOG, saying earlier versions aren't marked), the boundary the source's record keeps per plugin.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { changelogSince, type PluginName, type PluginText, shownVersion } from "@earendil-works/pi-roam/v1";
import {
	type ControlPlugins,
	outcomeUnsettled,
	recordFailed,
	type SourceRow,
	type SourceState,
	type SourcesChanged,
	type UpdateAnswer,
} from "@earendil-works/pi-roam/v1/control";
import {
	ConfirmSheet,
	ErrorLine,
	navigate,
	type PlainAccess,
	plugin,
	RowHeading,
	RowList,
	RowNote,
	useAction,
	useMessages,
	usePageSlot,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { usePluginInfo } from "@earendil-works/pi-roam/v1/web/kit";
import { useMemo, useState } from "react";
import { useInstallSheet } from "./add-plugin.tsx";
import { type ChromeWords, messages } from "./messages.ts";
import { useOwnerPlugins } from "./plugins-chip.tsx";
import { pluginsPath } from "./plugins-route.ts";
import { ProblemLine, ProblemText } from "./problem-text.tsx";
import styles from "./source-section.module.css";

/** The owner's plugins as a source's acts call them: `update`, `retrySource`, `neededBy`, `removeSource`, an install's. */
type Changing = PlainAccess<typeof ControlPlugins>;

/**
 * What the last source change couldn't do, or the plugins needing a removed source's: lines the Plugins page shows until
 * they are dismissed (null: none). Kept for the page's life, never stored.
 */
export const SourceNotice = plugin("pi.chrome").pageSlot<readonly string[] | null>("source-notice", { initial: null });

/** The one part of `SourceNotice`: the page has one notice. */
export const NOTICE = "plugins";

/** What a plugin's own view reads to find its source. */
const SOURCES = ["sources"] as const;

/**
 * `plugin`'s Source section, for its own view, with What's new from `changelog` (its CHANGELOG as the view read it;
 * `undefined` while unread): nothing while it has no source (a built-in, a plugin folder's).
 */
export function PluginSource({
	plugin: name,
	changelog,
}: {
	readonly plugin: PluginName;
	readonly changelog: PluginText | undefined;
}) {
	const plugins = useOwnerPlugins(SOURCES);
	if (plugins.kind !== "ready") return null;
	const row = plugins.held.data.sources.rows.find((each) => each.plugins.includes(name));
	if (row === undefined) return null;
	const from = row.boundary.find((each) => each.plugin === name)?.version;
	return (
		<>
			<SourceNoticeLine />
			<SourceSection onRemoved={toList} plugin={name} plugins={plugins.held.plain} row={row} />
			{from === undefined ? null : <WhatsNew changelog={changelog} from={from} />}
		</>
	);
}

/** Back to the Plugins list, where the removed source's notice shows. */
function toList(): void {
	navigate(pluginsPath({ kind: "list" }));
}

/** What's new since `from` (the version an update replaced): the CHANGELOG's entries above its heading. */
function WhatsNew({ from, changelog }: { readonly from: string; readonly changelog: PluginText | undefined }) {
	const { t } = useMessages(messages);
	const text = changelog?.kind === "text" ? changelog.text : undefined;
	const since = text === undefined ? undefined : changelogSince(text, from);
	return (
		<Stack data-chrome-source-whats-new={from} gap="xSmall">
			<RowHeading>{t("whatsNew")}</RowHeading>
			<Text className={styles.line}>{t("updatedFrom", from)}</Text>
			{text === undefined || since === "" ? null : (
				<>
					{since === null ? <Text className={styles.line}>{t("earlierUnmarked")}</Text> : null}
					<div className={styles.markdown} data-chrome-source-whats-new-text="">
						<Markdown text={since ?? text} />
					</div>
				</>
			)}
		</Stack>
	);
}

/**
 * A source's section (see the file's head); `plugin`, the plugin whose view shows it, is left out of "Also from";
 * `onRemoved` runs once the source was removed (from a plugin's view: back to the list).
 */
export function SourceSection({
	row,
	plugins,
	plugin: shownFor,
	onRemoved,
}: {
	readonly row: SourceRow;
	readonly plugins: Changing;
	readonly plugin?: PluginName;
	readonly onRemoved?: () => void;
}) {
	const { t } = useMessages(messages);
	const others = useMemo(() => row.plugins.filter((name) => name !== shownFor), [row.plugins, shownFor]);
	const info = usePluginInfo(row.plugins);
	const running = row.running === null ? "" : shownVersion(row.running);
	const wanted = row.wanted === null ? "" : shownVersion(row.wanted);
	const update = row.update?.result;
	const titles = others.map((name) => info?.get(name)?.title ?? name);
	return (
		<Stack align="stretch" data-chrome-source={row.source} data-chrome-source-state={row.state.kind} gap="xSmall">
			<RowHeading>{t("source")}</RowHeading>
			<RowList>
				<ValueRow
					data={{ "data-chrome-source-label": "" }}
					description={listedWhere(row, t)}
					label={row.label}
					value={running === "" ? undefined : running}
				/>
				<ValueRow label={t("sourceFollows")} value={row.pinned ? t("sourcePinned") : t("sourceFollowing")} />
			</RowList>
			{titles.length === 0 ? null : (
				<Text className={styles.line} data-chrome-source-others="">
					{t("alsoFrom", titles)}
				</Text>
			)}
			{wanted === "" || wanted === running ? null : (
				<Text className={styles.line} data-chrome-source-wanted="">
					{running === "" ? t("requested", wanted) : t("requestedRunning", wanted, running)}
				</Text>
			)}
			{row.state.kind === "ready" ? null : (
				<Text className={styles.line} data-chrome-source-said="" data-state={row.state.kind}>
					<ProblemText text={sourceStateText(row.state, row.label, t)} />
				</Text>
			)}
			{update === undefined ? null : (
				<Text className={styles.line} data-chrome-source-update={update.kind}>
					<ProblemText text={updateText(update, t)} />
				</Text>
			)}
			<SourceActs
				onRemoved={onRemoved}
				plugins={plugins}
				row={row}
				titles={row.plugins.map((name) => info?.get(name)?.title ?? name)}
			/>
		</Stack>
	);
}

/** Where a source is listed, and the weaker layer it shadows ("Also added here"). */
function listedWhere(row: SourceRow, t: ChromeWords): string {
	const { layer, file, shadows } = row.listing;
	const where =
		layer === "admin" ? t("listedAdmin") : layer === "file" ? t("listedFile", file ?? "pi.json") : t("listedHere");
	return shadows.includes("app") ? `${where} · ${t("alsoAddedHere")}` : where;
}

/** A source's acts: Update to what the last check found, Retry, Remove (each its own action: one never makes another busy). */
function SourceActs({
	row,
	plugins,
	titles,
	onRemoved,
}: {
	readonly row: SourceRow;
	readonly plugins: Changing;
	readonly titles: readonly string[];
	readonly onRemoved: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const update = row.update?.result;
	const retryable = row.state.kind === "failed" || row.state.kind === "missing" || row.state.kind === "pending";
	const install = useInstallSheet(plugins);
	return (
		<div className={styles.acts}>
			{update?.kind === "available" ? (
				<ChangeButton
					call={async (ctx) => {
						const answer = await plugins.update({ source: row.source }, ctx);
						if (answer.kind === "asks") install.open({ kind: "update", preview: answer.preview });
						return answer;
					}}
					data="update"
					label={t("updateTo", shownVersion(update.to))}
					pending={t("updating")}
					plugins={plugins}
				/>
			) : null}
			{retryable ? (
				<ChangeButton
					call={(ctx) => plugins.retrySource({ source: row.source }, ctx)}
					data="retry"
					label={t("retry")}
					pending={t("retrying")}
					plugins={plugins}
				/>
			) : null}
			{row.listing.layer === "app" ? (
				<RemoveSource onRemoved={onRemoved} plugins={plugins} row={row} titles={titles} />
			) : null}
			{install.sheet}
		</div>
	);
}

/**
 * One source act: its button ("…ing" while out). What the change couldn't do goes to the page's notice: the button goes
 * as soon as its offer does (an update that went through, its rollout owed), the notice stays.
 */
function ChangeButton({
	label,
	pending,
	data,
	call,
	plugins,
}: {
	readonly label: string;
	readonly pending: string;
	readonly data: string;
	readonly call: (ctx: Parameters<Changing["update"]>[1]) => Promise<SourcesChanged | UpdateAnswer>;
	readonly plugins: Changing;
}) {
	const { t } = useMessages(messages);
	const action = useAction(plugins);
	const [, setNotice] = usePageSlot(SourceNotice, NOTICE);
	return (
		<div className={styles.act}>
			<Button
				data-chrome-source-act={data}
				disabled={action.pending}
				hierarchy="secondary"
				onClick={() =>
					void action.run(async (ctx) => {
						const said = changeTrouble(await call(ctx), t);
						setNotice(said.length === 0 ? null : said);
					})
				}
			>
				{action.pending ? pending : label}
			</Button>
			<ErrorLine text={action.error} />
		</div>
	);
}

/**
 * Remove, asking first: the plugins that stop. Removed, what it couldn't do goes to the page's notice and `onRemoved`
 * runs; not removed, it says why under the button.
 */
function RemoveSource({
	row,
	plugins,
	titles,
	onRemoved,
}: {
	readonly row: SourceRow;
	readonly plugins: Changing;
	readonly titles: readonly string[];
	readonly onRemoved: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const ask = useAction(plugins);
	// Who needs its plugins, read as the person presses Remove: the question names them. None while nothing is asked.
	const [asking, setAsking] = useState<readonly string[] | undefined>(undefined);
	const [kept, setKept] = useState<readonly string[]>([]);
	const [, setNotice] = usePageSlot(SourceNotice, NOTICE);
	return (
		<div className={styles.act}>
			<Button
				data-chrome-source-act="remove"
				disabled={asking !== undefined || ask.pending}
				hierarchy="secondary"
				onClick={() =>
					void ask.run(async (ctx) => {
						const needed = await plugins.neededBy({ source: row.source }, ctx);
						setAsking(needed.map(({ plugin: by, requires }) => t("neededBy", by, requires)));
					})
				}
				semantic="negative"
			>
				{t("remove")}
			</Button>
			{asking !== undefined ? (
				<ConfirmSheet
					act={t("remove")}
					data={{ "data-chrome-source-remove-confirm": row.source }}
					onClose={() => setAsking(undefined)}
					onConfirm={async (ctx) => {
						const answer = await plugins.removeSource({ source: row.source }, ctx);
						const said = changeTrouble(answer, t);
						if (!answer.sources.some(({ outcome }) => outcome.kind === "removed")) {
							setKept(said);
							return;
						}
						setKept([]);
						setNotice(said.length === 0 ? null : said);
						onRemoved?.();
					}}
					text={t("removeWhole", titles.length === 0 ? t("removeWhatNone") : t("removeWhat", titles), asking)}
					title={t("removeAsk", row.label)}
				/>
			) : null}
			<ProblemLine text={ask.error ?? (kept.length === 0 ? undefined : kept.join("\n"))} />
		</div>
	);
}

/** The Plugins page's notice of the last source change (`SourceNotice`), with Dismiss; nothing while there is none. */
export function SourceNoticeLine() {
	const { t } = useMessages(messages);
	const [notice, setNotice] = usePageSlot(SourceNotice, NOTICE);
	if (notice === null) return null;
	return (
		<RowNote data={{ "data-chrome-source-notice": "" }}>
			<Stack gap="xSmall">
				<Text className={styles.notice}>
					<ProblemText text={notice.join("\n")} />
				</Text>
				<div>
					<Button data-chrome-source-notice-dismiss="" hierarchy="tertiary" onClick={() => setNotice(null)}>
						{t("dismiss")}
					</Button>
				</div>
			</Stack>
		</RowNote>
	);
}

/**
 * What a source change couldn't do, in the page's words: each source's trouble, the rollout's, who needed its plugins,
 * and what an update has to say of what it did; nothing for one that asks (its sheet says it all).
 */
export function changeTrouble(answer: SourcesChanged | UpdateAnswer, t: ChromeWords): string[] {
	if (answer.kind === "asks") return [];
	if (answer.kind === "updated") return [...changeTrouble(answer.changed, t), ...answer.notes];
	const lines: string[] = [];
	for (const { label, outcome } of answer.sources)
		if (outcomeUnsettled(outcome)) lines.push(`${label}: ${outcome.why}`);
	const { rollout } = answer;
	if (rollout.kind === "owed") lines.push(t("rolloutOwed", rollout.why));
	else if (rollout.kind === "applied" && rollout.record !== null && recordFailed(rollout.record))
		lines.push(t("rolloutFailed"));
	for (const { plugin, requires } of answer.neededBy) lines.push(t("neededBy", plugin, requires));
	if (answer.restartNeeded) lines.push(t("restartToLoad"));
	return lines;
}

/** How a source stands, in a line (a ready source says nothing). */
export function sourceStateText(state: SourceState, label: string, t: ChromeWords): string {
	switch (state.kind) {
		case "ready":
			return "";
		case "working":
			return stepText(state.step, t);
		case "pending":
			return t("sourcePending", state.why);
		case "failed":
			return t("sourceFailed", state.why);
		case "missing":
			return t("sourceMissing");
		case "refused":
			return t("sourceRefused", state.why);
		case "needs_pi_roam":
			return t("sourceNeedsPiRoam", state.range, state.runs);
		case "deps_changed":
			return state.next === "apply" ? t("sourceDepsChanged", label) : t("sourceDepsChangedRestart", label);
	}
}

/** A step under way in words. */
function stepText(step: Extract<SourceState, { kind: "working" }>["step"], t: ChromeWords): string {
	switch (step) {
		case "looking":
			return t("stepLooking");
		case "fetching":
			return t("stepFetching");
		case "installing":
			return t("stepInstalling");
		case "publishing":
			return t("stepPublishing");
		case "removing":
			return t("stepRemoving");
	}
}

/** What a source's last update check found, in a line. */
function updateText(update: NonNullable<SourceRow["update"]>["result"], t: ChromeWords): string {
	switch (update.kind) {
		case "current":
			return t("upToDate");
		case "available":
			return update.blocked === null
				? t("updateAvailable", shownVersion(update.to))
				: `${t("updateAvailable", shownVersion(update.to))} · ${t("updateBlocked", shownVersion(update.blocked.to), update.blocked.needs)}`;
		case "blocked":
			return t("updateBlocked", shownVersion(update.to), update.needs);
		case "failed":
			return t("checkFailed", update.why);
	}
}

/** The update a source's last check found, as its plugins' rows say it: `undefined` when there is none. */
export function updateLine(row: SourceRow | undefined, t: ChromeWords): string | undefined {
	const update = row?.update?.result;
	return update?.kind === "available" ? t("updateAvailable", shownVersion(update.to)) : undefined;
}
