// Regression test for issues/provider-error-body-passthrough
//
// When an endpoint behind a proxy / gateway returns a non-2xx response with a
// body, the provider catch block must surface both the status and the body
// reason rather than collapsing to an opaque status-only message.

import { describe, expect, it, vi } from "vitest";
import { generateImages } from "../src/images.ts";
import type { ImageModel, ImagesContext } from "../src/types.ts";

describe("provider error body passthrough", () => {
	it("surfaces the HTTP body reason instead of an opaque status message (openrouter chat images)", async () => {
		const model: ImageModel<"openrouter-chat-images"> = {
			type: "image",
			id: "google/gemini-2.5-flash-image",
			name: "Gemini 2.5 Flash Image",
			api: "openrouter-chat-images",
			provider: "openrouter",
			baseUrl: "https://openrouter.ai/api/v1",
			input: ["text", "image"],
			output: ["image", "text"],
			cost: { input: 0.3, output: 2.5, cacheRead: 0.03, cacheWrite: 0.083333 },
		};
		const context: ImagesContext = {
			input: [{ type: "text", text: "Generate a dog" }],
		};

		const output = await generateImages(model, context, {
			apiKey: "test",
			maxRetries: 0,
			fetch: vi.fn<typeof fetch>().mockResolvedValue(
				new Response(JSON.stringify({ error: "blocked by gateway WAF" }), {
					status: 403,
					headers: { "content-type": "application/json" },
				}),
			),
		});

		expect(output.stopReason).toBe("error");
		// The status should be surfaced.
		expect(output.errorMessage).toContain("403");
		// The body reason must not be swallowed.
		expect(output.errorMessage).toContain("blocked by gateway WAF");
		expect(output.errorMessage).not.toBe("403 status code (no body)");
	});
});
