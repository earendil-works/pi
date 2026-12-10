// `MachineTerminals { workspace, machine }` on the server: this Pi's kept terminals on one machine, for its Settings.
// Admitted by the machine rule for a person (Use there, live), as Files is. The list is the machine's own
// (`listTerminals` of this Pi's scope), read when the object activates and again every `REFRESH_MS` while it is held
// (one request to the machine per held object and period: the Settings page holds it only while it shows), and right
// after a kill. Each kept terminal is matched to the row holding it through its tag (`kept-tag.ts`): a session's,
// named as the caller may see the session and live while the session is a workspace, or lost when no row holds it. A
// kill ends a session's terminal at once as a forced close does (`TerminalHost.close`: program killed, row removed; the
// page asks first); a lost one only on the machine.

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Context,
	constant,
	deny,
	type FacetHost,
	type P4Principal,
	type Reference,
	type RegistryValue,
	reportError,
	type SessionId,
	type Watchable,
	type WorkspaceId,
	type Writable,
} from "@earendil-works/p4/v1";
import { type MachineId, MachineV1 } from "@earendil-works/p4/v1/environments";
import { callerKey, callerOfPrincipal, givesTo, type KeptTerminal, Things } from "@earendil-works/p4/v1/server";
import {
	type KeptTerminals,
	MachineConnections,
	type MachineKeep,
	machineDenial,
	reachMachine,
} from "@earendil-works/p4/v1/server/environments";
import { type KeptOwnerRow, type MachineTerminalRow, MachineTerminals } from "./contract.ts";
import { codeOf, type RunningTerminals, RunningTerminalsRegistry, type TerminalHost } from "./host.ts";
import { type KeptTag, tagOf } from "./kept-tag.ts";

/** Serves `MachineTerminals` on `host`: for a person with Use on the machine in the workspace. */
export function serveMachineTerminals(host: FacetHost<P4Principal>): void {
	host.serve(
		MachineTerminals,
		({ workspace, machine }, principal, _admitted, self) => {
			const listing = new Listing(
				{ workspace, machine, principal },
				self.get(Things, {}),
				self.registry(MachineConnections),
				self.registry(RunningTerminalsRegistry),
				self.writable<readonly MachineTerminalRow[]>(NONE),
			);
			self.open(
				async (context) => {
					await listing.start(context);
					return listing;
				},
				(opened) => opened.stop(),
			);
			return {
				terminals: self.derive([listing.rows], ([rows]) => [...rows]),
				kill: async ({ kept }, ctx) => {
					await listing.kill(kept, ctx);
					return null;
				},
			};
		},
		{ admit: admitUser },
	);
}

/** No kept terminals: one value. */
const NONE: readonly MachineTerminalRow[] = [];

/** How often a held list is read again from the machine. */
const REFRESH_MS = 5000;

/** Whose list it is: the workspace the machine is reached from, the machine, and the person reading. */
type ListingOf = { readonly workspace: WorkspaceId; readonly machine: MachineId; readonly principal: P4Principal };

/** One held list of a machine's kept terminals: read now, again every `REFRESH_MS`, and after a kill. */
class Listing {
	readonly #of: ListingOf;
	readonly #things: Reference<typeof Things>;
	readonly #keep: RegistryValue<MachineKeep>;
	readonly #running: RegistryValue<RunningTerminals>;
	readonly rows: Writable<readonly MachineTerminalRow[]>;
	#timer: ReturnType<typeof setInterval> | undefined;
	#context: Context | undefined;

	constructor(
		of: ListingOf,
		things: Reference<typeof Things>,
		keep: RegistryValue<MachineKeep>,
		running: RegistryValue<RunningTerminals>,
		rows: Writable<readonly MachineTerminalRow[]>,
	) {
		this.#of = of;
		this.#things = things;
		this.#keep = keep;
		this.#running = running;
		this.rows = rows;
	}

	/** Reads the list once, then every `REFRESH_MS` under `context` (the object's life). */
	async start(context: Context): Promise<void> {
		this.#context = context;
		await this.#refresh(context);
		this.#timer = setInterval(() => {
			this.#refresh(context).catch((error: unknown) => {
				// The object's end cuts a read under way: no failure.
				if (context.abortSignal?.aborted !== true)
					reportError("terminals: listing a machine's terminals", error, context);
			});
		}, REFRESH_MS);
	}

	/** Stops reading. */
	stop(): void {
		clearInterval(this.#timer);
	}

	/** Kills kept terminal `kept`: a held one as its close does, else on the machine alone; then reads the list. */
	async kill(kept: string, context: Context): Promise<void> {
		const host = this.#host();
		const terminals = await this.#terminals(context);
		if (host === undefined || terminals === undefined) return;
		const entry = (await terminals.list(host.scope)).find(({ id }) => id === kept);
		const tag = entry === undefined ? undefined : tagOf(entry.tag);
		const held = tag === undefined ? undefined : host.held(tag.terminal);
		if (held !== undefined && held.row.kept === kept) await host.close(held);
		else {
			try {
				await terminals.close(host.scope, kept);
			} catch (error) {
				if (codeOf(error) !== "ENOENT") throw error;
			}
		}
		await this.#refresh(this.#context ?? context);
	}

	/**
	 * Reads the machine's list into `rows`. A machine that can't be reached now, or the host restarting, keeps the
	 * last rows: the next period reads again.
	 */
	async #refresh(context: Context): Promise<void> {
		const host = this.#host();
		if (host === undefined) return;
		let listed: readonly KeptTerminal[];
		try {
			const terminals = await this.#terminals(context);
			listed = terminals === undefined ? [] : await terminals.list(host.scope);
		} catch {
			return;
		}
		const owners = new Map<SessionId, Promise<KeptOwnerRow>>();
		const rows: MachineTerminalRow[] = [];
		for (const entry of listed) {
			const tag = tagOf(entry.tag);
			if (tag !== undefined) rows.push(await this.#row(host, entry, tag, owners, context));
		}
		// The object ended while the machine answered: its writable with it.
		if (this.#context?.abortSignal?.aborted !== true) this.rows.set(rows);
	}

	/** `entry` as its row says, its owner read once per session and refresh (`owners`). */
	async #row(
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
			const known = owners.get(row.session) ?? this.#sessionOwner(row.session, context);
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

	/** Session `session` as its row's owner: named as the caller sees it (else `""`), live while it is a workspace. */
	async #sessionOwner(session: SessionId, context: Context): Promise<KeptOwnerRow> {
		const ask = (key: ReturnType<typeof callerKey>) =>
			this.#things.answerOf({ workspace: session, thing: session, callerKey: key }, context);
		const [seen, live] = await Promise.all([ask(callerKey(this.#of.principal)), ask(callerKey({ kind: "server" }))]);
		return { kind: "session", session, name: seen?.name ?? "", live: live !== null };
	}

	/** The machine's kept terminals as the server reaches it from the workspace now; none without a daemon. */
	async #terminals(context: Context): Promise<KeptTerminals | undefined> {
		const { workspace, machine } = this.#of;
		return (await reachMachine(this.#things, this.#keep.value, workspace, machine, context))?.terminals;
	}

	#host(): TerminalHost | undefined {
		const running = this.#running.value;
		return running.kind === "live" ? running.host : undefined;
	}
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
