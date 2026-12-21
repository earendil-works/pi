// The prompt plugin on the server (`kindServer`: its server facet beside the things plugin's): the instructions kind
// (registered by its plugin, made by people at Editor and agents at Admin, any number per place; a make's input is the
// first text, none gives `""`; its value gone with the thing, also when `deleted` runs again), who gets what by rung (a
// Viewer and the session's own agents Read, giving the text; an Editor, the owner and a setup agent with Admin Read and
// Edit; an invited Viewer reads; nobody outside is let in; a lower rung while held takes `set` away on the same hold),
// `set` reaching every holder live, a text of any length, and the value kept on disk (a server started again on the
// same store has it) and across a reload of the plugin.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type Party,
	type PiRoamPrincipal,
	until,
	Workspace,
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
import { kindHooks } from "../../../test/things/kind-hooks.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { InstructionsKind } from "../contract.ts";
import promptServer from "../server.ts";
import { PromptStore } from "../store.ts";

/** The prompt plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The prompt plugin's name. */
const PROMPT = "pi.prompt";

/** The session's agent of workspace `s1`. */
const AGENT: PiRoamPrincipal = { kind: "worker", session: ids.session("s1") };

/** What Read grants a person: the tick and the members it gives. */
const READ = ["read", "text"];

/** What Edit grants besides Read. */
const EDIT = ["edit", "set"];

let n: KindServer<typeof InstructionsKind>;

beforeEach(async () => {
	n = await kindServer({ name: PROMPT, root: ROOT, server: promptServer }, InstructionsKind, context);
});

afterEach(() => n.close());

/** Instructions `thing`'s stored value, read from the store (`undefined`: none stored). */
async function stored(thing: string) {
	const store = await n.host.get(PromptStore, {}, context);
	return store.instructions.get(thing, context);
}

describe("the instructions kind", () => {
	it("is made by people at Editor and agents only at Admin, any number per place", async () => {
		const entry = (await n.host.registry(ThingKinds, context)).value.get(InstructionsKind.name);
		assert.deepEqual(
			[entry?.plugin, entry?.value.make, entry?.value.override],
			[PROMPT, { atLeast: { people: "editor", agents: "admin" }, for: "all" }, false],
		);
		const rules = await n.thingIn(n.pi, "Rules");
		const more = await n.thingIn(n.pi, "More rules");
		assert.notEqual(more, rules);
	});

	it("starts with the text given when made, or empty if none", async () => {
		const ann = await n.person("Ann");
		const s1 = await n.workspace(ids.session("s1"));
		const given = await n.thingIn(n.pi, "Rules", { text: "Use pnpm." });
		const bare = await n.thingIn(s1, "Empty");
		await n.holding(ann, n.pi, given, async (rules) => assert.equal(rules.text?.value, "Use pnpm."));
		await n.holding(ann, s1, bare, async (rules) => assert.equal(rules.text?.value, ""));
	});

	it("refuses to make one with a text that isn't a string", async () => {
		await refused(n.thingIn(n.pi, "Bad", { text: 3 }), "invalid");
	});

	it("deleting a thing deletes its text and keeps the others'", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const [gone, kept] = [
			await n.thingIn(n.pi, "Gone", { text: "gone" }),
			await n.thingIn(s1, "Kept", { text: "kept" }),
		];
		assert.equal((await stored(gone))?.text, "gone");
		await n.things.remove({ workspace: n.pi, thing: gone }, context);
		await eventually(
			() => stored(gone),
			(value) => value === undefined,
		);
		assert.equal((await stored(kept))?.text, "kept");
	});

	it("cleaning up after a delete can safely run twice", async () => {
		const gone = await n.thingIn(n.pi, "Gone", { text: "gone" });
		await n.things.remove({ workspace: n.pi, thing: gone }, context);
		await eventually(
			() => stored(gone),
			(value) => value === undefined,
		);
		// The things layer runs `deleted` again after a failure or a restart: a second run finds nothing and succeeds.
		const { deleted } = await kindHooks(n.host, InstructionsKind.name, context);
		await n.host.root((ctx) => deleted!(gone, ctx), context);
		assert.equal(await stored(gone), undefined);
	});
});

