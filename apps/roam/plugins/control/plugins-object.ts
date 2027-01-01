// `pi.control.plugins` on the server (target §21): the owner's live view of plugins and Apply, for the owner only.
// Each member follows a value the base keeps, so nothing is copied per holder and nothing runs while nobody holds the
// object. Plugin states and the chip's status are worked out once per change, not on every owner's page. The lists
// are attached only while watched, and an unchanged row keeps its object; the plugin folders a window at a time. Its
// activation starts the bases' recording, so "restart needed" names a base edit before any apply. One plugin's details,
// texts and topics are read on demand through the base's one reader of a plugin's files, at the location its row gives:
// never from a path an argument names.

import {
	type Context,
	constant,
	type FacetHost,
	type FollowAttach,
	type FollowAttachment,
	type FollowObserver,
	invalid,
	type OrderedMember,
	type PiRoamPrincipal,
	type PluginRow,
	type PluginRowKey,
	type Schema,
	type Static,
	sortedSplices,
} from "@earendil-works/pi-roam/v1";
import {
	admitOwner,
	type PluginLocation,
	type PluginRows,
	pluginTopicNames,
	readPluginFile,
	ServerRuntime,
	type SwitchProjection,
	statPluginFile,
} from "@earendil-works/pi-roam/v1/server";
import { detailsV1, installAnswerV1, previewV1, updateV1 } from "./answers-v1.ts";
import {
	ControlPlugins,
	FailingOrder,
	PageErrorOrder,
	type PluginDetails,
	PluginEntryOrder,
	ProblemOrder,
	TOPICS_PAGE,
	type TopicRow,
} from "./contract.ts";
import { controlPlugin } from "./plugin.ts";
import { switchedAnswer } from "./plugin-list.ts";
import {
	applyChangesOf,
	entryRows,
	failingRows,
	labelOf,
	needsOf,
	pluginsStatus,
	type SourceLabel,
	sourcesIn,
	toApplyOf,
} from "./plugin-states.ts";
import { restartSupervised } from "./restart.ts";
import { SourcesObject } from "./sources-object.ts";

/** What a restart on a server no supervisor runs says. */
const NO_SUPERVISOR = "control: no supervisor would start the server again";

/**
 * The rows the page's lists show, made from the base's values only while a list reads them (an attachment follows the
 * values it is made of, and lets them go with its last window; see the file's head).
 */
const PluginLists = controlPlugin.local("plugin-lists", {
	version: 1,
	params: {},
	members: { plugins: PluginEntryOrder, problems: ProblemOrder, failing: FailingOrder, pageErrors: PageErrorOrder },
});

/** How many plugin folders a holder of `plugins` gets at first, and each `more` adds. */
const PLUGIN_ROWS_WINDOW = 200;

