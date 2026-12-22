// This device's pi-env agent (`RadiusDeviceAgent`, server code of this plugin only): the one agent of the computer's
// user, which makes This device one of the owner's machines at Radius. The machine holds its state, not Pi's store:
// what shows is what `pi-env status` reports (`agent-cli.ts`), judged against the Pi's sign-in, so every Pi of the user
// on this computer sees the same agent and a Pi restored elsewhere claims none.
//
// An owner turns it on (an enrollment code from Radius, then `pi-env install` with it, recorded as a Pi's) and off
// (`pi-env uninstall`, which unregisters with the agent's own grant; when that fails, the Pi's sign-in removes it at
// Radius and the agent is uninstalled keeping no registration). An agent installed by hand with the Pi's account is
// adopted: shown on, updated, and removed by Off alike. One of another account or gateway is replaced only on an
// owner's word. Its own rules: once it reads on after the server started, an agent whose version differs from the
// daemon's is installed again (pi-env keeps a newer binary itself), so app updates reach it; an agent of the Pi's
// account that Radius revoked and this server's manager runs is uninstalled. Neither rule touches another account's
// agent. The agent is read at the start, after each change, at each sync pass, and every few seconds while it connects
// (`settle`); its commands run one at a time.
//
// This server enrolls the agent under its own manager (`PI_ROAM_APP_ID`'s app, else the `pi-roam` command). It takes
// over an agent another manager runs only on an owner's word (`manage`): the manager before then stops its service.

