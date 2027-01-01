// A plugin's view in the owner's Plugins app (target §21, "Plugins"), at its address (`plugins-route.ts`): its title,
// icon and description, version, origin and state, why it is refused or what shadows it, its warnings and what it
// needs, what fails of it on each host, the errors pages hit in its page code (the newest first), and its folder, then
// its README rendered, its Changelog below and its topics, each opening its own address. The same page at both widths
// (on a phone the whole main area); "‹ Plugins" (a topic's: "‹ <plugin>") is the way up, the browser's Back the way
// back.
// The row is found among the rows loaded (more loaded while it isn't among them); a folder whose row holds a name now
// moves to the name's address in place. The texts are read on the server when the view shows and again whenever its row
// changes: an answer counts only for the row (root and Chord name) and topic shown now and when it is the latest asked.
// Raw HTML in a text shows as text and only web and mail addresses become links (Elanor's `Markdown`, as the files
// plugin's viewer).

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, ButtonLink, Heading, InlineCode, Link, Stack, Text } from "@earendil-works/elanor-react";
import {
	appendedPath,
	type Context,
	formatBytes,
	type PageError,
	type PluginNeed,
	type PluginOrigin,
	type PluginText,
	type RecheckAnswer,
	type RunningHost,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type {
	ControlPlugins,
	FailingPlugin,
	PluginDetails,
	PluginEntry,
	TopicRow,
} from "@earendil-works/pi-roam/v1/control";
import {
	ChevronLeftIcon,
	ErrorLine,
	type Held,
	RowHeading,
	RowList,
	useAction,
	useLinkHref,
	useMessages,
	ValueRow,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { pluginIcon, usePluginWords } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { useInstallSheet } from "./add-plugin.tsx";
import { type ChromeWords, messages } from "./messages.ts";
import { PluginSwitchFacts } from "./plugin-switch.tsx";
import { useOwnerPlugins } from "./plugins-chip.tsx";
import styles from "./plugins-page.module.css";
import { holdsName, idOfRow, type PluginId, type PluginsRoute, pluginsPath, rowOf } from "./plugins-route.ts";
import { PluginSource } from "./source-section.tsx";
import { StateWord } from "./state-word.tsx";

/** What the view reads of the owner's plugins to find its row: the rows. */
const ROWS = ["plugins"] as const;

/** The held object as the view reads it to find its row (its calls are the object's, whatever it reads). */
type ViewHeld = Held<typeof ControlPlugins, typeof ROWS>;

/** The view of the plugin `id` names, or of its topic `topic` (see the file's head), once the owner's plugins are held. */
export function PluginShown(props: {
	readonly id: PluginId;
	readonly topic: string | undefined;
	readonly route: ViewRoute<PluginsRoute>;
}) {
	const plugins = useOwnerPlugins(ROWS);
	switch (plugins.kind) {
		case "ready":
			return <FoundPlugin held={plugins.held} {...props} />;
		case "failed":
			return <ErrorLine text={plugins.error} />;
		// Loading, or anyone but an owner (who holds nothing, so it stays loading), or the object refusing them.
		default:
			return null;
	}
}

/** The view of the plugin `id` names (see `PluginShown`): its row found, its address corrected, its body. */
function FoundPlugin({
	held,
	id,
	topic,
	route,
}: {
	readonly held: ViewHeld;
	readonly id: PluginId;
	readonly topic: string | undefined;
	readonly route: ViewRoute<PluginsRoute>;
}) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	const { plugins } = held.data;
	const more = useAction(held);
	const row = useMemo(() => rowOf(plugins.rows, id), [plugins.rows, id]);
	const missing = row === undefined;
	const loadMore = useEffectEvent(() => void more.run((ctx) => held.plain.more(ctx)));
	// The prefix of rows the next ones were last asked after: once per prefix (a mount's replay asks nothing more).
	const askedAfter = useRef<readonly PluginEntry[]>(undefined);
	// Retry's presses after a failed ask: each one asks again after the same prefix.
	const [tries, setTries] = useState(0);
	// Not among the rows loaded so far: the next ones, until it is or none are left (each new prefix looks again, once
	// the ask out answered: a prefix is marked only for an ask that runs).
	// biome-ignore lint/correctness/useExhaustiveDependencies: `tries` counts Retry's presses, each one asks again.
	useEffect(() => {
		if (!missing || !plugins.moreAfter || more.pending || askedAfter.current === plugins.rows) return;
		askedAfter.current = plugins.rows;
		loadMore();
	}, [missing, plugins.moreAfter, plugins.rows, more.pending, tries]);
	// A folder whose row holds a name now (its manifest fixed, Check again) is that name's: its address in place.
	const named = row === undefined || id.kind === "plugin" || !holdsName(row) ? undefined : row.manifest?.name;
	useEffect(() => {
		if (named === undefined) return;
		const to = { kind: "plugin", name: named } as const;
		route.replace(topic === undefined ? { kind: "view", id: to } : { kind: "topic", id: to, topic });
	}, [named, topic, route]);
	if (row === undefined) {
		// A failed ask only while rows are left: once the list ends (the row removed meanwhile), it is gone.
		if (plugins.moreAfter && more.error !== undefined && !more.pending)
			return (
				<Failure
					error={more.error}
					retry={() => {
						askedAfter.current = undefined;
						setTries((n) => n + 1);
					}}
				/>
			);
		if (plugins.moreAfter || more.pending) return null;
		return (
			<div className={styles.page} data-chrome-plugin-gone="">
				<Text>{t("pluginGone")}</Text>
				<Link href={href(pluginsPath(LIST))}>{t("allPlugins")}</Link>
			</div>
		);
	}
	if (named !== undefined) return null;
	return topic === undefined ? (
		<PluginBody held={held} row={row} />
	) : (
		<TopicBody held={held} row={row} topic={topic} />
	);
}

/** The list's own address. */
const LIST: PluginsRoute = { kind: "list" };

/** A row's title and description in the reader's words: translated only while it holds its name. */
export type RowWords = { readonly title: string; readonly description: string };

/**
 * Row `row`'s words through `words` (`usePluginWords`'s): its manifest's, translated by name only for a plugin holding
 * its name (a refused copy saying another plugin's name reads its own English); without a manifest, its folder's name
 * in words and no description.
 */
export function rowWords(row: PluginEntry, words: ReturnType<typeof usePluginWords>): RowWords {
	const { manifest } = row;
	if (manifest === null) return { title: inWords(row.plugin), description: "" };
	return holdsName(row) ? words(manifest) : manifest;
}

/** A folder's name in words, for a plugin without a title: "host-bridge" is "Host bridge". */
function inWords(path: string): string {
	// machine-paths: a plugin's folder name in its root (`acme-suite/stats`), never a machine's path.
	const words = path.split("/").at(-1)?.replaceAll("-", " ") ?? path;
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What a plugin's view reads of its plugin on the server: its details, README, CHANGELOG and first topics. */
type Docs = {
	readonly details: PluginDetails;
	readonly readme: PluginText;
	readonly changelog: PluginText;
	readonly topics: readonly TopicRow[];
	readonly moreTopics: boolean;
};

/** A plugin's view: its facts, then its README, Changelog and topics. */
function PluginBody({ held, row }: { readonly held: ViewHeld; readonly row: PluginEntry }) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	const { title, description } = rowWords(row, usePluginWords());
	const Icon = pluginIcon(row.manifest?.icon ?? null);
	const read = useRead(held, row, undefined, readDocs);
	const moreTopics = useAction(held);
	const [later, setLater] = useState<{
		readonly docs: Docs;
		readonly topics: readonly TopicRow[];
		readonly more: boolean;
	}>();
	const docs = read.value;
	// The topics loaded after the first page, for the answer they continue (a new answer starts them again).
	const extra = later?.docs === docs ? later : undefined;
	const topics = docs === undefined ? [] : [...docs.topics, ...(extra?.topics ?? [])];
	const topicsLeft = extra?.more ?? docs?.moreTopics ?? false;
	const failed = useFailing(row);
	const pageErrors = usePageErrors(row);
	const id = idOfRow(row);
	return (
		<div className={styles.page} data-chrome-plugin-view={row.plugin} data-chrome-plugin-root={row.root}>
			<Up href={href(pluginsPath(LIST))} label={t("plugins")} />
			<div className={styles.head}>
				<span className={styles.icon}>
					<Icon />
				</span>
				<div className={styles.headText}>
					<Heading className={styles.title} level={2}>
						{title}
					</Heading>
					{description === "" ? null : <Text className={styles.status}>{description}</Text>}
				</div>
			</div>
			<PluginSwitchFacts held={held} row={row} title={title} />
			<RowList data={{ "data-chrome-plugin-facts": "" }}>
				<ValueRow label={t("pluginState")} value={<StateWord state={row.state} />} />
				{row.manifest === null ? null : <ValueRow label={t("pluginVersion")} value={row.manifest.version} />}
				<ValueRow label={t("pluginOrigin")} value={originWords(row.origin, t)} />
			</RowList>
			<Standing row={row} />
			{row.state.kind === "shadowed" ? null : <CheckAgain held={held} onApplied={read.retry} row={row} />}
			{row.manifest === null || !holdsName(row) ? null : (
				<PluginSource changelog={docs?.changelog} plugin={row.manifest.name} />
			)}
			{docs === undefined ? null : <Needs details={docs.details} plugins={held.plain} />}
			{failed.map(({ host, hostKey, lines }) => (
				<Stack gap="xSmall" key={hostKey}>
					<RowHeading>{failsOn(host, t)}</RowHeading>
					<Lines lines={lines} />
				</Stack>
			))}
			<PageErrors errors={pageErrors} />
			<RowHeading>{t("pluginFolder")}</RowHeading>
			<Text className={styles.root}>
				<InlineCode>{appendedPath(row.root, row.plugin)}</InlineCode>
			</Text>
			<Failure error={read.error} retry={read.retry} />
			{docs === undefined ? null : (
				<>
					<Shown data="readme" text={docs.readme} />
					{docs.changelog.kind === "none" ? null : (
						<>
							<RowHeading>{t("changelog")}</RowHeading>
							<Shown data="changelog" text={docs.changelog} />
						</>
					)}
					{topics.length === 0 ? null : (
						<>
							<RowHeading>{t("topics")}</RowHeading>
							<RowList data={{ "data-chrome-plugin-topics": "" }}>
								{topics.map((each) => (
									<ValueRow
										data={{ "data-chrome-plugin-topic": each.topic }}
										href={href(pluginsPath({ kind: "topic", id, topic: each.topic }))}
										key={each.topic}
										label={inWords(each.topic)}
										value={each.unshown === null ? undefined : unshownWords(each.unshown, each.bytes, t)}
									/>
								))}
							</RowList>
						</>
					)}
					{topicsLeft ? (
						<div className={styles.apply}>
							<Button
								data-chrome-plugin-more-topics=""
								disabled={moreTopics.pending}
								hierarchy="tertiary"
								onClick={() => {
									const after = topics.at(-1)?.topic ?? null;
									void moreTopics
										.run((ctx) => held.plain.topics({ plugin: row.plugin, root: row.root, after }, ctx))
										.then((result) => {
											if (result.kind !== "done") return;
											setLater({
												docs,
												topics: [...(extra?.topics ?? []), ...result.value.topics],
												more: result.value.more,
											});
										});
								}}
							>
								{t("moreTopics")}
							</Button>
							<ErrorLine text={moreTopics.error} />
						</div>
					) : null}
				</>
			)}
		</div>
	);
}

/** What the view reads of the owner's plugins for its body: what fails of each. */
const FAILING = ["failing"] as const;

/** What fails of `row`'s plugin on each host (none while the owner's plugins load). */
function useFailing(row: PluginEntry): readonly FailingPlugin[] {
	const plugins = useOwnerPlugins(FAILING);
	if (plugins.kind !== "ready") return NONE_FAILING;
	const { rows } = plugins.held.data.failing;
	// A copy shadowed under its winner's Chord name runs nothing: what fails under that name is the winner's.
	return row.state.kind === "shadowed" ? NONE_FAILING : rows.filter((each) => each.plugin === row.plugin);
}

const NONE_FAILING: readonly FailingPlugin[] = [];

/** What the view reads of the owner's plugins for its body: the errors pages hit. */
const PAGE_ERRORS = ["pageErrors"] as const;

/** The errors pages hit in `row`'s plugin, the newest first (none while the owner's plugins load). */
function usePageErrors(row: PluginEntry): readonly PageError[] {
	const plugins = useOwnerPlugins(PAGE_ERRORS);
	const rows = plugins.kind === "ready" ? plugins.held.data.pageErrors.rows : NO_PAGE_ERRORS;
	// The page shows the newest first; a shadowed copy runs nothing, as above.
	return useMemo(
		() =>
			row.state.kind === "shadowed" ? NO_PAGE_ERRORS : rows.filter((each) => each.plugin === row.plugin).reverse(),
		[rows, row.plugin, row.state.kind],
	);
}

const NO_PAGE_ERRORS: readonly PageError[] = [];

/**
 * The errors pages hit in a plugin's page code, the newest first: each its component and place, how often in how many
 * pages, who sent it and when last, then its message and stack.
 */
function PageErrors({ errors }: { readonly errors: readonly PageError[] }) {
	const { t } = useMessages(messages);
	if (errors.length === 0) return null;
	return (
		<Stack data-chrome-plugin-page-errors="" gap="xSmall">
			<RowHeading>{t("pageErrors")}</RowHeading>
			{errors.map((error) => (
				<Stack data-chrome-plugin-page-error={String(error.id)} gap="xSmall" key={error.id}>
					<Text>{t("pageErrorAt", error.component ?? "", error.where ?? "")}</Text>
					<Text className={styles.status}>
						{t("pageErrorHits", error.count, error.pages)} ·{" "}
						{t("pageErrorFrom", error.name, error.owner, error.last)}
					</Text>
					<Lines lines={[error.message, ...error.stack]} />
				</Stack>
			))}
		</Stack>
	);
}

/** A plugin's README, CHANGELOG and first page of topics, read at once. */
async function readDocs(held: ViewHeld, row: PluginEntry, _topic: undefined, ctx: Context): Promise<Docs> {
	const key = { plugin: row.plugin, root: row.root };
	const [details, readme, changelog, topics] = await Promise.all([
		held.plain.details(key, ctx),
		held.plain.file({ ...key, file: { kind: "readme" } }, ctx),
		held.plain.file({ ...key, file: { kind: "changelog" } }, ctx),
		held.plain.topics({ ...key, after: null }, ctx),
	]);
	return { details, readme, changelog, topics: topics.topics, moreTopics: topics.more };
}

/** A topic of a plugin: its text, under "‹ <plugin>". */
function TopicBody({
	held,
	row,
	topic,
}: {
	readonly held: ViewHeld;
	readonly row: PluginEntry;
	readonly topic: string;
}) {
	const href = useLinkHref();
	const { title } = rowWords(row, usePluginWords());
	const read = useRead(held, row, topic, readTopic);
	return (
		<div className={styles.page} data-chrome-plugin-topic-view={topic}>
			<Up href={href(pluginsPath({ kind: "view", id: idOfRow(row) }))} label={title} />
			<div className={styles.head}>
				<Heading className={styles.title} level={2}>
					{inWords(topic)}
				</Heading>
			</div>
			<Failure error={read.error} retry={read.retry} />
			{read.value === undefined ? null : <Shown data="topic" text={read.value} />}
		</div>
	);
}

/** One topic's text. */
function readTopic(held: ViewHeld, row: PluginEntry, topic: string, ctx: Context): Promise<PluginText> {
	return held.plain.file({ plugin: row.plugin, root: row.root, file: { kind: "topic", topic } }, ctx);
}

/** What `useRead` answers: the latest value for the row and topic shown, the last failure, and a way to ask again. */
type Read<T> = { readonly value: T | undefined; readonly error: string | undefined; readonly retry: () => void };

/**
 * What `read` answers for `row` and `topic`, asked when the view shows, again whenever the row's object changes (the
 * server sends a new one for any change of it) and on `retry`; each ask aborts the one before. A value read for another
 * row or topic is never answered (two owner layers may share a Chord name: the root tells them apart).
 */
function useRead<T, P extends string | undefined>(
	held: ViewHeld,
	row: PluginEntry,
	topic: P,
	read: (held: ViewHeld, row: PluginEntry, topic: P, ctx: Context) => Promise<T>,
): Read<T> {
	const action = useAction(held);
	const [asks, setAsks] = useState(0);
	// The latest ask's outcome, for the row and topic it was asked for: a superseded ask's (aborted on purpose) never.
	const [got, setGot] = useState<{
		readonly row: PluginEntry;
		readonly topic: P;
		readonly outcome:
			| { readonly kind: "done"; readonly value: T }
			| { readonly kind: "failed"; readonly error: string };
	}>();
	const ask = useEffectEvent(action.overlap);
	const take = useEffectEvent((ctx: Context) => read(held, row, topic, ctx));
	// biome-ignore lint/correctness/useExhaustiveDependencies: `asks` counts Retry's presses, each one asks again.
	useEffect(() => {
		const aborted = new AbortController();
		void ask((ctx) => take(withAbortSignal(aborted.signal, ctx))).then((result) => {
			if (aborted.signal.aborted) return;
			setGot({ row, topic, outcome: result });
		});
		return () => aborted.abort();
	}, [row, topic, asks]);
	const outcome =
		got !== undefined && got.row.root === row.root && got.row.plugin === row.plugin && got.topic === topic
			? got.outcome
			: undefined;
	return {
		value: outcome?.kind === "done" ? outcome.value : undefined,
		error: outcome?.kind === "failed" ? outcome.error : undefined,
		retry: () => setAsks((n) => n + 1),
	};
}

/** "‹ <label>": a page's way up, a link (a plugin's view up to the list, a topic up to its plugin's view). */
export function Up({ href, label }: { readonly href: string; readonly label: string }) {
	return (
		<ButtonLink
			className={styles.up}
			data-chrome-plugin-up=""
			density="compact"
			hierarchy="tertiary"
			href={href}
			iconStart={<ChevronLeftIcon />}
		>
			{label}
		</ButtonLink>
	);
}

/** Why the plugin is refused, or what shadows it, and a link to the copy that does where it is a row. */
function Standing({ row }: { readonly row: PluginEntry }) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	const { state } = row;
	switch (state.kind) {
		case "refused":
		case "refused_running":
			return (
				<Stack data-chrome-plugin-refused="" gap="xSmall">
					<RowHeading>{t("refusedWhy")}</RowHeading>
					<Lines lines={[state.reason]} />
				</Stack>
			);
		case "shadowed": {
			const { by } = state;
			if (by.kind === "problem") return <Text data-chrome-plugin-shadowed="">{t("shadowedBy", by.path)}</Text>;
			const folder = appendedPath(by.root, by.plugin) ?? by.plugin;
			// The copy that shadows this one: its own Chord name's folder address, which moves to its name where it holds
			// one.
			return (
				<Text data-chrome-plugin-shadowed="">
					<Link href={href(pluginsPath({ kind: "view", id: { kind: "folder", path: by.plugin } }))}>
						{t("shadowedBy", folder)}
					</Link>
				</Text>
			);
		}
		default:
			return null;
	}
}

