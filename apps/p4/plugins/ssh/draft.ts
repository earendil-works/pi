// `SshDraft { workspace }` on the server: a person's page's way to stage secrets for an SSH host and to run Test
// connection. Admitted, live, for a person who may make SSH hosts in the workspace or holds Edit on one there (never a
// guest let in to look); each call goes to the hosts' writer (`SshAccess`) as the person's own: what they stage is
// theirs alone (a few at a time), and `run` is their last test. The tests asked through one draft start in the order
// they came, so the last one asked is the one that runs. A test is a network probe from the server's machine, so it is
// checked here first: in a make, the person may make SSH hosts in the workspace; in Settings, they hold Edit on the
// host. The writer checks the rest (this machine's own setup only for owners, a saved sign-in only at its own
// destination).
import {
	type Admission,
	type AdmitSelf,
	allow,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	forbidden,
	type P4Principal,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerKey, callerOfPrincipal, givesTo, Things } from "@earendil-works/p4/v1/server";
import { SshAccess } from "./access.ts";
import { SshHost } from "./contract.ts";
import { messages } from "./messages.ts";
import { SshDraft, type TestArgs } from "./own.ts";

/** Serves `SshDraft` on `host`. */
export function serveDraft(host: FacetHost<P4Principal>): void {
	host.serve(
		SshDraft,
		({ workspace }, principal, _admitted, self) => {
			// Admitted only for a person (`admitDrafter`): the principal is one.
			const { person } = principal as Extract<P4Principal, { kind: "person" }>;
			const access = self.get(SshAccess, {});
			const run = access.runs.at(person);
			// The tests asked here start in the order they came, each once the one before it started: the checks before a
			// start take a varying time, and a later test that overtook an earlier one would be ended by it, leaving the
			// person's last run one their page no longer shows.
			let starting: Promise<unknown> = Promise.resolve();
			return {
				run: self.derive([run], ([value]) => value.run),
				stagePassword: ({ password }, ctx) => access.stagePassword({ person, password }, ctx),
				stageKey: (pasted, ctx) => access.stageKey({ person, ...pasted }, ctx),
				stageManagedKey: (ctx) => access.stageManagedKey({ person }, ctx),
				test: (args, ctx) => {
					const started = starting.then(async () => {
						await checkTest(workspace, args, principal, ctx);
						return access.test({ person, args }, ctx);
					});
					starting = started.catch(() => {});
					return started;
				},
			};
		},
		{ admit: admitDrafter },
	);
}

/** Refuses a test `principal` may not run in `workspace`: see the file's head. */
async function checkTest(
	workspace: WorkspaceId,
	args: TestArgs,
	principal: P4Principal,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	const things = await ctx.get(Things, {});
	const key = callerKey(principal);
	if (args.machine === undefined) {
		const here = await things.answerOf({ workspace, thing: workspace, callerKey: key }, ctx);
		if (here?.makes?.includes(SshHost.name) !== true) {
			throw forbidden("ssh: may not make SSH hosts here", { message: messages.message("noMake") });
		}
	} else {
		const answer = await things.answerOf({ workspace, thing: args.machine, callerKey: key }, ctx);
		if (answer?.kind !== SshHost.name || !answer.ticks.includes("edit")) {
			throw forbidden("ssh: may not change this SSH host", { message: messages.message("noEdit") });
		}
	}
}

/** A drafter's admission: one value, so an unchanged one re-admits nobody. */
const DRAFTER: Admission<Record<never, never>> = allow({});
const NOT_A_DRAFTER = deny("ssh: may not draft SSH hosts here", messages.message("noMake"));

/**
 * `SshDraft`'s admission, live: a person whose answer on `workspace` offers SSH hosts to make, or who holds Edit on an
 * SSH host there.
 */
function admitDrafter(
	{ workspace }: { readonly workspace: WorkspaceId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<object>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(NOT_A_DRAFTER);
	const answers = givesTo(self, workspace, caller);
	return self.derive([answers], ([answers]) => {
		// `workspace` is the caller's text: an inherited property of the answers object is no answer.
		const makes = Object.hasOwn(answers, workspace) ? answers[workspace]?.makes : undefined;
		if (makes?.includes(SshHost.name) === true) return DRAFTER;
		const edits = Object.values(answers).some(
			(answer) => answer.kind === SshHost.name && answer.ticks.includes("edit"),
		);
		return edits ? DRAFTER : NOT_A_DRAFTER;
	});
}