import {
	type Context,
	epochNow,
	type FacetHost,
	method,
	type NativeWatchable,
	nul,
	obj,
	type PiRoamPrincipal,
	type Problem,
	type Reference,
	reportError,
	sleep,
	str,
	union,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import { piEnvDaemons, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import {
	type AgentCli,
	type AgentStatus,
	agentCli,
	type DeviceManager,
	MANAGED_BY_APP,
	MANAGED_BY_COMMAND,
	managedByOf,
} from "./agent-cli.ts";
import { RadiusAccess, type RadiusAccessValue } from "./contract.server.ts";
import { type AgentManager, type AgentRelay, type AgentService, DeviceAgent } from "./contract.ts";
import { messages } from "./messages.ts";
import { radiusPlugin } from "./plugin.ts";
import { problemOf, radiusError } from "./problems.ts";
import { Queue } from "./queue.ts";
import { RadiusApi } from "./radius-api.ts";

/**
 * This device's agent: how it stands (`device`), the server id it is enrolled with (`server`, `null`: none), `read` (it
 * read now, answering that server id: the sync's question at each pass), `enable`, `disable`, `replace` and `manage`
 * (see the file's head; each answers once the agent was read again after it). No caller is checked: the Radius thing
 * and This device's Settings admit owners only.
 */
export const RadiusDeviceAgent = radiusPlugin.local("device-agent", {
	version: 2,
	params: {},
	members: {
		device: DeviceAgent,
		server: union([str(), nul()]),
		read: method(obj({}), union([str(), nul()])),
		enable: method(obj({})),
		disable: method(obj({})),
		replace: method(obj({})),
		manage: method(obj({})),
	},
});

/**
 * The agent as last read: not yet, none to read (no daemon for this computer, or Windows), its status (`appOff`: the
 * app's service unloaded for longer than an agent gets to connect), or why reading it failed (with the server id the
 * read before knew: a failed read must not make the sync take This device's agent for a Radius machine and make it
 * again).
 */
export type AgentRead =
	| { readonly kind: "reading" }
	| { readonly kind: "none" }
	| { readonly kind: "read"; readonly status: AgentStatus; readonly appOff: boolean }
	| { readonly kind: "failed"; readonly problem: Problem; readonly server: string | null };

/** Not read yet. */
const READING: AgentRead = { kind: "reading" };

/** Serves `RadiusDeviceAgent` on `host`. */
export function serveDeviceAgent(host: FacetHost<PiRoamPrincipal>): void {
	const manager = managerOf(process.env.PI_ROAM_APP_ID, process.env.PI_ROAM_APP_NAME);
	host.serve(RadiusDeviceAgent, (_params, self) => {
		const access = self.registry(RadiusAccess);
		const runtime = self.registry(ServerRuntime);
		const read = self.writable<AgentRead>(READING);
		const notes = self.writable<string[]>([]);
		const agent = new DeviceAgentControl({
			cli: localCli(manager),
			manager,
			access,
			api: self.get(RadiusApi, {}),
			name: () => runtime.value.machine.hostname,
			read,
			notes,
			settleMs: SETTLE_MS,
			clock: epochNow,
		});
		const state = self.derive([read, notes, access], ([last, kept, now]) => stateOf(last, kept, now, manager));
		self.onLive(async (ctx) => {
			await agent.read(ctx);
		});
		// Its first reading on since the start: the update rule (a failure is reported, never retried before a restart).
		self.on(state, async ({ value }, ctx) => {
			if (value.kind !== "on") return;
			// An agent just started reaches the relay within seconds: read until it says how that went, so the row does not
			// show "Connecting…" until the next sync pass.
			if (value.relay === "connecting" || value.relay === "unknown") void agent.settle(ctx);
			await agent.upgradeOnce(ctx);
		});
		return {
			device: state,
			server: self.derive([read], ([last]) => serverOf(last)),
			read: (_args, ctx) => agent.read(ctx),
			enable: async (_args, ctx) => {
				await agent.enable(ctx);
				return null;
			},
			disable: async (_args, ctx) => {
				await agent.disable(ctx);
				return null;
			},
			replace: async (_args, ctx) => {
				await agent.replace(ctx);
				return null;
			},
			manage: async (_args, ctx) => {
				await agent.manage(ctx);
				return null;
			},
		};
	});
}

const COMMAND: DeviceManager = { kind: "command" };

/**
 * The manager of a server the app `appId` named `name` started (`PI_ROAM_APP_ID`, `PI_ROAM_APP_NAME`, both or neither);
 * neither: the `pi-roam` command's.
 */
function managerOf(appId: string | undefined, name: string | undefined): DeviceManager {
	if (appId === undefined && name === undefined) return COMMAND;
	if (appId === undefined || appId === "" || name === undefined || name === "") {
		throw new Error("radius: a server an app starts needs both PI_ROAM_APP_ID and PI_ROAM_APP_NAME");
	}
	return { kind: "app", app: appId, name };
}

/**
 * This computer's agent commands: none on Windows (its service, a scheduled task, is not validated yet) or where
 * Pi Roam finds no daemon for this computer.
 */
function localCli(manager: DeviceManager): AgentCli | undefined {
	if (process.platform === "win32") return undefined;
	const daemon = piEnvDaemons().local;
	return daemon === undefined ? undefined : agentCli(daemon, manager);
}

/** How long the agent is given between two reads while it connects (`settle`). */
const SETTLE_MS = 2_000;

/**
 * What the agent's rules work with: its commands (`undefined`: none on this computer), the Pi's Radius access, Radius's
 * API (an enrollment code, a removal with the Pi's sign-in), the name the agent gets at Radius, the agent as last read,
 * the notes of the last install, and the wait between two reads while it connects.
 */
export type DeviceAgentParts = {
	readonly cli: AgentCli | undefined;
	readonly manager: DeviceManager;
	readonly access: NativeWatchable<RadiusAccessValue | undefined>;
	readonly api: Pick<Reference<typeof RadiusApi>, "enroll" | "remove">;
	readonly name: () => string;
	readonly read: Writable<AgentRead>;
	readonly notes: Writable<string[]>;
	readonly settleMs: number;
	readonly clock: () => number;
};

/** How many reads `settle` gives an agent to connect: half a minute at its pace; the sync pass reads on after it. */
const SETTLE_READS = 15;

/** The agent's rules, one object per `RadiusDeviceAgent` object: see the file's head. */
export class DeviceAgentControl {
	readonly #parts: DeviceAgentParts;
	// Its commands, one at a time: a read waits for an install under way, so it sees what the install made.
	readonly #line = new Queue();
	/** Whether the update rule ran since the object started. */
	#upgraded = false;
	/** Whether `settle` reads already. */
	#settling = false;
	/** Since when the app's service is unloaded, for which enrollment and manager (`undefined`: it isn't). */
	#unloaded: { readonly since: number; readonly server: string | null; readonly managedBy: string | null } | undefined;

	constructor(parts: DeviceAgentParts) {
		this.#parts = parts;
	}

	/** Reads the agent now: the server id it is enrolled with, `null` when none. */
	async read(context: Context): Promise<string | null> {
		await this.#line.run(() => this.#look(context));
		return serverOf(this.#parts.read.value);
	}

	/** Adds This device to Radius with the Pi's account: refused unless the agent is off or was revoked. */
	enable(context: Context): Promise<void> {
		return this.#line.run(async () => {
			const now = await this.#now(context);
			if (now.kind === "on") return;
			if (now.kind !== "off" && now.kind !== "revoked") throw refusal(now);
			await this.#enroll(context);
		});
	}

	/**
	 * Removes This device from Radius: the agent unregisters itself and goes; when it can't (offline, revoked), the Pi's
	 * sign-in removes it at Radius and the agent goes keeping no registration. One Radius revoked (left installed when it
	 * was installed by hand) only goes, Radius has no registration of it any more. Refused unless it is on or revoked, and
	 * for one another manager runs: that manager turns it off.
	 */
	disable(context: Context): Promise<void> {
		return this.#line.run(async () => {
			const now = await this.#now(context);
			if (now.kind === "off") return;
			if (now.kind === "revoked") {
				if (!now.removable) throw refusal(now);
				await this.#cli().uninstall("keep", context);
				this.#parts.notes.set([]);
				return this.#look(context);
			}
			const read = this.#parts.read.value;
			if (now.kind !== "on" || read.kind !== "read" || read.status.serverId === null || managedElsewhere(now)) {
				throw refusal(now);
			}
			const server = read.status.serverId;
			const cli = this.#cli();
			try {
				await cli.uninstall("unregister", context);
			} catch (error) {
				if (context.abortSignal?.aborted === true) throw error;
				await this.#parts.api.remove({ server }, context);
				await cli.uninstall("keep", context);
			}
			this.#parts.notes.set([]);
			await this.#look(context);
		});
	}

	/**
	 * Replaces an agent of another account or gateway with one of the Pi's account: it unregisters where it can and goes,
	 * then This device is added. Refused unless the agent is another's.
	 */
	replace(context: Context): Promise<void> {
		return this.#line.run(async () => {
			const now = await this.#now(context);
			if (now.kind !== "other") throw refusal(now);
			await this.#cli().uninstall("tryUnregister", context);
			await this.#enroll(context);
		});
	}

	/** Lets this server's app run the agent, keeping its enrollment; refused on a server no app started. */
	manage(context: Context): Promise<void> {
		return this.#line.run(async () => {
			const { manager, notes } = this.#parts;
			if (manager.kind !== "app") throw radiusError(messages.message("deviceChanged"), "no app started this Pi");
			const now = await this.#now(context);
			if (now.kind !== "on") throw refusal(now);
			if (now.manager.kind !== "other") return;
			notes.set((await this.#cli().manage(context)).notes);
			await this.#look(context);
		});
	}

	/**
	 * Reads the agent every `settleMs`, at most `SETTLE_READS` times, while it is on and its relay says nothing yet or
	 * that it connects; one at a time. A failure is reported.
	 */
	async settle(context: Context): Promise<void> {
		if (this.#settling) return;
		this.#settling = true;
		try {
			for (let left = SETTLE_READS; left > 0; left--) {
				await sleep(this.#parts.settleMs, context);
				await this.read(context);
				const now = this.#state();
				if (now.kind !== "on" || (now.relay !== "connecting" && now.relay !== "unknown")) return;
			}
		} catch (error) {
			if (context.abortSignal?.aborted !== true) reportError("radius: reading This device's agent", error, context);
		} finally {
			this.#settling = false;
		}
	}

	/**
	 * The update rule, once per object: the agent, on, is installed again from this daemon when its version differs
	 * (pi-env keeps a newer installed binary). A failure is reported.
	 */
	async upgradeOnce(context: Context): Promise<void> {
		if (this.#upgraded) return;
		this.#upgraded = true;
		await this.#line
			.run(async () => {
				const now = await this.#now(context);
				const read = this.#parts.read.value;
				if (now.kind !== "on" || read.kind !== "read") return;
				const cli = this.#cli();
				if (read.status.version === (await cli.version(context))) return;
				this.#parts.notes.set((await cli.upgrade(context)).notes);
				await this.#look(context);
			})
			.catch((error: unknown) => {
				if (context.abortSignal?.aborted !== true)
					reportError("radius: updating This device's agent", error, context);
			});
	}

	/** Reads the agent now, then how it stands. */
	async #now(context: Context): Promise<DeviceAgent> {
		await this.#look(context);
		return this.#state();
	}

	/** How the agent stands, as last read. */
	#state(): DeviceAgent {
		const { read, notes, access, manager } = this.#parts;
		return stateOf(read.value, notes.value, access.value, manager);
	}

	/**
	 * Reads the agent into `read`; one of the Pi's account Radius revoked that this server's manager runs is uninstalled
	 * first, keeping no registration (Radius has none any more), and reads off. Another manager's or account's is never
	 * touched: its own server cleans it up. A failure is kept as the read; a cancelled one rejects.
	 */
	async #look(context: Context): Promise<void> {
		const { cli, read, notes, access, manager } = this.#parts;
		if (cli === undefined) return read.set({ kind: "none" });
		try {
			let status = await cli.status(context);
			const now = access.value;
			if (
				now !== undefined &&
				isOwn(status, now) &&
				isRevoked(status) &&
				status.managedBy === managedByOf(manager)
			) {
				await cli.uninstall("keep", context);
				notes.set([]);
				status = await cli.status(context);
			}
			read.set({ kind: "read", status, appOff: this.#appOff(status) });
		} catch (error) {
			if (context.abortSignal?.aborted === true) throw error;
			const problem = problemOf(error, messages.message("deviceFailed"));
			read.set({ kind: "failed", problem, server: serverOf(read.value) });
		}
	}

	/**
	 * Whether the app's service has stayed unloaded (its background item off) longer than `settle` gives an agent to
	 * connect: right after an enrollment the app loads it within seconds, so no hint flashes meanwhile.
	 */
	#appOff(status: AgentStatus): boolean {
		if (status.service?.kind !== "app" || status.service.state !== "not_installed") {
			this.#unloaded = undefined;
			return false;
		}
		const now = this.#parts.clock();
		const { serverId: server, managedBy } = status;
		// A new enrollment or manager is loaded anew by the app: it gets its own time to connect.
		if (this.#unloaded === undefined || this.#unloaded.server !== server || this.#unloaded.managedBy !== managedBy) {
			this.#unloaded = { since: now, server, managedBy };
		}
		return now - this.#unloaded.since >= this.#parts.settleMs * SETTLE_READS;
	}

	/**
	 * Enrolls the agent with a fresh code of the Pi's account, named as this device, then reads it. Refused when the Pi
	 * is signed out, or signs in again while the code is asked for (the code would be the account before's).
	 */
	async #enroll(context: Context): Promise<void> {
		const access = this.#parts.access.value;
		if (access === undefined) throw radiusError(messages.message("notSignedIn"), "");
		const name = this.#parts.name();
		const { code } = await this.#parts.api.enroll({ name }, context);
		if (this.#parts.access.value !== access) throw radiusError(messages.message("signedInAgain"), "");
		const installed = await this.#cli().enroll({ code, gateway: access.gateway, name }, context);
		this.#parts.notes.set(installed.notes);
		await this.#look(context);
	}

	/** The agent's commands, there whenever the agent read as anything but unavailable for the platform. */
	#cli(): AgentCli {
		const { cli } = this.#parts;
		if (cli === undefined) throw radiusError(messages.message("deviceChanged"), "no pi-env daemon on this computer");
		return cli;
	}
}

