import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

interface CodingAgentPackageJson {
	bin: { pi: string };
	main: string;
	exports: {
		".": { import: string; types: string };
		"./rpc-entry": { import: string };
	};
	dependencies: Record<string, string>;
	devDependencies: Record<string, string>;
}

const packageJson = JSON.parse(
	readFileSync(new URL("../package.json", import.meta.url), "utf8"),
) as CodingAgentPackageJson;

describe("package distribution entrypoints", () => {
	test("uses the bundle for executables and modular output for libraries", () => {
		expect(packageJson.bin.pi).toBe("dist/bundle/cli.js");
		expect(packageJson.main).toBe("./dist/index.js");
		expect(packageJson.exports["."].import).toBe("./dist/index.js");
		expect(packageJson.exports["./rpc-entry"].import).toBe("./dist/bundle/rpc-entry.js");
	});

	// leo-labs-ai/pi-mono#693: a runtime dependency also listed under devDependencies can be
	// locked as dev-only, so `npm ci --omit=dev` drops it from production installs.
	test("declares runtime dependencies only as production dependencies", () => {
		const duplicated = Object.keys(packageJson.dependencies).filter((name) => name in packageJson.devDependencies);
		expect(duplicated).toEqual([]);
	});
});
