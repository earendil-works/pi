// `MachineTerminals { workspace, machine }` on the server: this Pi's kept terminals on one machine, for its Settings.
// Admitted by the machine rule for a person (Use there, live), as Files is. The list is the machine's own
// (`listTerminals` of this Pi's scope), behind a private ordered source (`KeptRows`, one per workspace and machine,
// shared by every reader) attached only while a list reads it: one reader then reads the machine, again
// `REFRESH_MS` after each read completes, and at once after a kill (a pass that starts after the kill, so a row it ended
// never comes back); a detached source reads nothing. A read that fails (no live host, the machine out of reach, no
// pi-env daemon there) fails the list with its words, never shows an empty one; the next read that succeeds heals it.
// Each kept terminal is matched to the row holding it through its tag (`kept-tag.ts`): a session's (live while the
// session is a workspace; its name the reader's to look up), or lost when no row holds it. A kill ends a session's
// terminal as a forced close does (`TerminalHost.close`: program killed, then its row removed; refused while the
// program may still run; the page asks first); a lost one only on the machine.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Context,
	constant,
	deny,
	type FacetHost,
	type FollowObserver,
	method,
	obj,
	type P4Principal,
	type Reference,
	type RegistryValue,
	type SessionId,
	sortedSplices,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { MachineId, MachineV1 } from "@earendil-works/p4/v1/environments";
import { callerKey, callerOfPrincipal, givesTo, type KeptTerminal, Things } from "@earendil-works/p4/v1/server";
import {
	type KeptTerminals,
	MachineConnections,
	type MachineKeep,
	machineDenial,
	reachMachine,
} from "@earendil-works/p4/v1/server/environments";
import {
	codeOf,
	killRefused,
	liveHost,
	noKeptTerminals,
	type RunningTerminals,
	RunningTerminalsRegistry,
	type TerminalHost,
	unreachable,
} from "./host.ts";
import { type KeptTag, tagOf } from "./kept-tag.ts";
import { KeptId, type KeptOwnerRow, MachineTerminalOrder, type MachineTerminalRow, MachineTerminals } from "./own.ts";
import { terminalsPlugin } from "./plugin.ts";

/**
 * A machine's kept terminals as reached from a workspace, the source the remote's lists read (see the file's head):
 * `kill` ends one (see `kill`), then reads them again, after any read under way, while a list reads them.
 */
const KeptRows = terminalsPlugin.local("kept-rows", {
	// 2: a row's folder in either system's spelling (`FolderPath`: a Windows one too).
	version: 2,
	params: { workspace: WorkspaceId, machine: MachineId },
	members: { rows: MachineTerminalOrder, kill: method(obj({ kept: KeptId })) },
});

/** Serves `MachineTerminals` and its source on `host`: for a person with Use on the machine in the workspace. */
export function serveMachineTerminals(host: FacetHost<P4Principal>): void {
	host.serve(KeptRows, ({ workspace, machine }, self) => {
		const reach: Reach = {
			workspace,
			machine,
			things: self.get(Things, {}),
			keep: self.registry(MachineConnections),
			running: self.registry(RunningTerminalsRegistry),
		};
		// The reader of the attachment now, if a list reads the rows.
		let reader: Reader | undefined;
		return {
			rows: self.ordered(async (observer: FollowObserver<MachineTerminalRow[]>, ctx) => {
				const attached = new Reader(reach, observer, ctx);
				const first = await attached.start();
				reader = attached;
				return {
					value: first,
					detach: () => {
						attached.stop();
						if (reader === attached) reader = undefined;
					},
				};
			}),
			kill: async ({ kept }, ctx) => {
				await kill(reach, kept, ctx);
				await reader?.refresh();
				return null;
			},
		};
	});
	host.serve(
		MachineTerminals,
		({ workspace, machine }, _principal, _admitted, self) => {
			const source = self.get(KeptRows, { workspace, machine });
			return { terminals: self.list("terminals", source.rows).value, kill: (args, ctx) => source.kill(args, ctx) };
		},
		{ admit: admitUser },
	);
}

