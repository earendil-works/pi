// The AGENTS.md files kind on the server (`server.ts`, `agents-files-store.ts`; `kindServer`: the prompt plugin's
// server facet beside the things plugin's): made by people at Editor, by agents only at Admin; Pi's one, seeded by the
// plugin with every switch on and fixed there; who gets what by rung (a
// Viewer and the session's own agents Read, giving the switches; Edit adds `set`, a person's at Editor, the agents'
// only at Admin; nobody outside is let in); a make's input setting the switches given; a switch turned reaching every
// holder live, the others kept, also one already off; the switches gone with a nearer thing, and kept on disk. Pi's
// switches from the files (`policy.value`): read as stored (all on before any write), a write of some answered per
// switch, the rest kept.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	isChordError,
	type PiRoamPrincipal,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThingKinds } from "@earendil-works/pi-roam/v1/server";
import {
	ids,
	type KindServer,
	kindServer,
	owner as machineOwner,
	refused,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { BY, valueHooksOf } from "../../../test/things/kind-server.ts";
import { world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { AgentsFilesStore } from "../agents-files-store.ts";
import { type AgentsFilesId, AgentsFilesKind, type AgentsFilesSwitches } from "../contract.ts";
import promptServer from "../server.ts";

/** The prompt plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The prompt plugin's name. */
const PROMPT = ids.plugin("pi.prompt");

/** The session's agent of workspace `s1`. */
const AGENT: PiRoamPrincipal = { kind: "worker", session: ids.session("s1") };

/** What Read grants: the tick and the switches it gives. */
const READ = ["disabled", "machineGlobal", "read", "serverGlobal", "workingFolder"];

/** Every switch on. */
const ALL_ON = { serverGlobal: true, machineGlobal: true, workingFolder: true };

let n: KindServer<typeof AgentsFilesKind>;

beforeEach(async () => {
	n = await kindServer({ name: PROMPT, root: ROOT, server: promptServer }, AgentsFilesKind, context);
});

afterEach(() => n.close());

/** Thing `thing`'s stored switches, read from the store (`undefined`: none stored). */
async function stored(thing: string) {
	const store = await n.host.get(AgentsFilesStore, {}, context);
	return store.switches.get(thing, context);
}

/** Turns `switches` of thing `files` in `where`, as the machine's owner (who has Edit). */
async function turn(where: WorkspaceId, files: AgentsFilesId, switches: Partial<AgentsFilesSwitches>): Promise<void> {
	const owner = await machineOwner(n, context);
	const principal: PiRoamPrincipal = { kind: "person", person: owner.person, name: owner.name };
	await n.holding(principal, where, files, (ref, ctx) => ref.set!(switches, ctx));
}

/**
 * What `principal` gets making AGENTS.md files in `workspace` through it, once the place offers a make: the new thing's
 * id, or `"refused <key>"` (the refusal's message key).
 */
function makeAs(principal: PiRoamPrincipal, workspace: WorkspaceId): Promise<string> {
	return n.host.root(
		async (ctx) => {
			const ref = await ctx.get(Workspace, { workspace });
			await until(ref.state, () => ref.makeThing !== undefined, within("Make", ctx));
			return ref.makeThing!({ kind: AgentsFilesKind.name, name: "Mine", input: {} }, ctx).then(
				({ thing }) => thing,
				(error: unknown) => {
					if (!isChordError(error)) throw error;
					const details = error.details as { readonly message?: { readonly key?: string } } | undefined;
					return `refused ${details?.message?.key ?? ""}`;
				},
			);
		},
		context,
		{ principal },
	);
}

/**
 * Asserts `promise` is refused as invalid with message key `key`; `message` says what failed otherwise (each rule's own
 * text for the mutation check).
 */
async function refusedSo(promise: Promise<unknown>, message: string, key?: string): Promise<void> {
	await assert.rejects(
		promise,
		(error: unknown) =>
			isChordError(error) &&
			(key === undefined || (error.details as { message?: { key?: string } } | undefined)?.message?.key === key),
		message,
	);
}

/** Pi's AGENTS.md files: the one the prompt plugin made, once the things layer made it. */
async function pis() {
	return eventually(async () => {
		for (const { thing, kind } of await n.things.placesIn(n.pi, context)) {
			if (kind !== AgentsFilesKind.name) continue;
			const row = await n.things.thing(thing, context);
			if (row?.madeBy.kind === "plugin" && row.madeBy.plugin === PROMPT) return row;
		}
		throw new Error("Pi's AGENTS.md files are not made yet");
	});
}

describe("the AGENTS.md files kind", () => {
	it("an Editor makes AGENTS.md files, agents only at Admin: a setup agent does", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		assert.ok(!(await makeAs(ann, s1)).startsWith("refused"), "an Editor makes AGENTS.md files");
		// A session's own agents are Editors of it: below the agents' Admin, refused naming it.
		assert.equal(await makeAs(AGENT, s1), "refused needsAdmin", "own agents make AGENTS.md files only at Admin");
		const entry = (await n.host.registry(ThingKinds, context)).value.get(AgentsFilesKind.name);
		assert.deepEqual(
			entry?.value.make,
			{ atLeast: { people: "editor", agents: "admin" }, for: "all" },
			"made at people Editor, agents Admin",
		);
		const s2 = await n.workspace(ids.session("s2"));
		await n.role(n.pi, n.pi, { kind: "agent", session: ids.session("s2") }, "admin");
		assert.ok(!(await makeAs({ kind: "worker", session: ids.session("s2") }, s2)).startsWith("refused"));
	});

	it("Pi has one, made by the prompt plugin, with every switch on", async () => {
		const ann = await n.person("Ann");
		const pi = await pis();
		assert.equal(pi.name, "AGENTS.md files");
		await n.holding(ann, n.pi, pi.thing, async (files) =>
			assert.deepEqual(
				[files.serverGlobal?.value, files.machineGlobal?.value, files.workingFolder?.value],
				[true, true, true],
			),
		);
	});

	it("Pi's can't be removed", async () => {
		const pi = await pis();
		await refusedSo(n.things.remove({ workspace: n.pi, thing: pi.thing }, context), "Pi's AGENTS.md files stay");
	});

	it("starts with the switches given when made, the others on", async () => {
		const sandbox = await n.thingIn(await n.workspace(ids.session("s1")), "Sandbox", { workingFolder: false });
		assert.deepEqual(await stored(sandbox), { ...ALL_ON, workingFolder: false }, "a make's input sets the switches");
	});

	it("deleting a nearer one deletes its switches", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const sandbox = await n.thingIn(s1, "Sandbox", { workingFolder: false });
		await n.things.remove({ workspace: s1, thing: sandbox }, context);
		await eventually(
			() => stored(sandbox),
			(value) => value === undefined,
		);
	});

	it("keeps its switches on disk: they're still there after a server restart", async () => {
		const sandbox = await n.thingIn(await n.workspace(ids.session("s1")), "Sandbox", { machineGlobal: false });
		await n.world.stop(context);
		const again = await world(context, [{ name: PROMPT, facet: promptServer }], { at: n.world.path });
		try {
			const store = await again.host.get(AgentsFilesStore, {}, context);
			assert.deepEqual(
				await store.switches.get(sandbox, context),
				{ ...ALL_ON, machineGlobal: false },
				"the switches are saved to disk",
			);
		} finally {
			await again.stop(context);
		}
	});
});

