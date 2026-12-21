// A plugin's own config file end to end (`test/plugins/config-probe`, a test server): declared in the plugin's facet,
// followed by its host-lifetime keeper from its activation, reported per generation, and shown in the reader's reports
// through the file's display; `check` waits for the keeper's report of the generation it settled.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { testServer, within } from "@earendil-works/pi-roam/v1/testing";

const NAME = "roam-test-config-probe.json";

describe("a plugin's config file", () => {
	it("is followed by its keeper, whose report of each edit `check` waits for", async (t) => {
		const server = await testServer({ plugins: ["test/plugins/config-probe"] }, context);
		t.after(() => server.close(context));
		const { config } = (await server.host.registry(ServerRuntime, context)).value;
		const greeting = (files: Awaited<ReturnType<typeof config.check>>["files"]) =>
			files.find(({ name }) => name === NAME)?.entries.find(({ at }) => at === "/greeting")?.effective;
		const before = await config.check(within("the keeper's first report", context));
		assert.equal(before.checked, true);
		assert.equal(greeting(before.files), undefined);
		const declaredBy = before.files.find(({ name }) => name === NAME)?.declaredBy;
		assert.equal(declaredBy?.endsWith("config-probe"), true);
		await writeFile(join(server.dataDir, NAME), '{ "greeting": "hello" }');
		const after = await config.check(within("the keeper's report of the edit", context));
		assert.equal(after.checked, true);
		assert.equal(greeting(after.files), "hello");
		const file = after.files.find(({ name }) => name === NAME);
		assert.deepEqual(file?.layers.find(({ layer }) => layer === "pi")?.leaves, [{ at: "/greeting", value: "hello" }]);
		assert.deepEqual(file?.pending, []);
	});
});
