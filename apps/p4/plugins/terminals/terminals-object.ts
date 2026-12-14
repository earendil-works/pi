// `Terminals { session }` on the server: a session's terminals for a person or an agent present in it (one derive
// over what the session gives the caller, `givesTo`, as `Machines` admits). The list is the store's (`self.list`); the
// screens a list over a private ordered source per session (`ScreenRows`), attached only while a list reads it: it
// watches the live host's screens of the session (every held terminal's, an ended one's kept until its row goes) and
// tells each change as the splices of the rows that changed; a host replaced (a reload) gives its screens whole. Each
// call naming a terminal checks the machine rule on its machine in the session for the caller (`checkMachine`: Use for
// a person), read anew; opening checks it on the machine it opens on (the place the page names, at the machine's home
// folder unless it names one). `attach` answers the attach socket's address signed in once for the calling sign-in
// (`SignIns.urlToken`).

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Caller,
	type Ctx,
	deny,
	type FacetHost,
	type FollowObserver,
	forbidden,
	type P4Principal,
	type Reference,
	SessionId,
	sortedSplices,
	type Watchable,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { callerOfPrincipal, givesTo, Things } from "@earendil-works/p4/v1/server";
import { checkMachine, machineAnswer } from "@earendil-works/p4/v1/server/environments";
import { SignIns } from "@earendil-works/p4/v1/server/sign-in";
import type { TerminalId } from "./contract.ts";
import { liveHost, type RunningTerminals, RunningTerminalsRegistry, type TerminalHost } from "./host.ts";
import { messages } from "./messages.ts";
import { attachPath, type Closed, type TerminalScreen, TerminalScreenOrder, Terminals } from "./own.ts";
import { terminalsPlugin } from "./plugin.ts";
import type { RunningTerminal } from "./running.ts";
import { noTerminal, TerminalsStore } from "./store.ts";

/** A session's screens as the host keeps them, the source `Terminals.screens` lists (see the file's head). */
const ScreenRows = terminalsPlugin.local("screen-rows", {
	version: 1,
	params: { session: SessionId },
	members: { rows: TerminalScreenOrder },
});

/** A change of the screens as the source tells it. */
type Told = Parameters<FollowObserver<TerminalScreen[]>["advance"]>[0];

/** Serves `Terminals` and its screens' source on `host`: for a person or an agent present in the session. */
export function serveTerminals(host: FacetHost<P4Principal>): void {
	host.serve(ScreenRows, ({ session }, self) => {
		const running = self.registry(RunningTerminalsRegistry);
		return {
			rows: self.ordered(async (observer: FollowObserver<TerminalScreen[]>, ctx) => {
				const watch = await running.watch(ctx);
				let shown: TerminalScreen[] = [];
				let host: TerminalHost | undefined;
				let unwatch = () => {};
				const tell = (next: TerminalScreen[], ops: Extract<Told, { readonly kind: "value" }>["ops"]) => {
					shown = next;
					if (ops.length > 0) observer.advance({ kind: "value", value: next, ops, retired: false }, ctx);
				};
				const changed = () => {
					if (host === undefined) return;
					const next = host.screensOf(session);
					tell(next, sortedSplices(shown, next, TerminalScreenOrder));
				};
				// A live host's screens, watched; another host (a reload) gives its own whole.
				const follow = (value: RunningTerminals, first: boolean) => {
					if (value.kind !== "live" || value.host === host) return;
					unwatch();
					host = value.host;
					unwatch = host.watchScreens(session, changed);
					const next = host.screensOf(session);
					if (first) shown = next;
					else tell(next, [["r", next]]);
				};
				follow(watch.value, true);
				watch.start(async (call, context) => {
					if (call.kind === "failed") return observer.advance(call, context);
					follow(call.value, false);
				});
				return {
					value: shown,
					detach: () => {
						unwatch();
						void watch.stop();
					},
				};
			}),
		};
	});
	host.serve(
		Terminals,
		({ session }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const store = self.get(TerminalsStore, {});
			const things = self.get(Things, {});
			const signIns = self.get(SignIns, {});
			const running = self.registry(RunningTerminalsRegistry);
			/** Session `session`'s terminal `terminal`, the machine rule checked on its machine for the caller. */
			const usable = async (terminal: TerminalId, ctx: Ctx): Promise<RunningTerminal> => {
				const found = liveHost(running.value).find(session, terminal);
				if (found === undefined) throw noTerminal(session, terminal);
				await checkUse(things, session, found.row.location.machine, caller, ctx);
				return found;
			};
			return {
				terminals: self.list("terminals", [[store.terminals.ofSession, { session }]]).value,
				screens: self.list("screens", self.get(ScreenRows, { session }).rows).value,
				open: async ({ at, name, size, scheme }, ctx) => {
					const host = liveHost(running.value);
					// The rule before the machine is reached for its home: no one learns of a machine they may not use.
					await checkUse(things, session, at.machine, caller, ctx);
					const location = {
						machine: at.machine,
						folder: at.folder ?? (await host.homeOf(session, at.machine, ctx)),
					};
					const opened = await host.open({
						session,
						location,
						name: name ?? "",
						opener: caller,
						...size,
						scheme: scheme ?? "dark",
					});
					return { terminal: opened.row.terminal };
				},
				attach: async ({ terminal }, ctx) => {
					await usable(terminal, ctx);
					// The calling sign-in, not the object's principal: one object serves every sign-in of the person.
					const signedIn = ctx.principal;
					if (signedIn?.kind !== "person" || signedIn.signIn === undefined) throw noSignIn();
					return signIns.urlToken({ signIn: signedIn.signIn, path: attachPath(session, terminal) }, ctx);
				},
				close: async ({ terminal, force }, ctx) => {
					const host = liveHost(running.value);
					const closing = await usable(terminal, ctx);
					// A job in front of the shell (an editor, a build) is asked about first; background jobs don't count.
					const job = force === true ? undefined : await host.foreground(closing);
					if (job !== undefined) return { kind: "busy", program: job };
					await host.close(closing);
					return CLOSED;
				},
				rename: async ({ terminal, name }, ctx) => {
					await liveHost(running.value).rename(await usable(terminal, ctx), name, ctx);
					return null;
				},
			};
		},
		{ admit: admitPresent },
	);
}

/** A close done: one value. */
const CLOSED: Closed = { kind: "closed" };

/** Refuses `caller` machine `machine` in `session` unless the machine rule lets them use it, read now. */
export async function checkUse(
	things: Reference<typeof Things>,
	session: SessionId,
	machine: MachineId,
	caller: Caller,
	ctx: Ctx,
): Promise<void> {
	checkMachine(machine, caller, await machineAnswer(things, session, machine, caller, ctx));
}

/** The refusal of an attach by a caller not signed in as a person (a socket carries no bearer token). */
function noSignIn() {
	return forbidden("terminals: attaching needs a sign-in", { message: messages.message("noSignIn") });
}

/** The denial of a caller not present in the session (or the server, which is no party there). */
const NOT_HERE: Admission<never> = deny("terminals: not present in this session", messages.message("notPresent"));

/** A present caller's admission: one value, so an unchanged one re-admits nobody. */
const PRESENT: Admission<Record<string, never>> = allow({});

/**
 * The admission of a person or an agent present in session `session` (a row of its own in the answers, live;
 * `session` is the caller's text, so an inherited property of the answers is no row).
 */
export function admitPresent(
	{ session }: { readonly session: SessionId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const answers = givesTo(self, session, callerOfPrincipal(principal));
	return self.derive([answers], ([given]) => (Object.hasOwn(given, session) ? PRESENT : NOT_HERE));
}