describe("who gets what in AGENTS.md files", () => {
	it("a Viewer and the session's own agents read them; other sessions' agents and outsiders can't", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const vic = await n.person("Vic", s1);
		await n.role(s1, s1, { kind: "person", person: vic.person }, "viewer");
		const files = await n.thingIn(s1);
		assert.deepEqual(await n.granted(vic, s1, files), READ, "Read is a Viewer's");
		// A session's own agents are Editors there, but Edit changes what agents get: theirs only at Admin.
		assert.deepEqual(
			await n.granted(AGENT, s1, files).catch(() => assert.fail("the session's own agents read AGENTS.md files")),
			READ,
			"own agents read only",
		);
		await refused(n.granted({ kind: "worker", session: ids.session("s2") }, s1, files));
		const dana = await n.things.createPerson({ name: "Dana", madeBy: BY }, context);
		await refused(n.granted({ kind: "person", person: dana, name: "Dana" }, s1, files));
	});

	it("an Editor reads and changes the switches; a Participant reads only", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		const pat = await n.person("Pat", s1);
		await n.role(s1, s1, { kind: "person", person: pat.person }, "participant");
		const files = await n.thingIn(s1);
		assert.deepEqual(await n.granted(ann, s1, files), [...READ, "edit", "set", "switchTool"].sort());
		assert.deepEqual(await n.granted(pat, s1, files), READ, "a Participant reads the switches only");
	});

	it("a setup agent with Admin changes the switches", async () => {
		const pi = await pis();
		await n.role(n.pi, n.pi, { kind: "agent", session: ids.session("s2") }, "admin");
		assert.deepEqual(
			await n.granted({ kind: "worker", session: ids.session("s2") }, n.pi, pi.thing),
			[...READ, "edit", "set", "switchTool"].sort(),
			"a setup agent edits AGENTS.md files",
		);
	});
});

describe("the switches", () => {
	it("a switch turned reaches everyone reading it at once, the agent too", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		const files = await n.thingIn(s1);
		const holders = await n.holders([ann, AGENT], s1, files);
		try {
			const [anns, agents] = holders.held;
			await anns!.ref.set!({ workingFolder: false }, anns!.ctx);
			await until(agents!.ref.workingFolder!, (on) => !on, within("the agent's switch", context));
		} finally {
			await holders.release();
		}
	});

	it("turning one switch keeps the others on", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const files = await n.thingIn(s1);
		await turn(s1, files, { workingFolder: false });
		assert.deepEqual(
			await stored(files),
			{ ...ALL_ON, workingFolder: false },
			"another switch changed with the one turned",
		);
	});

	it("a switch already off stays off when another one is turned", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const files = await n.thingIn(s1, "Sandbox", { machineGlobal: false });
		await turn(s1, files, { workingFolder: false });
		assert.deepEqual(
			await stored(files),
			{ ...ALL_ON, machineGlobal: false, workingFolder: false },
			"the switch that was off came back on",
		);
	});
});

describe("Pi's switches from the files", () => {
	it("read as stored, all on before any write; a write of some answers each and keeps the rest", async () => {
		const { thing } = await pis();
		const hooks = await valueHooksOf(n.host, AgentsFilesKind.name);
		assert.deepEqual(await hooks.read(thing), ALL_ON);
		assert.deepEqual(await hooks.apply(thing, { machineGlobal: false, workingFolder: false }), {
			machineGlobal: { kind: "written" },
			workingFolder: { kind: "written" },
		});
		assert.deepEqual(await hooks.read(thing), { ...ALL_ON, machineGlobal: false, workingFolder: false });
	});
});
