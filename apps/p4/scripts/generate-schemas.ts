// The published schemas of p4's own files (target §28; `npm run generate:schemas`): `p4.schema.json` for a Pi's own
// `pi.json`, `p4-admin.schema.json` for the device policy's, generated from the schemas the config reader checks with,
// and `p4-plugin.schema.json` for a plugin's `plugin.json` (the manifest as written, `src/plugin-manifest.ts`), as pi's
// own (`packages/coding-agent/scripts/generate-schemas.ts`): draft 2020-12, `$id` on pi.dev, a
// "generated" comment. Committed in `schemas/` and shipped in the package; `test/schemas.test.ts` keeps them equal to
// what this renders.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Schema } from "@earendil-works/chord";
import { AdminPiConfig, PiConfig } from "../src/config/pi-config.ts";
import { PluginManifestFile } from "../src/plugin-manifest.ts";

const SCHEMA_BASE = "https://pi.dev/schemas";
const DRAFT = "https://json-schema.org/draft/2020-12/schema";
const GENERATED =
	"This file is generated from TypeScript source. Do not edit it manually; run npm run generate:schemas.";

/**
 * Each schema by its file. A file's `$schema` key is allowed (the reader drops it before checking); the device
 * policy's `radius` is left out: the reader declares it only to refuse it with its own text.
 */
const SCHEMAS: Readonly<Record<string, Schema>> = {
	"p4.schema.json": withSchemaKey(PiConfig),
	"p4-admin.schema.json": withSchemaKey(withoutProperty(AdminPiConfig, "radius")),
	"p4-plugin.schema.json": withSchemaKey(PluginManifestFile),
};

/** The schemas' files, by name, as this script writes them. */
export function renderSchemas(): ReadonlyMap<string, string> {
	const rendered = new Map<string, string>();
	for (const [file, schema] of Object.entries(SCHEMAS)) {
		const text = JSON.stringify(
			{ $schema: DRAFT, $id: `${SCHEMA_BASE}/${file}`, $comment: GENERATED, ...schema },
			null,
			2,
		);
		rendered.set(file, `${text}\n`);
	}
	return rendered;
}

/** `schema` with a `$schema` string property beside its own. */
function withSchemaKey(schema: Schema): Schema {
	const properties = (schema.properties ?? {}) as Record<string, Schema>;
	return { ...schema, properties: { $schema: { type: "string" }, ...properties } };
}

/** `schema` without its property `name`. */
function withoutProperty(schema: Schema, name: string): Schema {
	const { [name]: _left, ...properties } = (schema.properties ?? {}) as Record<string, Schema>;
	return { ...schema, properties };
}

if (import.meta.main) {
	const folder = fileURLToPath(new URL("../schemas/", import.meta.url));
	mkdirSync(folder, { recursive: true });
	for (const [file, text] of renderSchemas()) {
		writeFileSync(join(folder, file), text);
		console.log(`Generated apps/p4/schemas/${file}`);
	}
}
