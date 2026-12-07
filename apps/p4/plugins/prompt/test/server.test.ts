// The prompt plugin on the server (`kindServer`: its server facet beside the things plugin's): the instructions kind
// (registered by its plugin, made by people; a make's input is the first text, none gives `""`; its value gone with the
// thing, also when `deleted` runs again), who gets what (a person put in and the session's agent Read, giving the text;
// the owner Read and Edit; a share's guest nothing; Edit adds `set` and is never the agents'; nobody outside is let in;
// Edit withheld while held takes `set` away on the same hold), `set` reaching every holder live, a text of any length,
// and the value kept on disk (a server started again on the same store has it) and across a reload of the plugin.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type P4Principal, type Party, until, Workspace } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import { KindHooks, ThingKinds } from "../../things/contract.server.ts";
import { BY, type KindServer, kindServer, refused } from "../../things/test/kind-server.ts";
import { world } from "../../things/test/world.ts";
import { InstructionsKind } from "../contract.ts";
import promptServer from "../server.ts";
import { PromptStore } from "../store.ts";

/** The prompt plugin's root. */
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The prompt plugin's name. */
const PROMPT = "p4.prompt";

/** The session's agent of workspace `s1`. */
const AGENT: P4Principal = { kind: "worker", session: ids.session("s1") };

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
	it("only people can make instructions", async () => {
		const entry = (await n.host.registry(ThingKinds, context)).value.get(InstructionsKind.name);
		assert.deepEqual([entry?.plugin, entry?.value.makers], [PROMPT, "people"]);
	});

	it("starts with the text given when made, or empty if none", async () => {
		const ann = await n.person("Ann");
		const given = await n.thingIn(n.pi, "Rules", { text: "Use pnpm." });
		const bare = await n.thingIn(n.pi, "Empty");
		await n.holding(ann, n.pi, given, async (rules) => assert.equal(rules.text?.value, "Use pnpm."));
		await n.holding(ann, n.pi, bare, async (rules) => assert.equal(rules.text?.value, ""));
	});

	it("refuses to make one with a text that isn't a string", async () => {
		await refused(n.thingIn(n.pi, "Bad", { text: 3 }), "invalid");
	});

	it("deleting a thing deletes its text and keeps the others'", async () => {
		const [gone, kept] = [
			await n.thingIn(n.pi, "Gone", { text: "gone" }),
			await n.thingIn(n.pi, "Kept", { text: "kept" }),
		];
		assert.equal((await stored(gone))?.text, "gone");
		await n.things.unlink({ workspace: n.pi, thing: gone }, context);
		await eventually(
			() => stored(gone),
			(value) => value === undefined,
		);
		assert.equal((await stored(kept))?.text, "kept");
	});

	it("cleaning up after a delete can safely run twice", async () => {
		const gone = await n.thingIn(n.pi, "Gone", { text: "gone" });
		await n.things.unlink({ workspace: n.pi, thing: gone }, context);
		await eventually(
			() => stored(gone),
			(value) => value === undefined,
		);
		// The things layer runs `deleted` again after a failure or a restart: a second run finds nothing and succeeds.
		const hook = (await n.host.registry(KindHooks, context)).value.get(InstructionsKind.name)?.value.deleted;
		await n.host.root((ctx) => hook!(gone, ctx), context);
		assert.equal(await stored(gone), undefined);
	});
});

