import { describe, expect, it } from "vitest";
import { stream } from "../src/api/google-interactions.ts";
import { classifyGoogleInteractionsError } from "../src/api/google-interactions-errors.ts";
import { GOOGLE_AI_ULTRA_MODELS } from "../src/providers/google-ai-ultra.models.ts";
import type { FetchFunction } from "../src/types.ts";
import { isRetryableAssistantError } from "../src/utils/retry.ts";
import { normalizeContext } from "../src/utils/transcript.ts";

const ALLOWANCE_MESSAGE =
	"You've reached your monthly Google AI Ultra allowance in third-party apps. Switch to a Gemini API key (https://aistudio.google.com/apikey) or wait for it to reset.";
const ALLOWANCE_BODY = JSON.stringify({ error: { code: "too_many_requests", message: ALLOWANCE_MESSAGE } });
const LEARN_MORE = "Learn more: https://ai.dev/connect";
const ALLOWANCE_HINT = `Use a Gemini API key until then. ${LEARN_MORE}`;

function classify(status: number, body: string, headers: Record<string, string> = {}) {
	return classifyGoogleInteractionsError({
		status,
		headers: new Headers(headers),
		body,
		modelId: "gemini-4-hydrogen",
	});
}

const QUOTA_BODY = (quotaId: string, quotaValue: string) =>
	JSON.stringify({
		error: {
			message: "Resource exhausted.",
			details: [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId, quotaValue }] }],
		},
	});

const ZERO_LIMIT_BODY = JSON.stringify({
	error: { message: "Rate limit exceeded for model gemini-4-argon (limit: 0 tokens per day)" },
});

describe("classifyGoogleInteractionsError", () => {
	it("keeps Google's allowance text, adding only the reset (for a Retry-After of 5 minutes or more) and the guide", () => {
		expect(classify(429, ALLOWANCE_BODY, { "retry-after": "1050000" })).toEqual({
			message: `429 ${ALLOWANCE_MESSAGE} Resets in 12d 3h. ${LEARN_MORE}`,
			final: true,
		});
		// Google sends a short default Retry-After when it has no reset time.
		expect(classify(429, ALLOWANCE_BODY, { "retry-after": "30" })).toEqual({
			message: `429 ${ALLOWANCE_MESSAGE} ${LEARN_MORE}`,
			final: true,
		});
	});

	it("explains the allowance itself when Google's text does not: a quota violation, a sanitized text or a long Retry-After", () => {
		const reached = "Monthly Google AI Ultra allowance reached";
		expect(classify(429, QUOTA_BODY("GenerateTokensPer30DaysPerUser", "1000000")).message).toBe(
			`429 Resource exhausted. ${reached}. ${ALLOWANCE_HINT}`,
		);
		const sanitized = JSON.stringify({ error: { message: "Rate limit exceeded (usage per month)" } });
		expect(classify(429, sanitized).message).toContain(reached);
		const plain = JSON.stringify({ error: { message: "Too many requests." } });
		expect(classify(429, plain, { "retry-after": "19104" })).toEqual({
			message: `429 Too many requests. ${reached} (resets in 5h 19m). ${ALLOWANCE_HINT}`,
			final: true,
		});
	});

	it("reports a limit of zero as a model the plan does not include", () => {
		const hint = "gemini-4-hydrogen is not available on the Google AI Ultra plan. Choose another model.";
		expect(classify(429, QUOTA_BODY("GenerateRequestsPerMinutePerUserPerModel", "0"))).toEqual({
			message: `429 Resource exhausted. ${hint}`,
			final: true,
		});
		expect(classify(429, ZERO_LIMIT_BODY)).toEqual({
			message: `429 Rate limit exceeded for model gemini-4-argon (limit: 0 tokens per day) ${hint}`,
			final: true,
		});
		const upgrade = JSON.stringify({ error: { message: "Quota exceeded. Please upgrade your tier." } });
		expect(classify(429, upgrade)).toEqual({
			message: `429 Quota exceeded. Please upgrade your tier. ${hint}`,
			final: true,
		});
	});

	it("leaves a per-minute 429 to the shared retry rules", () => {
		const body = JSON.stringify({ error: { message: "Too many requests." } });
		expect(classify(429, body)).toEqual({ message: "429 Too many requests.", final: false });
		expect(classify(429, body, { "retry-after": "30" }).final).toBe(false);
	});

	it("reports models outside the plan", () => {
		const classify400 = (message: string) =>
			classifyGoogleInteractionsError({
				status: 400,
				headers: new Headers(),
				body: JSON.stringify({ error: { message, code: "invalid_request" } }),
				modelId: "gemini-4-argon",
			}).message;
		const hint = "gemini-4-argon is not available on the Google AI Ultra plan. Choose another model.";
		expect(classify400("Model gemini-4-argon is not supported for per-user quota requests.")).toBe(
			`400 Model gemini-4-argon is not supported for per-user quota requests. ${hint}`,
		);
		expect(classify400("Model gemini-4-argon isn't supported for this request.")).toBe(
			`400 Model gemini-4-argon isn't supported for this request. ${hint}`,
		);
	});

	it("asks to sign in again on 401 bodies sent as JSON arrays", () => {
		const body = JSON.stringify([
			{
				error: { code: 401, message: "Request had invalid authentication credentials.", status: "UNAUTHENTICATED" },
			},
		]);
		expect(classify(401, body).message).toBe(
			"401 Request had invalid authentication credentials. Run /login to sign in again.",
		);
	});

	it("tells scope, disabled-service and plan errors apart", () => {
		const errorInfo = (reason: string) =>
			JSON.stringify([
				{
					error: {
						code: 403,
						message: "Permission denied.",
						details: [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason }],
					},
				},
			]);
		expect(classify(403, errorInfo("ACCESS_TOKEN_SCOPE_INSUFFICIENT")).message).toBe(
			"403 Permission denied. Run /login to sign in again.",
		);
		expect(
			classify(403, JSON.stringify({ error: { message: "Request had insufficient authentication scopes." } }))
				.message,
		).toBe("403 Request had insufficient authentication scopes. Run /login to sign in again.");
		expect(classify(403, errorInfo("SERVICE_DISABLED")).message).toBe(
			"403 Permission denied. The Google AI Ultra plan is currently unavailable in Pi.",
		);
		expect(classify(403, JSON.stringify({ error: { message: "Permission denied." } })).message).toBe(
			"403 Permission denied. Your Google account does not have an eligible Google AI Ultra plan. Upgrade at https://ai.dev/ultra, or use a Gemini API key.",
		);
	});

	it("reads the message from an SSE error frame", () => {
		const body =
			'event: error\ndata: {"error":{"message":"Function call is missing a thought_signature.","code":"invalid_request"},"event_type":"error"}\n\n';
		expect(classify(400, body)).toEqual({
			message: "400 Function call is missing a thought_signature.",
			final: false,
		});
	});
});

