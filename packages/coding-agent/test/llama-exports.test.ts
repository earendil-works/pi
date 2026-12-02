import { describe, expect, it } from "vitest";
import * as client from "../src/extensions/llama/client.ts";
import * as provider from "../src/extensions/llama/provider.ts";
import { LLAMA_PROVIDER_ID, LlamaClient, normalizeLlamaServerUrl } from "../src/index.ts";

describe("llama.cpp client exports", () => {
	it("are the built-in extension's own", () => {
		expect(LlamaClient).toBe(client.LlamaClient);
		expect(normalizeLlamaServerUrl).toBe(client.normalizeLlamaServerUrl);
		expect(LLAMA_PROVIDER_ID).toBe(provider.LLAMA_PROVIDER_ID);
	});
});