describe("who gets what in instructions", () => {
	it("a Viewer and the session's own agents read it, an Editor edits; other sessions' agents and outsiders get nothing", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		const vic = await n.person("Vic", s1);
		await n.role(s1, s1, { kind: "person", person: vic.person }, "viewer");
		const rules = await n.thingIn(s1);
		assert.deepEqual(await n.granted(vic, s1, rules), READ, "Read is a Viewer's");
		assert.deepEqual(await n.granted(ann, s1, rules), [...READ, ...EDIT].sort());
		// A session's own agents are Editors there, but Edit changes what agents do: theirs only at Admin.
		assert.deepEqual(await n.granted(AGENT, s1, rules), READ, "own agents read only");
		await refused(n.granted({ kind: "worker", session: ids.session("s2") }, s1, rules));
		const dana = await n.things.createPerson({ name: "Dana", madeBy: BY }, context);
		await refused(n.granted({ kind: "person", person: dana, name: "Dana" }, s1, rules));
	});

	it("a Participant person and a Viewer agent read only: Edit is a person's at Editor, the agents' at Admin", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const pat = await n.person("Pat", s1);
		await n.role(s1, s1, { kind: "person", person: pat.person }, "participant");
		const other: PiRoamPrincipal = { kind: "worker", session: ids.session("s3") };
		await n.role(s1, s1, { kind: "agent", session: ids.session("s3") }, "viewer");
		const rules = await n.thingIn(s1);
		assert.deepEqual(await n.granted(pat, s1, rules), READ, "a Participant reads only");
		assert.deepEqual(await n.granted(other, s1, rules), READ, "a Viewer agent reads only");
	});

	it("a setup agent with Admin edits them", async () => {
		const rules = await n.thingIn(n.pi);
		await n.role(n.pi, n.pi, { kind: "agent", session: ids.session("s2") }, "admin");
		assert.deepEqual(
			await n.granted({ kind: "worker", session: ids.session("s2") }, n.pi, rules),
			[...READ, ...EDIT].sort(),
		);
	});

	it("a lower rung takes Save away at once, even on an open page", async () => {
		const ann = await n.person("Ann");
		const rules = await n.thingIn(n.pi);
		const party = { kind: "person", person: ann.person } as const;
		await n.holding(ann, n.pi, rules, async (held, ctx) => {
			assert.notEqual(held.set, undefined);
			await n.role(n.pi, n.pi, party, "viewer");
			await until(
				held.state,
				(state) => state.kind === "live" && held.set === undefined,
				within("a reader again", ctx),
			);
			assert.equal(held.text?.value, "");
		});
	});

	it("the owner can read and edit without a row of their own", async () => {
		const owner = await machineOwner(n, context);
		const rules = await n.thingIn(n.pi);
		assert.deepEqual(
			await n.granted({ kind: "person", person: owner.person, name: owner.name }, n.pi, rules),
			[...READ, ...EDIT].sort(),
		);
	});

	it("a person invited as a Viewer reads it and may not edit it", async () => {
		const rules = await n.thingIn(n.pi);
		const anna = await n.person("Anna");
		const manager: Party = { kind: "person", person: anna.person };
		await n.role(n.pi, n.pi, manager, "admin");
		const { url } = await n.host.root(
			async (ctx) => {
				const pi = await ctx.get(Workspace, { workspace: n.pi });
				await until(pi.state, () => pi.invite !== undefined, within("Share", ctx));
				return pi.invite!({ note: "Kim", role: "viewer" }, ctx);
			},
			context,
			{ principal: anna },
		);
		const redeemed = await n.things.redeemInvite({ link: url.slice(url.indexOf("#") + 1), name: "Kim" }, context);
		assert.equal(redeemed.kind, "made");
		const kim = redeemed.kind === "made" ? redeemed.person : ids.person("");
		assert.deepEqual(await n.granted({ kind: "person", person: kim, name: "Kim" }, n.pi, rules), READ);
	});
});

describe("the text", () => {
	it("is saved to disk: it's still there after a server restart", async () => {
		const rules = await n.thingIn(n.pi, "Rules", { text: "Use pnpm." });
		await n.world.stop(context);
		const again = await world(context, [{ name: PROMPT, facet: promptServer }], { at: n.world.path });
		try {
			const store = await again.host.get(PromptStore, {}, context);
			assert.deepEqual(await store.instructions.get(rules, context), { text: "Use pnpm." });
		} finally {
			await again.stop(context);
		}
	});

	it("a saved text reaches everyone reading it at once, the agent too", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		const rules = await n.thingIn(s1);
		const holders = await n.holders([ann, AGENT], s1, rules);
		try {
			const [anns, agents] = holders.held;
			await anns!.ref.set!({ text: "Run the tests first." }, anns!.ctx);
			await until(agents!.ref.text!, (text) => text === "Run the tests first.", within("the agent's text", context));
			assert.equal((await stored(rules))?.text, "Run the tests first.");
		} finally {
			await holders.release();
		}
	});

	it("has no length limit (tested with 100,000 characters)", async () => {
		const ann = await n.person("Ann");
		const long = "x".repeat(100_000);
		const rules = await n.thingIn(n.pi, "Rules", { text: long });
		assert.equal((await stored(rules))?.text, long);
		await n.holding(ann, n.pi, rules, async (held, ctx) => {
			await held.set!({ text: `${long}y` }, ctx);
			await until(held.text!, (text) => text === `${long}y`, within("the longer text", ctx));
		});
	});

	it("survives a plugin reload, even on an open page", async () => {
		const ann = await n.person("Ann");
		const rules = await n.thingIn(n.pi, "Rules", { text: "before" });
		await n.holding(ann, n.pi, rules, async (held, ctx) => {
			await n.reload();
			await until(held.state, (state) => state.kind === "live", within("live after the reload", ctx));
			assert.equal(held.text?.value, "before");
			await held.set!({ text: "after" }, ctx);
			await until(held.text!, (text) => text === "after", within("the new text", ctx));
		});
	});
});
