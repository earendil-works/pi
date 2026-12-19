// `MachineProfiles { workspace, machine }` (`machine-profiles.ts`), This device through this machine's pi-env daemon
// (this checkout's, `npm run build:daemon` in packages/env, or `PI_ROAM_PI_ENV_DAEMONS`'s), and boxes whose shells the
// test gives. Pins: the machine rule admits (a person without Use is denied; the session's agents with Work are let
// in); `listed` is the daemon's list with its defaults among it; a refresh reads anew; a machine has no shells saved
// until the first read of its list saves the daemon's defaults (for commands `execution`, for terminals `interactive`,
// which `execution` and `terminal` answer), and no later read replaces a shell saved, a person's choice included, also
// once the defaults changed; a choice takes a shell the machine lists by its id, with the daemon's name and language,
// checked against the quick list at once and waiting for the complete one only for a shell it lacks; the shell for
// commands is the machine's own (`MachineV2`'s `shell`); the agents may not choose; the shells are gone with the
// machine (`machineGone`).

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { ids, type KindServer, kindServer, refused, within } from "@earendil-works/p4/v1/testing";
import { deviceRuntime } from "../../../test/device-runtime.ts";
import { BoxConnects, connectedBoxes, TestBox } from "../../../test/test-machine.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { machineGone } from "../contract.server.ts";
import {
	type MachineId,
	MachineProfiles,
	MachineV1,
	type ProfilesRead,
	type TerminalProfile,
	type TerminalProfiles,
	ThisDevice,
} from "../contract.ts";
import environmentsServer from "../server.ts";

/** The environments plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

let n: KindServer<typeof ThisDevice>;
let dir: string;
let device: MachineId;
/** The box kind's connector: the shells its boxes list are the case's (`boxes.profiles`). */
let boxes: BoxConnects;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "p4-machine-profiles-")));
	const plugin = { name: "pi.environments", root: ROOT, server: environmentsServer };
	boxes = new BoxConnects();
	n = await kindServer(plugin, ThisDevice, context, [deviceRuntime(dir, () => n.host), connectedBoxes(boxes)]);
	const one = await n.host.get(OneThing, { kind: ThisDevice.name }, context);
	device = ids.thing(await until(one.thing, (thing) => thing !== "", within("This device", context)), MachineV1);
	one.release();
});

afterEach(async () => {
	await n.close();
	await rm(dir, { recursive: true, force: true });
});

/** Runs `fn` with This device's `MachineProfiles` from `workspace` (Pi by default), held as `who`. */
function onDevice<T>(
	who: P4Principal,
	fn: (profiles: Reference<typeof MachineProfiles>, ctx: Ctx<P4Principal>) => Promise<T>,
	workspace: WorkspaceId = n.pi,
): Promise<T> {
	return onMachine(device, who, fn, workspace);
}

/** Runs `fn` with machine `machine`'s `MachineProfiles` from `workspace` (Pi by default), held as `who`. */
function onMachine<T>(
	machine: MachineId,
	who: P4Principal,
	fn: (profiles: Reference<typeof MachineProfiles>, ctx: Ctx<P4Principal>) => Promise<T>,
	workspace: WorkspaceId = n.pi,
): Promise<T> {
	return n.host.root(async (ctx) => fn(await ctx.get(MachineProfiles, { workspace, machine }), ctx), context, {
		principal: who,
	});
}

/** The machine's profiles once `listed` was read. */
async function listedOf(profiles: Reference<typeof MachineProfiles>, ctx: Ctx): Promise<TerminalProfiles> {
	const read: ProfilesRead = await until(profiles.listed, (value) => value !== undefined, within("the list", ctx));
	assert.equal(read.kind, "found", JSON.stringify(read));
	return read.kind === "found" ? read.profiles : { profiles: [], execution: "", interactive: "", complete: false };
}

/** A person present in Pi: Use on This device there. */
function user(name: string): Promise<P4Principal> {
	return n.person(name);
}

