// `PlaceFoldersOf { workspace, machine }` served: every place kind's folders source (`PlaceFolders`) followed for one
// place and machine, their folders together, each once, sorted, the same array while the set is the same. It follows
// the registry itself (Chord's follow over a changing source): a source contributed, removed or reloaded replaces the
// attachment, so an admission reading `folders` is never declared again for it, a denied one included. A follow's
// attachment gets a plain context (no `ctx.get`), so the sources are held through the server's host root for as long
// as the attachment lives, and let go at its detach: as `mcp/sign-ins.ts` holds what it waits on.

import {
	type Context,
	type Ctx,
	type FacetHost,
	type FolderPath,
	type FollowAttachment,
	type FollowObserver,
	type Host,
	type P4Principal,
	untilAborted,
	withCancel,
} from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { PlaceFolders, PlaceFoldersOf, type PlaceFoldersSource, type ReachAt, sameFolders } from "./contract.server.ts";

/** How long a place's folders stay followed after their last holder: a review's calls one after another find them warm. */
const LINGER_MS = 60_000;

/** Serves `PlaceFoldersOf` on `host`. */
export function servePlaceFoldersOf(host: FacetHost<P4Principal>): void {
	host.serve(
		PlaceFoldersOf,
		({ workspace, machine }, self) => {
			const entries = self.registry(PlaceFolders);
			const runtime = self.registry(ServerRuntime);
			// A follow that failed while activating fails the object; the registry's next value retries it.
			self.retryOn(entries);
			return {
				folders: self.follow(entries, (table, observer, context) =>
					followSources(
						runtime.value.host,
						[...table.values()].map((item) => item.value.source),
						{ workspace, machine },
						observer,
						context,
					),
				),
			};
		},
		{ linger: LINGER_MS },
	);
}

/** No source, or none with a folder: one value. */
const NONE: FolderPath[] = [];

/**
 * Attaches `observer` to `sources`' folders at `at`, held as the server on `host` until the attachment detaches (its
 * context ends): their folders together now, then each change of the set, a source's failure as the member's.
 */
async function followSources(
	host: Host<P4Principal>,
	sources: readonly PlaceFoldersSource[],
	at: ReachAt,
	observer: FollowObserver<unknown>,
	context: Context,
): Promise<FollowAttachment<FolderPath[]>> {
	if (sources.length === 0) return { value: NONE, detach: () => {} };
	const { context: held, cancel } = withCancel(context);
	const attached = Promise.withResolvers<FollowAttachment<FolderPath[]>>();
	void host
		.root(async (ctx) => {
			const lists: (readonly FolderPath[])[] = [];
			const watches: Awaited<ReturnType<typeof watchOf>>[] = [];
			try {
				for (const source of sources) {
					const watch = await watchOf(source, at, ctx);
					watches.push(watch);
					lists.push(watch.value);
				}
				let last = together(lists);
				for (const [index, watch] of watches.entries()) {
					watch.start(async (call, callContext) => {
						if (call.kind !== "value") return observer.advance(call, callContext);
						lists[index] = call.value;
						const next = together(lists);
						if (sameFolders(last, next)) return;
						last = next;
						observer.advance({ kind: "value", value: next, ops: [["r", next]], retired: false }, callContext);
					});
				}
				attached.resolve({ value: last, detach: () => cancel() });
				await untilAborted(held);
			} finally {
				await Promise.all(watches.map((watch) => watch.stop()));
			}
		}, held)
		.catch((error: unknown) => attached.reject(error));
	return attached.promise;
}

/** A watch of `source`'s folders at `at`, its reference held in `ctx` (released when the root ends). */
async function watchOf(source: PlaceFoldersSource, at: ReachAt, ctx: Ctx<P4Principal>) {
	return (await ctx.get(source, at)).folders.watch(ctx);
}

/** `lists`' folders together, each once, sorted (by UTF-16 code unit, as Chord compares). */
function together(lists: readonly (readonly FolderPath[])[]): FolderPath[] {
	const all = [...new Set(lists.flat())].sort();
	return all.length === 0 ? NONE : all;
}
