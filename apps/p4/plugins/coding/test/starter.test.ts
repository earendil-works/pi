// Pi opening with the coding app (`starter.ts`): at the coding plugin's first start in a Pi its pass sets Pi's Opens
// with to the coding app while it is `null`, keeps any other view or app (the owner's choice), and writes its record
// either way, so a later start changes nothing: Pi's Opens with changed afterwards (in Pi's Settings) is kept across a
// restart. A Pi in use the plugin is installed into gets the same rule. No workspace is made. On a fresh Pi's page
// home's tiles list Coding, opening the app rooted at Pi.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type Facet,
	type OpensWith,
	type P4Principal,
} from "@earendil-works/p4/v1";
import {
	BROWSER_SKIP,
	builtInPlugin,
	DESKTOP,
	ids,
	owner as machineOwner,
	openPage,
	PHONE,
	pluginFacet,
	thingsStore,
} from "@earendil-works/p4/v1/testing";
import { type SessionsServer, sessionsServer, withMachines, withModels } from "../../../test/sessions-server.ts";
import { opensWithOf, starterOpensWith } from "../../../test/starter-coding.ts";
import { eventually } from "../../../test/until.ts";
import { serveProject } from "../project.ts";
import codingServer from "../server.ts";
import { StarterStore, starterPass } from "../starter.ts";

/** The coding plugin's name. */
const NAME = ids.plugin("pi.coding");

/** The coding plugin's facet without its starter: its kind alone, as before the plugin first started in this Pi. */
const KINDS_ONLY: Facet<P4Principal> = defineFacet((host) => serveProject(host));

/** The coding app, as an Opens with names it. */
const CODING: OpensWith = { kind: "app", app: ids.view("pi.coding.app") };

let s: SessionsServer | undefined;

afterEach(() => s?.close());

/** A test server with the coding plugin's facet `facet`. */
async function serverWith(facet: Facet<P4Principal>): Promise<SessionsServer> {
	s = await sessionsServer(context, [
		...(await withMachines(context)),
		...(await withModels(context)),
		await pluginFacet(builtInPlugin("tools"), "server", context),
		{ name: NAME, facet },
	]);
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

/** Pi's Opens with now. */
function piOpensWith(server: SessionsServer): Promise<OpensWith | undefined> {
	return opensWithOf(server.n.things, server.n.pi, context);
}

describe("Pi opening with the coding app", () => {
	it("is set once on a fresh Pi, with the record, and no workspace is made", async () => {
		const server = await serverWith(codingServer);
		await starterOpensWith(server.n.things, server.n.pi, context);
		await eventually(() => decided(server), Boolean);
		assert.deepEqual(
			server.n.world.rows("workspaces").map((row) => row.workspace),
			[server.n.pi],
		);
	});

	it("is kept as the owner changed it, across another start", async () => {
		const server = await serverWith(codingServer);
		await starterOpensWith(server.n.things, server.n.pi, context);
		await eventually(() => decided(server), Boolean);
		await server.n.things.setOpensWith({ workspace: server.n.pi, opensWith: null }, context);
		await startCoding(server);
		// The start's pass runs asynchronous to the test, its end unseen where it changes nothing: one run to its end.
		await server.n.host.root((ctx) => starterPass(ctx), context);
		assert.equal(await piOpensWith(server), null);
	});

	it("is set in a Pi in use the plugin is installed into, while Pi opens with nothing", async () => {
		const server = await serverWith(KINDS_ONLY);
		assert.equal(await piOpensWith(server), null);
		await startCoding(server);
		assert.deepEqual(await piOpensWith(server), CODING);
	});

	it("keeps another view or app a Pi in use opens with, the record written all the same", async () => {
		for (const mine of [
			{ kind: "view", view: ids.view("pi.markdown-documents.document") },
			{ kind: "app", app: ids.view("acme.board.app") },
		] as const) {
			const server = await serverWith(KINDS_ONLY);
			await server.n.things.setOpensWith({ workspace: server.n.pi, opensWith: mine }, context);
			await startCoding(server);
			assert.deepEqual(await piOpensWith(server), mine);
			await server.close();
			s = undefined;
		}
	});
});

describe("a fresh Pi's coding app on the page", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`is among the owner's app tiles at home and opens rooted at Pi (${form})`, async () => {
			let pi = "";
			const page = await openPage(
				{
					plugins: [],
					viewport,
					as: (server, ctx) =>
						server.host.root(async (rctx) => {
							const store = await thingsStore(server.host, rctx);
							pi = store.pi;
							await starterOpensWith(store, pi as never, ctx);
							return {
								kind: "person",
								person: (await machineOwner(server, ctx)).person,
								name: "Anna",
							} as const;
						}, ctx),
				},
				context,
			);
			try {
				const { browser } = page;
				await page.open("/");
				const tile = `[data-app-tiles] [data-app-tile="pi.coding.app"]`;
				await browser.wait(`document.querySelector(${JSON.stringify(tile)}) !== null`);
				// The tile names the coding app at home (its click is home's: `plugins/home/test/home-app.test.ts`).
				assert.equal(
					await browser.evaluate(`document.querySelector(${JSON.stringify(tile)}).getAttribute("href")`),
					"/?app=pi.coding.app",
				);
				await page.open("/?app=pi.coding.app");
				if (viewport.phone) {
					await browser.click("[data-coding-rail-open]");
					// The drawer slides in: a tap aimed while it moves lands elsewhere.
					await browser.settled("[data-coding-drawer]");
				}
				await browser.wait(`document.querySelector("[data-coding-rail='${pi}']") !== null`);
				assert.equal(await browser.evaluate("location.pathname + location.search"), "/?app=pi.coding.app");
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