/** A box in Pi, its shells those of `boxes.profiles` now. */
async function box(): Promise<MachineId> {
	const made = await n.things.make({ kind: TestBox.name, name: "Box", workspace: n.pi, input: {}, by: BY }, context);
	return ids.thing(made, MachineV1);
}

/** A box's shell `name`, written in `language` (its name by default). */
const shell = (name: string, language = name): TerminalProfile => ({ id: `C:\\${name}.exe`, name, language });

describe("the machine rule", () => {
	it("denies a person without Use on the machine, and lets in the agents with Work", async () => {
		const viewer = await n.person("Vic");
		await n.role(n.pi, device, { kind: "person", person: viewer.person }, "viewer");
		await refused(
			onDevice(viewer, async () => {}),
			"forbidden",
		);
		const session = await n.workspace(ids.session("s1"));
		const agents: P4Principal = { kind: "worker", session: ids.session("s1") };
		const terminal = await onDevice(agents, (profiles, ctx) => profiles.terminal({}, ctx), session);
		assert.notEqual(terminal, null, "the agents read where their terminals open");
	});
});

describe("the list", () => {
	it("is the daemon's, its defaults among it, told again once its lookup is complete", async () => {
		const ann = await user("Ann");
		await onDevice(ann, async (profiles, ctx) => {
			const read = await until(
				profiles.listed,
				(value) => value?.kind === "found" && value.profiles.complete,
				within("the complete list", ctx),
			);
			const listed = read.kind === "found" ? read.profiles : undefined;
			assert.ok(listed !== undefined);
			const ids = listed.profiles.map((profile) => profile.id);
			assert.ok(ids.includes(listed.execution), "the default for commands is listed");
			assert.ok(ids.includes(listed.interactive), "the default for terminals is listed");
			await profiles.refresh({}, ctx);
			assert.deepEqual(
				(await listedOf(profiles, ctx)).profiles.map((profile) => profile.id),
				ids,
				"the same shells looked up again",
			);
		});
	});
});

