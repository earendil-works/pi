import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Compile } from "typebox/compile";
import { afterEach, describe, expect, it } from "vitest";
import { renderConfigSchemas } from "../scripts/generate-schemas.ts";
import { KeybindingsManager } from "../src/core/keybindings.ts";
import { validateMcpServerConfig } from "../src/core/mcp-servers.ts";
import { ModelConfig } from "../src/core/model-config.ts";
import { SettingsManager } from "../src/core/settings-manager.ts";
import { SettingsSchema } from "../src/core/settings-schema.ts";
import { loadMcpConfig, OVERRIDE_KEYS, updateMcpServerConfig } from "../src/extensions/mcp/config.ts";
import { validateThemeJson } from "../src/modes/interactive/theme/theme-schema.ts";

const schemaBaseUrl = "https://pi.dev/schemas";
const temporaryDirectories: string[] = [];

afterEach(() => {
	for (const directory of temporaryDirectories.splice(0)) {
		rmSync(directory, { recursive: true, force: true });
	}
});

function createTemporaryDirectory(): string {
	const directory = mkdtempSync(join(tmpdir(), "pi-config-schema-test-"));
	temporaryDirectories.push(directory);
	return directory;
}

function schemaUrl(name: "models" | "settings" | "keybindings" | "theme" | "mcp"): string {
	return `${schemaBaseUrl}/${name}.schema.json`;
}

