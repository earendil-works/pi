// `pi.page-plugins` on Pi Roam's real server (`src/page-plugins-server.ts`), reported over `/chord` as a page reports
// (`src/web/page-plugins.ts`; the browser's own runs are `test/page-plugins.test.ts`), for a plugin in the user root
// whose web facet throws in the page: an owner's report shows in the page's entry of the running hosts' failures, is
// told to the server's log once however many pages report it (again only with other lines), and is listed in the next
// apply's page step; a person who is no owner is refused and their report dropped, and the owner's own report of the
// same plugin then shows as any; while the plugin's rebuild fails the pages keep its last script, whose failure is
// kept behind the build's and shows again once the file is back to that script; a late report of a plugin removed
// meanwhile is dropped.

import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type ApplyRecord,
	BACKGROUND_CONTEXT as context,
	type FailedPlugin,
	type HostFailures,
	isChordError,
	until,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, person, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { PagePlugins } from "../src/page-plugins.ts";
import { recording } from "./observer.ts";
import { manifestOf, onlyBuiltIns, written } from "./support.ts";

/** The plugin under test: one web facet in the user root. */
const EXAMPLE = ids.pluginPath("example");

/** Its facet, which the page runs and which throws there. */
const THROWS = 'throw new Error("example: broken in the page");\nexport default {};\n';

/** Its load failure as a page reports it. */
const BROKEN: FailedPlugin = { plugin: EXAMPLE, lines: ["failed to load in a page: example: broken in the page"] };

let server: TestServer;
/** The page's entry of the running hosts' failures, as the base published it last. */
let webFailures: () => readonly FailedPlugin[];

beforeEach(async () => {
	// The base serves PagePlugins and checks ownership. Each case applies just its own user plugin.
	server = await testServer({ leaveOut: onlyBuiltIns(), bases: "installed" }, context);
	const runtime = (await server.host.registry(ServerRuntime, context)).value;
	const observer = recording<readonly HostFailures[]>();
	const attached = await runtime.plugins.failures(observer, context);
	webFailures = () => {
		const hosts = observer.values.at(-1) ?? (attached?.value as readonly HostFailures[]);
		return hosts.find(({ host }) => host.kind === "web")?.failed ?? [];
	};
	await written(join(server.userRoot, "example", "plugin.json"), manifestOf("example"));
	await writeFile(file(), THROWS);
	await server.apply(context);
});

afterEach(() => server.close(context));

/** The plugin's facet file. */
function file(): string {
	return join(server.userRoot, "example", "web.ts");
}

/** Writes `text` over the facet file, waits until the plugin is dirty, applies: the record's page step's failures. */
async function edited(text: string): Promise<readonly FailedPlugin[]> {
	await writeFile(file(), text);
	await until(server.plugins, (state) => state.dirty.includes(EXAMPLE), within("the edit marked", context));
	return webStep((await server.apply(context)).record);
}

/** The failures `record`'s page step lists. */
function webStep(record: ApplyRecord): readonly FailedPlugin[] {
	const host = record.steps.find(({ name }) => name === "web")?.hosts[0];
	assert.ok(host?.kind === "reloaded", "the page's step reloaded");
	return host.failed;
}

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
		assert.deepEqual(webFailures(), [BROKEN]);
		// A second tab of the owner's, or the page's next reload, telling the same.
		await report(anna, [BROKEN]);
		assert.deepEqual(logged(), ["example"]);
		assert.deepEqual(webStep((await server.apply(context)).record), [BROKEN]);
	});

	it("refuses the report of a person who is no owner and drops it; the owner's report of the same plugin then shows", async () => {
		const leo = await person(server, { name: "Leo" }, context);
		await assert.rejects(report(leo, [BROKEN]), (error) => isChordError(error, "forbidden"));
		assert.deepEqual(webFailures(), []);
		assert.deepEqual(logged(), []);
		await report(await owner(server, context), [BROKEN]);
		assert.deepEqual(webFailures(), [BROKEN]);
		assert.deepEqual(logged(), ["example"]);
	});

	it("keeps a still served script's failure behind its plugin's failed rebuild, and shows it once the file is back", async () => {
		const broken = await edited("export default ;\n");
		assert.deepEqual(
			broken.map(({ plugin }) => plugin),
			["example"],
			"the build's failure",
		);
		// A page opened meanwhile runs the last script served, which throws.
		await report(await owner(server, context), [BROKEN]);
		assert.deepEqual(logged(), ["example"]);
		assert.notDeepEqual(webFailures(), [BROKEN], "the build's failure alone while it stands");
		// Back to the script served: built again, nothing published anew, so no page tries it again.
		assert.deepEqual(await edited(THROWS), [BROKEN]);
		assert.deepEqual(webFailures(), [BROKEN]);
	});

	it("drops a late report of a plugin removed meanwhile", async () => {
		const anna = await owner(server, context);
		await report(anna, [BROKEN]);
		await rm(file());
		assert.deepEqual(webStep((await server.apply(context)).record), []);
		await report(anna, [BROKEN]);
		assert.deepEqual(webFailures(), []);
		assert.deepEqual(webStep((await server.apply(context)).record), []);
	});
});
