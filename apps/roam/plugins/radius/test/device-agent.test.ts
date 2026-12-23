// This device's agent's rules (`device-agent.ts`), on a scripted command line: how it stands (on with the Pi's gateway,
// organization and principal, adopted when installed by hand; another account's or gateway's; off; revoked; signed out;
// none for the platform; a failed read, which keeps the server id known before); On enrolls with a fresh code of the
// Pi's account (refused for another's agent); Off unregisters, and when that fails removes it with the Pi's sign-in and
// uninstalls keeping no registration, and one Radius revoked only goes; Replace removes another's agent, then enrolls;
// a revoked agent a Pi installed is uninstalled, one installed by hand is left, and so is another account's; once it
// reads on after the start, an agent of another version is installed again, once; one connecting is read again until
// it says how that went; its commands never overlap. The command line itself on a stand-in daemon: `agent-cli.test.ts`;
// the sync's use: `sync.test.ts`.

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type NativeWatchable, type Writable } from "@earendil-works/pi-roam/v1";
import type { AgentCli, AgentStatus, Registration } from "../agent-cli.ts";
import type { RadiusAccessValue } from "../contract.server.ts";
import type { DeviceAgent } from "../contract.ts";
import { type AgentRead, DeviceAgentControl, type DeviceAgentParts, stateOf } from "../device-agent.ts";

const SERVER = "00000000-0000-4000-8000-000000000001";

/** The Pi's sign-in. */
const ACCESS: RadiusAccessValue = {
	gateway: "https://radius.example",
	principal: "p-1",
	organization: "org-1",
	token: async () => "bearer",
};

/** The Pi signed out. */
const SIGNED_OUT = undefined;

/** An agent enrolled with the Pi's account, installed by a Pi, connected. */
const ON: AgentStatus = {
	enrolled: true,
	serverId: SERVER,
	organizationId: "org-1",
	principalId: "p-1",
	gateway: "https://radius.example/",
	name: "studio",
	service: { kind: "launchd", state: "running" },
	relay: { relay: "connected" },
	managedBy: "pi-roam",
	version: "1.9.0",
};

/** No agent. */
const OFF: AgentStatus = {
	...ON,
	enrolled: false,
	serverId: null,
	organizationId: null,
	principalId: null,
	gateway: null,
	name: null,
	service: null,
	relay: null,
	managedBy: null,
	version: null,
};

/** A scripted command line: its status (change it freely), what it ran, how its commands answer. */
type Scripted = AgentCli & {
	now: AgentStatus;
	readonly ran: string[];
	/** Whether `uninstall("unregister")` fails. */
	unregisterFails: boolean;
	/** The daemon's version. */
	daemon: string;
	/** Set while a command runs: a second one at once is a failure of the rule. */
	overlapped: boolean;
};

/** A command line over `now`, its enrollments making `enrolled`. */
function scripted(now: AgentStatus, enrolled: AgentStatus = ON): Scripted {
	let running = false;
	const command = async <T>(name: string, fn: () => T): Promise<T> => {
		if (running) cli.overlapped = true;
		running = true;
		cli.ran.push(name);
		// A turn of the loop, so a second command started meanwhile would overlap.
		await new Promise((resolve) => setImmediate(resolve));
		running = false;
		return fn();
	};
	const cli: Scripted = {
		now,
		ran: [],
		unregisterFails: false,
		daemon: "1.9.0",
		overlapped: false,
		status: () => command("status", () => cli.now),
		enroll: ({ code, gateway, name }) =>
			command(`enroll ${code} ${gateway} ${name}`, () => {
				cli.now = enrolled;
				return { notes: ["linger"] };
			}),
		upgrade: () =>
			command("upgrade", () => {
				cli.now = { ...cli.now, version: cli.daemon };
				return { notes: [] };
			}),
		uninstall: (registration: Registration) =>
			command(`uninstall ${registration}`, () => {
				if (registration === "unregister" && cli.unregisterFails) throw new Error("gateway unreachable");
				cli.now = OFF;
			}),
		version: () => command("version", () => cli.daemon),
	};
	return cli;
}

/** A writable's stand-in: its value, set by the rules. */
function writable<T>(value: T): Writable<T> {
	const box = {
		value,
		set: (next: T) => {
			box.value = next;
		},
	};
	// The rules read `value` and call `set` only.
	return box as unknown as Writable<T>;
}

/** The rules over `cli` with the Pi signed in as `access`; what Radius was asked. */
function control(cli: AgentCli | undefined, access: RadiusAccessValue | undefined) {
	const asked: string[] = [];
	const read = writable<AgentRead>({ kind: "reading" });
	const notes = writable<string[]>([]);
	const parts: DeviceAgentParts = {
		cli,
		// The rules read `value` only.
		access: { value: access } as unknown as NativeWatchable<RadiusAccessValue | undefined>,
		api: {
			enroll: async ({ name }) => {
				asked.push(`enroll ${name}`);
				return { code: "code-1", expiresAt: "", install: { sh: "", ps1: "" } };
			},
			remove: async ({ server }) => {
				asked.push(`remove ${server}`);
				return null;
			},
		} as DeviceAgentParts["api"],
		name: () => "studio",
		read,
		notes,
		settleMs: 0,
	};
	const agent = new DeviceAgentControl(parts);
	const state = (): DeviceAgent => stateOf(read.value, notes.value, access);
	return { agent, asked, state };
}

