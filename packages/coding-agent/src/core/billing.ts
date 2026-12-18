import type { Api, Model, ProviderResponse } from "@earendil-works/pi-ai";
import type { AgentSession } from "./agent-session.ts";
import { getRadiusCreditPool, handleRadiusBillingResponse } from "./radius.ts";

/** Return any billing warning at HTTP 2xx, without waiting for the stream to finish. */
export function handleBillingResponse(
	session: AgentSession,
	model: Model<Api>,
	response: ProviderResponse,
): string | undefined {
	if (response.status < 200 || response.status >= 300) return;
	return handleRadiusBillingResponse(session, model, response);
}

/** The selected model's billing label, not a breakdown of the session total. */
export function getBillingLabel(session: AgentSession): string | undefined {
	const model = session.state.model;
	if (!model) return undefined;

	switch (getRadiusCreditPool(session, model)) {
		case "plan":
			return "(sub)";
		case "payg":
			return "(payg)";
	}

	// Kimi Coding is subscription-backed despite using API-key authentication.
	if (model.provider === "kimi-coding") return "(sub)";
	if (session.modelRuntime.isUsingSubscription(model.provider)) return "(sub)";
	return undefined;
}
