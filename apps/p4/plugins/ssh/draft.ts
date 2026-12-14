// `SshDraft { workspace, machine }` on the server: a person's page's way to stage secrets for an SSH host and to run
// Test connection, for a make in the workspace (`machine` `""`) or for one host's Settings. Admitted, live, for a person
// who may make SSH hosts in the workspace (a make) or holds Edit on that host (never a guest let in to look); each call
// goes to the hosts' writer (`SshAccess`) as the person's own: what they stage is theirs alone (one per use of this
// draft, a few at a time), and `run` with its `steps` and `presented` keys is their last test while it was asked
// through this draft (another draft's shows none here). The rows are lists over the run in memory (`RunRows`), so a
// step's change sends that step. The tests asked through one draft start in the order they came, so the last one asked
// is the one that runs. A test is a network probe from the server's machine, so it is checked here first: in a make,
// the person may make SSH hosts in the workspace; in Settings, they hold Edit on the host. The writer checks the rest
// (this machine's own setup only for owners, a saved sign-in only at its own destination).
import {
	type Admission,
	type AdmitSelf,
	allow,
	type Context,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	type FollowObserver,
	forbidden,
	type OrderedMember,
	ordered,
	type P4Principal,
	PersonId,
	type Schema,
	sortedSplices,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerKey, callerOfPrincipal, givesTo, Things } from "@earendil-works/p4/v1/server";
import { SshAccess } from "./access.ts";
import { SshHost } from "./contract.ts";
import { messages } from "./messages.ts";
import { DraftMachine, type DraftOf, type KeptRun, PresentedRow, SshDraft, StepRow } from "./own.ts";
import { sshPlugin } from "./plugin.ts";

/** A draft's steps in run order: a new run's rows replace the last run's. */
const StepOrder = ordered(StepRow, { key: ["run", "step"], order: ["position"] });

/** The keys a draft's run presented, in the order the host showed them. */
const PresentedOrder = ordered(PresentedRow, { key: ["run", "key"], order: ["position"] });

/** A person's last run's rows as one draft shows them (none while the run is another draft's): see the file's head. */
const RunRows = sshPlugin.local("run-rows", {
	version: 1,
	params: { person: PersonId, workspace: WorkspaceId, machine: DraftMachine },
	members: { steps: StepOrder, presented: PresentedOrder },
});

/** Serves `SshDraft` and its rows (`RunRows`) on `host`. */
export function serveDraft(host: FacetHost<P4Principal>): void {
	host.serve(RunRows, ({ person, workspace, machine }, self) => {
		const run = self.get(SshAccess, {}).runs.at(person);
		const testOf = ({ run: kept }: Kept) => (shownHere(kept, workspace, machine) ? kept.test : undefined);
		return {
			steps: self.ordered(
				attachRows(run, StepOrder, (kept) => {
					const test = testOf(kept);
					return (test?.steps ?? []).map((step, position) => ({ run: test!.run, position, ...step }));
				}),
			),
			presented: self.ordered(
				attachRows(run, PresentedOrder, (kept) => {
					const test = testOf(kept);
					return (test?.hostKey?.presented ?? []).map((key, position) => ({ run: test!.run, position, ...key }));
				}),
			),
		};
	});
	host.serve(
		SshDraft,
		({ workspace, machine }, principal, _admitted, self) => {
			// Admitted only for a person (`admitDrafter`): the principal is one.
			const { person } = principal as Extract<P4Principal, { kind: "person" }>;
			const access = self.get(SshAccess, {});
			const run = access.runs.at(person);
			const rows = self.get(RunRows, { person, workspace, machine });
			const draft = { workspace, machine };
			// The tests asked here start in the order they came, each once the one before it started: the checks before a
			// start take a varying time, and a later test that overtook an earlier one would be ended by it, leaving the
			// person's last run one their page no longer shows.
			let starting: Promise<unknown> = Promise.resolve();
			return {
				run: self.derive([run], ([{ run: kept }]) =>
					shownHere(kept, workspace, machine)
						? { run: kept.test.run, status: kept.test.status, match: kept.test.hostKey?.match ?? null }
						: null,
				),
				// Read whole: a run has four steps and a host presents a key per type.
				steps: self.list("steps", rows.steps).value,
				presented: self.list("presented", rows.presented).value,
				stagePassword: ({ password, use }, ctx) => access.stagePassword({ person, draft, use, password }, ctx),
				stageKey: (pasted, ctx) => access.stageKey({ person, draft, ...pasted }, ctx),
				stageManagedKey: (ctx) => access.stageManagedKey({ person, draft }, ctx),
				test: (args, ctx) => {
					const started = starting.then(async () => {
						await checkTest(workspace, machine, principal, ctx);
						return access.test({ person, draft, args }, ctx);
					});
					starting = started.catch(() => {});
					return started;
				},
			};
		},
		{ admit: admitDrafter },
	);
}

