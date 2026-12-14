// `Machines { workspace }` on the server (target §14): the machine picker's projection, a whole list over a private
// ordered source per (workspace, caller) (`MachineRows`). The source keeps two derives apart: the machines the caller
// is let in on there (what the workspace gives the caller and what it gives a new session's own agents, `NEW_AGENTS`:
// `givesTo`, the World's per-(workspace, caller) answers, shared with every admission there; every thing whose kind
// implements `pi.environments.machine`, with the machine rule's answer for the caller and whether the agents may work
// there), worked out again only when either answer map changes; and each machine's status as the keeper last saw it,
// which visits only those machines at a keeper change. Its rows are ordered by folded name, then id, and each change is
// told as the splices of the rows that changed (`sortedSplices`: a row equal to its row before keeps that object and
// sends nothing).

import {
	type Admission,
	type AdmitSelf,
	allow,
	CallerKey,
	deny,
	type FacetHost,
	type FollowObserver,
	foldName,
	idOf,
	type KindName,
	oneOf,
	ordered,
	type P4Principal,
	type Static,
	sortedSplices,
	type ThingId,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerKey, callerOfPrincipal, Gives, givesTo, NEW_AGENTS } from "@earendil-works/p4/v1/server";
import { type MachineAnswer, MachineConnections } from "./contract.server.ts";
import { MachineRow, Machines, MachineV1 } from "./contract.ts";
import { messages } from "./messages.ts";
import { environmentsPlugin } from "./plugin.ts";

/** A machine row as the source keeps it. */
type Row = Static<typeof MachineRow>;

/** The rows' order: by folded name, then id, as Chord compares them (by UTF-16 code unit). */
const MachineOrder = ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] });

/**
 * The machines a caller (`callerKey`) is let in on in `workspace`, as an ordered member `Machines` lists: the tick the
 * machine rule asks of them (`use` for a person, `work` for an agent).
 */
const MachineRows = environmentsPlugin.local("machine-rows", {
	version: 1,
	params: { workspace: WorkspaceId, callerKey: CallerKey, tick: oneOf("use", "work") },
	members: { rows: MachineOrder },
});

/** Serves `Machines` and its source (`MachineRows`) on `host`: for a person or an agent present in the workspace. */
export function serveMachines(host: FacetHost<P4Principal>): void {
	host.serve(MachineRows, ({ workspace, callerKey: caller, tick }, self) => {
		const mine = self.get(Gives, { workspace, callerKey: caller }).answers;
		const agents = givesTo(self, workspace, NEW_AGENTS);
		const keep = self.registry(MachineConnections);
		// The machines without their status, in the rows' order: a pass over the answers only when they change.
		const access = self.derive([mine, agents], ([mine, agents]) => accessOf(mine, agents, tick));
		// The rows with each machine's status: a keeper change visits the machines alone.
		const rows = self.derive([access, keep], ([access, keep]) =>
			access.map((one): Row => ({ ...one, status: keep.status(one.machine) })),
		);
		return {
			// Attached only while a list reads it: the rows now, then each change told as the splices that make it.
			rows: self.ordered(async (observer: FollowObserver<Row[]>, ctx) => {
				const watch = await rows.watch(ctx);
				let before = watch.value;
				let failed = false;
				watch.start(async (call, context) => {
					if (call.kind === "failed") {
						failed = true;
						return observer.advance(call, context);
					}
					const after = [...call.value];
					// After a failure the next value is told whole, also when it equals the last one.
					const ops = failed ? [["r", after] as const] : sortedSplices(before, after, MachineOrder);
					failed = false;
					before = after;
					if (ops.length > 0) observer.advance({ kind: "value", value: after, ops, retired: false }, context);
				});
				return { value: before, detach: () => void watch.stop() };
			}),
		};
	});
	host.serve(
		Machines,
		({ workspace }, principal, _admitted, self) => {
			// Admitted: a person or a session's agent (the server is no party in a workspace).
			const tick = principal.kind === "worker" ? "work" : "use";
			const source = self.get(MachineRows, { workspace, callerKey: callerKey(principal), tick });
			// Whole: a workspace has a few machines.
			return { machines: self.list("machines", source.rows).value };
		},
		{ admit: admitPresent },
	);
}

/** A machine as the caller is let in on it, before its status: its row less `status`. */
type Access = Omit<Row, "status">;

/**
 * The machines in `mine` (the caller's answers in the workspace, keyed by thing id): each thing whose kind implements
 * `pi.environments.machine` (an uninstalled kind implements nothing, so its things drop out), with whether the machine
 * rule's `tick` is given (`usable`) and whether the new agents' answer gives Work; by folded name, then id.
 */
function accessOf(mine: Answers, agents: Answers, tick: "use" | "work"): Access[] {
	const machines = Object.entries(mine).flatMap(([thing, answer]) => {
		// The answers are keyed by thing id: `Object.entries` gives the key as text.
		const { kind, implements: face } = answer;
		const machine = idOf(MachineV1, { thing: thing as ThingId, kind, implements: face });
		if (machine === undefined) return [];
		return [
			{
				machine,
				name: answer.name,
				sortName: foldName(answer.name),
				usable: answer.ticks.includes(tick),
				agentsWork: worksThere(agents[machine]),
			},
		];
	});
	return machines.sort((a, b) => compare(a.sortName, b.sortName) || compare(a.machine, b.machine));
}

/** A caller's answers in a workspace (`Gives`), keyed by thing id, as `accessOf` reads them. */
type Answers = Readonly<
	Record<
		string,
		{
			readonly kind: KindName;
			readonly implements: KindName;
			readonly name: string;
			readonly ticks: readonly string[];
		}
	>
>;

/** Whether a new session's own agents' answer on a machine gives Work. */
function worksThere(answer: MachineAnswer): boolean {
	return answer?.ticks.includes("work") === true;
}

/** -1, 0 or 1 as `a` sorts before, with or after `b`, by UTF-16 code unit (as Chord compares the rows' order). */
function compare(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

/** The denial of a caller not present in the workspace (or the server, which is no party there). */
const NOT_HERE: Admission<never> = deny("environments: not present in this workspace", messages.message("notHere"));

/** A present caller's admission: one value, so an unchanged one re-admits nobody. */
const PRESENT: Admission<Record<string, never>> = allow({});

/**
 * `Machines`' admission: a person or an agent present in the workspace (a row of its own in the answers, live;
 * `workspace` is the caller's text, so an inherited property of the answers object is no row).
 */
function admitPresent(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const caller = callerOfPrincipal(principal);
	const answers = givesTo(self, workspace, caller);
	return self.derive([answers], ([answers]) => (Object.hasOwn(answers, workspace) ? PRESENT : NOT_HERE));
}
