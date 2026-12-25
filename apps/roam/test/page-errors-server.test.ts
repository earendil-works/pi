// `pi.page-errors` on Pi Roam's real server (`src/page-errors-server.ts`), reported over `/chord` as a page reports
// (`src/web/page-errors.ts`; the browser's own runs are `test/page-errors.test.ts`): every signed-in person's report
// reaches the plugins view's `pageErrors` with who sent it, by their name now, and whether they are an owner (read
// live), and is told to the server's log once; a session's worker is refused. One server for the file: each case
// reports errors of its own messages, read back by them.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	isChordError,
	type PageError,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { type PageErrorsView, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, person, type TestServer, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { PageErrors, type PageErrorsReport } from "../src/page-errors.ts";
import { recording } from "./observer.ts";
import { onlyBuiltIns } from "./support.ts";

let server: TestServer;
/** The plugins view's page errors as the base published them last. */
let view: () => PageErrorsView;

before(async () => {
	server = await testServer({ leaveOut: onlyBuiltIns(), bases: "installed" }, context);
	const runtime = (await server.host.registry(ServerRuntime, context)).value;
	const observer = recording<PageErrorsView>();
	const attached = await runtime.plugins.pageErrors(observer, context);
	view = () => observer.values.at(-1) ?? attached!.value;
});

after(() => server.close(context));

/** A report of one error of `message`, thrown in the base's script (so the page's own). */
function one(message: string): PageErrorsReport {
	const frame = { fn: "f", url: `http://127.0.0.1/_chord/web/base.x.js`, line: 1, column: 2 };
	return {
		page: "p1",
		errors: [{ kind: "uncaught", message, frames: [frame], components: [], count: 1 }],
		counts: [],
		dropped: 0,
	};
}

/** Reports `report` as `who`'s page does. */
async function report(who: PiRoamPrincipal, sent: PageErrorsReport): Promise<void> {
	const client = await server.client(who, context);
	await client.root(async (ctx) => (await ctx.get(PageErrors, {})).report(sent, ctx), context);
}

/** The entry of `message`. */
function entry(message: string): PageError | undefined {
	return view().errors.find((each) => each.message === message);
}

describe("a page's report of its errors", () => {
	it("keeps an owner's and another person's with who sent it, and logs each new one once", async () => {
		const anna = await owner(server, context);
		const leo = await person(server, { name: "Leo" }, context);
		await report(anna, one("Error: Anna's page"));
		await report(leo, one("Error: Leo's page"));
		await report(leo, one("Error: Leo's page"));
		assert.deepEqual(
			[entry("Error: Anna's page"), entry("Error: Leo's page")].map((each) => ({
				plugin: each?.plugin,
				by: each?.by,
				name: each?.name,
				owner: each?.owner,
				count: each?.count,
			})),
			[
				{ plugin: null, by: { kind: "person", person: anna.person }, name: anna.name, owner: true, count: 1 },
				{ plugin: null, by: { kind: "person", person: leo.person }, name: "Leo", owner: false, count: 2 },
			],
		);
		assert.equal(server.pageErrors.filter((line) => line.includes("Leo's page")).length, 1);
		assert.deepEqual(server.errors, []);
	});

	it("names who sent it as they are named now, on a link and an object from before a rename", async () => {
		const mia = await person(server, { name: "Mia" }, context);
		const client = await server.client(mia, context);
		const errors = await client.get(PageErrors, {}, context);
		await errors.report(one("Error: Mia's page"), context);
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		runtime.nameLinks(new Map([[mia.person, "Mia Lee"]]));
		await errors.report(one("Error: Mia Lee's page"), context);
		assert.deepEqual(
			["Error: Mia's page", "Error: Mia Lee's page"].map((message) => entry(message)?.name),
			["Mia", "Mia Lee"],
		);
	});

	it("reads the owner flag live: a person made an owner reports as one", async () => {
		const kim = await person(server, { name: "Kim" }, context);
		await (await thingsStore(server.host, context)).setOwner({ person: kim.person, owner: true }, context);
		await report(kim, one("Error: Kim's page"));
		assert.equal(entry("Error: Kim's page")?.owner, true);
	});

	it("refuses a session's worker", async () => {
		const worker: PiRoamPrincipal = { kind: "worker", session: ids.session("s1") };
		await assert.rejects(report(worker, one("Error: a worker's")), (error) => isChordError(error, "forbidden"));
		assert.equal(entry("Error: a worker's"), undefined);
	});
});
