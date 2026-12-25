// The skills kind on the server (`server.ts`, `switches-store.ts`; `kindServer`: the prompt plugin's server facet
// beside the things plugin's): made by people at Editor, by agents only at Admin; Pi's one, seeded by the plugin with
// both switches on; who gets what by rung (a Viewer and the session's own agents Read, giving the switches; Edit adds
// `set`, a person's at Editor); a make's input setting the switches given; a switch turned reaching every holder live,
// the other kept; the switches gone with a nearer thing, and kept on disk. Pi's switches from the files
// (`policy.value`): read as stored, a write of one answered and the other kept.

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
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { ids, type KindServer, kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { valueHooksOf } from "../../../test/things/kind-server.ts";
import { world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { type SkillsId, SkillsKind } from "../contract.ts";
import promptServer from "../server.ts";
import { SkillsStore } from "../switches-store.ts";

/** The prompt plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The prompt plugin's name. */
const PROMPT = ids.plugin("pi.prompt");

/** The session's agent of workspace `s1`. */
const AGENT: PiRoamPrincipal = { kind: "worker", session: ids.session("s1") };

/** What Read grants: the tick and the switches it gives. */
const READ = ["disabled", "project", "read", "user"];

let n: KindServer<typeof SkillsKind>;

beforeEach(async () => {
	n = await kindServer({ name: PROMPT, root: ROOT, server: promptServer }, SkillsKind, context);
});

afterEach(() => n.close());

/** Thing `thing`'s stored switches, read from the store (`undefined`: none stored). */
async function stored(thing: string) {
	return (await n.host.get(SkillsStore, {}, context)).switches.get(thing, context);
}

/**
 * What `principal` gets making skills in `workspace` through it, once the place offers a make: the new thing's id, or
 * `"refused <key>"` (the refusal's message key).
 */
function makeAs(principal: PiRoamPrincipal, workspace: WorkspaceId): Promise<string> {
	return n.host.root(
		async (ctx) => {
			const ref = await ctx.get(Workspace, { workspace });
			await until(ref.state, () => ref.makeThing !== undefined, within("Make", ctx));
			return ref.makeThing!({ kind: SkillsKind.name, name: "Mine", input: {} }, ctx).then(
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

/** Pi's skills: the one the prompt plugin seeds, once the things layer made it. */
async function pis(): Promise<SkillsId> {
	const one = await n.host.get(OneThing, { kind: SkillsKind.name }, context);
	// The seeded thing of the skills kind.
	return (await until(one.thing, (thing) => thing !== "", within("Pi's skills", context))) as SkillsId;
}

describe("the skills kind", () => {
	it("an Editor makes skills, a session's own agents can't: they'd need Admin", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		assert.ok(!(await makeAs(ann, s1)).startsWith("refused"), "an Editor makes skills");
		assert.equal(await makeAs(AGENT, s1), "refused needsAdmin", "own agents make skills only at Admin");
	});

	it("Pi has one, made by the prompt plugin, with both switches on", async () => {
		const ann = await n.person("Ann");
		const pi = await pis();
		assert.equal(await (await n.host.get(Things, {}, context)).nameOf({ thing: pi }, context), "Skills");
		await n.holding(ann, n.pi, pi, async (skills) =>
			assert.deepEqual([skills.user?.value, skills.project?.value], [true, true]),
		);
	});

	it("starts with the switches given when made, the other on", async () => {
		const sandbox = await n.thingIn(await n.workspace(ids.session("s1")), "Sandbox", { user: false });
		assert.deepEqual(await stored(sandbox), { user: false, project: true });
	});

	it("deleting a nearer one deletes its switches", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const sandbox = await n.thingIn(s1, "Sandbox", { user: false });
		await n.things.remove({ workspace: s1, thing: sandbox }, context);
		await eventually(
			() => stored(sandbox),
			(value) => value === undefined,
		);
	});

	it("keeps its switches on disk: they're still there after a server restart", async () => {
		const sandbox = await n.thingIn(await n.workspace(ids.session("s1")), "Sandbox", { project: false });
		await n.world.stop(context);
		const again = await world(context, [{ name: PROMPT, facet: promptServer }], { at: n.world.path });
		try {
			const store = await again.host.get(SkillsStore, {}, context);
			assert.deepEqual(await store.switches.get(sandbox, context), { user: true, project: false });
		} finally {
			await again.stop(context);
		}
	});
});

describe("who gets what in skills", () => {
	it("a Viewer and the session's own agents read the switches", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const vic = await n.person("Vic", s1);
		await n.role(s1, s1, { kind: "person", person: vic.person }, "viewer");
		const skills = await n.thingIn(s1);
		assert.deepEqual(await n.granted(vic, s1, skills), READ, "Read is a Viewer's");
		assert.deepEqual(await n.granted(AGENT, s1, skills), READ, "own agents read only");
	});

	it("an Editor reads and changes the switches", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		const skills = await n.thingIn(s1);
		assert.deepEqual(await n.granted(ann, s1, skills), [...READ, "edit", "set", "switchTool"].sort());
	});
});

describe("the skills switches", () => {
	it("a switch turned reaches the agent at once, the other kept", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		const skills: SkillsId = await n.thingIn(s1);
		const holders = await n.holders([ann, AGENT], s1, skills);
		try {
			const [anns, agents] = holders.held;
			await anns!.ref.set!({ user: false }, anns!.ctx);
			await until(agents!.ref.user!, (on) => !on, within("the agent's switch", context));
		} finally {
			await holders.release();
		}
		assert.deepEqual(await stored(skills), { user: false, project: true });
	});
});

describe("Pi's skills switches from the files", () => {
	it("read as stored; a write of one answers it and keeps the other", async () => {
		const skills = await pis();
		const hooks = await valueHooksOf(n.host, SkillsKind.name);
		assert.deepEqual(await hooks.read(skills), { user: true, project: true });
		assert.deepEqual(await hooks.apply(skills, { project: false }), { project: { kind: "written" } });
		assert.deepEqual(await hooks.read(skills), { user: true, project: false });
	});
});