/**
 * Check again: a targeted apply of this folder (`recheck`), its texts read again once applied (a docs-only edit leaves
 * the row as it was); a refusal said in words, with Apply where Apply delivers it.
 */
function CheckAgain({
	held,
	row,
	onApplied,
}: {
	readonly held: ViewHeld;
	readonly row: PluginEntry;
	readonly onApplied: () => void;
}) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const apply = useAction(held);
	// The last refusal, for the row it was asked for (another row's view never shows it).
	const [refusal, setRefusal] = useState<{ readonly row: PluginEntry; readonly why: RefusedWhy }>();
	const shown = refusal !== undefined && refusal.row.plugin === row.plugin && refusal.row.root === row.root;
	return (
		<div className={styles.apply} data-chrome-plugin-check="">
			<Button
				data-chrome-plugin-check-again=""
				disabled={action.pending}
				hierarchy="secondary"
				onClick={() =>
					void action
						.run((ctx) => held.plain.recheck({ plugin: row.plugin, root: row.root }, ctx))
						.then((result) => {
							if (result.kind !== "done") return;
							if (result.value.kind === "applied") {
								setRefusal(undefined);
								onApplied();
							} else setRefusal({ row, why: result.value.why });
						})
				}
			>
				{action.pending ? t("checkingAgain") : t("checkAgain")}
			</Button>
			<ErrorLine text={action.error} />
			{shown ? (
				<>
					<Text data-chrome-plugin-check-refused={refusal.why}>{refusedWords(refusal.why, t)}</Text>
					{refusal.why === "moved" || refusal.why === "ambiguous" ? (
						<Button
							data-chrome-plugin-check-apply=""
							disabled={apply.pending}
							onClick={() => apply.run((ctx) => held.plain.apply({}, ctx))}
						>
							{apply.pending ? t("applying") : t("applyAll")}
						</Button>
					) : null}
					<ErrorLine text={apply.error} />
				</>
			) : null}
		</div>
	);
}

