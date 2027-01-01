// The environments plugin's contract for server code (`@earendil-works/pi-roam/v1/server/environments`, target §7, §14).
// The machine rule (`MachineRules`) says who may use a machine; other plugins ask it, none has a copy.
//
// The keeper keeps one connection per machine, shared by every caller and closed only by the keeper. A machine's HTTP
// requests leave from it through the same host (`MachineHost.fetch`). A connection never enters the machine interface:
// a remote reference carries data, not handles.

import {
	appendedPath,
	BACKGROUND_CONTEXT,
	type Caller,
	type Context,
	type Ctx,
	callerKeyOf,
	type FolderPath,
	idOf,
	type KindName,
	type MessageData,
	type PiRoamPrincipal,
	type Reference,
	type Self,
	type Static,
	type ThingId,
	type Watchable,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import type {
	AttachTerminalOptions,
	ExecutionEnv,
	givesTo,
	KeptTerminal,
	RemoteTerminal,
	Requirement,
	TerminalOptions,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { Machine, type MachineFetch, type MachineId, type MachineStatus } from "./contract.ts";
import { MachineKeeper } from "./own.server.ts";
import { environmentsPlugin } from "./plugin.ts";

export { keptTerminals } from "./kept-terminals.ts";

/** Why the machine rule refuses a caller: the text for logs and agents, the message the person or agent reads. */
export type MachineDenial = { readonly text: string; readonly message: MessageData };

/**
 * What a caller may do on a machine at a place: use it (hands-on: its files, its terminals, sessions on it), only see
 * what it shows there (a person with Read), or nothing. The latter two with why the caller may not use it.
 */
export type MachineDecision =
	| { readonly kind: "use" }
	| { readonly kind: "read"; readonly denial: MachineDenial }
	| { readonly kind: "none"; readonly denial: MachineDenial };

/** Who asks for which machine, and the place they ask at. */
export type MachineAt = { readonly workspace: WorkspaceId; readonly machine: ThingId; readonly caller: Caller };

/**
 * The machine rule: who may use a machine. A person needs Use, an agent Work, the server (trusted code) always may.
 * These are the running plugin's functions, whatever plugin asks.
 */
export type MachineRules = {
	/** What `caller` may do on `machine` at `workspace`, asked now; nothing on a thing that is no machine. */
	decide(at: MachineAt, ctx: Ctx): Promise<MachineDecision>;
	/** The same out of `given`, `givesTo`'s value for `caller` at the place, for an admission that follows it. */
	decideIn(of: { readonly given: Given; readonly machine: string; readonly caller: Caller }): MachineDecision;
	/** Throws `forbidden`, in words for the person or agent, unless `caller` may use `machine` at `workspace` now. */
	check(at: MachineAt, ctx: Ctx): Promise<void>;
	/**
	 * What must still hold when a make commits (`making`'s `requires`) for `caller` to use `machine` then: none for the
	 * server.
	 */
	requirements(at: MachineAt): readonly Requirement[];
};

/** What a place gives a caller, by thing: `givesTo`'s value. */
type Given = ReturnType<typeof givesTo>["value"];

/**
 * The machine rule for other plugins' server code (see the type): `self.registry(MachineRules)` in an object or an
 * admission, `ctx.registry(MachineRules)` in a call. Read `.value` at each use: a function kept from it is the old one
 * once this plugin is updated. Without this plugin it is not there, and nobody may use a machine.
 * Work that has only a `Context` (a watcher, a timer) asks in `host.root(…)`, which gives a `Ctx`.
 */
export const MachineRules = environmentsPlugin.registry<never, MachineRules>("machine-rules", { version: 1 });

/**
 * A machine's host: its files and commands, and Pi's own data folder (`hidden`). Valid until the keeper
 * drops its connection (a closed pi-env connection never works again): reach the machine again for each use, never
 * keep a host.
 */
export type MachineHost = {
	readonly env: ExecutionEnv;
	/**
	 * The folder `~` names on the machine, a full path: the home of the account its connection runs as, as its kind's
	 * connector knows it (This device's: the server option `home`).
	 */
	readonly home: FolderPath;
	/**
	 * Full paths, resolved: Pi's own data folder, where no plugin may put its own data (the backup's folder target).
	 * Files browses it like any other folder.
	 */
	readonly hidden: readonly string[];
	/** The machine's operating system, as its commands and paths need it: its kind's connector knows it. */
	readonly platform: MachinePlatform;
	/**
	 * The machine's uploads folder, a full path (one folder per session below it, made when needed): Pi's uploads folder
	 * where the machine's system puts it (pi-env's `envPathsOn` for This device, `remoteUploadsDir` from its daemon's
	 * `hello` elsewhere).
	 */
	readonly uploads: string;
	/**
	 * HTTP requests leaving from the machine (`MachineFetch`): This device's plain fetch; through pi-env's `http` mode
	 * on its connection elsewhere (pi-env's `connectionFetch`). Bound to the connection: a dropped one refuses them.
	 */
	readonly fetch: MachineFetch;
	/**
	 * The machine's kept terminals, through its pi-env connection (`keptTerminals`); absent where it has none (This
	 * device on Node without a daemon). A kept terminal's program outlives the connection that started it.
	 */
	readonly terminals?: KeptTerminals;
};

/**
 * Kept terminals on one machine (pi-env's `openTerminal` with `keep`, `attachTerminal`, `listTerminals`,
 * `closeTerminal`), bound to its connection: a program runs on in its holder on the machine when the connection ends,
 * and a later connection lists it and attaches to it. `scope` keeps one Pi's terminals apart from another's on the
 * same machine.
 */
export type KeptTerminals = {
	/**
	 * Starts a program in a new terminal, attached; kept with `options.keep` (its scope and tag). Refused
	 * (`not_supported`) by a daemon that can't keep terminals.
	 */
	readonly open: (options: TerminalOptions) => Promise<RemoteTerminal>;
	/** Attaches to kept terminal `options.id` from output offset `options.from`; refused (`ENOENT`) for one gone. */
	readonly attach: (options: AttachTerminalOptions) => Promise<RemoteTerminal>;
	/** The kept terminals of `scope`, oldest first, running or ended (until closed). */
	readonly list: (scope: string) => Promise<readonly KeptTerminal[]>;
	/** Kills kept terminal `id` of `scope` and forgets it; refused (`ENOENT`) for one gone. */
	readonly close: (scope: string, id: string) => Promise<void>;
};

/** A machine's operating system family: POSIX (macOS, Linux, Android: `/bin/sh`, `/` paths) or Windows. */
export type MachinePlatform = "posix" | "windows";

/**
 * The folder a machine's scratch folders go in (`machineScratch`), a full path in its spelling: `scratch` beside its
 * uploads folder (`MachineHost.uploads`), in Pi's data family folder where the machine's system puts it.
 */
export function scratchRootOf(host: Pick<MachineHost, "uploads">): string {
	// The uploads folder is a full path in its machine's spelling, so it has rules to join by.
	return appendedPath(host.uploads, "../scratch")!;
}

/** A machine's open connection as its kind's connector made it: the host callers use, and its end. */
export type MachineConnection = {
	readonly host: MachineHost;
	/** Ends the connection (its daemon, its `ssh` process); called once, by the keeper only. */
	close(): void;
};

/** A machine kind's connector: its kind, and how to connect one machine thing of it. */
export type MachineConnector = {
	readonly kind: KindName;
	/**
	 * Connects machine `machine`, ready to use (a pi-env connection has answered `hello`); rejects when it can't be
	 * reached now. The keeper calls it, under a context no caller cancels.
	 */
	connect(machine: MachineId, context: Context): Promise<MachineConnection>;
};

/** The machine kinds' connectors, by kind: each machine kind's server facet contributes its own. */
export const MachineHosts = environmentsPlugin.registry<MachineConnector, ReadonlyMap<KindName, MachineConnector>>(
	"hosts",
	// A connector's host has `home`, `fetch` and `uploads`.
	{ version: 1 },
);

/** The keeper's side for server code: a machine's kept host, and its status as the keeper last saw it. */
export type MachineKeep = {
	/**
	 * Machine `machine`'s host, kept for every caller (connected at the first reach, through the connector of `kind`):
	 * none when `kind` has no connector. Rejects when the connect fails, or when the connection was dropped while this
	 * call waited (`machineGone`, `reconnectMachine`, its kind's connector changed); a caller's abort ends only its
	 * wait. The host is valid until its connection is dropped: reach again for each use, never keep it.
	 */
	reach(machine: MachineId, kind: KindName, context: Context): Promise<MachineHost | undefined>;
	/** Machine `machine`'s status: `unavailable` after a failed connect until one succeeds, else `ready`. */
	status(machine: MachineId): Static<typeof MachineStatus>;
};

/** The keeper's one contribution (`keeper.ts`): a new value at each change of a machine's status. */
export const MachineConnections = environmentsPlugin.registry<MachineKeep, MachineKeep>("connections", {
	// A reached host has `home`, `fetch` and `uploads`.
	version: 1,
});

/**
 * The host of machine `machine` as the server reaches it in `workspace`, through the keeper (`keep`, the value of
 * `MachineConnections`): none when it isn't there, is no machine, or its kind has no connector; a failed connect
 * rejects. The kind comes from the server's answer there, never from a caller.
 */
export async function reachMachine(
	things: Reference<typeof Things>,
	keep: MachineKeep,
	workspace: WorkspaceId,
	machine: ThingId,
	context: Context,
): Promise<MachineHost | undefined> {
	const answer = await things.answerOf(
		{ workspace, thing: machine, callerKey: callerKeyOf({ kind: "server" }) },
		context,
	);
	if (answer === null) return undefined;
	const id = idOf(Machine, { thing: machine, kind: answer.kind, implements: answer.implements });
	return id === undefined ? undefined : keep.reach(id, answer.kind, context);
}

/**
 * A fetch whose requests leave from machine `machine` as the server reaches it in `workspace` through the keeper (`keep`
 * answering `MachineConnections`' value now), reached again at each request (a host is valid only until its connection
 * is dropped): a request is refused when the machine isn't there; a request's own `signal` ends its reach too.
 */
export function machineFetch(
	things: Reference<typeof Things>,
	keep: () => MachineKeep,
	workspace: WorkspaceId,
	machine: ThingId,
): MachineFetch {
	return async (input, init) => {
		const signal = init?.signal ?? undefined;
		const context = signal ? withAbortSignal(signal, BACKGROUND_CONTEXT) : BACKGROUND_CONTEXT;
		const host = await reachMachine(things, keep(), workspace, machine, context);
		if (host === undefined) throw new Error(`environments: machine ${machine} can't be reached here`);
		return host.fetch(input, init);
	};
}

/**
 * Machine `machine`'s status as the keeper last saw it, live: what a machine kind's `implement` answers as `status`.
 * `self` is the kind's object's.
 */
export function machineStatus(
	self: Pick<Self, "registry" | "derive">,
	machine: MachineId,
): Watchable<Static<typeof MachineStatus>> {
	return self.derive([self.registry(MachineConnections)], ([keep]) => keep.status(machine));
}

/**
 * A new scratch folder named `name` on machine `machine` as the server reaches it in `workspace`: made empty in the
 * machine's scratch root (`scratchRootOf`), its parents with it, and answered placed; one already there is
 * taken as it is (a retried make). `null` when the machine isn't there, is no machine, or its kind has no connector;
 * a failed connect or a folder that can't be made rejects. For server code that has only a `ctx` (a workspace kind's
 * `making`).
 */
export async function machineScratch(
	workspace: WorkspaceId,
	machine: MachineId,
	name: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<FolderPath | null> {
	return (await ctx.get(MachineKeeper, {})).scratch({ workspace, machine, name }, ctx);
}

/**
 * `location` as typed (the harness's `LocationInput`) placed on its machine as the server reaches it in `workspace`:
 * its folder the machine's spelling (`placedFolder` on that machine), the one `Location` a writer stores; refused in
 * words when the machine isn't there or can't be reached, when the folder is missing, or when it is no folder. For
 * server code that has only a `ctx`; code with a machine's host calls `placedFolder(host.env, …)`. `context` (`ctx` by
 * default) is what the placement waits under: a caller's own cancellable one ends it early.
 */
export async function placedLocation(
	workspace: WorkspaceId,
	{ machine, folder }: { readonly machine: MachineId; readonly folder: string },
	ctx: Ctx<PiRoamPrincipal>,
	context: Context = ctx,
): Promise<{ machine: MachineId; folder: FolderPath }> {
	return {
		machine,
		folder: await (await ctx.get(MachineKeeper, {})).place({ workspace, machine, path: folder }, context),
	};
}

/**
 * What every machine kind's `deleted` calls (an author rule: nothing checks a kind that forgets it): closes the
 * machine's kept connection and forgets its status. Nothing happens for a machine with none.
 */
export async function machineGone(machine: MachineId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	await (await ctx.get(MachineKeeper, {})).forget({ machine }, ctx);
}

/**
 * What a machine kind calls after a change of its data that needs a new connection (an SSH host's new address): the
 * kept connection closes, and the next reach connects anew. Nothing happens for a machine with none.
 */
export async function reconnectMachine(machine: MachineId, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	await (await ctx.get(MachineKeeper, {})).reconnect({ machine }, ctx);
}
