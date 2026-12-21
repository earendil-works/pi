// `Terminals { session }` on the server: a session's terminals for a person or an agent present in it (`givesTo`).
// The screens are a list over a private ordered source per session (`ScreenRows`), attached only while a list reads
// it; it tells each change as the splices of the rows that changed, and a replaced host (a reload) gives its screens
// whole. Each call naming a terminal checks the caller's access to its machine, read anew: opening, closing, renaming,
// sizing and colouring need Use (the agents Work), attaching only Read, so a person who may watch a terminal watches
// it. Opening checks the machine it opens on. `attach` answers the socket's address signed in once for the calling
// sign-in. A call cut while it waited (its caller left the session) does nothing irreversible after Chord answered it.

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
	type PiRoamPrincipal,
	type Reference,
	SessionId,
	sortedSplices,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { callerOfPrincipal, givesTo, Things } from "@earendil-works/pi-roam/v1/server";
import {
	checkMachine,
	machineAccess,
	machineAnswer,
	machineDenial,
} from "@earendil-works/pi-roam/v1/server/environments";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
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
export function serveTerminals(host: FacetHost<PiRoamPrincipal>): void {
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
			/** Session `session`'s terminal `terminal`. */
			const find = (terminal: TerminalId): RunningTerminal => {
				const found = liveHost(running.value).find(session, terminal);
				if (found === undefined) throw noTerminal(session, terminal);
				return found;
			};
			/**
			 * Session `session`'s terminal `terminal`, the machine rule (Use) checked on its machine for the caller; refused
			 * once the call was cut meanwhile (the caller left the session: Chord answered them already, nothing may happen
			 * after it).
			 */
			const usable = async (terminal: TerminalId, ctx: Ctx): Promise<RunningTerminal> => {
				const found = find(terminal);
				await checkUse(things, session, found.row.location.machine, caller, ctx);
				ctx.abortSignal?.throwIfAborted();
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
						// Cut while the machine was asked: the call was answered already, nothing opens.
						cut: ctx.abortSignal,
					});
					return { terminal: opened.row.terminal };
				},
				attach: async ({ terminal }, ctx) => {
					// Read is enough: the socket then only shows the terminal (`Viewer`'s access).
					const { machine } = find(terminal).row.location;
					const answer = await machineAnswer(things, session, machine, caller, ctx);
					if (machineAccess(caller, answer) === "none") {
						// No access is no Use either, so the machine rule has words for it (not here, no Use).
						const denial = machineDenial(machine, caller, answer)!;
						throw forbidden(denial.text, { message: denial.message });
					}
					// The calling sign-in, not the object's principal: one object serves every sign-in of the person.
					const signedIn = ctx.principal;
					if (signedIn?.kind !== "person" || signedIn.signIn === undefined) throw noSignIn();
					return signIns.urlToken({ signIn: signedIn.signIn, path: attachPath(session, terminal) }, ctx);
				},
				close: async ({ terminal, force }, ctx) => {
					const host = liveHost(running.value);
					const closing = await usable(terminal, ctx);
					// A job in front of the shell (an editor, a build) is asked about first, as is a machine that can't tell
					// (Windows; `""`: one may be running); background jobs don't count.
					const front = force === true ? undefined : await host.foreground(closing);
					if (front !== undefined && front.kind !== "prompt") {
						return { kind: "busy", program: front.kind === "job" ? front.name : "" };
					}
					// Cut while the machine was asked: the call was answered already, nothing is killed.
					ctx.abortSignal?.throwIfAborted();
					await host.close(closing);
					return CLOSED;
				},
				rename: async ({ terminal, name }, ctx) => {
					await liveHost(running.value).rename(await usable(terminal, ctx), name, ctx);
					return null;
				},
				resize: async ({ terminal, cols, rows, by }, ctx) => {
					const resizing = await usable(terminal, ctx);
					if (by.kind === "fit") resizing.resize(cols, rows);
					else resizing.resizeFor(by.drive, cols, rows);
					return null;
				},
				theme: async ({ terminal, foreground, background }, ctx) => {
					// The palette, its scheme included, is made from the page's two colours (`terminalPalette`).
					(await usable(terminal, ctx)).theme({ foreground, background });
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
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const answers = givesTo(self, session, callerOfPrincipal(principal));
	return self.derive([answers], ([given]) => (Object.hasOwn(given, session) ? PRESENT : NOT_HERE));
}