/** What a read reaches the machine through: the workspace and machine, the World, the keeper and the host. */
type Reach = {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly things: Reference<typeof Things>;
	readonly keep: RegistryValue<MachineKeep>;
	readonly running: RegistryValue<RunningTerminals>;
};

/** A change of the rows as the source tells it. */
type Told = Parameters<FollowObserver<MachineTerminalRow[]>["advance"]>[0];

/** How long after a read completes the machine is read again, while a list reads the rows. */
const REFRESH_MS = 5000;

/**
 * One attachment's reader: the machine read now, then `REFRESH_MS` after each completed read, one read at a time; a
 * change told as the splices of the rows before (`sortedSplices`, unchanged rows keeping their objects), a failure as
 * the source's failure, the read after it as the rows whole.
 */
class Reader {
	readonly #reach: Reach;
	readonly #observer: FollowObserver<MachineTerminalRow[]>;
	readonly #context: Context;
	#rows: MachineTerminalRow[] = [];
	#failed = false;
	#stopped = false;
	#timer: ReturnType<typeof setTimeout> | undefined;
	/** The read under way, if any. */
	#reading: Promise<void> | undefined;

	constructor(reach: Reach, observer: FollowObserver<MachineTerminalRow[]>, context: Context) {
		this.#reach = reach;
		this.#observer = observer;
		this.#context = context;
	}

	/** The first read's rows (its failure the attachment's), the next read scheduled. */
	async start(): Promise<MachineTerminalRow[]> {
		this.#rows = await readRows(this.#reach, this.#context);
		this.#schedule();
		return this.#rows;
	}

