import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { applyGoogleFamilyRules } from "../catalog/families/google.ts";
import type { ModelsDevV2Catalog, ModelsDevV2Model } from "../catalog/sources/models-dev.ts";
import type { Api, Model, ThinkingLevelMap } from "../src/types.ts";
import { writeUpstreamMock } from "./catalog-generation-utils.ts";

type Effort = NonNullable<ModelsDevV2Model["capabilities"]["reasoning"]["effort"]>;
type EffortsById = Record<string, Effort | undefined>;

const packageRoot = fileURLToPath(new URL("..", import.meta.url));
const temporaryRoots: string[] = [];

afterEach(() => {
	for (const root of temporaryRoots.splice(0)) rmSync(root, { force: true, recursive: true });
});

function modelsDevProvider(effortsById: EffortsById): ModelsDevV2Catalog[string] {
	const models = Object.entries(effortsById).map(
		([id, effort]): ModelsDevV2Model => ({
			id,
			type: "chat",
			name: id,
			modalities: { input: ["text"], output: ["text"] },
			capabilities: { tools: { supported: true }, reasoning: { supported: true, ...(effort ? { effort } : {}) } },
			api: {},
		}),
	);
	return { models: Object.fromEntries(models.map((model) => [model.id, model])) };
}

/** Generates the google and google-vertex catalogs from models.dev entries with the given effort levels. */
function generateGoogleModels(
	google: EffortsById,
	vertex: EffortsById,
): Record<"google" | "google-vertex", Record<string, Model<Api>>> {
	const root = mkdtempSync(join(tmpdir(), "pi-google-generation-"));
	temporaryRoots.push(root);
	const preloadPath = join(root, "mock-catalog.mjs");
	const outputPath = join(root, "catalog");
	writeUpstreamMock(preloadPath, { google: modelsDevProvider(google), "google-vertex": modelsDevProvider(vertex) });
	const result = spawnSync(
		process.execPath,
		["--import", pathToFileURL(preloadPath).href, "catalog/generate.ts", "--json-only", "--json-output", outputPath],
		{ cwd: packageRoot, encoding: "utf8", timeout: 10_000 },
	);
	expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
	expect(result.stderr).toBe("");
	const read = (provider: string) =>
		JSON.parse(readFileSync(join(outputPath, `providers/${provider}.json`), "utf8")) as Record<string, Model<Api>>;
	return { google: read("google"), "google-vertex": read("google-vertex") };
}

const GEMINI_3_OR_LATER = { thinkingConfig: "level", requiresToolCallId: true, supportsStrictMode: true };
const GEMINI_2_5 = { thinkingConfig: "budget", requiresToolCallId: false, supportsStrictMode: false };

describe("Google model generation", () => {
	it("sets the Gemini API flags on google and google-vertex models, also for IDs without a version", () => {
		const models = generateGoogleModels(
			{
				"gemini-helium": ["minimal", "low", "medium", "high", "xhigh"],
				"gemini-3.5-flash": ["minimal", "low", "medium", "high"],
				"gemini-flash-latest": ["low", "medium", "high"],
				"gemini-2.5-flash": undefined,
				"gemma-4-31b-it": undefined,
			},
			{ "gemini-helium": ["minimal", "low", "medium", "high", "xhigh"], "gemini-2.5-pro": undefined },
		);

		expect(models.google["gemini-helium"]?.compat).toEqual(GEMINI_3_OR_LATER);
		// A rolling alias takes its own models.dev entry, not that of a model it once pointed to.
		expect(models.google["gemini-flash-latest"]?.compat).toEqual(GEMINI_3_OR_LATER);
		expect(models.google["gemini-flash-latest"]?.thinkingLevelMap?.minimal).toBeNull();
		expect(models.google["gemini-2.5-flash"]?.compat).toEqual(GEMINI_2_5);
		// Gemma 4 takes thinking levels but is no Gemini model.
		expect(models.google["gemma-4-31b-it"]?.compat).toEqual({
			thinkingConfig: "level",
			requiresToolCallId: false,
			supportsStrictMode: false,
		});
		expect(models["google-vertex"]["gemini-helium"]?.compat).toEqual(GEMINI_3_OR_LATER);
		expect(models["google-vertex"]["gemini-2.5-pro"]?.compat).toEqual(GEMINI_2_5);
	});
});

function googleModel(id: string, thinkingLevelMap?: ThinkingLevelMap): Model<"google-generative-ai"> {
	return {
		id,
		name: id,
		api: "google-generative-ai",
		provider: "google",
		baseUrl: "https://example.invalid/v1beta",
		reasoning: true,
		...(thinkingLevelMap ? { thinkingLevelMap } : {}),
		input: ["text"],
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
		contextWindow: 128000,
		maxTokens: 4096,
	};
}

describe("applyGoogleFamilyRules", () => {
	it("treats a versioned Gemini 3+ ID as Gemini 3+ when models.dev lists no levels for it", () => {
		const model = googleModel("gemini-3.9-flash");

		applyGoogleFamilyRules(model);

		expect(model.compat).toEqual(GEMINI_3_OR_LATER);
	});

	it("keeps the flags the provider set", () => {
		const model = { ...googleModel("gemini-helium", { minimal: "minimal" }), compat: { supportsStrictMode: false } };

		applyGoogleFamilyRules(model);

		expect(model.compat).toEqual({ ...GEMINI_3_OR_LATER, supportsStrictMode: false });
	});
});
