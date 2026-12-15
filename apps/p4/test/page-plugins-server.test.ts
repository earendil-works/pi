// `pi.page-plugins` on p4's real server (`src/page-plugins-server.ts`), reported over `/chord` as a page reports
// (`src/web/plugin-reports.ts`; the browser's own run is `test/plugin-reports.test.ts`): an owner's report of a plugin
// that failed to load shows in the page's entry of the running hosts' failures, is told to the server's log once
// however many pages report it (again only with other lines), and is listed in the next apply's page step; a person who
// is no owner is refused and their report dropped, and the owner's own report of the same plugin then shows as any.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type FailedPlugin,
	type HostFailures,
	isChordError,
} from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { ids, owner, person, type TestServer, testServer } from "@earendil-works/p4/v1/testing";
import { PagePlugins } from "../src/page-plugins.ts";
import { recording } from "./observer.ts";
import { eventually } from "./until.ts";

/** A plugin's load failure as a page reports it. */
const BROKEN: FailedPlugin = {
	plugin: ids.pluginPath("web-load-failure"),
	lines: ["failed to load in a page: web-load-failure: broken in the page"],
};

let server: TestServer;
/** The page's entry of the running hosts' failures, as the base published it last. */
let webFailures: () => readonly FailedPlugin[];

beforeEach(async () => {
	server = await testServer({ plugins: [] }, context);
	const runtime = (await server.host.registry(ServerRuntime, context)).value;
	const observer = recording<readonly HostFailures[]>();
	const attached = await runtime.plugins.failures(observer, context);
	webFailures = () => {
		const hosts = observer.values.at(-1) ?? (attached?.value as readonly HostFailures[]);
		return hosts.find(({ host }) => host.kind === "web")?.failed ?? [];
	};
});

afterEach(() => server.close(context));

/** Reports `failed` as `who`'s page does. */
async function report(who: Awaited<ReturnType<typeof owner>>, failed: readonly FailedPlugin[]): Promise<void> {
	const client = await server.client(who, context);
	await client.root(async (ctx) => (await ctx.get(PagePlugins, {})).failed({ failed: [...failed] }, ctx), context);
}

/** The server's log lines of a page's load failure, by plugin. */
function logged(): string[] {
	return server.errors.flatMap((error) => (error.kind === "web_plugin_failed" ? [error.error.plugin] : []));
}

describe("a page's report of its plugins' load failures", () => {
	it("shows an owner's report in the page's failures, logs it once however often reported, and lists it in the next apply", async () => {
		const anna = await owner(server, context);
		await report(anna, [BROKEN]);
		await eventually(webFailures, (failed) => failed.length === 1);
		assert.deepEqual(webFailures(), [BROKEN]);
		// A second tab of the owner's, or the page's next reload, telling the same.
		await report(anna, [BROKEN]);
		assert.deepEqual(logged(), ["web-load-failure"]);
		const { record } = await server.apply(context);
		const web = record.steps.find(({ name }) => name === "web")?.hosts[0];
		assert.deepEqual(web?.kind === "reloaded" ? web.failed : web, [BROKEN]);
	});

	it("refuses the report of a person who is no owner and drops it; the owner's report of the same plugin then shows", async () => {
		const leo = await person(server, { name: "Leo" }, context);
		await assert.rejects(report(leo, [BROKEN]), (error) => isChordError(error, "forbidden"));
		assert.deepEqual(webFailures(), []);
		assert.deepEqual(logged(), []);
		await report(await owner(server, context), [BROKEN]);
		await eventually(webFailures, (failed) => failed.length === 1);
		assert.deepEqual(logged(), ["web-load-failure"]);
	});
});
