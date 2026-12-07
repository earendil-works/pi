// The AGENTS.md files kind on the server (`server.ts`, `agents-files-store.ts`; `kindServer`: the prompt plugin's
// server facet beside the things plugin's): made by people with Make, never by agents; Pi's one, made by the plugin
// with every switch on and fixed there; a nearer one replacing it for the agents below; who gets what (a person put in
// and the session's agent Read, giving the switches; Edit adds `set` and is never the agents'; nobody outside is let
// in); a make's input setting the switches given; a switch turned reaching every holder live, the others kept, also one
// already off; the switches gone with a nearer thing, and kept on disk.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	isChordError,
	makeTick,
	type P4Principal,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import { sourceKey } from "../../things/contract.ts";
import { BY, type KindServer, kindServer, refused } from "../../things/test/kind-server.ts";
import { world } from "../../things/test/world.ts";
import { AgentsFilesStore } from "../agents-files-store.ts";
import { type AgentsFilesId, AgentsFilesKind, type AgentsFilesSwitches } from "../contract.ts";
import promptServer from "../server.ts";

/** The prompt plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The prompt plugin's name. */
const PROMPT = ids.plugin("p4.prompt");

/** The session's agent of workspace `s1`. */
const AGENT: P4Principal = { kind: "worker", session: ids.session("s1") };

/** What Read grants: the tick and the switches it gives. */
const READ = ["machineGlobal", "read", "serverGlobal", "workingFolder"];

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
	const owner = await n.things.machineOwner({}, context);
	const principal: P4Principal = { kind: "person", person: owner.person, name: owner.name };
	await n.holding(principal, where, files, (ref, ctx) => ref.set!(switches, ctx));
}

/**
 * What `principal` gets making AGENTS.md files in `workspace` through it, once its Make tick came in: the new thing's
 * id, or `"refused"`.
 */
function makeAs(principal: P4Principal, workspace: WorkspaceId): Promise<string> {
	return n.host.root(
		async (ctx) => {
			const ref = await ctx.get(Workspace, { workspace });
			await until(ref.state, () => ref.makeThing !== undefined, within("Make", ctx));
			return ref.makeThing!({ kind: AgentsFilesKind.name, name: "Mine", input: {} }, ctx).then(
				({ thing }) => thing,
				(error: unknown) => {
					if (isChordError(error)) return "refused";
					throw error;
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
	const by = sourceKey({ kind: "plugin", plugin: PROMPT });
	const [row] = await eventually(
		async () => (await n.things.things.ofMaker.page({ sourceKey: by, kind: AgentsFilesKind.name }, 2, context)).items,
		(items) => items.length > 0,
	);
	return row!;
}

describe("the AGENTS.md files kind", () => {
	it("people with Make can make AGENTS.md files", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		await n.tick(s1, s1, { kind: "person", person: ann.person }, makeTick(AgentsFilesKind), true);
		assert.notEqual(await makeAs(ann, s1), "refused", "a person with Make makes AGENTS.md files");
	});

	it("agents can never be given Make for AGENTS.md files", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		await refusedSo(
			n.tick(s1, s1, { kind: "agents" }, makeTick(AgentsFilesKind), true),
			"only people make AGENTS.md files",
			"tickNotFor",
		);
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
		await refusedSo(n.things.unlink({ workspace: n.pi, thing: pi.thing }, context), "Pi's AGENTS.md files stay");
	});

	it("starts with the switches given when made, the others on", async () => {
		const sandbox = await n.thingIn(await n.workspace(ids.session("s1")), "Sandbox", { workingFolder: false });
		assert.deepEqual(await stored(sandbox), { ...ALL_ON, workingFolder: false }, "a make's input sets the switches");
	});

	it("deleting a nearer one deletes its switches", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const sandbox = await n.thingIn(s1, "Sandbox", { workingFolder: false });
		await n.things.unlink({ workspace: s1, thing: sandbox }, context);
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
	it("a nearer one replaces Pi's for the agents below it", async () => {
		const pi = await pis();
		const s1 = await n.workspace(ids.session("s1"));
		assert.deepEqual(await n.granted(AGENT, s1, pi.thing), READ);
		await n.thingIn(s1, "Sandbox", { workingFolder: false });
		await refusedSo(n.granted(AGENT, s1, pi.thing), "Pi's still given below a nearer one", "notGiven");
	});

	it("by default, members and the session's agent can read them; other sessions' agents and non-members can't", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		const files = await n.thingIn(s1);
		assert.deepEqual(await n.granted(ann, s1, files), READ);
		assert.deepEqual(
			await n
				.granted(AGENT, s1, files)
				.catch(() => assert.fail("by default the session's agent can read AGENTS.md files")),
			READ,
		);
		await refused(n.granted({ kind: "worker", session: ids.session("s2") }, s1, files));
		const dana = await n.things.createPerson({ name: "Dana", madeBy: BY }, context);
		await refused(n.granted({ kind: "person", person: dana, name: "Dana" }, s1, files));
	});

	it("Edit lets you read and change the switches", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		const files = await n.thingIn(s1);
		await n.tick(s1, files, { kind: "everyone" }, "read", false);
		await n.tick(s1, files, { kind: "person", person: ann.person }, "edit", true);
		assert.deepEqual(
			await n.granted(ann, s1, files),
			[...READ, "edit", "set"].sort(),
			"Edit gives Read on AGENTS.md files",
		);
	});

	it("agents can never be given Edit: only people change the switches", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const files = await n.thingIn(s1);
		await refusedSo(
			n.tick(s1, files, { kind: "agents" }, "edit", true),
			"agents can never be given Edit on AGENTS.md files",
			"tickNotFor",
		);
	});
});

describe("the switches", () => {
	it("a switch turned reaches everyone reading it at once, the agent too", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		const files = await n.thingIn(s1);
		await n.tick(s1, files, { kind: "person", person: ann.person }, "edit", true);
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
