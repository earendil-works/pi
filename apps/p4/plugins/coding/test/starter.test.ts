// A fresh Pi's one Coding (`starter.ts`): a fresh Pi gets exactly one, made by the coding plugin, with Coding's default
// ticks and the record written; another start makes no second; one removed once the record is written doesn't come
// back at the next start; a Pi that already has a Coding when the plugin first starts gets none (the record written);
// one with only other workspaces gets one; a Coding below a removed workspace (its sweep pending) doesn't count, one
// archived does; a failed record write after the make makes no second once that Coding is archived, and a new one once
// it is removed (the promise holds from the record on); on a fresh Pi's page the owner's switcher lists it and opens
// the coding app.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	CodingToolsKind,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type Facet,
	InstructionsKind,
	type P4Principal,
	Plain,
} from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, openPage, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import promptServer from "../../prompt/server.ts";
import { type SessionsServer, sessionsServer, WITH_MACHINES, WITH_MODELS } from "../../sessions/test/sessions.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { NO_PARENT } from "../../things/tables.ts";
import { BY } from "../../things/test/kind-server.ts";
import { TreeWrites } from "../../things/tree.ts";
import toolsServer from "../../tools/server.ts";
import { serveCoding } from "../coding-kind.ts";
import { Coding } from "../contract.ts";
import { serveProject } from "../project.ts";
import codingServer from "../server.ts";
import { StarterStore } from "../starter.ts";
import { codingsIn, starterCoding } from "./starter-coding.ts";

/** The coding plugin's name. */
const NAME = ids.plugin("p4.coding");

/** The tools plugin: Coding's fixed coding tools are its kind. */
const TOOLS = { name: "p4.tools", facet: toolsServer };

/** The prompt plugin: Coding's Base instructions are its kind. */
const PROMPT = { name: "p4.prompt", facet: promptServer };

/** The coding plugin's facet without its starter: its kinds alone, as before the plugin first started in this Pi. */
const KINDS_ONLY: Facet<P4Principal> = defineFacet((host) => {
	serveCoding(host);
	serveProject(host);
});

let s: SessionsServer | undefined;

afterEach(() => s?.close());

/** A test server with the coding plugin's facet `facet`. */
async function serverWith(facet: Facet<P4Principal>): Promise<SessionsServer> {
	s = await sessionsServer(context, [...WITH_MACHINES, ...WITH_MODELS, TOOLS, PROMPT, { name: NAME, facet }]);
	return s;
}

/** Whether Pi's record is written. */
async function decided(server: SessionsServer): Promise<boolean> {
	const store = await server.n.host.get(StarterStore, {}, context);
	return (await store.decided.one.page({ pi: server.n.pi }, 1, context)).items.length > 0;
}

/** Starts the real facet in place of what runs (a start of the plugin), then waits for its pass's record. */
async function startCoding(server: SessionsServer): Promise<void> {
	await server.n.world.reload(NAME, context, codingServer);
	await eventually(() => decided(server), Boolean);
}

describe("a fresh Pi's Coding", () => {
	it("is made once, by the coding plugin, with Coding's default ticks, its fixed coding tools and Base instructions", async () => {
		const server = await serverWith(codingServer);
		const coding = await starterCoding(server.n.things, server.n.pi, context);
		await eventually(() => decided(server), Boolean);
		const [line] = server.n.world.rows("workspaces").filter((row) => row.workspace === coding);
		assert.deepEqual([line?.name, line?.madeByKey], ["Coding", `plugin/${NAME}`]);
		// It comes with its fixed coding tools and its starter Base instructions, linked only in it.
		const things = server.n.world
			.rows("links")
			.filter((row) => row.workspace === coding)
			.map((link) => server.n.world.rows("things").find((row) => row.thing === link.thing))
			.map((row) => [row?.kind, row?.name, row?.fixed, row?.linkCount])
			.sort();
		assert.deepEqual(things, [
			[InstructionsKind.name, "Base instructions", 0, 1],
			[CodingToolsKind.name, "Coding tools", 1, 1],
		]);
		const ticks = server.n.world
			.rows("ticks")
			.filter((row) => row.thing === coding && row.partyKey === "everyone")
			.map((row) => String(row.tick))
			.sort();
		assert.deepEqual(ticks, ["@make:p4.coding.project", "@make:p4.sessions.session"]);
		// Another start of the plugin: no second.
		await startCoding(server);
		assert.equal((await codingsIn(server.n.things, server.n.pi, context)).length, 1);
	});

	it("doesn't come back once removed", async () => {
		const server = await serverWith(codingServer);
		const coding = await starterCoding(server.n.things, server.n.pi, context);
		await eventually(() => decided(server), Boolean);
		await server.n.things.removeWorkspace({ workspace: coding }, context);
		await startCoding(server);
		assert.deepEqual(await codingsIn(server.n.things, server.n.pi, context), []);
	});

	it("isn't made in a Pi that already has a Coding, the record written", async () => {
		const server = await serverWith(KINDS_ONLY);
		const mine = await server.n.things.makeWorkspace(
			{ kind: Coding.name, workspace: server.n.pi, name: "Mine", input: {}, by: BY },
			context,
		);
		await startCoding(server);
		assert.deepEqual(await codingsIn(server.n.things, server.n.pi, context), [mine]);
	});

	it("is made in a Pi with only other workspaces", async () => {
		const server = await serverWith(KINDS_ONLY);
		await server.n.things.makeWorkspace(
			{ kind: Plain.name, workspace: server.n.pi, name: "Family", input: {}, by: BY },
			context,
		);
		await startCoding(server);
		assert.equal((await codingsIn(server.n.things, server.n.pi, context)).length, 1);
	});
});