describe("generated configuration schemas", () => {
	it("matches the five committed artifacts", () => {
		const rendered = renderConfigSchemas();
		expect([...rendered.keys()]).toEqual([
			"schemas/models.schema.json",
			"schemas/settings.schema.json",
			"schemas/keybindings.schema.json",
			"schemas/theme.schema.json",
			"schemas/mcp.schema.json",
		]);
		for (const [relativePath, expected] of rendered) {
			expect(
				readFileSync(new URL(`../${relativePath}`, import.meta.url), "utf-8"),
				`${relativePath} is stale; run npm run generate:schemas`,
			).toBe(expected);
		}
	});

	it("preserves editor guidance in the generated theme schema", () => {
		const schema = JSON.parse(renderConfigSchemas().get("schemas/theme.schema.json") ?? "");
		const accent = schema.properties.colors.properties.accent;
		const colorValue = accent.$ref ? schema.$defs.ColorValue : accent;
		expect(schema).toMatchObject({
			title: "Pi Coding Agent Theme",
			description: "Theme schema for Pi coding agent",
			properties: {
				colors: {
					description: expect.stringContaining("use compatible fallbacks"),
					properties: {
						scrollbarTrack: { description: expect.stringContaining("falls back to muted") },
						accent: { description: "Primary accent color (logo, selected items, cursor)" },
					},
				},
				export: { description: expect.stringContaining("defaults derived from userMessageBg") },
			},
		});
		expect(colorValue).toMatchObject({
			anyOf: [{ description: expect.stringContaining("Hex color") }, expect.any(Object)],
		});
	});

	it("preserves moved model and settings guidance", () => {
		const models = JSON.parse(renderConfigSchemas().get("schemas/models.schema.json") ?? "");
		expect(models.$defs.ModelCost.properties).toMatchObject({
			input: { description: expect.stringContaining("USD per million tokens") },
			tiers: { description: expect.stringContaining("highest matching input threshold") },
		});
		expect(models.$defs.ModelInputLimits.properties).toMatchObject({
			maxRequestBytes: { description: expect.stringContaining("serialized provider request size") },
		});

		const settings = JSON.parse(renderConfigSchemas().get("schemas/settings.schema.json") ?? "");
		expect(settings.properties).toMatchObject({
			quietStartup: { description: expect.stringContaining("hide all startup output") },
			defaultTools: { description: expect.stringContaining("+name and -name") },
			fullscreenWheelScrollLines: { description: expect.stringContaining("1 to 100") },
		});
	});

	it.each([
		{
			name: "models.json",
			artifact: "schemas/models.schema.json",
			valid: {
				providers: {
					local: {
						compat: {
							zaiToolStream: true,
							thinkingTokenBudgetField: "thinking_budget",
							chatTemplateKwargs: { budget: { $var: "thinking.budget" } },
							supportsMidConvoSystemMessages: true,
						},
						models: [
							{
								id: "model",
								inputLimits: { maxRequestBytes: 1024, images: { maxPerRequest: 2 } },
								promptCache: { short: 300 },
							},
						],
					},
				},
			},
			invalid: { providers: { local: { models: [{ id: "" }] } } },
		},
		{
			name: "settings.json",
			artifact: "schemas/settings.schema.json",
			valid: {
				theme: "dark",
				cacheWarming: "idle",
				extensionSetting: { enabled: true },
				queueMode: "all",
				websockets: true,
				skills: { enableSkillCommands: true, customDirectories: ["./skills"] },
				retry: { maxDelayMs: 1000 },
			},
			invalid: { cacheWarming: "always" },
		},
		{
			name: "keybindings.json",
			artifact: "schemas/keybindings.schema.json",
			valid: { "app.session.new": "ctrl+n", "extension.action": ["alt+x"] },
			invalid: { "app.session.new": 42 },
		},
		{
			name: "mcp.json",
			artifact: "schemas/mcp.schema.json",
			valid: {
				$schema: `${schemaBaseUrl}/mcp.schema.json`,
				mcpServers: {
					filesystem: { command: "npx", args: ["-y", "@modelcontextprotocol/server-filesystem", "."] },
					docs: {
						url: "https://example.com/mcp",
						// biome-ignore lint/suspicious/noTemplateCurlyInString: literal config value reference
						headers: { Authorization: "Bearer ${DOCS_TOKEN}" },
						oauth: { clientId: "my-client", callbackPort: 8765 },
						exposure: "deferred",
						toolExposure: { search: "direct", "delete_*": "hidden" },
					},
					"internal-tools": { enabled: false },
				},
				autoEnableCodemode: false,
			},
			invalid: { mcpServers: { server: { command: 42 } } },
		},
	])("validates representative $name documents", ({ artifact, valid, invalid }) => {
		const schema = JSON.parse(renderConfigSchemas().get(artifact) ?? "");
		const validator = Compile(schema);
		expect(validator.Check(valid)).toBe(true);
		expect(validator.Check(invalid)).toBe(false);
	});

	it("names exactly the fields the loader lets project override entries set", () => {
		const schema = JSON.parse(renderConfigSchemas().get("schemas/mcp.schema.json") ?? "");
		const entries: { properties: Record<string, unknown>; required?: string[] }[] =
			schema.properties.mcpServers.patternProperties["^[A-Za-z0-9_-]+$"].anyOf;
		const override = entries.find((entry) => entry.required === undefined);
		expect(Object.keys(override?.properties ?? {}).sort()).toEqual([...OVERRIDE_KEYS].sort());
	});

	it("accepts $schema in mcp.json and keeps it when /mcp saves a change", () => {
		const directory = createTemporaryDirectory();
		const path = join(directory, "mcp.json");
		writeFileSync(path, JSON.stringify({ $schema: schemaUrl("mcp"), mcpServers: { docs: { command: "server" } } }));

		const loaded = loadMcpConfig({ agentDir: directory, cwd: directory, projectTrusted: false });
		expect(loaded.errors).toEqual([]);
		expect(loaded.servers.map((server) => server.name)).toEqual(["docs"]);

		updateMcpServerConfig(path, "docs", { enabled: false });
		expect(JSON.parse(readFileSync(path, "utf-8"))).toEqual({
			$schema: schemaUrl("mcp"),
			mcpServers: { docs: { command: "server", enabled: false } },
		});
	});

	it("agrees with the mcp.json runtime validator", () => {
		const schema = JSON.parse(renderConfigSchemas().get("schemas/mcp.schema.json") ?? "");
		const validator = Compile(schema);
		const checkEntry = (entry: unknown) => validator.Check({ mcpServers: { server: entry } });

		// Entries the runtime accepts must validate.
		for (const entry of [
			// biome-ignore lint/suspicious/noTemplateCurlyInString: literal config value reference
			{ command: "npx", args: ["-y", "server"], env: { KEY: "${KEY}" }, cwd: "./tools", timeout: 30 },
			{ type: "stdio", command: "server", description: "Local tools", enabled: false },
			{ command: "server", exposure: "codemode-deferred" },
			{ url: "https://example.com/mcp", headers: { Authorization: "Bearer x" } },
			{ type: "streamable-http", url: "https://example.com/mcp", auth: { provider: "anthropic" } },
			{
				url: "https://example.com/mcp",
				oauth: {
					// biome-ignore lint/suspicious/noTemplateCurlyInString: literal config value reference
					clientId: "${CLIENT_ID}",
					// biome-ignore lint/suspicious/noTemplateCurlyInString: literal config value reference
					clientSecret: "${SECRET}",
					callbackUrl: "http://127.0.0.1:8080/cb",
					callbackPort: 8080,
					scope: "read write",
					clientName: "pi",
					clientRegistration: "dcr",
					authServerMetadataUrl: "https://example.okta.com/.well-known/openid-configuration",
				},
			},
			{ url: "https://example.com/mcp", exposure: "hidden", toolExposure: { "get_*": "direct" } },
		]) {
			expect(typeof validateMcpServerConfig("server", entry), JSON.stringify(entry)).not.toBe("string");
			expect(checkEntry(entry), JSON.stringify(entry)).toBe(true);
		}

		// Entries both the runtime and the schema reject.
		for (const entry of [
			{ command: "server", exposure: "codemod" },
			{ command: "server", timeout: 0 },
			{ command: "server", toolExposure: { tool: "everywhere" } },
			{ command: "server", args: "-y server" },
			{ command: "server", env: { "A\nB": 42 } },
			{ type: "sse", url: "https://example.com/sse" },
			{ url: "ftp://example.com/mcp" },
			{ url: "https://" },
			{ url: "https://example.com/mcp", auth: { provider: "" } },
			{ url: "https://example.com/mcp", oauth: { callbackPort: 0 } },
			{ url: "https://example.com/mcp", oauth: { callbackUrl: "http://example.com/cb" } },
			{ url: "https://example.com/mcp", oauth: { callbackUrl: "http://localhost/cb?x=1" } },
			{ url: "https://example.com/mcp", oauth: { clientName: "" } },
			{ url: "https://example.com/mcp", oauth: { clientName: "  " } },
			{ url: "https://example.com/mcp", oauth: { clientRegistration: "manual" } },
			{ url: "https://example.com/mcp", oauth: { authServerMetadataUrl: "http://example.com/metadata" } },
		]) {
			expect(typeof validateMcpServerConfig("server", entry), JSON.stringify(entry)).toBe("string");
			expect(checkEntry(entry), JSON.stringify(entry)).toBe(false);
		}

		// The runtime keeps unknown fields; the schema flags them so editors catch mistyped keys.
		const typo = { command: "server", exposur: "direct" };
		expect(typeof validateMcpServerConfig("server", typo)).not.toBe("string");
		expect(checkEntry(typo)).toBe(false);

		// Same at the top level, where a mistyped key silently loads zero servers.
		expect(validator.Check({})).toBe(true);
		expect(validator.Check({ mcpSevers: { server: { command: "server" } } })).toBe(false);
		expect(validator.Check({ autoEnableCodeMode: true })).toBe(false);

		// Server names outside the runtime's allowed characters are rejected.
		expect(validator.Check({ mcpServers: { "bad name": { command: "server" } } })).toBe(false);

		// Documented intentional strictness (see mcp-config-schema.ts): the runtime accepts these.
		const uppercaseScheme = { url: "HTTPS://example.com/mcp" };
		expect(typeof validateMcpServerConfig("server", uppercaseScheme)).not.toBe("string");
		expect(checkEntry(uppercaseScheme)).toBe(false);
		const bothTransports = { url: "https://example.com/mcp", command: "server" };
		expect(typeof validateMcpServerConfig("server", bothTransports)).not.toBe("string");
		expect(checkEntry(bothTransports)).toBe(false);

		// Documented cross-field looseness: the runtime rejects auth over plain http off loopback.
		const authOverHttp = { url: "http://example.com/mcp", auth: { provider: "corp" } };
		expect(typeof validateMcpServerConfig("server", authOverHttp)).toBe("string");
		expect(checkEntry(authOverHttp)).toBe(true);
	});

	it("rejects non-positive model token limits", () => {
		const schema = JSON.parse(renderConfigSchemas().get("schemas/models.schema.json") ?? "");
		const validator = Compile(schema);
		for (const field of ["contextWindow", "maxTokens"] as const) {
			for (const value of [0, -1]) {
				expect(
					validator.Check({ providers: { local: { models: [{ id: "model", [field]: value }] } } }),
					`models[].${field}=${value}`,
				).toBe(false);
				expect(
					validator.Check({ providers: { local: { modelOverrides: { model: { [field]: value } } } } }),
					`modelOverrides.${field}=${value}`,
				).toBe(false);
			}
		}
		expect(
			validator.Check({
				providers: {
					local: {
						models: [{ id: "model", contextWindow: 1, maxTokens: 1 }],
						modelOverrides: { model: { contextWindow: 1, maxTokens: 1 } },
					},
				},
			}),
		).toBe(true);
	});

	it("reports models errors against the schema of the entry's type, next to other errors", async () => {
		const directory = createTemporaryDirectory();
		const path = join(directory, "models.json");
		writeFileSync(
			path,
			JSON.stringify({
				providers: {
					local: {
						models: [
							{ type: "classifier", id: "jev", api: "typesafe-system-one" },
							{ type: "video", id: "clip" },
							{ type: null, id: "nothing" },
						],
						classifierModelOverrides: { "jev-latest": { contextWindow: 0 } },
					},
				},
			}),
		);

		const error = (await ModelConfig.load(path)).getError() ?? "";
		expect(error).toContain("providers.local.models.0.contextWindow");
		expect(error).toContain('providers.local.models.1.type: must be "chat", "image" or "classifier"');
		expect(error).toContain('providers.local.models.2.type: must be "chat", "image" or "classifier"');
		expect(error).toContain("providers.local.classifierModelOverrides.jev-latest.contextWindow");
		// Errors of the other types' schemas would only confuse.
		expect(error).not.toContain("anyOf");
		expect(error).not.toContain("constant");
	});

	it("publishes no TypeBox-internal keywords in the models schema", () => {
		// "~optional" and other "~" keys are TypeBox markers; JSON Schema validators reject unknown keywords.
		expect(renderConfigSchemas().get("schemas/models.schema.json")).not.toMatch(/"~[a-z]+"/);
	});

	it("validates keybinding syntax", () => {
		const schema = JSON.parse(renderConfigSchemas().get("schemas/keybindings.schema.json") ?? "");
		const validator = Compile(schema);
		for (const binding of ["a", "9", "pageUp", "+", "ctrl+shift+x", "alt+ctrl+?", "ctrl+shift+alt+super+f12"]) {
			expect(validator.Check({ "extension.action": binding }), binding).toBe(true);
		}
		for (const binding of [
			"",
			"Ctrl+x",
			"control+x",
			"ctrl+not-a-key",
			"ctrl+ctrl+x",
			"ctrl+shift+alt+super+ctrl+x",
		]) {
			expect(validator.Check({ "extension.action": binding }), binding).toBe(false);
		}
	});

	it("rejects settings values that runtime accessors reject", () => {
		const validator = Compile(SettingsSchema);
		for (const invalid of [
			{ compaction: { reserveTokens: -1 } },
			{ compaction: { keepRecentTokens: 1.5 } },
			{
				compaction: {
					modelOverrides: { "provider/model": { reserveTokens: Number.MAX_SAFE_INTEGER + 1 } },
				},
			},
			{ httpIdleTimeoutMs: -1 },
			{ websocketConnectTimeoutMs: -1 },
			{ httpIdleTimeoutMs: "bogus" },
			{ websocketConnectTimeoutMs: "30000" },
			{ codemode: { inlineBudget: -1 } },
		]) {
			expect(validator.Check(invalid)).toBe(false);
		}
		expect(
			validator.Check({
				compaction: {
					reserveTokens: 0,
					keepRecentTokens: Number.MAX_SAFE_INTEGER,
					modelOverrides: { "provider/model": { reserveTokens: 0 } },
				},
				httpIdleTimeoutMs: 0,
				websocketConnectTimeoutMs: "disabled",
				codemode: { inlineBudget: 0 },
			}),
		).toBe(true);
	});

	it("describes legacy settings migrations accurately", () => {
		const schema = JSON.parse(renderConfigSchemas().get("schemas/settings.schema.json") ?? "") as {
			properties: {
				queueMode: { description: string };
				retry: { properties: { maxDelayMs: { description: string } } };
			};
		};
		expect(schema.properties.retry.properties.maxDelayMs.description).toContain("provider.maxRetryDelayMs");
		expect(schema.properties.queueMode.description).toBe("Legacy setting migrated to steeringMode.");
	});

	it("accepts custom compatibility settings and rejects malformed known fields", async () => {
		const directory = createTemporaryDirectory();
		const path = join(directory, "models.json");
		const compat = {
			customOption: "value",
			supportsStore: true,
			supportsAdditionalTools: true,
		};
		writeFileSync(path, JSON.stringify({ providers: { demo: { api: "custom-api", compat } } }));

		const config = await ModelConfig.load(path);
		expect(config.getError()).toBeUndefined();
		expect(config.getProvider("demo")?.compat).toEqual(compat);

		writeFileSync(path, JSON.stringify({ providers: { demo: { compat: { supportsLongCacheRetention: "yes" } } } }));
		expect((await ModelConfig.load(path)).getError()).toContain("Invalid models.json schema");
	});

	it("validates $schema in models.json at runtime", async () => {
		const directory = createTemporaryDirectory();
		const path = join(directory, "models.json");
		writeFileSync(
			path,
			JSON.stringify({
				$schema: schemaUrl("models"),
				providers: { demo: { baseUrl: "http://localhost:9931/v1", models: [{ id: "demo" }] } },
			}),
		);

		const config = await ModelConfig.load(path);
		expect(config.getError()).toBeUndefined();
		expect(config.getProvider("demo")?.models?.[0]?.id).toBe("demo");

		writeFileSync(
			path,
			JSON.stringify({ $schema: schemaUrl("models"), providers: { demo: { models: [{ id: "" }] } } }),
		);
		expect((await ModelConfig.load(path)).getError()).toContain("Invalid models.json schema");

		writeFileSync(path, JSON.stringify({ $schema: 42, providers: {} }));
		expect((await ModelConfig.load(path)).getError()).toContain("$schema");
	});

	it("accepts $schema in settings.json and preserves unknown settings", () => {
		const directory = createTemporaryDirectory();
		writeFileSync(
			join(directory, "settings.json"),
			JSON.stringify({ $schema: schemaUrl("settings"), theme: "light", extensionSetting: { enabled: true } }),
		);

		const manager = SettingsManager.create(directory, directory);
		expect(manager.getTheme()).toBe("light");
		expect(manager.getGlobalSettings()).toMatchObject({
			$schema: schemaUrl("settings"),
			extensionSetting: { enabled: true },
		});
	});

	it("accepts $schema in keybindings.json without treating it as an action", () => {
		const directory = createTemporaryDirectory();
		writeFileSync(
			join(directory, "keybindings.json"),
			JSON.stringify({
				$schema: schemaUrl("keybindings"),
				"app.session.new": "ctrl+n",
				"extension.invalid": "ctrl+not-a-key",
			}),
		);

		const manager = KeybindingsManager.create(directory);
		expect(manager.getUserBindings()).toEqual({ "app.session.new": "ctrl+n" });
		expect(manager.getEffectiveConfig()["app.session.new"]).toBe("ctrl+n");
	});

	it("accepts $schema in themes and rejects malformed themes", () => {
		const builtIn = JSON.parse(
			readFileSync(new URL("../src/modes/interactive/theme/dark.json", import.meta.url), "utf-8"),
		) as Record<string, unknown>;
		expect(validateThemeJson("custom", { ...builtIn, $schema: schemaUrl("theme"), name: "custom" }).name).toBe(
			"custom",
		);
		expect(() => validateThemeJson("invalid", { ...builtIn, name: "invalid/name" })).toThrow(
			"theme names cannot contain",
		);
		expect(() => validateThemeJson("invalid", { ...builtIn, colors: {} })).toThrow("Missing required color tokens");
		for (const invalid of [
			{ ...builtIn, unexpected: true },
			{
				...builtIn,
				colors: { ...(builtIn.colors as Record<string, unknown>), scrollbarThmb: "" },
			},
			{ ...builtIn, export: { unexpected: "" } },
		]) {
			expect(() => validateThemeJson("invalid", invalid)).toThrow(/additional properties/i);
		}
	});
});