describe("how This device's agent stands", () => {
	it("is on when enrolled with the Pi's gateway, organization and principal, whoever installed it", async () => {
		const { agent, state } = control(scripted({ ...ON, managedBy: null }), ACCESS);
		assert.equal(await agent.read(context), SERVER);
		assert.deepEqual(state(), {
			kind: "on",
			managedBy: null,
			version: "1.9.0",
			service: "running",
			relay: "connected",
			notes: [],
		});
	});

	it("is another's when enrolled with another organization, principal or gateway", async () => {
		for (const other of [
			{ organizationId: "org-2" },
			{ principalId: "p-2" },
			{ gateway: "https://other.example" },
		] satisfies Partial<AgentStatus>[]) {
			const { agent, state } = control(scripted({ ...ON, ...other }), ACCESS);
			await agent.read(context);
			assert.deepEqual(state(), { kind: "other", gateway: other.gateway ?? ON.gateway, name: "studio" });
		}
	});

	it("is off, revoked, signed out, none for the platform, or failed as read", async () => {
		const off = control(scripted(OFF), ACCESS);
		await off.agent.read(context);
		assert.deepEqual(off.state(), { kind: "off" });
		const revoked = control(scripted({ ...ON, managedBy: null, relay: { relay: "revoked" } }), ACCESS);
		await revoked.agent.read(context);
		assert.deepEqual(revoked.state(), { kind: "revoked", managedBy: null });
		const out = control(scripted(ON), SIGNED_OUT);
		await out.agent.read(context);
		assert.deepEqual(out.state(), { kind: "unavailable", why: "signedOut" });
		const none = control(undefined, ACCESS);
		assert.equal(await none.agent.read(context), null);
		assert.deepEqual(none.state(), { kind: "unavailable", why: "platform" });
		const broken = scripted(ON);
		broken.status = async () => {
			throw new Error("no status");
		};
		const failed = control(broken, ACCESS);
		assert.equal(await failed.agent.read(context), null);
		assert.equal(failed.state().kind, "failed");
	});

	it("keeps the server id it knew when a later read fails, so the sync never takes it for a Radius machine", async () => {
		const cli = scripted(ON);
		const { agent, state } = control(cli, ACCESS);
		assert.equal(await agent.read(context), SERVER);
		cli.status = async () => {
			throw new Error("no status");
		};
		assert.equal(await agent.read(context), SERVER);
		assert.equal(state().kind, "failed");
	});
});

describe("turning This device's agent on", () => {
	it("enrolls with a fresh code of the Pi's account at its gateway, named as this device, keeping the notes", async () => {
		const cli = scripted(OFF);
		const { agent, asked, state } = control(cli, ACCESS);
		await agent.enable(context);
		assert.deepEqual(asked, ["enroll studio"]);
		assert.deepEqual(cli.ran, ["status", "enroll code-1 https://radius.example studio", "status"]);
		const now = state();
		assert.equal(now.kind, "on");
		assert.deepEqual(now.kind === "on" ? now.notes : [], ["linger"]);
	});

	it("does nothing when on, and is refused for another account's agent", async () => {
		const on = control(scripted(ON), ACCESS);
		await on.agent.enable(context);
		assert.deepEqual(on.asked, []);
		const other = control(scripted({ ...ON, organizationId: "org-2" }), ACCESS);
		await assert.rejects(other.agent.enable(context), /deviceChanged/);
		assert.deepEqual(other.asked, []);
	});
});

describe("turning This device's agent off", () => {
	let cli: Scripted;
	beforeEach(() => {
		cli = scripted({ ...ON, managedBy: null });
	});

	it("unregisters it with its own grant, an agent installed by hand alike", async () => {
		const { agent, asked, state } = control(cli, ACCESS);
		await agent.disable(context);
		assert.deepEqual(cli.ran, ["status", "uninstall unregister", "status"]);
		assert.deepEqual(asked, []);
		assert.deepEqual(state(), { kind: "off" });
	});

	it("removes it with the Pi's sign-in and uninstalls it keeping no registration when it can't unregister", async () => {
		cli.unregisterFails = true;
		const { agent, asked, state } = control(cli, ACCESS);
		await agent.disable(context);
		assert.deepEqual(asked, [`remove ${SERVER}`]);
		assert.deepEqual(cli.ran, ["status", "uninstall unregister", "uninstall keep", "status"]);
		assert.deepEqual(state(), { kind: "off" });
	});

	it("uninstalls one Radius revoked keeping no registration, as Radius has none", async () => {
		cli.now = { ...cli.now, relay: { relay: "revoked" } };
		const { agent, asked, state } = control(cli, ACCESS);
		await agent.disable(context);
		assert.deepEqual(cli.ran, ["status", "uninstall keep", "status"]);
		assert.deepEqual(asked, []);
		assert.deepEqual(state(), { kind: "off" });
	});
});

