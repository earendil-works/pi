import { afterEach, describe, expect, it, vi } from "vitest";
import {
	AI_TIMEOUT_DEFAULTS,
	configureTimeoutOverrides,
	getAiTimeoutMs,
	MAX_TIMEOUT_MS,
	parseTimeoutMs,
	resetTimeoutOverrides,
	timeoutEnvVarName,
	timeoutSignal,
} from "../src/utils/timeouts.ts";

afterEach(() => {
	resetTimeoutOverrides();
	vi.unstubAllEnvs();
});

describe("timeout configuration", () => {
	it("keeps the existing pi-ai timeout defaults", () => {
		expect(AI_TIMEOUT_DEFAULTS).toEqual({
			oauthRequestMs: 30_000,
			oauthCopilotRequestMs: 5_000,
			oauthDeviceCodeMs: 900_000,
			oauthGoogleCallbackMs: 600_000,
			oauthOpenRouterCallbackMs: 300_000,
			oauthRefreshMs: 15_000,
			openrouterModelsMs: 15_000,
			mistralResponseHeadersMs: 60_000,
			codexWebsocketConnectMs: 15_000,
		});
	});

	it("derives environment variable names from timeout names", () => {
		expect(timeoutEnvVarName("credentialCommandMs")).toBe("PI_TIMEOUT_CREDENTIAL_COMMAND_MS");
		expect(timeoutEnvVarName("oauthOpenRouterCallbackMs")).toBe("PI_TIMEOUT_OAUTH_OPEN_ROUTER_CALLBACK_MS");
	});

	it("parses positive millisecond values and rejects invalid ones", () => {
		expect(parseTimeoutMs(1500)).toBe(1500);
		expect(parseTimeoutMs("2500")).toBe(2500);
		expect(parseTimeoutMs(10.9)).toBe(10);
		expect(parseTimeoutMs(MAX_TIMEOUT_MS + 1000)).toBe(MAX_TIMEOUT_MS);
		for (const invalid of [undefined, null, "", "abc", 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
			expect(parseTimeoutMs(invalid)).toBeUndefined();
		}
	});

	it("resolves environment, then host override, then default", () => {
		expect(getAiTimeoutMs("oauthRefreshMs")).toBe(15_000);

		configureTimeoutOverrides({ oauthRefreshMs: 45_000 });
		expect(getAiTimeoutMs("oauthRefreshMs")).toBe(45_000);

		vi.stubEnv("PI_TIMEOUT_OAUTH_REFRESH_MS", "60000");
		expect(getAiTimeoutMs("oauthRefreshMs")).toBe(60_000);

		vi.stubEnv("PI_TIMEOUT_OAUTH_REFRESH_MS", "not-a-number");
		expect(getAiTimeoutMs("oauthRefreshMs")).toBe(45_000);

		resetTimeoutOverrides();
		expect(getAiTimeoutMs("oauthRefreshMs")).toBe(15_000);
	});

	it("ignores invalid host overrides", () => {
		configureTimeoutOverrides({ oauthRefreshMs: 0, openrouterModelsMs: 12_000 });
		expect(getAiTimeoutMs("oauthRefreshMs")).toBe(15_000);
		expect(getAiTimeoutMs("openrouterModelsMs")).toBe(12_000);
	});

	it("creates a timeout signal from the configured value", async () => {
		configureTimeoutOverrides({ oauthRefreshMs: 30 });
		const signal = timeoutSignal("oauthRefreshMs");
		expect(signal.aborted).toBe(false);
		await new Promise<void>((resolve) => {
			signal.addEventListener("abort", () => resolve(), { once: true });
		});
		expect(signal.aborted).toBe(true);
	});
});
