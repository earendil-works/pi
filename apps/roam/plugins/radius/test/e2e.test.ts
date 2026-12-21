// A Radius machine end to end, against a stand-in Radius serving each channel with a real `pi-env serve`: a real
// Pi Roam server connected to it through the Radius plugin, and a session's worker in this process. The owner lists
// their machines (`RadiusMachines`) and the sync makes one in Pi; Files' path reaches it (commands run there), it shows
// ready, the machine picker lists it, and the session's worker runs commands and programs on it through the server's
// relay, never holding the bearer.
// When Radius drops the machine, gone offline, the next request is refused and the last problem says why; back
// online, the worker's next channel works and the problem clears. Skipped where no pi-env daemon for this machine is
// found.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { type Ctx, BACKGROUND_CONTEXT as context, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { Machines } from "@earendil-works/pi-roam/v1/environments";
import { type ExecutionEnv, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import {
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { withChordHost } from "@earendil-works/pi-roam/v1/worker";
import { MachineEnvs } from "@earendil-works/pi-roam/v1/worker/environments";
import { talked } from "../../../test/program.ts";
import { signInRadius } from "../../../test/radius-stand-in.ts";
import { eventually } from "../../../test/until.ts";
import { RadiusMachine, type RadiusMachineId } from "../contract.ts";
import { RadiusMachines, RadiusTargets } from "../own.ts";
import { BEARER, DAEMON_SKIP, type StandInRadius, startRadius } from "./radius.ts";
import { machinesIn, syncNow } from "./radius-world.ts";

const RADIUS = fileURLToPath(new URL("../", import.meta.url));
const ENVIRONMENTS = fileURLToPath(new URL("../../environments/", import.meta.url));

let radius: StandInRadius;
let dir: string;
let t: TestServer;
let h: TestHarness;
let owner: Extract<PiRoamPrincipal, { kind: "person" }>;

before(async () => {
	if (DAEMON_SKIP !== false) return;
	radius = await startRadius();
	dir = await mkdtemp(join(tmpdir(), "pi-roam-radius-e2e-"));
	process.env.PI_ROAM_RADIUS_GATEWAY = radius.gateway;
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	const people = await machineOwner(t, context);
	owner = { kind: "person", person: people.person, name: people.name };
	await signInRadius(t.host, context);
	h = await testHarness(t, { plugins: [RADIUS, ENVIRONMENTS] }, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
		await radius?.close();
		delete process.env.PI_ROAM_RADIUS_GATEWAY;
		if (dir !== undefined) await rm(dir, { recursive: true, force: true });
	}
});

/** What `command` printed on `env`; a failure throws. */
async function output(env: ExecutionEnv, command: readonly string[]): Promise<string> {
	let text = "";
	const ran = await env.exec(
		command,
		{
			onOutput: (chunk: string) => {
				text += chunk;
			},
		},
		context,
	);
	if (!ran.ok) throw new Error(ran.error.message);
	assert.equal(ran.value.exitCode, 0, text);
	return text;
}

/** Machine `box`'s host as Files reaches it. */
async function reach(box: RadiusMachineId) {
	const keep = (await t.host.registry(MachineConnections, context)).value;
	return t.host.root(async (root) => reachMachine(await root.get(Things, {}), keep, h.workspace, box, root), context);
}

/** Runs `fn` as the owner. */
function asOwner<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context, { principal: owner });
}

describe("a Radius machine", { skip: DAEMON_SKIP }, () => {
	it("is listed, synced into Pi, reached by Files, listed by the picker and worked on by the session through the server", async () => {
		const server = radius.add("Build box");
		// Added after the sync's first pass: a pass now lists it (the next unwoken one is a minute away).
		await syncNow(t.host);
		const listed = await asOwner(async (ctx) => {
			const machines = (await ctx.get(RadiusMachines, {})).machines;
			return (await until(machines, (now) => now.rows.length > 0, within("listed", ctx))).rows;
		});
		assert.deepEqual(
			listed.map((machine) => machine.server),
			[server],
		);
		const pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const box = (await machinesIn(t.host, pi)).find((one) => one.server === server)!.thing;

		// Files' path: the server's kept connection, through Radius.
		const host = await reach(box);
		assert.equal(host!.platform, "posix");
		assert.equal(await output(host!.env, ["sh", "-c", "printf ok"]), "ok");
		await asOwner(async (ctx) => {
			const ref = await ctx.get(RadiusMachine.contract, { workspace: h.workspace, thing: box });
			await until(ref.status, (now) => now === "ready", within("the machine ready", ctx));
			const machines = await ctx.get(Machines, { workspace: h.workspace });
			const rows = await until(machines.machines, (now) => now.rows.some((row) => row.machine === box), ctx);
			assert.equal(rows.rows.find((row) => row.machine === box)?.access, "use", "the picker lists it, usable");
		});

		// The session's tools: the worker's own connection through the server's relay; its target holds no bearer.
		await h.held(box, (held) => held.granted.has("work"), context);
		const target = await h.host.root(
			async (ctx) => (await ctx.get(RadiusTargets, { workspace: h.workspace, machine: box })).target(ctx),
			context,
		);
		assert.doesNotMatch(JSON.stringify(target), new RegExp(BEARER));
		const entries = await h.host.registry(MachineEnvs, context);
		const byKind = await until(entries, (now) => now.has(RadiusMachine.name), within("the entry", context));
		const entry = byKind.get(RadiusMachine.name)!;
		const at = { machine: box, folder: ids.folder(dir) };
		const env = await entry.env(box, h.workspace, at, withChordHost(h.host, context));
		assert.equal(await output(env, ["pwd"]), `${await realpath(dir)}\n`, "the worker's command ran there");
		assert.deepEqual(
			await talked((options) => entry.process(box, h.workspace, at, options, withChordHost(h.host, context))),
			{ output: `${await realpath(dir)}\nhi there\n`, code: 0 },
			"the worker's program ran there, piped both ways",
		);

		// Radius drops the machine, now offline: the server's kept host notices at its next request, and the request after
		// reopens its channel, which is refused; the problem says why (the keeper still counts the first connection).
		radius.machines[0]!.status = "offline";
		radius.drop();
		const problem = () =>
			asOwner(async (ctx) => {
				const ref = await ctx.get(RadiusMachine.contract, { workspace: h.workspace, thing: box });
				return until(ref.problem!, (now) => now !== undefined, ctx);
			});
		await eventually(
			async () => {
				await assert.rejects(output(host!.env, ["true"]));
				return problem();
			},
			(now) => now?.message.key === "machineOffline",
		);
		// Back online: the worker's next channel opens, and the problem clears.
		radius.machines[0]!.status = "online";
		await eventually(
			async () => {
				assert.equal(await output(env, ["sh", "-c", "printf ok"]), "ok");
				return problem();
			},
			(now) => now === null,
		);
	});
});
