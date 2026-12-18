// `MachineProfiles { workspace, machine }` (`machine-profiles.ts`), This device through this machine's pi-env daemon
// (this checkout's, `npm run build:daemon` in packages/env, or `PI_ROAM_PI_ENV_DAEMONS`'s). Pins: the machine rule admits
// (a person without Use is denied; the session's agents with Work are let in); `listed` is the daemon's list with its
// defaults among it; `execution` and `terminal` are the machine's defaults (for commands, for terminals) until a person
// chooses, then the choice, and the default again once they choose none, each apart from the other; the agents may not
// choose; a refresh reads anew; the choices are gone with the machine (`machineGone`).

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
import { machineGone } from "../contract.server.ts";
import {
	type MachineId,
	MachineProfiles,
	MachineV1,
	type ProfilesRead,
	type TerminalProfiles,
	ThisDevice,
} from "../contract.ts";
import environmentsServer from "../server.ts";

/** The environments plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

let n: KindServer<typeof ThisDevice>;
let dir: string;
let device: MachineId;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "p4-machine-profiles-")));
	const plugin = { name: "pi.environments", root: ROOT, server: environmentsServer };
	n = await kindServer(plugin, ThisDevice, context, [deviceRuntime(dir, () => n.host)]);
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
	return n.host.root(async (ctx) => fn(await ctx.get(MachineProfiles, { workspace, machine: device }), ctx), context, {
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
		const execution = await onDevice(agents, (profiles, ctx) => profiles.execution({}, ctx), session);
		assert.notEqual(execution, null, "the agents read where their commands run");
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

describe("the choice", () => {
	it("is the machine's default until a person chooses, then the choice, and the default again once none is", async () => {
		const ann = await user("Ann");
		await onDevice(ann, async (profiles, ctx) => {
			const listed = await listedOf(profiles, ctx);
			const fallback = listed.profiles.find((profile) => profile.id === listed.execution);
			assert.deepEqual(await profiles.execution({}, ctx), fallback, "the machine's default");
			const other = listed.profiles.find((profile) => profile.id !== listed.execution) ?? fallback!;
			await profiles.choose({ use: "commands", profile: other.id }, ctx);
			await until(profiles.chosen, (chosen) => chosen.commands?.id === other.id, within("the choice", ctx));
			assert.deepEqual(await profiles.execution({}, ctx), other, "the choice");
			await profiles.choose({ use: "commands", profile: null }, ctx);
			await until(profiles.chosen, (chosen) => chosen.commands === null, within("no choice", ctx));
			assert.deepEqual(await profiles.execution({}, ctx), fallback, "the default again");
		});
	});

	it("for terminals is the machine's default for terminals until chosen, apart from the shell for commands", async () => {
		const ann = await user("Ann");
		await onDevice(ann, async (profiles, ctx) => {
			const listed = await listedOf(profiles, ctx);
			const fallback = listed.profiles.find((profile) => profile.id === listed.interactive);
			assert.deepEqual(await profiles.terminal({}, ctx), fallback, "the machine's default for terminals");
			const picked = listed.profiles[0]!;
			await profiles.choose({ use: "terminals", profile: picked.id }, ctx);
			const chosen = await until(profiles.chosen, (now) => now.terminals !== null, within("the choice", ctx));
			assert.deepEqual(chosen, { commands: null, terminals: picked }, "the shell for commands untouched");
			assert.deepEqual(await profiles.terminal({}, ctx), picked, "the choice");
		});
	});

	it("takes a shell the machine lists, by its id, and keeps the machine's own name and language for it", async () => {
		const ann = await user("Ann");
		await onDevice(ann, async (profiles, ctx) => {
			const listed = await listedOf(profiles, ctx);
			await refused(profiles.choose({ use: "commands", profile: "/no/such/shell" }, ctx), "invalid", "noSuchShell");
			const first = listed.profiles[0]!;
			await profiles.choose({ use: "commands", profile: first.id }, ctx);
			const chosen = await until(profiles.chosen, (now) => now.commands !== null, within("the choice", ctx));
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

	it("is refused to the agents, who only run their commands and terminals in it", async () => {
		const session = await n.workspace(ids.session("s1"));
		const agents: P4Principal = { kind: "worker", session: ids.session("s1") };
		await refused(
			onDevice(agents, (profiles, ctx) => profiles.choose({ use: "commands", profile: null }, ctx), session),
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