/** The server id agent `read` is enrolled with (after a failed read, the one known before); `null` when none. */
function serverOf(read: AgentRead): string | null {
	switch (read.kind) {
		case "read":
			return read.status.enrolled ? read.status.serverId : null;
		case "failed":
			return read.server;
		default:
			return null;
	}
}

/** Whether another manager than this server's runs agent `now` (on): installed by hand is none. */
function managedElsewhere(now: Extract<DeviceAgent, { kind: "on" }>): boolean {
	return now.manager.kind === "other" && now.manager.by.kind !== "hand";
}

/** Whether Radius revoked agent `status` (its relay says so). */
function isRevoked(status: AgentStatus): boolean {
	return status.enrolled && status.relay?.relay === "revoked";
}

/**
 * How the agent stands, read as `read`, with the notes of the last install `notes`, for the Pi's access `access` and
 * this server's `manager`.
 */
export function stateOf(
	read: AgentRead,
	notes: string[],
	access: RadiusAccessValue | undefined,
	manager: DeviceManager,
): DeviceAgent {
	switch (read.kind) {
		case "reading":
			return READING_STATE;
		case "none":
			return NO_PLATFORM;
		case "failed":
			return { kind: "failed", problem: read.problem };
		case "read":
			break;
	}
	const { status } = read;
	if (access === undefined) return SIGNED_OUT;
	if (!status.enrolled) return OFF;
	if (!isOwn(status, access)) return { kind: "other", gateway: status.gateway, name: status.name };
	if (isRevoked(status)) return { kind: "revoked", managedBy: status.managedBy, removable: status.managedBy === null };
	return {
		kind: "on",
		managedBy: status.managedBy,
		version: status.version,
		service: serviceOf(status),
		relay: relayOf(status),
		notes,
		manager: judged(status.managedBy, read.appOff, manager),
	};
}

