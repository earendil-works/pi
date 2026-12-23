import { resetTimeoutOverrides } from "@earendil-works/pi-ai/utils/timeouts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveConfigValueUncached } from "../src/core/resolve-config-value.ts";
import { SettingsManager } from "../src/core/settings-manager.ts";
import {
	applySettingsTimeouts,
	createTimeoutSignal,
	getTimeoutMs,
	parseTimeoutSettings,
	TIMEOUT_DEFAULTS,
} from "../src/core/timeouts.ts";

beforeEach(() => {
	resetTimeoutOverrides();
});

afterEach(() => {
	resetTimeoutOverrides();
	vi.unstubAllEnvs();
});

describe("coding-agent timeout settings", () => {
	it("keeps the existing timeout defaults", () => {
		expect(TIMEOUT_DEFAULTS).toMatchObject({
			oauthRefreshMs: 15_000,
			credentialCommandMs: 10_000,
			modelOperationMs: 15_000,
			modelCatalogDiscoveryMs: 5_000,
			remoteCatalogAttemptMs: 4_000,
			httpFamilyAttemptMs: 2_000,
			networkMs: 10_000,
			downloadMs: 120_000,
			mcpLoginMs: 300_000,
			mcpRequestMs: 60_000,
			mcpRestartConnectMs: 10_000,
			mcpStartupWaitMs: 10_000,
			llamaRequestMs: 15_000,
			terminalQueryMs: 100,
			terminalLostExitMs: 5_000,
			stdoutFlushMs: 1_000,
			clipboardCommandMs: 3_000,
			clipboardListMs: 1_000,
			clipboardIoMs: 5_000,
			shellProbeMs: 5_000,
			processKillWaitMs: 2_000,
			codemodeWorkerWaitMs: 60_000,
			codemodePendingWaitMs: 60_000,
			execForceKillMs: 5_000,
			childStdioGraceMs: 100,
			rpcStopWaitMs: 1_000,
			rpcRequestMs: 30_000,
			rpcWaitMs: 60_000,
		});
	});

	it("applies settings and lets environment variables take precedence", () => {
		const settings = SettingsManager.inMemory({
			timeouts: { credentialCommandMs: 60_000, modelOperationMs: 120_000 },
		});
		applySettingsTimeouts(settings);
		expect(getTimeoutMs("credentialCommandMs")).toBe(60_000);
		expect(getTimeoutMs("modelOperationMs")).toBe(120_000);

		vi.stubEnv("PI_TIMEOUT_MODEL_OPERATION_MS", "30000");
		expect(getTimeoutMs("modelOperationMs")).toBe(30_000);
		expect(getTimeoutMs("credentialCommandMs")).toBe(60_000);
	});

	it("validates the timeouts setting", () => {
		const settings = SettingsManager.inMemory();
		expect(settings.getTimeoutSettings()).toEqual({});
		expect(parseTimeoutSettings({ unknownKey: 10, credentialCommandMs: 5 })).toEqual({ credentialCommandMs: 5 });
		expect(() => parseTimeoutSettings({ credentialCommandMs: 0 })).toThrow(
			"Invalid timeouts.credentialCommandMs setting",
		);
		expect(() => parseTimeoutSettings("disabled")).toThrow("Invalid timeouts setting");
	});

	it("uses the configured credential command timeout", () => {
		vi.stubEnv("PI_TIMEOUT_CREDENTIAL_COMMAND_MS", "100");
		const startedAt = Date.now();
		expect(resolveConfigValueUncached("!node -e \"setTimeout(() => console.log('late'), 1000)\"")).toBeUndefined();
		expect(Date.now() - startedAt).toBeLessThan(900);
	});

	it("aborts a model operation after the configured startup timeout", async () => {
		const settings = SettingsManager.inMemory({ timeouts: { modelOperationMs: 40 } });
		applySettingsTimeouts(settings);
		const signal = createTimeoutSignal("modelOperationMs");
		expect(signal.aborted).toBe(false);
		await new Promise<void>((resolve) => {
			signal.addEventListener("abort", () => resolve(), { once: true });
		});
		expect(signal.aborted).toBe(true);
	});
});