// Astra, coding round-1 recheck: what counts as a Coding (live or archived, not removed) and a failed record write.
describe("a fresh Pi's Coding and the Codings already there", () => {
	it("is made when the only Coding is below a removed workspace whose sweep hasn't run", async (t) => {
		const server = await serverWith(KINDS_ONLY);
		const outer = await server.n.things.makeWorkspace(
			{ kind: Plain.name, workspace: server.n.pi, name: "Outer", input: {}, by: BY },
			context,
		);
		await server.n.things.makeWorkspace(
			{ kind: Coding.name, workspace: outer, name: "Inner", input: {}, by: BY },
			context,
		);
		t.mock.method(TreeWrites.prototype, "clear", async () => {
			throw new Error("the removal's sweep held");
		});
		t.mock.method(console, "error", () => {});
		await server.n.things.removeWorkspace({ workspace: outer }, context);
		await startCoding(server);
		assert.equal((await codingsIn(server.n.things, server.n.pi, context)).length, 1);
	});

	it("isn't made where a Coding stands below another workspace, nor after it is archived", async () => {
		const server = await serverWith(KINDS_ONLY);
		const outer = await server.n.things.makeWorkspace(
			{ kind: Plain.name, workspace: server.n.pi, name: "Outer", input: {}, by: BY },
			context,
		);
		const inner = await server.n.things.makeWorkspace(
			{ kind: Coding.name, workspace: outer, name: "Mine", input: {}, by: BY },
			context,
		);
		await startCoding(server);
		assert.deepEqual(await codingsIn(server.n.things, server.n.pi, context), []);
		await server.n.things.setArchived({ parent: outer, workspace: inner, archived: true }, context);
		await startCoding(server);
		assert.deepEqual(await codingsIn(server.n.things, server.n.pi, context), []);
	});

	it("isn't made again when its record's write failed and the person archived it before the next pass", async () => {
		// The state a failed record write leaves: the plugin's Coding made, no record; then the person archives it.
		const server = await serverWith(KINDS_ONLY);
		const made = await server.n.things.makeWorkspace(
			{ kind: Coding.name, workspace: server.n.pi, name: "Coding", input: {}, by: { kind: "plugin", plugin: NAME } },
			context,
		);
		await server.n.things.setArchived({ parent: server.n.pi, workspace: made, archived: true }, context);
		await startCoding(server);
		const codings = server.n.world
			.rows("workspaces")
			.filter((row) => row.kind === Coding.name)
			.map((row) => (row.archivedAt === 0 ? "live" : "archived"));
		assert.deepEqual(codings, ["archived"]);
	});

	it("is made again when its record's write failed and the person removed it before the next pass", async () => {
		// Astra's second recheck: the state that failure leaves, then a removal, is a Pi with no Coding and no record.
		const server = await serverWith(KINDS_ONLY);
		const made = await server.n.things.makeWorkspace(
			{ kind: Coding.name, workspace: server.n.pi, name: "Coding", input: {}, by: { kind: "plugin", plugin: NAME } },
			context,
		);
		await server.n.things.removeWorkspace({ workspace: made }, context);
		await startCoding(server);
		const codings = await codingsIn(server.n.things, server.n.pi, context);
		assert.equal(codings.length, 1);
		assert.notEqual(codings[0], made);
	});
});

describe("a fresh Pi's Coding on the page", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`is in the owner's switcher and opens the coding app (${form})`, async () => {
			let coding = "";
			const page = await openPage(
				{
					plugins: [],
					viewport,
					as: (server, ctx) =>
						server.host.root(async (rctx) => {
							const store = await rctx.get(ThingsStore, {});
							const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, ctx)).items[0]!
								.workspace;
							coding = await starterCoding(store, pi, ctx);
							return {
								kind: "person",
								person: (await store.machineOwner({}, ctx)).person,
								name: "Anna",
							} as const;
						}, ctx),
				},
				context,
			);
			try {
				const { browser } = page;
				await page.open("/");
				const opener = viewport.phone ? "[data-place]" : "[data-switcher]";
				await browser.wait(`document.querySelector(${JSON.stringify(opener)}) !== null`);
				await browser.click(opener);
				const entry = `[data-switcher-app="p4.coding.app"][data-switcher-root="${coding}"]`;
				await browser.wait(`document.querySelector(${JSON.stringify(entry)}) !== null`);
				await browser.click(entry);
				await browser.wait(`document.querySelector("[data-coding-rail='${coding}']") !== null`);
				assert.equal(await browser.evaluate("location.search"), "?app=p4.coding.app");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
