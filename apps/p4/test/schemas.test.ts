// The published schemas of `pi.json` (`scripts/generate-schemas.ts`): the committed files are what the script renders,
// and an editor checking against them flags what the config reader refuses in device policy (the port, a plugins
// section, a Radius pin) while a Pi's own file with `$schema` passes.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { compile, type JsonSchema } from "@earendil-works/pi-schema";
import { renderSchemas } from "../scripts/generate-schemas.ts";

const FOLDER = new URL("../schemas/", import.meta.url);

/** A published schema, read from its committed file. */
async function published(file: string): Promise<JsonSchema> {
	return JSON.parse(await readFile(new URL(file, FOLDER), "utf8")) as JsonSchema;
}

describe("the published schemas", () => {
	it("are the files the script renders (npm run generate:schemas)", async () => {
		for (const [file, text] of renderSchemas()) {
			assert.equal(await readFile(new URL(file, FOLDER), "utf8"), text, `${file} is up to date`);
		}
	});

	it("take a Pi's own pi.json with $schema, and refuse in device policy what the reader refuses there", async () => {
		const own = compile(await published("p4.schema.json"));
		assert.ok(
			own.check({ $schema: "https://pi.dev/schemas/p4.schema.json", port: 9000, plugins: { off: ["pi.ssh"] } }),
		);
		const admin = compile(await published("p4-admin.schema.json"));
		assert.ok(admin.check({ $schema: "x", kinds: { "pi.mcp.server": { allow: [{ url: "https://mcp.acme/" }] } } }));
		for (const refused of [{ port: 1 }, { plugins: { on: ["x"] } }, { radius: { org: "x" } }]) {
			assert.equal(admin.check(refused), false, `device policy refuses ${JSON.stringify(refused)}`);
		}
	});
});