/** Why Check again was refused (`RecheckAnswer`). */
type RefusedWhy = Extract<RecheckAnswer, { kind: "refused" }>["why"];

/** A refused Check again, in words. */
function refusedWords(why: RefusedWhy, t: ChromeWords): string {
	switch (why) {
		case "moved":
			return t("recheckMoved");
		case "ambiguous":
			return t("recheckAmbiguous");
		case "shadowed":
			return t("recheckShadowed");
		case "gone":
			return t("recheckGone");
	}
}

/**
 * The plugin's warnings, what its requirements lack (one that isn't here with where it comes from and Install, where
 * its manifest says; one turned off; one too old), what it requires and what requires it.
 */
function Needs({ details, plugins }: { readonly details: PluginDetails; readonly plugins: ViewHeld["plain"] }) {
	const { t } = useMessages(messages);
	const install = useInstallSheet(plugins);
	const missing = details.lacking.filter(({ state }) => state === "missing");
	const named = (state: PluginNeed["state"]) =>
		details.lacking.flatMap(({ plugin, atLeast, state: now }) =>
			now !== state ? [] : [state === "old" && atLeast !== null ? t("orNewer", plugin, atLeast) : plugin],
		);
	return (
		<>
			{details.warnings.length === 0 ? null : (
				<Stack data-chrome-plugin-warnings="" gap="xSmall">
					<RowHeading>{t("pluginWarnings")}</RowHeading>
					<Lines lines={details.warnings} />
				</Stack>
			)}
			{missing.length === 0 ? null : (
				<Stack data-chrome-plugin-names="missing" gap="xSmall">
					<RowHeading>{t("pluginNeedsMissing")}</RowHeading>
					<RowList>
						{missing.map(({ plugin, source }) => (
							<ValueRow
								control={
									source === null ? undefined : (
										<Button
											data-chrome-plugin-install={plugin}
											density="compact"
											hierarchy="secondary"
											onClick={() => install.open({ kind: "missing", source: source.request, plugin })}
										>
											{t("install")}
										</Button>
									)
								}
								description={source?.label}
								key={plugin}
								label={plugin}
							/>
						))}
					</RowList>
				</Stack>
			)}
			{install.sheet}
			<Names data="needs" label={t("pluginNeedsOff")} names={named("off")} />
			<Names data="old" label={t("pluginNeedsOld")} names={named("old")} />
			<Names data="requires" label={t("pluginRequires")} names={details.requires} />
			<Names data="needed-by" label={t("pluginNeededBy")} names={details.neededBy} />
			{details.writtenFor === null ? null : <WrittenForLines writtenFor={details.writtenFor} />}
		</>
	);
}

