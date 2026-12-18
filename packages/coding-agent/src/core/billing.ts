import type { AgentSession } from "./agent-session.ts";
/** The selected model's billing label, not a breakdown of the session total. */
export function getBillingLabel(session: AgentSession): string | undefined {
	const model = session.state.model;
	if (!model) return undefined;

	// Kimi Coding is subscription-backed despite using API-key authentication.
	if (model.provider === "kimi-coding" || session.modelRuntime.isUsingSubscription(model.provider)) {
		return "(sub)";
	}
	return undefined;
}