describe("google-interactions stream errors", () => {
	const model = GOOGLE_AI_ULTRA_MODELS["gemini-4-hydrogen"];
	const context = normalizeContext({ messages: [{ role: "user", content: "hi", timestamp: 0 }] });

	async function run(responses: Response[]) {
		let calls = 0;
		const fetch: FetchFunction = async () => responses[calls++]!;
		const result = await stream(model, context, {
			headers: { Authorization: "Bearer token" },
			fetch,
			maxRetries: 2,
		}).result();
		return { result, calls };
	}

	it("does not retry the monthly allowance, at request or agent level", async () => {
		const { result, calls } = await run([
			new Response(ALLOWANCE_BODY, { status: 429 }),
			new Response(ALLOWANCE_BODY, { status: 429 }),
		]);
		expect(calls).toBe(1);
		expect(result.stopReason).toBe("error");
		expect(result.errorMessage).toContain(ALLOWANCE_MESSAGE);
		expect(isRetryableAssistantError(result)).toBe(false);
	});

	it("does not retry a model the plan does not include, at request or agent level", async () => {
		const { result, calls } = await run([
			new Response(ZERO_LIMIT_BODY, { status: 429 }),
			new Response(ZERO_LIMIT_BODY, { status: 429 }),
		]);
		expect(calls).toBe(1);
		expect(result.errorMessage).toContain("is not available on the Google AI Ultra plan");
		expect(isRetryableAssistantError(result)).toBe(false);
	});

	it("retries a per-minute 429 and then streams the answer", async () => {
		const events = [
			{ event_type: "step.start", index: 0, step: { type: "model_output" } },
			{ event_type: "step.delta", index: 0, delta: { type: "text", text: "hello" } },
			{ event_type: "step.stop", index: 0 },
			{ event_type: "interaction.completed", interaction: { id: "i1", status: "completed" } },
		];
		const sse = events.map((event) => `event: ${event.event_type}\ndata: ${JSON.stringify(event)}\n\n`).join("");
		const { result, calls } = await run([
			new Response(JSON.stringify({ error: { message: "Too many requests." } }), {
				status: 429,
				headers: { "retry-after": "0" },
			}),
			new Response(sse, { status: 200 }),
		]);
		expect(calls).toBe(2);
		expect(result.stopReason).toBe("stop");
		expect(result.content).toEqual([{ type: "text", text: "hello" }]);
	});
});
