import type { Api, Model, ProviderResponse } from "@earendil-works/pi-ai";
import { DEFAULT_RADIUS_GATEWAY, normalizeRadiusGatewayUrl } from "@earendil-works/pi-ai/providers/radius-config";
import type { AgentSession } from "./agent-session.ts";

export const RADIUS_PROVIDER_ID = "radius";
export const ENV_RADIUS_GATEWAY = "PI_RADIUS_GATEWAY";
/** MCP endpoint of the gateway the built-in Radius provider signs in to. */
export const RADIUS_MCP_URL = `${normalizeRadiusGatewayUrl(DEFAULT_RADIUS_GATEWAY)}/mcp`;

type CreditPool = "plan" | "payg";

// Only the latest observed HTTP 2xx response counts. Requests that bypass onResponse
// (such as WebSocket requests) leave the previous observation intact.
const lastPool = new WeakMap<AgentSession, { provider: string; modelId: string; pool: CreditPool }>();

export function recordRadiusCreditPool(session: AgentSession, model: Model<Api>, response: ProviderResponse): void {
	const pool = model.api === "pi-messages" ? response.headers["x-radius-credit-pool"] : undefined;
	// Other providers and BYOK routes don't report a Radius credit pool.
	if (pool !== "plan" && pool !== "payg") {
		lastPool.delete(session);
		return;
	}

	lastPool.set(session, { provider: model.provider, modelId: model.id, pool });
}

export function getRadiusCreditPool(session: AgentSession, model: Model<Api>): CreditPool | undefined {
	if (model.api !== "pi-messages") return undefined;
	const last = lastPool.get(session);
	return last?.provider === model.provider && last.modelId === model.id ? last.pool : undefined;
}

/** Radius gateway origin, honoring the `PI_RADIUS_GATEWAY` override. */
export function getRadiusGatewayUrl(): string {
	return normalizeRadiusGatewayUrl(process.env[ENV_RADIUS_GATEWAY] ?? DEFAULT_RADIUS_GATEWAY);
}
