// Numbers about a conversation's active context (ported: only what the transcript's display model needs — each
// response's cost record type and the cache-hit rate of a usage).
import type { Usage } from "@earendil-works/pi-ai";

export type AssistantCost = {
	entryId: string;
	timestamp: number;
	cost: number;
	/** Undefined when the response reported no prompt tokens. */
	cacheHit: number | undefined;
	provider: string;
	model: string;
	stopReason: string;
};

/** Share of prompt tokens served from the provider cache, or undefined without prompt tokens. */
export function cacheHitRate(usage: Usage): number | undefined {
	const prompt = usage.input + usage.cacheRead + usage.cacheWrite;
	return prompt > 0 ? usage.cacheRead / prompt : undefined;
}