	/** Reads nothing more; a read under way tells nothing. */
	stop(): void {
		this.#stopped = true;
		clearTimeout(this.#timer);
	}

	/** Reads again once the read under way (if any) ended: a read that starts after this call. */
	async refresh(): Promise<void> {
		while (this.#reading !== undefined) await this.#reading;
		await this.#pass();
	}

	#schedule(): void {
		if (this.#stopped) return;
		clearTimeout(this.#timer);
		this.#timer = setTimeout(() => void this.#pass(), REFRESH_MS);
	}

	#pass(): Promise<void> {
		if (this.#stopped) return Promise.resolve();
		clearTimeout(this.#timer);
		const reading = this.#read().finally(() => {
			if (this.#reading === reading) this.#reading = undefined;
			this.#schedule();
		});
		this.#reading = reading;
		return reading;
	}

	async #read(): Promise<void> {
		const context = this.#context;
		let next: MachineTerminalRow[];
		try {
			next = await readRows(this.#reach, context);
		} catch (error) {
			if (this.#stopped || context.abortSignal?.aborted === true) return;
			this.#failed = true;
			this.#observer.advance({ kind: "failed", error }, context);
			return;
		}
		if (this.#stopped) return;
		// After a failure the rows come whole; else as the splices that make them (none: nothing to tell).
		const splices = this.#failed ? undefined : sortedSplices(this.#rows, next, MachineTerminalOrder);
		this.#failed = false;
		this.#rows = next;
		if (splices?.length === 0) return;
		const told: Told = { kind: "value", value: next, ops: splices ?? [["r", next]], retired: false };
		this.#observer.advance(told, context);
	}
}

/**
 * The machine's kept terminals of this Pi as rows, in their order: each matched to the row holding it, a session's
 * liveness read once per session. Refused when there is no live host, the machine can't be reached, or keeps no
 * terminals.
 */
async function readRows(reach: Reach, context: Context): Promise<MachineTerminalRow[]> {
	const host = liveHost(reach.running.value);
	const listed = await (await keptTerminals(reach, context)).list(host.scope);
	const owners = new Map<SessionId, Promise<KeptOwnerRow>>();
	const rows: MachineTerminalRow[] = [];
	for (const entry of listed) {
		const tag = tagOf(entry.tag);
		if (tag !== undefined) rows.push(await rowOf(reach, host, entry, tag, owners, context));
	}
	return rows.sort((a, b) => MachineTerminalOrder.compare(a, b));
}

/** `entry` as its row says, its owner read once per session and read (`owners`). */
async function rowOf(
	reach: Reach,
	host: TerminalHost,
	entry: KeptTerminal,
	tag: KeptTag,
	owners: Map<SessionId, Promise<KeptOwnerRow>>,
	context: Context,
): Promise<MachineTerminalRow> {
	const held = host.held(tag.terminal);
	const row = held !== undefined && held.row.kept === entry.id ? held.row : undefined;
	let owner: KeptOwnerRow = LOST;
	if (row !== undefined) {
		const known = owners.get(row.session) ?? sessionOwner(reach, row.session, context);
		owners.set(row.session, known);
		owner = await known;
	}
	const folder = row?.location.folder ?? tag.folder;
	return {
		kept: entry.id,
		owner,
		number: row?.number ?? tag.number,
		name: row?.name ?? tag.name,
		...(folder === undefined ? {} : { folder }),
		// The machine's milliseconds since the epoch: a time.
		startedAt: Math.max(0, Math.floor(entry.startedAt)) as MachineTerminalRow["startedAt"],
		exitCode: entry.exitCode,
	};
}

/** Session `session` as its row's owner: live while it is a workspace (as the server sees it). */
async function sessionOwner(reach: Reach, session: SessionId, context: Context): Promise<KeptOwnerRow> {
	const answer = await reach.things.answerOf(
		{ workspace: session, thing: session, callerKey: callerKey({ kind: "server" }) },
		context,
	);
	return { kind: "session", session, live: answer !== null };
}

/**
 * Kills kept terminal `kept`: a held one as its close does (refused while the program may still run, its row kept),
 * else on the machine alone (one already gone is no failure); refused when there is no live host, the machine can't be
 * reached or keeps no terminals.
 */
async function kill(reach: Reach, kept: string, context: Context): Promise<void> {
	const host = liveHost(reach.running.value);
	const terminals = await keptTerminals(reach, context);
	const entry = (await terminals.list(host.scope)).find(({ id }) => id === kept);
	const tag = entry === undefined ? undefined : tagOf(entry.tag);
	const held = tag === undefined ? undefined : host.held(tag.terminal);
	if (held !== undefined && held.row.kept === kept) return host.close(held);
	try {
		await terminals.close(host.scope, kept);
	} catch (error) {
		if (codeOf(error) !== "ENOENT") throw killRefused(reach.machine, error);
	}
}

/** The machine's kept terminals as the server reaches it from the workspace now; refused when it can't. */
async function keptTerminals(reach: Reach, context: Context): Promise<KeptTerminals> {
	const { things, keep, workspace, machine } = reach;
	let at: Awaited<ReturnType<typeof reachMachine>>;
	try {
		at = await reachMachine(things, keep.value, workspace, machine, context);
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		throw unreachable(machine, error);
	}
	if (at === undefined) throw unreachable(machine, undefined);
	if (at.terminals === undefined) throw noKeptTerminals(machine);
	return at.terminals;
}

/** A lost terminal's owner: one value. */
const LOST: KeptOwnerRow = { kind: "lost" };

/** The admission of a person the machine rule lets in: one value, so an unchanged one re-admits nobody. */
const ADMITTED: Admission<Record<string, never>> = allow({});

/** The denial of anyone but a person: a machine's Settings are people's. */
const NOT_A_PERSON: Admission<never> = deny("terminals: a machine's terminals are for people");

/**
 * `MachineTerminals`' admission: a person to whom the machine rule gives the machine in the workspace (Use), live;
 * else denied with the rule's message. An answer on a thing that is no machine is none.
 */
function admitUser(
	{ workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: MachineId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(NOT_A_PERSON);
	return self.derive([givesTo(self, workspace, caller)], ([answers]) => {
		// `machine` is the caller's text: an inherited property of the answers is no answer.
		const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
		const denial = machineDenial(machine, caller, answer?.implements === MachineV1.name ? answer : undefined);
		return denial === undefined ? ADMITTED : deny(denial.text, denial.message);
	});
}