describe("replacing another account's agent", () => {
	it("uninstalls it, unregistering where it can, then enrolls with the Pi's account", async () => {
		const cli = scripted({ ...ON, gateway: "https://other.example" });
		const { agent, asked, state } = control(cli, ACCESS);
		await agent.replace(context);
		assert.deepEqual(cli.ran, [
			"status",
			"uninstall tryUnregister",
			"enroll code-1 https://radius.example studio",
			"status",
		]);
		assert.deepEqual(asked, ["enroll studio"]);
		assert.equal(state().kind, "on");
	});

	it("is refused for an agent of the Pi's own account", async () => {
		await assert.rejects(control(scripted(ON), ACCESS).agent.replace(context), /deviceChanged/);
	});
});

describe("a revoked agent", () => {
	it("is uninstalled keeping no registration when a Pi installed it, and reads off", async () => {
		const cli = scripted({ ...ON, relay: { relay: "revoked" } });
		const { agent, state } = control(cli, ACCESS);
		assert.equal(await agent.read(context), null);
		assert.deepEqual(cli.ran, ["status", "uninstall keep", "status"]);
		assert.deepEqual(state(), { kind: "off" });
	});

	it("is left as it is when it is another account's, a Pi's install too, and shows as another's", async () => {
		const cli = scripted({ ...ON, organizationId: "org-2", relay: { relay: "revoked" } });
		const { agent, state } = control(cli, ACCESS);
		await agent.read(context);
		assert.deepEqual(cli.ran, ["status"]);
		assert.equal(state().kind, "other");
	});

	it("is left as it is when it was installed by hand", async () => {
		const cli = scripted({ ...ON, managedBy: null, relay: { relay: "revoked" } });
		const { agent, state } = control(cli, ACCESS);
		await agent.read(context);
		assert.deepEqual(cli.ran, ["status"]);
		assert.equal(state().kind, "revoked");
	});
});

describe("the update after the start", () => {
	it("installs again from the daemon when the versions differ, once", async () => {
		const cli = scripted({ ...ON, managedBy: null, version: "1.8.0" });
		const { agent, state } = control(cli, ACCESS);
		await agent.read(context);
		await agent.upgradeOnce(context);
		await agent.upgradeOnce(context);
		assert.deepEqual(cli.ran, ["status", "status", "version", "upgrade", "status"]);
		const now = state();
		assert.equal(now.kind === "on" ? now.version : undefined, "1.9.0");
	});

	it("installs nothing when the versions are the same", async () => {
		const cli = scripted(ON);
		await control(cli, ACCESS).agent.upgradeOnce(context);
		assert.deepEqual(cli.ran, ["status", "version"]);
	});

	it("installs again when launchd can't start the agent, as after the Mac app was moved", async () => {
		const cli = scripted({ ...ON, service: { kind: "launchd", state: "stopped" } });
		await control(cli, ACCESS).agent.upgradeOnce(context);
		assert.deepEqual(cli.ran, ["status", "upgrade", "status"]);
	});

	it("leaves an agent stopped that a person may have stopped", async () => {
		for (const kind of ["none", "systemd-user"]) {
			const cli = scripted({ ...ON, service: { kind, state: "stopped" } });
			await control(cli, ACCESS).agent.upgradeOnce(context);
			assert.deepEqual(cli.ran, ["status", "version"]);
		}
	});
});

describe("the agent's commands", () => {
	it("reads a connecting agent again until it says how that went, and stops there", async () => {
		// Just started: no relay state reported yet, which shows as connecting.
		const cli = scripted({ ...ON, relay: null });
		const { agent, state } = control(cli, ACCESS);
		await agent.read(context);
		const first = state();
		assert.equal(first.kind === "on" ? first.relay : first.kind, "connecting");
		let reads = 0;
		const status = cli.status;
		cli.status = async (ctx) => {
			reads += 1;
			if (reads === 3) cli.now = ON;
			return status(ctx);
		};
		await agent.settle(context);
		assert.equal(reads, 3);
		const now = state();
		assert.equal(now.kind === "on" ? now.relay : now.kind, "connected");
	});

	it("run one at a time: a read waits for an install under way and sees what it made", async () => {
		const cli = scripted(OFF);
		const { agent } = control(cli, ACCESS);
		const [, server] = await Promise.all([agent.enable(context), agent.read(context), agent.upgradeOnce(context)]);
		assert.equal(cli.overlapped, false);
		assert.equal(server, SERVER);
	});
});