describe("the machine's shells", () => {
	it("are none until the first read of the machine's list saves the daemon's defaults, whoever reads it", async () => {
		const ann = await user("Ann");
		const thing = device as unknown as Parameters<typeof n.holding>[2];
		await n.holding(ann, n.pi, thing, async (machine, ctx) => {
			assert.equal(machine.shell.value, null, "none before a read");
			// The agents' terminal: the first read of This device's list.
			const session = await n.workspace(ids.session("s1"));
			const agents: P4Principal = { kind: "worker", session: ids.session("s1") };
			const terminal = await onDevice(agents, (profiles, ctx) => profiles.terminal({}, ctx), session);
			const { listed, chosen } = await onDevice(ann, async (profiles, ctx) => ({
				listed: await listedOf(profiles, ctx),
				chosen: profiles.chosen.value,
			}));
			const rowOf = (id: string) => listed.profiles.find((profile) => profile.id === id);
			assert.deepEqual(terminal, rowOf(listed.interactive), "the daemon's default for terminals");
			assert.deepEqual(chosen, { commands: rowOf(listed.execution), terminals: terminal }, "both saved");
			const shell = await until(machine.shell, (now) => now !== null, within("the machine's shell", ctx));
			assert.deepEqual(shell, rowOf(listed.execution), "the machine's shell for commands, which the worker reads");
		});
	});

	it("are never replaced by a later read, a person's choice too, also once the daemon's defaults changed", async () => {
		const [ps, pwsh, cmd] = [shell("Windows PowerShell", "powershell"), shell("PowerShell", "pwsh"), shell("cmd")];
		let execution = ps.id;
		boxes.profiles = async () => ({ profiles: [ps, pwsh, cmd], execution, interactive: pwsh.id, complete: true });
		const machine = await box();
		const ann = await user("Ann");
		await onMachine(machine, ann, async (profiles, ctx) => {
			await profiles.choose({ use: "terminals", profile: cmd.id }, ctx);
			const chosen = await until(profiles.chosen, (now) => now.terminals?.id === cmd.id, within("the choice", ctx));
			assert.deepEqual(chosen, { commands: ps, terminals: cmd }, "the shell for commands the daemon's default");
			// PowerShell 7 installed since: the daemon's default for commands now.
			execution = pwsh.id;
			await profiles.refresh({}, ctx);
			assert.deepEqual(await profiles.execution({}, ctx), ps);
			assert.deepEqual(profiles.chosen.value, { commands: ps, terminals: cmd });
		});
	});

	it("takes a shell the machine lists, by its id, and keeps the machine's own name and language for it", async () => {
		const ann = await user("Ann");
		await onDevice(ann, async (profiles, ctx) => {
			const listed = await listedOf(profiles, ctx);
			await refused(profiles.choose({ use: "commands", profile: "/no/such/shell" }, ctx), "invalid", "noSuchShell");
			const first = listed.profiles[0]!;
			await profiles.choose({ use: "commands", profile: first.id }, ctx);
			const chosen = await until(profiles.chosen, (now) => now.commands?.id === first.id, within("the choice", ctx));
			assert.deepEqual(chosen.commands, first);
		});
	});

	it("is the machine's shell on the machine itself, which the agents' worker reads", async () => {
		const ann = await user("Ann");
		const first = await onDevice(ann, async (profiles, ctx) => {
			const listed = await listedOf(profiles, ctx);
			await profiles.choose({ use: "commands", profile: listed.profiles[0]!.id }, ctx);
			return listed.profiles[0]!;
		});
		await n.holding(ann, n.pi, device as unknown as Parameters<typeof n.holding>[2], async (machine, ctx) => {
			await until(machine.shell, (shell) => shell?.id === first.id, within("the machine's shell", ctx));
		});
	});

	it("is checked against the quick list at once, waiting for the complete one only for a shell it lacks", async () => {
		// A just-started daemon: its quick list at once; the rest of its lookup (a WSL distribution) only once released.
		const [powershell, wsl] = [shell("PowerShell"), { id: "wsl:Ubuntu", name: "Ubuntu (WSL)", language: "bash" }];
		const quick = { profiles: [powershell], execution: powershell.id, interactive: powershell.id, complete: false };
		const rest = Promise.withResolvers<void>();
		boxes.profiles = async ({ complete }) => {
			if (!complete) return quick;
			await rest.promise;
			return { ...quick, profiles: [powershell, wsl], complete: true };
		};
		const machine = await box();
		const ann = await user("Ann");
		await onMachine(machine, ann, async (profiles, ctx) => {
			// Answered while the rest of the lookup still runs: it would never answer if it waited for it.
			await profiles.choose({ use: "commands", profile: powershell.id }, ctx);
			// One the quick list lacks waits for the rest: without, it would be refused as no shell of the machine's.
			const waiting = profiles.choose({ use: "terminals", profile: wsl.id }, ctx);
			rest.resolve();
			await waiting;
			const both = await until(profiles.chosen, (now) => now.terminals?.id === wsl.id, within("the choices", ctx));
			assert.deepEqual(both, { commands: powershell, terminals: wsl });
		});
	});

	it("is refused to the agents, who only run their commands and terminals in it", async () => {
		const session = await n.workspace(ids.session("s1"));
		const agents: P4Principal = { kind: "worker", session: ids.session("s1") };
		await refused(
			onDevice(agents, (profiles, ctx) => profiles.choose({ use: "commands", profile: "/bin/sh" }, ctx), session),
			"forbidden",
		);
	});

	it("is gone with the machine", async () => {
		const ann = await user("Ann");
		await onDevice(ann, async (profiles, ctx) => {
			const listed = await listedOf(profiles, ctx);
			await profiles.choose({ use: "commands", profile: listed.profiles[0]!.id }, ctx);
			await profiles.choose({ use: "terminals", profile: listed.profiles[0]!.id }, ctx);
			await until(profiles.chosen, (now) => now.terminals !== null, within("the choices", ctx));
			await n.host.root((ctx) => machineGone(device, ctx), context, { principal: { kind: "server" } });
			const gone = (now: { commands: unknown; terminals: unknown }) =>
				now.commands === null && now.terminals === null;
			await until(profiles.chosen, gone, within("gone with the machine", ctx));
		});
	});
});