/** Serves `pi.control.plugins` and its lists' source on `host`. */
export function servePluginsObject(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PluginLists, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const view = () => runtime.value.plugins;
		return {
			plugins: self.ordered(
				spliced(
					[
						view().discovery,
						view().marks,
						view().failures,
						view().applied,
						view().owed,
						view().projection,
					] as const,
					([rows, marks, failures, applied, owed, projection]) =>
						entryRows(rows.plugins, {
							marks,
							failures,
							applied,
							owed,
							projection,
							requiresFrom: sourcesIn(rows),
						}),
					PluginEntryOrder,
				),
			),
			problems: self.ordered(
				spliced(
					[view().discovery] as const,
					([rows]) => [...rows.problems].sort((a, b) => ProblemOrder.compare(a, b)),
					ProblemOrder,
				),
			),
			failing: self.ordered(
				spliced([view().failures] as const, ([failures]) => failingRows(failures), FailingOrder),
			),
			// The base's entries, oldest first: the order's.
			pageErrors: self.ordered(
				spliced([view().pageErrors] as const, ([errors]) => [...errors.errors], PageErrorOrder),
			),
		};
	});
	host.serve(
		ControlPlugins,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			const view = () => runtime.value.plugins;
			const lists = self.get(PluginLists, {});
			const sources = self.get(SourcesObject, {});
			const marks = self.follow((observer, ctx) => view().marks(observer, ctx));
			const failures = self.follow((observer, ctx) => view().failures(observer, ctx));
			const policy = self.follow((observer, ctx) => view().policy(observer, ctx));
			const projection = self.follow((observer, ctx) => view().projection(observer, ctx));
			const discovery = self.follow((observer, ctx) => view().discovery(observer, ctx));
			const owed = self.follow((observer, ctx) => view().owed(observer, ctx));
			self.onLive(async () => view().recordBases());
			const plugins = self.list("plugins", lists.plugins, { first: PLUGIN_ROWS_WINDOW });
			// Over every row, never only the window a page loaded.
			const toApply = self.derive([discovery, marks, owed], ([rows, given, debts]) =>
				toApplyOf(rows.plugins, given, debts),
			);
			return {
				// A derive's equal value sends nothing: a worker starting or stopping changes the chip only when it says so.
				status: self.derive(
					[failures, marks, policy, toApply, sources.available],
					([failed, given, device, changes, updates]) => pluginsStatus(failed, given, device, changes, updates),
				),
				toApply,
				plugins: plugins.value,
				problems: self.list("problems", lists.problems).value,
				failing: self.list("failing", lists.failing).value,
				// Whole: at most 20 a plugin.
				pageErrors: self.list("page-errors", lists.pageErrors).value,
				marks,
				lastApply: self.follow((observer, ctx) => view().lastApply(observer, ctx)),
				supervised: constant(runtime.value.supervised),
				policy,
				apply: async (_args, ctx) => ({ seq: (await runtime.value.apply(ctx)).record.seq }),
				// The same values `toApply` counts, read now.
				changes: async () => applyChangesOf(discovery.value.plugins, marks.value, owed.value),
				restart: async (_args, ctx) => restartSupervised(runtime.value, NO_SUPERVISOR, ctx),
				switch: async (request, ctx) =>
					switchedAnswer(runtime.value, await runtime.value.plugins.change({ kind: "switch", request }, ctx), ctx),
				recheck: (key, ctx) => runtime.value.plugins.recheck(key, ctx),
				more: (ctx) => plugins.more(ctx),
				details: async (key) => ({
					...detailsOf(view().rows(), key, projection.value, labelOf(view().sources)),
					// None on a base from before it (this plugin applied, the server not restarted since).
					writtenFor: (await (view() as Partial<ReturnType<typeof view>>).writtenFor?.(key)) ?? null,
				}),
				file: async ({ file, ...key }, ctx) => {
					const location = locationOf(view().rows(), key);
					// A topic is one the plugin lists, checked before anything is read.
					if (file.kind === "topic" && !(await pluginTopicNames(location, ctx)).includes(file.topic))
						throw invalid("args", NO_TOPIC);
					return readPluginFile(location, file, ctx);
				},
				topics: async ({ after, ...key }, ctx) => topicsOf(locationOf(view().rows(), key), after, ctx),
				// Whole: the owner's sources are few.
				sources: self.list("sources", sources.rows).value,
				updates: sources.updates,
				lookUp: (args, ctx) => sources.lookUp(args, ctx),
				cancel: (args, ctx) => sources.cancel(args, ctx),
				install: (args, ctx) => sources.install(args, ctx),
				removeSource: (args, ctx) => sources.removeSource(args, ctx),
				update: (args, ctx) => sources.update(args, ctx),
				neededBy: (args, ctx) => sources.neededBy(args, ctx),
				retrySource: (args, ctx) => sources.retrySource(args, ctx),
				checkUpdates: (args, ctx) => sources.checkUpdates(args, ctx),
				setAutomatic: (args, ctx) => sources.setAutomatic(args, ctx),
			};
		},
		{
			admit: admitOwner,
			accepts: {
				1: {
					methods: {
						lookUp: { args: (old) => old, result: previewV1 },
						install: { result: installAnswerV1 },
						update: { args: (old) => old, result: (answer) => updateV1(answer) },
						details: { result: detailsV1 },
					},
				},
			},
		},
	);
}

/** What an argument naming no listed row, or a topic the plugin doesn't list, is refused with. */
const NO_ROW = "control: no such plugin folder is listed";
const NO_TOPIC = "control: the plugin lists no such topic";

/** `key`'s row, looked up in the rows now; an unknown one refused. */
function rowOf(rows: PluginRows, key: PluginRowKey): PluginRow {
	const row = rows.byPath(key.plugin, key.root);
	if (row === undefined) throw invalid("args", NO_ROW);
	return row;
}

/** Where `key`'s files are; an unknown row refused. */
function locationOf(rows: PluginRows, key: PluginRowKey): PluginLocation {
	const location = rows.location(key.plugin, key.root);
	if (location === undefined) throw invalid("args", NO_ROW);
	return location;
}