const THIS: AgentManager = { kind: "this" };

/** An `on` agent managed by `managedBy` against this server's `manager`, its app's service off when `appOff`. */
function judged(managedBy: string | null, appOff: boolean, manager: DeviceManager): AgentManager {
	if (managedBy !== managedByOf(manager)) {
		return { kind: "other", by: byOf(managedBy), handOver: manager.kind === "app" ? { name: manager.name } : null };
	}
	return manager.kind === "app" && appOff ? { kind: "loginItemOff", app: { name: manager.name } } : THIS;
}

/** Who `managedBy` names, for the page: an app by its bundle id, another manager by pi-env's name for it. */
function byOf(managedBy: string | null): Extract<AgentManager, { kind: "other" }>["by"] {
	if (managedBy === null) return { kind: "hand" };
	if (managedBy === MANAGED_BY_COMMAND) return { kind: "command" };
	const name = managedBy.startsWith(MANAGED_BY_APP) ? managedBy.slice(MANAGED_BY_APP.length) : managedBy;
	return { kind: "named", name };
}

const READING_STATE: DeviceAgent = { kind: "reading" };
const NO_PLATFORM: DeviceAgent = { kind: "unavailable", why: "platform" };
const SIGNED_OUT: DeviceAgent = { kind: "unavailable", why: "signedOut" };
const OFF: DeviceAgent = { kind: "off" };

