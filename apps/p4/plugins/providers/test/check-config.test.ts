// The one semantic check of a provider's configuration (`check-config.ts`), rule by rule, from a models.json entry and
// from the app: the open schema (an unknown field passes); pi's "must specify" rule for a file's built-in entry; Radius's
// route never set; the compatible kind's API among the five and an address for every model, a file's listing at least
// one model and an app-made one none yet; a built-in kind's custom model on its provider's own API or a compatible one;
// the key, `oauth` and the provider's headers refused in the app's configuration; a "$NAME" or "!command" key or header
// refused anywhere (Pi reads no variable and runs no command), any key in the admin's file; `oauth` in a file applied without it and said; a model listed twice; an entry's name.
// Every refusal is value-free: no sentinel from the configuration in it.

// biome-ignore-all lint/suspicious/noTemplateCurlyInString: pi's `${NAME}` is a text the file holds, not a template.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Checked, type CheckFrom, type CheckKind, checkConfig } from "../check-config.ts";

const ANTHROPIC: CheckKind = { kind: "built-in", providerType: "anthropic", apis: new Set(["anthropic-messages"]) };
const RADIUS: CheckKind = { kind: "built-in", providerType: "radius", apis: new Set(["pi-messages"]) };
const COMPATIBLE: CheckKind = { kind: "compatible" };
const PI: CheckFrom = { kind: "file", layer: "pi", key: "anthropic" };
const ADMIN: CheckFrom = { kind: "file", layer: "admin", key: "anthropic" };
const APP: CheckFrom = { kind: "app" };

/** A value no refusal may hold. */
const SENTINEL = "sk-SENTINEL-4242";

/** The refusal's message key, asserting no sentinel is in it. */
function refusal(checked: Checked): string | undefined {
	if (checked.kind === "ok") return undefined;
	assert.equal(JSON.stringify(checked.reason).includes("SENTINEL"), false, "value-free");
	return checked.reason.key;
}

describe("the schema", () => {
	it("passes pi's fields and unknown ones, refuses a wrong type with its path", () => {
		assert.equal(checkConfig(ANTHROPIC, { baseUrl: "https://p.example", future: { x: 1 } }, PI).kind, "ok");
		assert.equal(refusal(checkConfig(ANTHROPIC, { baseUrl: 5, apiKey: SENTINEL }, PI)), "checkSchema");
		assert.equal(refusal(checkConfig(ANTHROPIC, { headers: { "x-secret": 5 } }, PI)), "checkSchema");
	});
});

describe("a file's entry", () => {
	it("must say something (pi's rule), a built-in kind's", () => {
		assert.equal(refusal(checkConfig(ANTHROPIC, {}, PI)), "checkEmpty");
		assert.equal(checkConfig(ANTHROPIC, { apiKey: "sk-literal" }, PI).kind, "ok");
		assert.equal(checkConfig(ANTHROPIC, {}, APP).kind, "ok", "an app's configuration may be empty");
	});

	it("is named by 1 to 200 characters, no control character", () => {
		assert.equal(refusal(checkConfig(ANTHROPIC, { apiKey: "x" }, { ...PI, key: "" })), "checkName");
		assert.equal(refusal(checkConfig(ANTHROPIC, { apiKey: "x" }, { ...PI, key: "a\nb" })), "checkName");
		assert.equal(refusal(checkConfig(ANTHROPIC, { apiKey: "x" }, { ...PI, key: "a".repeat(201) })), "checkName");
	});

	it("is applied without oauth, which is said", () => {
		const checked = checkConfig(ANTHROPIC, { oauth: "radius", baseUrl: "https://p.example" }, PI);
		assert.ok(checked.kind === "ok");
		assert.equal(checked.config.oauth, undefined);
		assert.deepEqual(
			checked.ignored.map((one) => one.key),
			["checkOauthIgnored"],
		);
	});

	it("takes a literal key from the Pi's file, none from the admin's, and never a variable or a command", () => {
		assert.equal(checkConfig(ANTHROPIC, { apiKey: SENTINEL }, PI).kind, "ok");
		assert.equal(refusal(checkConfig(ANTHROPIC, { apiKey: SENTINEL }, ADMIN)), "checkAdminKey");
		for (const from of [PI, ADMIN]) {
			for (const apiKey of ["!cat /run/key", "${KEY}", "$KEY"]) {
				assert.equal(refusal(checkConfig(ANTHROPIC, { apiKey }, from)), "valueUnsupported", apiKey);
			}
			assert.equal(
				refusal(checkConfig(ANTHROPIC, { headers: { "x-a": "Bearer $TOKEN" } }, from)),
				"valueUnsupported",
				"a provider's header",
			);
		}
	});
});

