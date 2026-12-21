// `Machines { workspace }` on the server (target §14): the machine picker's projection, a list per (workspace, caller).
// Its source keeps two derives apart: the machines the caller is let in on (from the World's answers, shared with every
// admission there), worked out again only when the caller's or the new agents' answer map changes; and each machine's
// status, which visits only those machines at a keeper change. A change is told as the splices of the rows that
// changed: a row equal to its row before keeps that object and sends nothing.

import {
	type Admission,
	type AdmitSelf,
	type Audience,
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
	type PiRoamPrincipal,
	type Static,
	sortedSplices,
	type ThingId,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey, callerOfPrincipal, Gives, givesTo, NEW_AGENTS } from "@earendil-works/pi-roam/v1/server";
import { accessOfTicks } from "./access.ts";
import { type MachineAnswer, MachineConnections } from "./contract.server.ts";
import { MachineRow, Machines, MachineV1 } from "./contract.ts";
import { messages } from "./messages.ts";
import { environmentsPlugin } from "./plugin.ts";

/** A machine row as the source keeps it. */
type Row = Static<typeof MachineRow>;

/** The rows' order: by folded name, then id, as Chord compares them (by UTF-16 code unit). */
const MachineOrder = ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] });

/**
 * The machines a caller (`callerKey`) is let in on in `workspace`, as an ordered member `Machines` lists, read as the
 * machine rule reads a party of `audience` (a person's Use and Read, an agent's Work).
 */
const MachineRows = environmentsPlugin.local("machine-rows", {
	// 2: `audience` in place of the tick asked, for a row's `access`.
	version: 2,
	params: { workspace: WorkspaceId, callerKey: CallerKey, audience: oneOf("people", "agents") },
	members: { rows: MachineOrder },
});

/** Serves `Machines` and its source (`MachineRows`) on `host`: for a person or an agent present in the workspace. */
export function serveMachines(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(MachineRows, ({ workspace, callerKey: caller, audience }, self) => {
		const mine = self.get(Gives, { workspace, callerKey: caller }).answers;
		const agents = givesTo(self, workspace, NEW_AGENTS);
		const keep = self.registry(MachineConnections);
		// The machines without their status, in the rows' order: a pass over the answers only when they change.
		const access = self.derive([mine, agents], ([mine, agents]) => accessOf(mine, agents, audience));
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
			const audience = principal.kind === "worker" ? "agents" : "people";
			const source = self.get(MachineRows, { workspace, callerKey: callerKey(principal), audience });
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
 * `pi.environments.machine` (an uninstalled kind implements nothing, so its things drop out), with what the caller
 * may do there (`access`, as the machine rule reads a party of `audience`: Use or Read for a person, Work for an agent)
 * and whether the new agents' answer gives Work; by folded name, then id.
 */
function accessOf(mine: Answers, agents: Answers, audience: Audience): Access[] {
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
				access: accessOfTicks(audience, answer.ticks),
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
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const caller = callerOfPrincipal(principal);
	const answers = givesTo(self, workspace, caller);
	return self.derive([answers], ([answers]) => (Object.hasOwn(answers, workspace) ? PRESENT : NOT_HERE));
}
