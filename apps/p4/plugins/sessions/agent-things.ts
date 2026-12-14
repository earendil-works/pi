// `AgentThings` served (target §9): what a session's agent party is given in its session, for its worker only.
// Nearest last (by depth, then id): the order every kind's list of the holding keeps. Followed live from the World, so
// a role row's change, a hiding or a new thing reaches the worker at once, told as the splices of the rows that changed
// (`sortedSplices`: an unchanged thing keeps its row and sends nothing). The rows are an ordered member of a local
// object of the plugin's own (`GivenRows`): Chord reads an ordered member only through a reference.

import {
	allow,
	CallerKey,
	constant,
	deny,
	type FacetHost,
	ordered,
	type P4Principal,
	SessionId,
	sortedSplices,
	type ThingId,
} from "@earendil-works/p4/v1";
import { callerKey, Gives } from "@earendil-works/p4/v1/server";
import { AgentThings, GivenRow } from "./own.ts";
import { sessionsPlugin } from "./plugin.ts";

/** The holding's order: the farthest first, the nearest last (`level`, `-depth`); by id within one depth. */
const GivenOrder = ordered(GivenRow, { key: ["thing"], order: ["level", "thing"] });

/** What `caller` (`callerKey` of the session's worker) is given in session `session`, as rows (`GivenOrder`). */
const GivenRows = sessionsPlugin.local("given-rows", {
	version: 1,
	params: { session: SessionId, caller: CallerKey },
	members: { rows: GivenOrder },
});

/** Serves `AgentThings` on `host`, and the rows it lists. */
export function serveAgentThings(host: FacetHost<P4Principal>): void {
	host.serve(
		AgentThings,
		({ session }, principal, _admitted, self) => ({
			things: self.list("things", self.get(GivenRows, { session, caller: callerKey(principal) }).rows).value,
		}),
		{
			admit: ({ session }, principal) =>
				constant(
					principal.kind === "worker" && principal.session === session
						? allow({})
						: deny("sessions: a session's own worker only"),
				),
		},
	);
	host.serve(GivenRows, ({ session, caller }, self) => {
		const answers = self.get(Gives, { workspace: session, callerKey: caller }).answers;
		return {
			// Attached only while a list reads it: the rows sorted, then each change of the answers told as the splices that
			// make it (none for answers giving the same rows; after a failure the next value whole).
			rows: self.ordered(async (observer, ctx) => {
				const watch = await answers.watch(ctx);
				let shown = rowsOf(session, watch.value);
				let failed = false;
				watch.start(async (call, context) => {
					if (call.kind === "failed") {
						failed = true;
						return observer.advance(call, context);
					}
					const next = rowsOf(session, call.value);
					const ops = failed ? [["r", next] as const] : sortedSplices(shown, next, GivenOrder);
					failed = false;
					shown = next;
					if (ops.length > 0) observer.advance({ kind: "value", value: next, ops, retired: false }, context);
				});
				return { value: shown, detach: () => void watch.stop() };
			}),
		};
	});
}

/** The things session `session`'s answers give (`Gives`' answers by key), as rows in the holding's order. */
function rowsOf(
	session: SessionId,
	given: Readonly<Record<string, { readonly kind: string; readonly implements: string; readonly depth: number }>>,
): GivenRow[] {
	const rows: GivenRow[] = [];
	for (const [thing, answer] of Object.entries(given)) {
		// The session's own answer is its workspace ticks: no thing.
		if (thing === session) continue;
		// A key of the answers (text to `Object.entries`) other than the session's is a thing's id.
		const id = thing as ThingId;
		rows.push({
			thing: id,
			kind: answer.kind as GivenRow["kind"],
			implements: answer.implements as GivenRow["implements"],
			depth: answer.depth,
			level: -answer.depth,
		});
	}
	return rows.sort((a, b) => GivenOrder.compare(a, b));
}
