function abortReason(signal: AbortSignal): unknown {
	if (signal.reason !== undefined) return signal.reason;
	const error = new Error("The operation was aborted");
	error.name = "AbortError";
	return error;
}

/** Create an operation-local signal for public APIs whose signal is optional. */
export function operationSignal(signal?: AbortSignal): AbortSignal {
	return signal ?? new AbortController().signal;
}

/**
 * Stop waiting for an operation when its signal aborts while continuing to
 * observe the abandoned promise so a later rejection is always handled.
 */
export function raceWithAbortSignal<T>(operation: Promise<T>, signal: AbortSignal): Promise<T> {
	if (signal.aborted) {
		void operation.catch(() => {});
		return Promise.reject(abortReason(signal));
	}

	return new Promise<T>((resolve, reject) => {
		let settled = false;
		const cleanup = () => signal.removeEventListener("abort", onAbort);
		const onAbort = () => {
			if (settled) return;
			settled = true;
			cleanup();
			reject(abortReason(signal));
		};

		signal.addEventListener("abort", onAbort, { once: true });
		void operation.then(
			(value) => {
				if (settled) return;
				settled = true;
				cleanup();
				resolve(value);
			},
			(error: unknown) => {
				if (settled) return;
				settled = true;
				cleanup();
				reject(error);
			},
		);
		if (signal.aborted) onAbort();
	});
}

// =============================================================================
// Configurable timeouts

/** Largest delay Node timers accept; larger values are clamped to this. */
export const MAX_TIMEOUT_MS = 2_147_483_647;

export const AI_TIMEOUT_DEFAULTS = {
	oauthRequestMs: 30_000,
	oauthCopilotRequestMs: 5_000,
	oauthDeviceCodeMs: 15 * 60 * 1000,
	oauthGoogleCallbackMs: 10 * 60 * 1000,
	oauthOpenRouterCallbackMs: 5 * 60 * 1000,
	oauthRefreshMs: 15_000,
	openrouterModelsMs: 15_000,
	mistralResponseHeadersMs: 60_000,
	codexWebsocketConnectMs: 15_000,
} as const;

export type AiTimeoutName = keyof typeof AI_TIMEOUT_DEFAULTS;

const timeoutOverrides = new Map<string, number>();

/** `PI_TIMEOUT_` followed by the setting name in upper snake case. */
export function timeoutEnvVarName(name: string): string {
	const snake = name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toUpperCase();
	return `PI_TIMEOUT_${snake}`;
}

/** Parse a timeout in milliseconds. Returns undefined for invalid values; clamps to the timer limit. */
export function parseTimeoutMs(value: unknown): number | undefined {
	if (typeof value === "string") {
		const trimmed = value.trim();
		if (trimmed.length === 0) return undefined;
		return parseTimeoutMs(Number(trimmed));
	}
	if (typeof value !== "number" || !Number.isFinite(value) || value < 1) return undefined;
	return Math.min(Math.floor(value), MAX_TIMEOUT_MS);
}

function readTimeoutEnv(name: string): string | undefined {
	return typeof process !== "undefined" ? process.env[timeoutEnvVarName(name)] : undefined;
}

/** Resolve a timeout: environment variable, host override, then default. */
export function resolveTimeoutMs(name: string, defaultValue: number): number {
	const envValue = parseTimeoutMs(readTimeoutEnv(name));
	if (envValue !== undefined) return envValue;
	return timeoutOverrides.get(name) ?? defaultValue;
}

/** Replace host overrides (normally from settings.json). Invalid values are ignored. */
export function configureTimeoutOverrides(overrides: object): void {
	timeoutOverrides.clear();
	for (const [name, value] of Object.entries(overrides)) {
		const parsed = parseTimeoutMs(value);
		if (parsed !== undefined) timeoutOverrides.set(name, parsed);
	}
}

/** Clear host overrides. Exported for tests and hosts that tear down their settings. */
export function resetTimeoutOverrides(): void {
	timeoutOverrides.clear();
}

export function getAiTimeoutMs(name: AiTimeoutName): number {
	return resolveTimeoutMs(name, AI_TIMEOUT_DEFAULTS[name]);
}

export function timeoutSignal(name: AiTimeoutName, signal?: AbortSignal): AbortSignal {
	const timeout = AbortSignal.timeout(getAiTimeoutMs(name));
	return signal ? AbortSignal.any([signal, timeout]) : timeout;
}