/** A person's last run as the writer keeps it (`null`: none). */
type Kept = { readonly run: KeptRun | null };

/** Whether `kept` is a run asked through the draft of `workspace` and `machine`. */
function shownHere(kept: KeptRun | null, workspace: WorkspaceId, machine: DraftOf["machine"]): kept is KeptRun {
	return kept !== null && kept.draft.workspace === workspace && kept.draft.machine === machine;
}

/**
 * An ordered member's attach over `run` (a list reads it only while followed): `rowsOf` its rows now, then the splices
 * of each change (an unchanged row keeps its object, so it sends nothing).
 */
function attachRows<R>(run: Watchable<Kept>, order: OrderedMember<Schema<R>>, rowsOf: (kept: Kept) => R[]) {
	return async (observer: FollowObserver<R[]>, ctx: Context) => {
		const watch = await run.watch(ctx);
		let shown = rowsOf(watch.value);
		watch.start(async (call, context) => {
			if (call.kind === "failed") return observer.advance(call, context);
			const next = rowsOf(call.value);
			const ops = sortedSplices(shown, next, order);
			shown = next;
			if (ops.length > 0) observer.advance({ kind: "value", value: next, ops, retired: false }, context);
		});
		return { value: shown, detach: () => void watch.stop() };
	};
}

/** Refuses a test `principal` may not run through the draft of `workspace` and `machine`: see the file's head. */
async function checkTest(
	workspace: WorkspaceId,
	machine: DraftOf["machine"],
	principal: P4Principal,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	const things = await ctx.get(Things, {});
	const key = callerKey(principal);
	if (machine === "") {
		const here = await things.answerOf({ workspace, thing: workspace, callerKey: key }, ctx);
		if (here?.makes?.includes(SshHost.name) !== true) {
			throw forbidden("ssh: may not make SSH hosts here", { message: messages.message("noMake") });
		}
	} else {
		const answer = await things.answerOf({ workspace, thing: machine, callerKey: key }, ctx);
		if (answer?.kind !== SshHost.name || !answer.ticks.includes("edit")) {
			throw forbidden("ssh: may not change this SSH host", { message: messages.message("noEdit") });
		}
	}
}

/** A drafter's admission: one value, so an unchanged one re-admits nobody. */
const DRAFTER: Admission<Record<never, never>> = allow({});
const NOT_A_DRAFTER = deny("ssh: may not draft SSH hosts here", messages.message("noMake"));
const NOT_AN_EDITOR = deny("ssh: may not change this SSH host", messages.message("noEdit"));

/**
 * `SshDraft`'s admission, live: for a make (`machine` `""`), a person whose answer on `workspace` offers SSH hosts to
 * make; else one who holds Edit on SSH host `machine` there. Each a keyed read of the caller's answers.
 */
function admitDrafter(
	{ workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: DraftOf["machine"] },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<object>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(NOT_A_DRAFTER);
	const answers = givesTo(self, workspace, caller);
	return self.derive([answers], ([answers]) => {
		// `workspace` and `machine` are the caller's text: an inherited property of the answers object is no answer.
		if (machine === "") {
			const makes = Object.hasOwn(answers, workspace) ? answers[workspace]?.makes : undefined;
			return makes?.includes(SshHost.name) === true ? DRAFTER : NOT_A_DRAFTER;
		}
		const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
		return answer?.kind === SshHost.name && answer.ticks.includes("edit") ? DRAFTER : NOT_AN_EDITOR;
	});
}