/**
 * One plugin's details (see `PluginDetails`): who requires it is the snapshot's index of dependents, never a walk; what
 * of its requirements don't run with it by the projection's switches, as the page's rows show them.
 */
function detailsOf(
	rows: PluginRows,
	key: PluginRowKey,
	projection: SwitchProjection,
	label: SourceLabel,
): Omit<PluginDetails, "writtenFor"> {
	const row = rowOf(rows, key);
	// Only a chosen row holds its name: a refused or shadowed copy saying it is no one's requirement.
	const name = row.verdict.kind === "chosen" ? row.manifest?.name : undefined;
	const shown = new Map(projection.map(({ plugin, switch: current }) => [plugin, current] as const));
	return {
		warnings: [...row.warnings],
		requires: [...(row.manifest?.requires ?? [])],
		lacking: needsOf(
			row,
			(required) => {
				const holder = rows.byName(required);
				if (holder === undefined) return undefined;
				// The holder's switch as the projection shows it, as the page's rows do.
				return { switch: shown.get(required) ?? holder.switch, version: holder.manifest?.version ?? "" };
			},
			label,
			// None on a base from before it (this plugin applied, the server not restarted since).
			(rows as Partial<PluginRows>).requiresFrom?.(row),
		),
		neededBy: name === undefined ? [] : [...rows.neededBy(name)],
		docs: row.docs,
		folder: row.dir,
	};
}

/** The plugin's topics after `after` (`null`: from the first), `TOPICS_PAGE` of them, each statted now. */
async function topicsOf(
	location: PluginLocation,
	after: string | null,
	ctx: Context,
): Promise<{ readonly topics: TopicRow[]; readonly more: boolean }> {
	const names = await pluginTopicNames(location, ctx);
	const from = after === null ? 0 : names.findIndex((topic) => topic > after);
	const page = from === -1 ? [] : names.slice(from, from + TOPICS_PAGE);
	const topics: TopicRow[] = [];
	for (const topic of page) {
		const stat = await statPluginFile(location, { kind: "topic", topic }, ctx);
		topics.push({
			topic,
			bytes: stat.kind === "file" ? stat.size : stat.kind === "unshown" ? stat.bytes : null,
			unshown: stat.kind === "unshown" ? stat.why : null,
		});
	}
	return { topics, more: from !== -1 && from + TOPICS_PAGE < names.length };
}

/** The values of `FollowAttach`es, in order. */
type Values<A extends readonly FollowAttach<unknown>[]> = {
	readonly [K in keyof A]: A[K] extends FollowAttach<infer T> ? T : never;
};

/**
 * An ordered member's attachment of the rows `make` makes of the base's values (`sources`, each followed while the
 * member is attached): the rows now, then at each new value the splices that make the new rows from the ones before
 * (nothing when they are the same); a source's failure the member's.
 */
function spliced<A extends readonly FollowAttach<unknown>[], S extends Schema>(
	sources: A,
	make: (values: Values<A>) => Static<S>[],
	order: OrderedMember<S>,
): (observer: FollowObserver<Static<S>[]>, ctx: Context) => Promise<FollowAttachment<Static<S>[]>> {
	return async (observer, ctx) => {
		const values: unknown[] = [];
		let shown: Static<S>[] = [];
		let attached = false;
		const changed = (context: Context) => {
			if (!attached) return;
			const next = make(values as unknown as Values<A>);
			const ops = sortedSplices(shown, next, order);
			shown = next;
			if (ops.length > 0) observer.advance({ kind: "value", value: next, ops, retired: false }, context);
		};
		const attachments: FollowAttachment<unknown>[] = [];
		const detach = () => {
			for (const each of attachments) each.detach();
		};
		try {
			for (const [at, source] of sources.entries()) {
				const attachment = await source(
					{
						advance: (call, context) => {
							if (call.kind === "failed") return observer.advance(call, context);
							values[at] = call.value;
							changed(context);
						},
						end: (end) => observer.end(end),
					},
					ctx,
				);
				// The base's values are always there: a source with none is the base's bug, the attachment's failure.
				if (attachment === undefined) throw new Error("control: a plugins value the base does not give");
				attachments.push(attachment);
				values[at] = attachment.value;
			}
		} catch (error) {
			detach();
			throw error;
		}
		attached = true;
		shown = make(values as unknown as Values<A>);
		return { value: shown, detach };
	};
}
