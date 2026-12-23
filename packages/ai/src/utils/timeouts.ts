/**
 * Public timeout configuration entry point for pi-ai and Pi applications.
 *
 * The implementation lives in abort.ts so the `@earendil-works/pi-ai/models`
 * entry point does not pull in another module.
 */

export {
	AI_TIMEOUT_DEFAULTS,
	type AiTimeoutName,
	configureTimeoutOverrides,
	getAiTimeoutMs,
	MAX_TIMEOUT_MS,
	parseTimeoutMs,
	resetTimeoutOverrides,
	resolveTimeoutMs,
	timeoutEnvVarName,
	timeoutSignal,
} from "./abort.ts";