/** Whether agent `status` is enrolled with `access`'s gateway, organization and principal. */
function isOwn(status: AgentStatus, access: RadiusAccessValue): boolean {
	return (
		status.gateway !== null &&
		originOf(status.gateway) === originOf(access.gateway) &&
		status.organizationId === access.organization &&
		status.principalId === access.principal
	);
}

/** `url`'s origin, so a trailing `/` or a default port never tells two gateways apart; `url` itself when it is none. */
function originOf(url: string): string {
	return URL.canParse(url) ? new URL(url).origin : url;
}

/** Agent `status`'s service as `DeviceAgent` names it (pi-env's words, wire input: one Pi doesn't know is `unknown`). */
function serviceOf(status: AgentStatus): AgentService {
	switch (status.service?.state) {
		case undefined:
		case "not_installed":
			return "none";
		case "running":
		case "stopped":
			return status.service.state;
		default:
			return "unknown";
	}
}

/**
 * Agent `status`'s relay as `DeviceAgent` names it: `connecting` for a running agent that reported nothing yet (it has
 * just started), `unknown` for a state Pi doesn't know (wire input).
 */
function relayOf(status: AgentStatus): AgentRelay {
	switch (status.relay?.relay) {
		case "connecting":
		case "connected":
		case "retrying":
		case "stopped":
			return status.relay.relay;
		case undefined:
			return status.service?.state === "running" ? "connecting" : "unknown";
		default:
			return "unknown";
	}
}

/** The refusal of a change the agent's state `now` doesn't allow. */
function refusal(now: DeviceAgent): Error {
	if (now.kind === "unavailable" && now.why === "signedOut") return radiusError(messages.message("notSignedIn"), "");
	return radiusError(messages.message("deviceChanged"), `This device's agent is ${now.kind}`);
}
