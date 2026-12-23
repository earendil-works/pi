/**
 * Named timeouts for the coding agent, plus the bridge to pi-ai's timeout
 * configuration. A timeout resolves from the `PI_TIMEOUT_<NAME>` environment
 * variable, then the matching key in the `timeouts` settings object, then its
 * built-in default.
 */

import {
	AI_TIMEOUT_DEFAULTS,
	type AiTimeoutName,
	configureTimeoutOverrides,
	getAiTimeoutMs,
	MAX_TIMEOUT_MS,
	parseTimeoutMs,
	resolveTimeoutMs,
	timeoutEnvVarName,
} from "@earendil-works/pi-ai/utils/timeouts";

export const CODING_AGENT_TIMEOUT_DEFAULTS = {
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
	mcpOauthLockStaleMs: 20_000,
	mcpOauthLockWaitMs: 25_000,
	llamaRequestMs: 15_000,
	terminalQueryMs: 100,
	terminalLostExitMs: 5_000,
	inputDrainMs: 1_000,
	tmuxProbeMs: 2_000,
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
} as const;

export const TIMEOUT_DEFAULTS = {
	...AI_TIMEOUT_DEFAULTS,
	...CODING_AGENT_TIMEOUT_DEFAULTS,
} as const;

export type TimeoutName = keyof typeof TIMEOUT_DEFAULTS;

export const TIMEOUT_DESCRIPTIONS: Record<TimeoutName, string> = {
	oauthRequestMs: "Timeout in milliseconds for OAuth token and device-flow HTTP requests.",
	oauthCopilotRequestMs: "Timeout in milliseconds for GitHub Copilot OAuth requests and retry budgets.",
	oauthDeviceCodeMs: "How long a device-code sign-in stays valid, in milliseconds.",
	oauthGoogleCallbackMs: "How long the Google AI Ultra browser sign-in waits for its callback, in milliseconds.",
	oauthOpenRouterCallbackMs: "How long the OpenRouter browser sign-in waits for its callback, in milliseconds.",
	oauthRefreshMs: "Timeout in milliseconds for refreshing an OAuth credential.",
	openrouterModelsMs: "Timeout in milliseconds for the OpenRouter user-model list request.",
	mistralResponseHeadersMs:
		"Fallback timeout in milliseconds for Mistral response headers when no request timeout is set.",
	codexWebsocketConnectMs: "Default OpenAI Codex WebSocket connect timeout in milliseconds.",
	credentialCommandMs: "Timeout in milliseconds for `!command` values in auth.json and provider config.",
	modelOperationMs:
		"Timeout in milliseconds for model runtime creation, credential resolution, and model catalog refreshes.",
	modelCatalogDiscoveryMs:
		"Timeout in milliseconds for discovering a provider's model catalog during model resolution.",
	remoteCatalogAttemptMs: "Timeout in milliseconds for one pi.dev model catalog request attempt.",
	httpFamilyAttemptMs: "Per-address connection attempt timeout in milliseconds for happy-eyeballs selection.",
	networkMs: "Timeout in milliseconds for package-manager commands, tool metadata requests, and the version check.",
	downloadMs: "Timeout in milliseconds for downloading external tool binaries.",
	mcpLoginMs: "Default timeout in milliseconds for `pi mcp login`.",
	mcpRequestMs: "Default timeout in milliseconds for MCP requests when a server sets no timeout.",
	mcpRestartConnectMs: "Timeout in milliseconds for reconnecting to an MCP server after a restart.",
	mcpStartupWaitMs: "How long in milliseconds the first prompt waits for MCP servers with direct tools.",
	mcpOauthLockStaleMs: "Age in milliseconds after which an MCP OAuth refresh lock is treated as stale.",
	mcpOauthLockWaitMs: "How long in milliseconds to wait for another process's MCP OAuth refresh lock.",
	llamaRequestMs: "Timeout in milliseconds for llama.cpp and Hugging Face requests.",
	terminalQueryMs: "Timeout in milliseconds for terminal color queries.",
	terminalLostExitMs: "How long in milliseconds session cleanup may run after the terminal is lost.",
	inputDrainMs: "How long in milliseconds Pi drains pending terminal input before exiting.",
	tmuxProbeMs: "Timeout in milliseconds for probing tmux keyboard options.",
	stdoutFlushMs: "Timeout in milliseconds for flushing stdout before exit.",
	clipboardCommandMs: "Default timeout in milliseconds for clipboard helper commands.",
	clipboardListMs: "Timeout in milliseconds for listing clipboard formats.",
	clipboardIoMs: "Timeout in milliseconds for reading or writing the clipboard.",
	shellProbeMs: "Timeout in milliseconds for shell and executable probes.",
	processKillWaitMs: "Timeout in milliseconds for the Windows taskkill helper.",
	codemodeWorkerWaitMs: "How long a codemode script waits for a free worker, in milliseconds.",
	codemodePendingWaitMs: "How long a codemode call waits for a pending tool namespace, in milliseconds.",
	execForceKillMs: "Delay in milliseconds before SIGKILL after a terminated child does not exit.",
	childStdioGraceMs: "Idle grace period in milliseconds for child stdout/stderr pipes after exit.",
	rpcStopWaitMs: "How long RPC client shutdown waits before killing the process, in milliseconds.",
	rpcRequestMs: "Timeout in milliseconds for an RPC response.",
	rpcWaitMs: "Default timeout in milliseconds for RPC client waits and event collection.",
};

export function getTimeoutMs(name: TimeoutName): number {
	return resolveTimeoutMs(name, TIMEOUT_DEFAULTS[name]);
}

export function createTimeoutSignal(name: TimeoutName, signal?: AbortSignal): AbortSignal {
	const timeout = AbortSignal.timeout(getTimeoutMs(name));
	return signal ? AbortSignal.any([signal, timeout]) : timeout;
}

/** Apply the settings manager's `timeouts` object to the process-wide timeout configuration. */
export function applySettingsTimeouts(settingsManager: {
	getTimeoutSettings(): Partial<Record<TimeoutName, number>>;
}): void {
	configureTimeoutOverrides(settingsManager.getTimeoutSettings());
}

/** Validate a settings `timeouts` object. Unknown keys are ignored for forward compatibility. */
export function parseTimeoutSettings(value: unknown): Partial<Record<TimeoutName, number>> {
	if (value === undefined) return {};
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		throw new Error("Invalid timeouts setting: expected an object");
	}
	const result: Partial<Record<TimeoutName, number>> = {};
	for (const [key, raw] of Object.entries(value)) {
		if (!(key in TIMEOUT_DEFAULTS)) continue;
		if (raw === undefined) continue;
		const parsed = parseTimeoutMs(raw);
		if (parsed === undefined) {
			throw new Error(`Invalid timeouts.${key} setting: ${String(raw)}`);
		}
		result[key as TimeoutName] = parsed;
	}
	return result;
}

export type { AiTimeoutName };
export { getAiTimeoutMs, MAX_TIMEOUT_MS, timeoutEnvVarName };
