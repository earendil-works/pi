import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";

const packageRoot = fileURLToPath(new URL("..", import.meta.url));

/** Every file the catalog generator loads, relative to packages/ai (as esbuild's metafile names them). */
async function generatorInputs(): Promise<string[]> {
	const result = await build({
		entryPoints: ["catalog/generate.ts"],
		absWorkingDir: packageRoot,
		bundle: true,
		platform: "node",
		format: "esm",
		write: false,
		metafile: true,
		logLevel: "silent",
	});
	return Object.keys(result.metafile.inputs);
}

describe("catalog import boundary", () => {
	// The publish workflow generates the catalog from source after `npm ci --ignore-scripts`, without building
	// workspace packages: one the generator reaches, even through a runtime module such as an API implementation,
	// is missing its dist there and fails generation, while it passes locally where dist exists.
	it("loads no other workspace package", async () => {
		const inputs = await generatorInputs();
		const otherWorkspacePackages = inputs.filter(
			(input) => input.startsWith("../") && !input.includes("node_modules"),
		);

		expect(inputs).toContain("catalog/generate.ts");
		expect(otherWorkspacePackages).toEqual([]);
	});
});
