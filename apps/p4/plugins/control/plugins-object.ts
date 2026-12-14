// `pi.control.plugins` on the server (target §21): the owner's live view of plugins and Apply, admitted for the owner
// only (the things plugin's `admitOwner`). Each member follows a value the base keeps (`ServerRuntime.plugins`), so
// nothing is copied per holder and nothing runs while nobody holds the object: it ends with its last holder and
// detaches its observers. The chip's `status` and each plugin's state are the server's rule (`plugin-states.ts`),
// worked out once per change, not on every owner's page. The page's lists are Chord lists over a private source
// (`PluginLists`), attached only while a list is watched (following then the base values its rows are made of): each
// new value becomes the rows it makes, told as the splices of the rows that changed (`sortedSplices`: an unchanged row
// keeps its object). Its activation starts the
// bases' recording, so "restart needed" names a base edit before any apply. `apply()` is the base's one apply path, as
// `p4 apply` is. `restart()` restarts a supervised server once its answer is on its way; a server no supervisor starts
// again refuses it (it would only stop).

import {
	type Context,
	constant,
	type FacetHost,
	type FollowAttach,
	type FollowAttachment,
	type FollowObserver,
	type OrderedMember,
	type P4Principal,
	type Schema,
	type Static,
	sortedSplices,
} from "@earendil-works/p4/v1";
import { admitOwner, ServerRuntime } from "@earendil-works/p4/v1/server";
import { ControlPlugins, FailingOrder, ListedPluginOrder, ProblemOrder } from "./contract.ts";
import { controlPlugin } from "./plugin.ts";
import { failingRows, listedPlugins, pluginsStatus } from "./plugin-states.ts";
import { restartSupervised } from "./restart.ts";

/** What a restart on a server no supervisor runs says. */
const NO_SUPERVISOR = "control: no supervisor would start the server again";

/**
 * The rows the page's lists show, made from the base's values only while a list reads them (an attachment follows the
 * values it is made of, and lets them go with its last window; see the file's head).
 */
const PluginLists = controlPlugin.local("plugin-lists", {
	version: 1,
	params: {},
	members: { plugins: ListedPluginOrder, problems: ProblemOrder, failing: FailingOrder },
});

/** Serves `pi.control.plugins` and its lists' source on `host`. */
export function servePluginsObject(host: FacetHost<P4Principal>): void {
	host.serve(PluginLists, (_params, self) => {
		const runtime = self.registry(ServerRuntime);
		const view = () => runtime.value.plugins;
		return {
			plugins: self.ordered(
				spliced(
					[view().discovery, view().marks, view().failures] as const,
					([rows, marks, failures]) => listedPlugins(rows.plugins, marks, failures),
					ListedPluginOrder,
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
		};
	});
	host.serve(
		ControlPlugins,
		(_params, _principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			const view = () => runtime.value.plugins;
			const lists = self.get(PluginLists, {});
			const marks = self.follow((observer, ctx) => view().marks(observer, ctx));
			const failures = self.follow((observer, ctx) => view().failures(observer, ctx));
			self.onLive(async () => view().recordBases());
			return {
				// A derive's equal value sends nothing: a worker starting or stopping changes the chip only when it says so.
				status: self.derive([marks, failures], ([given, failed]) => pluginsStatus(given, failed)),
				plugins: self.list("plugins", lists.plugins).value,
				problems: self.list("problems", lists.problems).value,
				failing: self.list("failing", lists.failing).value,
				marks,
				lastApply: self.follow((observer, ctx) => view().lastApply(observer, ctx)),
				supervised: constant(runtime.value.supervised),
				apply: async (_args, ctx) => ({ seq: (await runtime.value.apply(ctx)).record.seq }),
				restart: async () => restartSupervised(runtime.value, NO_SUPERVISOR),
			};
		},
		{ admit: admitOwner },
	);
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
