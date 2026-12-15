import {
	contribute,
	defineFacet,
	deriveTyped,
	forbidden,
	grantBy,
	isGuest,
	isOwner,
	isWorker,
	notGranted,
	query,
	Session,
} from "@p2/app/v1";
import { Hosts, WorkerInitValues } from "@p2/app/v1/server";
import { ChildRows } from "./children.ts";
import { type Child, ChildStore, Subagents } from "./contract.ts";

/** The most sessions whose children stay live (a live query needs a bound): every session, as the catalog's. */
const WINDOW = 100_000;

/** A child as a guest sees it: its failure without the detail. */
const withoutDetail = (child: Child): Child =>
	child.failure?.detail === undefined ? child : { ...child, failure: { reason: child.failure.reason } };

/**
 * A reported child with the details stored for it when the report has none: a worker reads an archived subagent's
 * newest entry and failure only once it writes entries (a fresh worker reports its archived subagents without them).
 * Entries are immutable, so details stored for the same conversation still hold.
 */
export function withStoredDetails(child: Child, stored: ReadonlyMap<number, Child>): Child {
	if (!child.archived || child.lastEntryId !== 0 || child.updatedAt !== undefined || child.failure !== undefined)
		return child;
	const before = stored.get(child.conversationId);
	if (before === undefined) return child;
	return {
		...child,
		lastEntryId: before.lastEntryId,
		...(before.updatedAt === undefined ? {} : { updatedAt: before.updatedAt }),
		...(before.failure === undefined ? {} : { failure: before.failure }),
	};
}

export default defineFacet((host) => {
	host.serve(ChildStore, (_params, self) => {
		const hosts = self.get(Hosts, {});
		const table = self.table(ChildRows);
		const rows = self.query(table, query(ChildRows), WINDOW);
		return {
			children: deriveTyped(self, [rows], ([value]) =>
				Object.fromEntries(value.map((row) => [row.session.params.id, row.children])),
			),
			report: async ({ session, generation, children: reported }, ctx) => {
				const worker = hosts.workers.value[session];
				if (!worker?.running || worker.generation !== generation) return null;
				await self.tx(async (tx) => {
					const key = { session: Session({ id: session }) };
					const stored = new Map(
						((await tx.get(table, key))?.children ?? []).map((child) => [child.conversationId, child]),
					);
					tx.put(table, { ...key, children: reported.map((child) => withStoredDetails(child, stored)) });
				}, ctx);
				return null;
			},
		};
	});

	// A worker places own cwds stored before locations existed on the environment recorded here.
	contribute(host, "p2.subagents-init", (self) => {
		const store = self.get(ChildStore, {});
		self.contribute(WorkerInitValues, {
			subagentLocations: async (session) => {
				return Object.fromEntries(
					(store.children.value[session] ?? []).flatMap((child) =>
						child.location === undefined ? [] : [[String(child.conversationId), child.location]],
					),
				);
			},
		});
	});

	host.serve(
		Subagents,
		(_params, principal, _admitted, self) => {
			const store = self.get(ChildStore, {});
			if (isWorker(principal)) {
				const { session, generation } = principal;
				return {
					report: ({ children }, ctx) => store.report({ session, generation, children }, ctx),
					children: notGranted,
				};
			}
			if (isGuest(principal)) {
				// A failure's reason, never its detail (an error's text: paths, stacks), as status keeps the worker's error.
				const children = deriveTyped(self, [store.children], ([value]) =>
					Object.fromEntries(
						Object.keys(principal.sessions).map((session) => [
							session,
							(value[session] ?? []).map(withoutDetail),
						]),
					),
				);
				return { children: () => children, report: notGranted };
			}
			if (!isOwner(principal)) throw forbidden("owners and guests only");
			return { children: () => store.children, report: notGranted };
		},
		{ admit: grantBy((principal) => (isWorker(principal) ? ["worker"] : ["viewer"])) },
	);
});
