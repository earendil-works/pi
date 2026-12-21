// The ssh plugin's end-to-end tests' world: a real Pi Roam server (`testServer`) with a session's worker in this
// process (`testHarness`, its agent working in `workspace`), the machine's owner, and what the cases do there: stage
// secrets and run Test connection through the owner's `SshDraft` (waiting for the run's end), make an SSH host as the
// owner, reach it as Files does (`reachMachine`), wait for its status, run a command and start a program through the
// session's worker (`MachineEnvs`), and read a command's output.

import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { type ExecutionEnv, makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections, type MachineHost, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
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
import {
	type MachineEnvironment,
	MachineEnvs,
	type MachineProcess,
	type MachineProcessOptions,
} from "@earendil-works/pi-roam/v1/worker/environments";
import { SshAccess } from "../access.ts";
import { SshHost, type SshHostId, type SshHostInput } from "../contract.ts";
import { SshDraft, type TestArgs, type TestRun } from "../own.ts";

const SSH = fileURLToPath(new URL("../", import.meta.url));
const ENVIRONMENTS = fileURLToPath(new URL("../../environments/", import.meta.url));

/** The world: see the file's head. */
export type E2eWorld = {
	readonly t: TestServer;
	readonly h: TestHarness;
	readonly workspace: WorkspaceId;
	readonly owner: Extract<PiRoamPrincipal, { kind: "person" }>;
	/** Runs `fn` with the owner's `SshDraft`. */
	drafting<T>(fn: (draft: Reference<typeof SshDraft>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T>;
	/** Runs Test connection as the owner (in the world's workspace) and waits for its end: its last state. */
	test(args: TestArgs): Promise<TestRun>;
	/** Makes an SSH host named `name` as the owner with `input`. */
	make(name: string, input: SshHostInput): Promise<SshHostId>;
	/** SSH host `box`'s host as Files reaches it. */
	reach(box: SshHostId): Promise<MachineHost | undefined>;
	/** Waits until SSH host `box` shows `status` to the owner. */
	statusIs(box: SshHostId, status: "ready" | "unavailable"): Promise<void>;
	/** The session's worker's environment on SSH host `box` at `folder` (its own connection). */
	workerEnv(box: SshHostId, folder: string): Promise<ExecutionEnv>;
	/** A program the session's worker starts on SSH host `box` at `folder` (its own connection). */
	workerProgram(box: SshHostId, folder: string, options: MachineProcessOptions): Promise<MachineProcess>;
	close(): Promise<void>;
};

/** Starts the world. */
export async function e2eWorld(): Promise<E2eWorld> {
	const t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	const people = await machineOwner(t, context);
	const owner = { kind: "person", person: people.person, name: people.name } as const;
	const h = await testHarness(t, { plugins: [SSH, ENVIRONMENTS] }, context);
	const workspace = h.workspace;
	/** The SSH host kind's entry on the session's worker, once the agents hold `box` with Work. */
	const entryFor = async (box: SshHostId): Promise<MachineEnvironment> => {
		await h.held(box, (held) => held.granted.has("work"), context);
		const entries = await h.host.registry(MachineEnvs, context);
		const byKind = await until(entries, (now) => now.has(SshHost.name), within("the SSH host's entry", context));
		return byKind.get(SshHost.name)!;
	};
	const drafting: E2eWorld["drafting"] = (fn) =>
		t.host.root(async (ctx) => fn(await ctx.get(SshDraft, { workspace, machine: "" }), ctx), context, {
			principal: owner,
		});
	return {
		t,
		h,
		workspace,
		owner,
		drafting,
		test: (args) =>
			drafting(async (draft, ctx) => {
				const id = await draft.test(args, ctx);
				await until(
					draft.run,
					(run) => run !== null && run.run === id && run.status !== "running",
					within("the test's end", ctx),
				);
				// The run waited for is the one asked for, as the writer keeps it: every step.
				const kept = await (await ctx.get(SshAccess, {})).runs.get(owner.person, ctx);
				return kept!.run!.test;
			}),
		make: (name, input) =>
			t.host.root(async (ctx) => {
				const things = await ctx.get(Things, {});
				const by = { kind: "person", person: owner.person } as const;
				return (await makeThing(things, SshHost, { workspace, name, input, by }, ctx)).thing;
			}, context),
		reach: async (box) => {
			const keep = (await t.host.registry(MachineConnections, context)).value;
			return t.host.root(
				async (root) => reachMachine(await root.get(Things, {}), keep, workspace, box, root),
				context,
			);
		},
		statusIs: (box, status) =>
			t.host.root(
				async (ctx) => {
					const ref = await ctx.get(SshHost.contract, { workspace, thing: box });
					await until(ref.status, (now) => now === status, within(`the host ${status}`, ctx));
				},
				context,
				{ principal: owner },
			),
		workerEnv: async (box, folder) =>
			(await entryFor(box)).env(
				box,
				workspace,
				{ machine: box, folder: ids.folder(folder) },
				withChordHost(h.host, context),
			),
		workerProgram: async (box, folder, options) =>
			(await entryFor(box)).process(
				box,
				workspace,
				{ machine: box, folder: ids.folder(folder) },
				options,
				withChordHost(h.host, context),
			),
		close: async () => {
			try {
				await h.close(context);
			} finally {
				await t.close(context);
			}
		},
	};
}

/** What `command` printed on `env`; a failure throws. */
export async function output(env: ExecutionEnv, command: readonly string[]): Promise<string> {
	let text = "";
	const onOutput = (chunk: string) => {
		text += chunk;
	};
	const ran = await env.exec(command, { onOutput }, context);
	if (!ran.ok) throw new Error(ran.error.message);
	assert.equal(ran.value.exitCode, 0, text);
	return text;
}
