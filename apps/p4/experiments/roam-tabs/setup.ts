// `TabsSetup` served: a session's setup (chat or work, whom it reports to, whether it was configured), read by everyone
// let in on the session's agent thing, changed by its own agent, by a holder of Configure there and by the server. A
// title is written as server code through the session's parent (`Workspace.renameWorkspace`, held as the server): the
// session's agent has no Rename there, and naming its own session is the experiment's point.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	invalid,
	type P4Principal,
	type Self,
	SessionWorkspace,
	until,
	type Watchable,
	Workspace,
	withTicks,
} from "@earendil-works/p4/v1";
import { callerKey, ServerRuntime, SessionAccess } from "@earendil-works/p4/v1/server";
import { type SessionSetup, type SetupAnswer, type SetupChange, type SetupDiff, TabsSetup } from "./contract.ts";
import { messages } from "./messages.ts";
import { SetupStore, type StoredSetup } from "./store.ts";

/** Serves `TabsSetup` on `host`. */
export function serveSetup(host: FacetHost<P4Principal>): void {
	host.serve(
		TabsSetup,
		({ session }, principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			return {
				setup: () => setupOf(session, principal, self),
				// Written as the server (see the file's head), whoever asked: the admission decided who may.
				configure: (change, ctx) => runtime.value.host.root((root) => configure(session, change, root), ctx),
			};
		},
		{ admit: admitSetup },
	);
}

/** A session's setup before anyone configured it. */
const UNCONFIGURED: StoredSetup = { use: "chat", reportTo: null };

/**
 * Session `session`'s setup, live: what the store has (else unconfigured), with its agent thing's id as `principal`'s
 * answer on it names it (the holder was admitted by that answer, or is the server or the session's own worker).
 */
function setupOf(session: string, principal: P4Principal, self: Self<P4Principal>): Watchable<SessionSetup> {
	const found = self.liveQuery(self.get(SetupStore, {}).setups.of, { session }, { first: 1 });
	const access = self.get(SessionAccess, { session, caller: callerKey(principal) }).answer;
	return self.derive([found, access], ([{ rows }, answer]) => {
		const stored = rows[0];
		return { configured: stored !== undefined, ...(stored ?? UNCONFIGURED), agent: answer?.agent ?? "" };
	});
}

/** What a caller of `TabsSetup` is granted. */
type Granted = { granted: ("read" | "edit")[] };

const BOTH: Admission<Granted> = allow({ granted: ["read", "edit"] });
const READER: Admission<Granted> = allow({ granted: ["read"] });
const NOT_IN_SESSION = deny("roam-tabs: nothing given in this session", messages.message("notInSession"));
const OTHER_WORKER = deny("roam-tabs: a worker reaches only its own session's setup");

/**
 * Admits the server and the session's own worker (its agent) to read and configure; a person by their answer on the
 * session's agent thing, live: Configure configures, any other tick reads, none is denied.
 */
function admitSetup(
	{ session }: { readonly session: string },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Granted>> {
	switch (principal.kind) {
		case "server":
			return constant(BOTH);
		case "worker":
			return constant(principal.session === session ? BOTH : OTHER_WORKER);
		case "person": {
			const answer = self.get(SessionAccess, { session, caller: callerKey(principal) }).answer;
			return self.derive([answer], ([given]) => {
				if (given === null) return NOT_IN_SESSION;
				return given.ticks.includes("configure") ? BOTH : READER;
			});
		}
	}
}

/** Applies `change` to session `session` as server code; answers what changed. */
async function configure(session: string, change: SetupChange, ctx: Ctx<P4Principal>): Promise<SetupAnswer> {
	const store = await ctx.get(SetupStore, {});
	const changes: SetupDiff[] = [];
	const own = await ctx.get(Workspace, { workspace: session });
	const info = await until(own.info, (value) => value.kind !== "", ctx);
	if (info.kind !== SessionWorkspace.name) throw invalid("args", `roam-tabs: ${session} is no session`);
	if (change.title !== undefined && change.title !== info.name) {
		const parent = info.parent;
		if (parent === null) throw invalid("args", `roam-tabs: ${session} has no workspace above`);
		const renamer = withTicks(await ctx.get(Workspace, { workspace: parent }), "rename");
		if (renamer === undefined) throw invalid("args", `roam-tabs: ${session} can't be renamed`);
		await renamer.renameWorkspace({ workspace: session, name: change.title }, ctx);
		changes.push({ field: "title", from: info.name, to: change.title });
	}
	const before = (await store.setups.of.page({ session }, 1, ctx)).items[0] ?? UNCONFIGURED;
	const use = change.use ?? before.use;
	const reportTo = change.reportTo === undefined ? before.reportTo : change.reportTo;
	if (reportTo !== null && reportTo !== before.reportTo) await mustBeOtherSession(session, reportTo, ctx);
	if (use !== before.use) changes.push({ field: "use", from: before.use, to: use });
	if (reportTo !== before.reportTo) {
		changes.push({ field: "reportTo", from: before.reportTo ?? "none", to: reportTo ?? "none" });
	}
	// Writing the row marks the session configured: the setup hint goes, also when nothing else changed.
	await store.put({ session, use, reportTo }, ctx);
	return { changes };
}

/** Refuses `target` unless it is a session other than `session`. */
async function mustBeOtherSession(session: string, target: string, ctx: Ctx<P4Principal>): Promise<void> {
	if (target === session) throw invalid("args", "roam-tabs: a session reports to another session, not itself");
	const info = await until((await ctx.get(Workspace, { workspace: target })).info, (value) => value.kind !== "", ctx);
	if (info.kind !== SessionWorkspace.name) throw invalid("args", `roam-tabs: no session ${target} to report to`);
}