/** The Pi Roam a plugin was written for and where that is from, with what its author should do. */
function WrittenForLines({ writtenFor }: { readonly writtenFor: NonNullable<PluginDetails["writtenFor"]> }) {
	const { t } = useMessages(messages);
	const { version, by, names } = writtenFor;
	const lines = () => {
		switch (by) {
			case "node_modules":
				return [t("writtenForInstalled", version), ...(names === null ? [] : [t("writtenForOther", names)])];
			case "none":
				return [t("writtenForNone", version)];
			case "running":
				return [t("writtenForNewer", version, names ?? "")];
			case "package.json":
				return [names === null ? t("writtenForNamed", version) : t("writtenForEarly", version, names)];
			case "lockfile":
				return [names === null ? t("writtenForLocked", version) : t("writtenForEarly", version, names)];
		}
	};
	return <Names data="written-for" label={t("pluginWrittenFor")} names={lines()} />;
}

/** A heading and plugin names, one a line; nothing for none. */
function Names({
	data,
	label,
	names,
}: {
	readonly data: string;
	readonly label: string;
	readonly names: readonly string[];
}) {
	if (names.length === 0) return null;
	return (
		<Stack data-chrome-plugin-names={data} gap="xSmall">
			<RowHeading>{label}</RowHeading>
			<Lines lines={names} />
		</Stack>
	);
}