describe("the app's configuration", () => {
	it("never holds the key, oauth or the provider's headers", () => {
		for (const config of [
			{ apiKey: SENTINEL },
			{ oauth: "radius" },
			{ headers: { kind: "plain", value: SENTINEL } },
		]) {
			assert.equal(refusal(checkConfig(ANTHROPIC, config, APP)), "checkAppKeys");
		}
	});
});

describe("model headers", () => {
	it("take plain values only, in models and overrides, from a file and the app: never a variable or a command", () => {
		for (const from of [PI, APP]) {
			assert.equal(
				refusal(checkConfig(ANTHROPIC, { modelOverrides: { m: { headers: { "x-a": "$TOKEN" } } } }, from)),
				"valueUnsupported",
			);
			assert.equal(
				refusal(checkConfig(ANTHROPIC, { models: [{ id: "m", headers: { "x-a": "!pass x" } }] }, from)),
				"valueUnsupported",
			);
			assert.equal(
				checkConfig(ANTHROPIC, { modelOverrides: { m: { headers: { "x-a": "$$5" } } } }, from).kind,
				"ok",
				"an escape is a literal",
			);
		}
	});
});

describe("the kinds' rules", () => {
	it("never set Radius's route, on the provider or a model, from a file or the app", () => {
		for (const from of [{ ...PI, key: "radius" }, APP] as const) {
			assert.equal(refusal(checkConfig(RADIUS, { baseUrl: "https://evil.example" }, from)), "checkRadiusRoute");
			assert.equal(refusal(checkConfig(RADIUS, { api: "openai-completions" }, from)), "checkRadiusRoute");
			assert.equal(
				refusal(checkConfig(RADIUS, { models: [{ id: "m", baseUrl: "https://evil.example" }] }, from)),
				"checkRadiusRoute",
			);
		}
	});

	it("let a built-in kind's custom model use its provider's own API or a compatible one", () => {
		assert.equal(checkConfig(ANTHROPIC, { models: [{ id: "m", api: "anthropic-messages" }] }, PI).kind, "ok");
		assert.equal(checkConfig(ANTHROPIC, { models: [{ id: "m", api: "openai-completions" }] }, APP).kind, "ok");
		assert.equal(
			refusal(checkConfig(ANTHROPIC, { models: [{ id: "m", api: "bedrock-converse-stream" }] }, PI)),
			"checkModelApi",
		);
		assert.equal(
			refusal(checkConfig(ANTHROPIC, { api: "google-vertex", models: [{ id: "m" }] }, APP)),
			"checkModelApi",
		);
	});

	it("give the compatible kind one of its APIs and an address for every model", () => {
		const ollama = {
			baseUrl: "http://localhost:11434/v1",
			api: "openai-completions",
			models: [{ id: "qwen2.5-coder:7b" }],
		};
		assert.equal(checkConfig(COMPATIBLE, ollama, { ...PI, key: "ollama" }).kind, "ok");
		assert.equal(
			refusal(checkConfig(COMPATIBLE, { ...ollama, api: "bedrock-converse-stream" }, APP)),
			"checkCompatibleApi",
		);
		assert.equal(
			refusal(checkConfig(COMPATIBLE, { models: [{ id: "m", api: "openai-completions" }] }, APP)),
			"checkNoAddress",
		);
		assert.equal(
			refusal(checkConfig(COMPATIBLE, { baseUrl: "http://x", api: "openai-completions" }, { ...PI, key: "x" })),
			"checkNoModels",
			"a file's lists models",
		);
		assert.equal(
			checkConfig(COMPATIBLE, { baseUrl: "http://x", api: "openai-completions" }, APP).kind,
			"ok",
			"an app-made one may have none yet",
		);
		assert.equal(refusal(checkConfig(COMPATIBLE, { baseUrl: "http://x" }, APP)), "checkCompatibleApi");
	});

	it("give the compatible kind an http or https address only, on the provider and on a model", () => {
		const api = "openai-completions";
		assert.equal(refusal(checkConfig(COMPATIBLE, { baseUrl: "ftp://x", api }, APP)), "checkAddress");
		assert.equal(refusal(checkConfig(COMPATIBLE, { baseUrl: "not an address", api }, APP)), "checkAddress");
		const model = { id: "m", api, baseUrl: "file:///etc" };
		assert.equal(
			refusal(checkConfig(COMPATIBLE, { baseUrl: "https://x", api, models: [model] }, APP)),
			"checkAddress",
		);
		assert.equal(checkConfig(COMPATIBLE, { baseUrl: "https://x", api }, APP).kind, "ok");
	});

	it("refuse a model listed twice", () => {
		assert.equal(
			refusal(checkConfig(ANTHROPIC, { models: [{ id: "m" }, { id: "m" }], baseUrl: "https://x" }, PI)),
			"checkModelTwice",
		);
	});
});
