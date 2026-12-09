import { compile } from "@earendil-works/pi-schema";
import { describe, expect, it } from "vitest";
import { validateMcpServerConfig } from "../src/config.ts";
import { McpHttpServerSchema, McpStdioServerSchema } from "../src/config-schema.ts";

describe("config schema", () => {
	const checkStdio = compile(McpStdioServerSchema).check;
	const checkHttp = compile(McpHttpServerSchema).check;

	it("agrees with the validator on the shared fields", () => {
		// Entries the validator accepts must validate against the entry schemas.
		const stdioEntries = [
			{ command: "npx", args: ["-y", "server"], env: { KEY: "value" }, cwd: "./tools" },
			{ type: "stdio", command: "server", description: "Local tools", enabled: false, timeout: 30 },
		];
		for (const entry of stdioEntries) {
			expect(validateMcpServerConfig("server", entry).kind, JSON.stringify(entry)).toBe("stdio");
			expect(checkStdio(entry), JSON.stringify(entry)).toBe(true);
		}
		const httpEntries = [
			{ url: "https://example.com/mcp", headers: { Authorization: "Bearer x" } },
			{ type: "streamable-http", url: "https://example.com/mcp" },
			{
				url: "https://example.com/mcp",
				oauth: {
					clientId: "client",
					clientSecret: "secret",
					callbackUrl: "http://127.0.0.1:8080/cb",
					callbackPort: 8080,
					scope: "read write",
					clientName: "app",
					clientRegistration: "dcr",
					authServerMetadataUrl: "https://example.okta.com/.well-known/openid-configuration",
				},
			},
		];
		for (const entry of httpEntries) {
			expect(validateMcpServerConfig("server", entry).kind, JSON.stringify(entry)).toBe("http");
			expect(checkHttp(entry), JSON.stringify(entry)).toBe(true);
		}

		// Field values both the validator and the schemas reject.
		const invalidStdio = [
			{ command: "server", timeout: 0 },
			{ command: "server", args: "-y server" },
			{ command: "server", env: { KEY: 42 } },
		];
		for (const entry of invalidStdio) {
			expect(validateMcpServerConfig("server", entry).kind, JSON.stringify(entry)).toBe("invalid");
			expect(checkStdio(entry), JSON.stringify(entry)).toBe(false);
		}
		const invalidHttp = [
			{ url: "ftp://example.com/mcp" },
			{ url: "https://" },
			{ url: "https://example.com/mcp", oauth: { callbackPort: 0 } },
			{ url: "https://example.com/mcp", oauth: { callbackUrl: "http://example.com/cb" } },
			{ url: "https://example.com/mcp", oauth: { callbackUrl: "http://localhost/cb?x=1" } },
			{ url: "https://example.com/mcp", oauth: { clientName: "  " } },
			{ url: "https://example.com/mcp", oauth: { clientRegistration: "manual" } },
			{ url: "https://example.com/mcp", oauth: { authServerMetadataUrl: "http://example.com/metadata" } },
		];
		for (const entry of invalidHttp) {
			expect(validateMcpServerConfig("server", entry).kind, JSON.stringify(entry)).toBe("invalid");
			expect(checkHttp(entry), JSON.stringify(entry)).toBe(false);
		}
	});

	it("rejects unknown fields that the validator keeps for the application", () => {
		const entry = { command: "server", exposure: "direct" };
		expect(validateMcpServerConfig("server", entry).kind).toBe("stdio");
		expect(checkStdio(entry)).toBe(false);
	});
});
