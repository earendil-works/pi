// pi-ai's variables of a provider's API key (`env-variables.ts`): in pi-ai's order, Anthropic's proxy bearer token
// left out, none for a provider whose key has no variable.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { apiKeyVariables } from "../env-variables.ts";

describe("a provider's key variables", () => {
	it("are pi-ai's, in its order", () => {
		assert.deepEqual(apiKeyVariables("openai"), ["OPENAI_API_KEY"]);
		assert.deepEqual(apiKeyVariables("qwen-token-plan"), ["QWEN_TOKEN_PLAN_TEAM_API_KEY", "QWEN_TOKEN_PLAN_API_KEY"]);
	});

	it("leave out Anthropic's ANTHROPIC_AUTH_TOKEN, a proxy's bearer", () => {
		assert.deepEqual(apiKeyVariables("anthropic"), ["ANTHROPIC_OAUTH_TOKEN", "ANTHROPIC_API_KEY"]);
	});

	it("are none for a provider whose key has no variable", () => {
		assert.deepEqual(apiKeyVariables("amazon-bedrock"), []);
	});
});
