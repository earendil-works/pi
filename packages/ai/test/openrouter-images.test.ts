import { describe, expect, it, vi } from "vitest";
import { generateImages } from "../src/images.ts";
import type { ImageModel, ImagesContext } from "../src/types.ts";

const fluxModel: ImageModel<"openrouter-images"> = {
	type: "image",
	id: "black-forest-labs/flux-3-image",
	name: "Black Forest Labs: FLUX 3 Image",
	api: "openrouter-images",
	provider: "openrouter",
	baseUrl: "https://openrouter.ai/api/v1",
	input: ["text", "image"],
	output: ["image"],
	cost: { input: 0, output: 0, imageOutput: 9.82, cacheRead: 0, cacheWrite: 0 },
};

describe("openrouter-images", () => {
	it("posts prompt, options, and input_references to POST /api/v1/images and parses inline images and usage", async () => {
		const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
		const customFetch = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
			const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
			calls.push({ url, body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown> });
			return new Response(
				JSON.stringify({
					created: 1790885807,
					data: [{ b64_json: "ZmFrZS1wbmc=", media_type: "image/png" }],
					usage: { prompt_tokens: 12, completion_tokens: 4175, total_tokens: 4187, cost: 0.041 },
				}),
				{ status: 200, headers: { "content-type": "application/json" } },
			);
		});

		const context: ImagesContext = {
			input: [
				{ type: "text", text: "Generate a dog" },
				{ type: "image", mimeType: "image/jpeg", data: "/9j/4AAQ" },
			],
		};

		const output = await generateImages(fluxModel, context, {
			apiKey: "test",
			aspectRatio: "16:9",
			size: "2K",
			fetch: customFetch,
			onPayload: (payload) => ({ ...(payload as Record<string, unknown>), provider: { data_collection: "deny" } }),
		});

		expect(output.stopReason).toBe("stop");
		expect(output.output).toEqual([{ type: "image", mimeType: "image/png", data: "ZmFrZS1wbmc=" }]);
		expect(output.usage).toMatchObject({
			input: 12,
			output: 4175,
			totalTokens: 4187,
			cost: { total: 0.041, totalFromProvider: true },
		});
		expect(output.usage?.imageOutput).toBeUndefined();
		expect(calls).toEqual([
			{
				url: "https://openrouter.ai/api/v1/images",
				body: {
					model: "black-forest-labs/flux-3-image",
					prompt: "Generate a dog",
					response_format: "b64_json",
					aspect_ratio: "16:9",
					resolution: "2K",
					input_references: [
						{
							type: "image_url",
							image_url: { url: "data:image/jpeg;base64,/9j/4AAQ" },
						},
					],
					provider: { data_collection: "deny" },
				},
			},
		]);
	});

	it("passes through abort signal and returns aborted result", async () => {
		let seenSignal: AbortSignal | undefined;
		const customFetch = vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
			seenSignal = init?.signal ?? undefined;
			throw new Error("Request aborted");
		});
		const controller = new AbortController();
		controller.abort();

		const output = await generateImages(
			fluxModel,
			{ input: [{ type: "text", text: "Generate a dog" }] },
			{ apiKey: "test", signal: controller.signal, fetch: customFetch },
		);
		expect(output.stopReason).toBe("aborted");
		expect(output.errorMessage).toBe("Request aborted");
		expect(seenSignal).toBe(controller.signal);
	});

	it("returns stopReason error on HTTP failure without retrying by default, on empty data, and on a missing media type", async () => {
		const failingFetch = vi.fn<typeof fetch>().mockResolvedValue(
			new Response(JSON.stringify({ error: { message: "Resolution not supported" } }), {
				status: 500,
				headers: { "content-type": "application/json" },
			}),
		);

		const httpFail = await generateImages(
			fluxModel,
			{ input: [{ type: "text", text: "A compass" }] },
			{ apiKey: "test", fetch: failingFetch },
		);
		expect(httpFail.stopReason).toBe("error");
		expect(httpFail.errorMessage).toContain("500");
		expect(httpFail.errorMessage).toContain("Resolution not supported");
		expect(failingFetch).toHaveBeenCalledTimes(1);

		const emptyData = await generateImages(
			fluxModel,
			{ input: [{ type: "text", text: "A compass" }] },
			{
				apiKey: "test",
				fetch: vi.fn<typeof fetch>().mockResolvedValue(
					new Response(JSON.stringify({ data: [] }), {
						status: 200,
						headers: { "content-type": "application/json" },
					}),
				),
			},
		);
		expect(emptyData.stopReason).toBe("error");
		expect(emptyData.errorMessage).toBe("Provider returned no images");

		const missingMediaType = await generateImages(
			fluxModel,
			{ input: [{ type: "text", text: "A compass" }] },
			{
				apiKey: "test",
				fetch: vi.fn<typeof fetch>().mockResolvedValue(
					new Response(
						JSON.stringify({
							created: 1,
							data: [{ b64_json: "ZmFrZS1wbmc=", media_type: "image/png" }, { b64_json: "ZmFrZS1wbmc=" }],
						}),
						{
							status: 200,
							headers: { "content-type": "application/json" },
						},
					),
				),
			},
		);
		expect(missingMediaType.stopReason).toBe("error");
		expect(missingMediaType.output).toEqual([]);
		expect(missingMediaType.errorMessage).toBe("Provider returned an image without a media type");
	});
});