describe("who gets what in instructions", () => {
	it("by default, members and the session's agent can read it; other sessions' agents and non-members can't", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const ann = await n.person("Ann", s1);
		const rules = await n.thingIn(s1);
		assert.deepEqual(await n.granted(ann, s1, rules), READ);
		assert.deepEqual(await n.granted(AGENT, s1, rules), READ);
		await refused(n.granted({ kind: "worker", session: ids.session("s2") }, s1, rules));
		const dana = await n.things.createPerson({ name: "Dana", madeBy: BY }, context);
		await refused(n.granted({ kind: "person", person: dana, name: "Dana" }, s1, rules));
	});

	it("Edit lets you read and save", async () => {
		const ann = await n.person("Ann");
		const rules = await n.thingIn(n.pi);
		await n.tick(n.pi, rules, { kind: "person", person: ann.person }, "edit", true);
		assert.deepEqual(await n.granted(ann, n.pi, rules), [...READ, ...EDIT].sort());
	});

	it("taking Edit away removes Save at once, even on an open page", async () => {
		const ann = await n.person("Ann");
		const rules = await n.thingIn(n.pi);
		const party = { kind: "person", person: ann.person } as const;
		await n.tick(n.pi, rules, party, "edit", true);
		await n.holding(ann, n.pi, rules, async (held, ctx) => {
			assert.notEqual(held.set, undefined);
			await n.tick(n.pi, rules, party, "edit", false);
			await until(
				held.state,
				(state) => state.kind === "live" && held.set === undefined,
				within("a reader again", ctx),
			);
			assert.equal(held.text?.value, "");
		});
	});

	it("Edit alone lets you read: someone with Edit but not Read still sees the text", async () => {
		const ann = await n.person("Ann");
		const rules = await n.thingIn(n.pi, "Rules", { text: "Use pnpm." });
		await n.tick(n.pi, rules, { kind: "everyone" }, "read", false);
		await n.tick(n.pi, rules, { kind: "person", person: ann.person }, "edit", true);
		assert.deepEqual(await n.granted(ann, n.pi, rules), [...READ, ...EDIT].sort(), "Edit gives Read");
	});

	it("the owner can read and edit without being a member", async () => {
		const owner = await n.things.machineOwner({}, context);
		const rules = await n.thingIn(n.pi);
		assert.deepEqual(
			await n.granted({ kind: "person", person: owner.person, name: owner.name }, n.pi, rules),
			[...READ, ...EDIT].sort(),
		);
	});

	it("a guest (invited through a share) can't read it", async () => {
		const rules = await n.thingIn(n.pi);
		const anna = await n.person("Anna");
		const manager: Party = { kind: "person", person: anna.person };
		await n.things.setTicks(
			{ source: BY, ticks: [{ workspace: n.pi, thing: n.pi, party: manager, tick: "managePeople", gives: true }] },
			context,
		);
		const { url } = await n.host.root(
			async (ctx) => {
				const pi = await ctx.get(Workspace, { workspace: n.pi });
				await until(pi.state, () => pi.invite !== undefined, within("Manage people", ctx));
				return pi.invite!({ note: "Kim", role: "guest" }, ctx);
			},
			context,
			{ principal: anna },
		);
		const redeemed = await n.things.redeemInvite({ link: url.slice(url.indexOf("#") + 1), name: "Kim" }, context);
		assert.equal(redeemed.kind, "made");
		const kim = redeemed.kind === "made" ? redeemed.person : ids.person("");
		await refused(n.granted({ kind: "person", person: kim, name: "Kim" }, n.pi, rules));
	});

	it("agents can never be given Edit: only people write instructions", async () => {
		const s1 = await n.workspace(ids.session("s1"));
		const rules = await n.thingIn(s1);
		await refused(n.tick(s1, rules, { kind: "agents" }, "edit", true), "invalid", "tickNotFor");
		assert.deepEqual(await n.granted(AGENT, s1, rules), READ);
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
		await n.tick(s1, rules, { kind: "person", person: ann.person }, "edit", true);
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
		await n.tick(n.pi, rules, { kind: "person", person: ann.person }, "edit", true);
		await n.holding(ann, n.pi, rules, async (held, ctx) => {
			await held.set!({ text: `${long}y` }, ctx);
			await until(held.text!, (text) => text === `${long}y`, within("the longer text", ctx));
		});
	});

	it("survives a plugin reload, even on an open page", async () => {
		const ann = await n.person("Ann");
		const rules = await n.thingIn(n.pi, "Rules", { text: "before" });
		await n.tick(n.pi, rules, { kind: "person", person: ann.person }, "edit", true);
		await n.holding(ann, n.pi, rules, async (held, ctx) => {
			await n.reload();
			await until(held.state, (state) => state.kind === "live", within("live after the reload", ctx));
			assert.equal(held.text?.value, "before");
			await held.set!({ text: "after" }, ctx);
			await until(held.text!, (text) => text === "after", within("the new text", ctx));
		});
	});
});