/** A failed read in the reader's words, with Retry. */
function Failure({ error, retry }: { readonly error: string | undefined; readonly retry: () => void }) {
	const { t } = useMessages(messages);
	if (error === undefined) return null;
	return (
		<div className={styles.apply} data-chrome-plugin-failed="">
			<ErrorLine text={error} />
			<Button data-chrome-plugin-retry="" hierarchy="secondary" onClick={retry}>
				{t("retry")}
			</Button>
		</div>
	);
}

/** A plugin's text: rendered, or why it isn't shown (nothing for none). */
function Shown({ data, text }: { readonly data: string; readonly text: PluginText }): ReactNode {
	const { t } = useMessages(messages);
	switch (text.kind) {
		case "none":
			return null;
		case "text":
			return (
				<div className={styles.markdown} data-chrome-plugin-text={data}>
					<Markdown text={text.text} />
				</div>
			);
		case "unshown":
			return (
				<Text className={styles.status} data-chrome-plugin-unshown={data}>
					{unshownWords(text.why, text.bytes, t)}
				</Text>
			);
	}
}

/** Why a text isn't shown, with its size where it is known. */
function unshownWords(
	why: Extract<PluginText, { kind: "unshown" }>["why"],
	bytes: number | null,
	t: ChromeWords,
): string {
	const said = unshownWhy(why, t);
	return bytes === null ? said : t("unshownSized", said, formatBytes(bytes));
}

/** Why a text isn't shown, in a few words. */
function unshownWhy(why: Extract<PluginText, { kind: "unshown" }>["why"], t: ChromeWords): string {
	switch (why) {
		case "too_large":
			return t("unshownTooLarge");
		case "not_utf8":
			return t("unshownNotText");
		case "not_a_file":
			return t("unshownNotAFile");
		case "outside":
			return t("unshownOutside");
		case "unreadable":
			return t("unshownUnreadable");
	}
}

/** Where a plugin comes from, in words. */
function originWords(origin: PluginOrigin, t: ChromeWords): string {
	switch (origin) {
		case "earendil":
			return t("originEarendil");
		case "installed":
			return t("originInstalled");
		case "yours":
			return t("originYours");
	}
}

/** The heading over a host's failure lines, by its kind. */
function failsOn(host: RunningHost, t: ChromeWords): string {
	return host.kind === "server" ? t("failsOnServer") : host.kind === "web" ? t("failsOnPage") : t("failsOnSession");
}

/** Lines as given (Chord's failure lines, names), each on its own, wrapping. */
export function Lines({ lines }: { readonly lines: readonly string[] }) {
	return <pre className={styles.lines}>{lines.join("\n")}</pre>;
}
