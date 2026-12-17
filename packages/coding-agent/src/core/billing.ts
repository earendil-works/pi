import type { Api, Model, ProviderResponse } from "@earendil-works/pi-ai";
import type { AgentSession } from "./agent-session.ts";
import { getRadiusCreditPool, recordRadiusCreditPool } from "./radius.ts";

/** Failed attempts don't change which credits funded the last successful request. */
export function recordBilling(session: AgentSession, model: Model<Api>, response: ProviderResponse): void {
	if (response.status < 200 || response.status >= 300) return;
	recordRadiusCreditPool(session, model, response);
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
