import { Type } from "typebox";
import { afterEach, describe, expect, it } from "vitest";
import { stream, streamSimple } from "../src/api/google-interactions.ts";
import { GOOGLE_AI_ULTRA_MODELS } from "../src/providers/google-ai-ultra.models.ts";
import { cleanupSessionResources } from "../src/session-resources.ts";
import type { FetchFunction, Message } from "../src/types.ts";
import { normalizeContext } from "../src/utils/transcript.ts";

const model = GOOGLE_AI_ULTRA_MODELS["gemini-4-hydrogen"];
const context = normalizeContext({ messages: [{ role: "user", content: "Hi", timestamp: 0 }] });
const headers = { Authorization: "Bearer token" };
const encoder = new TextEncoder();

/** One SSE frame in the shape Google sends (`event:` line plus `data:` JSON). */
function frame(data: { event_type: string } & Record<string, unknown>): string {
	return `event: ${data.event_type}\ndata: ${JSON.stringify(data)}\n\n`;
}

function sseResponse(frames: string[]): Response {
	return new Response(frames.join(""), { status: 200, headers: { "content-type": "text/event-stream" } });
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("google-interactions stream", () => {
	// Event shapes from a recorded gemini-4-hydrogen tool turn, plus a summary and a text step.
	it("turns thought, text and function_call steps into one message", async () => {
		const frames = [
			frame({ event_type: "step.start", index: 0, step: { type: "thought" } }),
			frame({
				event_type: "step.delta",
				index: 0,
				delta: { type: "thought_summary", content: { type: "text", text: "Need the file." } },
			}),
			frame({ event_type: "step.delta", index: 0, delta: { type: "thought_signature", signature: "c2ln" } }),
			frame({ event_type: "step.stop", index: 0 }),
			frame({ event_type: "step.start", index: 1, step: { type: "model_output" } }),
			frame({ event_type: "step.delta", index: 1, delta: { type: "text", text: "Reading it." } }),
			frame({ event_type: "step.stop", index: 1 }),
			frame({
				event_type: "step.start",
				index: 2,
				step: { type: "function_call", id: "call_1", name: "read_file", arguments: {} },
			}),
			frame({ event_type: "step.delta", index: 2, delta: { type: "arguments_delta", arguments: '{"path":' } }),
			frame({ event_type: "step.delta", index: 2, delta: { type: "arguments_delta", arguments: '"a.py"}' } }),
			frame({ event_type: "step.stop", index: 2 }),
			frame({
				event_type: "interaction.completed",
				interaction: {
					status: "requires_action",
					usage: {
						total_tokens: 184,
						total_input_tokens: 114,
						total_cached_tokens: 10,
						total_output_tokens: 26,
						total_thought_tokens: 44,
					},
				},
			}),
			"event: done\ndata: [DONE]\n\n",
		];
		const fetch: FetchFunction = async () => sseResponse(frames);

		const message = await stream(model, context, { headers, fetch }).result();

		expect(message.content).toEqual([
			{ type: "thinking", thinking: "Need the file.", thinkingSignature: "c2ln" },
			{ type: "text", text: "Reading it." },
			{ type: "toolCall", id: "call_1", name: "read_file", arguments: { path: "a.py" } },
		]);
		expect(message.stopReason).toBe("toolUse");
		expect(message.usage).toMatchObject({ input: 104, cacheRead: 10, output: 70, reasoning: 44, totalTokens: 184 });
	});

	it("fails a stream that closes before interaction.completed", async () => {
		const fetch: FetchFunction = async () =>
			sseResponse([
				frame({ event_type: "step.start", index: 0, step: { type: "model_output" } }),
				frame({ event_type: "step.delta", index: 0, delta: { type: "text", text: "Partial" } }),
			]);

		const message = await stream(model, context, { headers, fetch, maxRetries: 0 }).result();

		expect(message.stopReason).toBe("error");
		expect(message.errorMessage).toContain("Google stream ended before interaction.completed");
	});
});

describe("google-interactions request", () => {
	it("sends a stateless request with a supported thinking level and no sampling settings", async () => {
		let body: Record<string, unknown> = {};
		const fetch: FetchFunction = async (_url, init) => {
			body = JSON.parse(String(init?.body));
			return new Response("", { status: 500 });
		};
		const tool = { name: "read_file", description: "Read a file", parameters: Type.Object({ path: Type.String() }) };

		await streamSimple(
			model,
			normalizeContext({
				systemPrompt: "Be brief.",
				tools: [tool],
				messages: [{ role: "user", content: "Hi", timestamp: 0 }],
			}),
			// Gemini 4 rejects "minimal" with a 400; the nearest supported level is sent instead.
			{ headers, fetch, reasoning: "minimal", temperature: 0.5, maxRetries: 0 },
		).result();

		expect(body).toMatchObject({
			model: "gemini-4-hydrogen",
			store: false,
			stream: true,
			system_instruction: "Be brief.",
			tools: [{ type: "function", name: "read_file", description: "Read a file" }],
			generation_config: { thinking_level: "low", thinking_summaries: "auto" },
		});
		expect(body.generation_config).not.toHaveProperty("temperature");
	});
});

describe("google-interactions request timeout", () => {
	it("covers only the wait for the response headers, not a long stream", async () => {
		const body = new ReadableStream<Uint8Array>({
			async start(controller) {
				controller.enqueue(
					encoder.encode(frame({ event_type: "step.start", index: 0, step: { type: "model_output" } })),
				);
				await sleep(100);
				controller.enqueue(
					encoder.encode(frame({ event_type: "step.delta", index: 0, delta: { type: "text", text: "Hello" } })),
				);
				controller.enqueue(encoder.encode(frame({ event_type: "step.stop", index: 0 })));
				controller.enqueue(
					encoder.encode(frame({ event_type: "interaction.completed", interaction: { status: "completed" } })),
				);
				controller.close();
			},
		});
		const fetch: FetchFunction = async () => new Response(body, { status: 200 });

		const message = await stream(model, context, { headers, fetch, timeoutMs: 20 }).result();

		expect(message.stopReason).toBe("stop");
		expect(message.content).toEqual([{ type: "text", text: "Hello" }]);
	});

	it("fails when the response headers do not arrive in time", async () => {
		const fetch: FetchFunction = (_url, init) =>
			new Promise((_resolve, reject) => {
				init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
			});

		const message = await stream(model, context, { headers, fetch, timeoutMs: 20, maxRetries: 0 }).result();

		expect(message.stopReason).toBe("error");
		expect(message.errorMessage).toContain("Google response headers timed out after 20ms");
	});
});

describe("google-interactions session continuation", () => {
	afterEach(() => {
		cleanupSessionResources();
	});

	const tool = { name: "read_file", description: "Read a file", parameters: Type.Object({ path: Type.String() }) };

	// #12965
	it("stores session interactions, sends previous_interaction_id with delta steps, and leaves warm probes stateless", async () => {
		const bodies: Array<Record<string, unknown>> = [];
		let call = 0;
		const fetch: FetchFunction = async (_url, init) => {
			call++;
			bodies.push(JSON.parse(String(init?.body)));
			if (call === 1) {
				return sseResponse([
					frame({ event_type: "step.start", index: 0, step: { type: "thought" } }),
					frame({
						event_type: "step.delta",
						index: 0,
						delta: { type: "thought_signature", signature: "c2lnMQ==" },
					}),
					frame({ event_type: "step.stop", index: 0 }),
					frame({
						event_type: "step.start",
						index: 1,
						step: { type: "function_call", id: "call_1", name: "read_file", arguments: {} },
					}),
					frame({
						event_type: "step.delta",
						index: 1,
						delta: { type: "arguments_delta", arguments: '{"path":"a.ts"}' },
					}),
					frame({ event_type: "step.stop", index: 1 }),
					frame({
						event_type: "interaction.completed",
						interaction: { id: "v1_ix_1", status: "requires_action" },
					}),
				]);
			}
			return sseResponse([
				frame({ event_type: "step.start", index: 0, step: { type: "model_output" } }),
				frame({ event_type: "step.delta", index: 0, delta: { type: "text", text: `Done-${call}` } }),
				frame({ event_type: "step.stop", index: 0 }),
				frame({
					event_type: "interaction.completed",
					interaction: { id: `v1_ix_${call}`, status: "completed" },
				}),
			]);
		};

		const u1: Message = { role: "user", content: "Inspect a.ts", timestamp: 1 };
		const turn1 = await streamSimple(
			model,
			normalizeContext({ systemPrompt: "System prompt", tools: [tool], messages: [u1] }),
			{ headers, fetch, sessionId: "sess-1", reasoning: "low" },
		).result();

		expect(turn1.responseId).toBe("v1_ix_1");
		expect(bodies[0]).toMatchObject({
			store: true,
			system_instruction: "System prompt",
			input: [{ type: "user_input", content: [{ type: "text", text: "Inspect a.ts" }] }],
		});
		expect(bodies[0]).not.toHaveProperty("previous_interaction_id");

		// Cache-warming style call (`disableContinuation: true`) stays stateless and does not replace sess-1 state.
		await streamSimple(model, normalizeContext({ systemPrompt: "System prompt", tools: [tool], messages: [u1] }), {
			headers,
			fetch,
			sessionId: "sess-1",
			disableContinuation: true,
			maxRetries: 0,
		}).result();
		expect(bodies[1]?.store).toBe(false);
		expect(bodies[1]).not.toHaveProperty("previous_interaction_id");

		const tr1: Message = {
			role: "toolResult",
			toolCallId: "call_1",
			toolName: "read_file",
			content: [{ type: "text", text: "export const x = 1;" }],
			isError: false,
			timestamp: 2,
		};
		const turn2 = await streamSimple(
			model,
			normalizeContext({ systemPrompt: "System prompt", tools: [tool], messages: [u1, turn1, tr1] }),
			{ headers, fetch, sessionId: "sess-1", reasoning: "low" },
		).result();

		expect(turn2.stopReason).toBe("stop");
		expect(bodies[2]).toMatchObject({
			store: true,
			previous_interaction_id: "v1_ix_1",
			system_instruction: "System prompt",
			tools: [{ type: "function", name: "read_file", description: "Read a file" }],
			input: [{ type: "function_result", call_id: "call_1", name: "read_file", result: "export const x = 1;" }],
		});

		// Rewritten history invalidates the stored prefix and starts a fresh interaction.
		const u1Edited: Message = { role: "user", content: "[Compacted]", timestamp: 1 };
		await streamSimple(
			model,
			normalizeContext({ systemPrompt: "System prompt", tools: [tool], messages: [u1Edited, turn1, tr1] }),
			{ headers, fetch, sessionId: "sess-1", reasoning: "low" },
		).result();
		expect(bodies[3]?.store).toBe(true);
		expect(bodies[3]).not.toHaveProperty("previous_interaction_id");
		expect((bodies[3]?.input as unknown[]).length).toBe(4);
	});

	// #12965
	it("falls back to a full stored request on 404 unless maxRetries is 0, evicts before onResponse abort, and preserves newer concurrent continuations", async () => {
		const bodies: Array<Record<string, unknown>> = [];
		let call = 0;
		const fetch: FetchFunction = async (_url, init) => {
			call++;
			bodies.push(JSON.parse(String(init?.body)));
			if (call === 2 || call === 4) {
				return new Response('{"error":{"code":404,"message":"Interaction not found"}}', { status: 404 });
			}
			return sseResponse([
				frame({ event_type: "step.start", index: 0, step: { type: "model_output" } }),
				frame({ event_type: "step.delta", index: 0, delta: { type: "text", text: `Reply-${call}` } }),
				frame({ event_type: "step.stop", index: 0 }),
				frame({
					event_type: "interaction.completed",
					interaction: { id: `v1_ix_${call}`, status: "completed" },
				}),
			]);
		};

		const u1: Message = { role: "user", content: "First", timestamp: 1 };
		const a1 = await stream(model, normalizeContext({ messages: [u1] }), {
			headers,
			fetch,
			sessionId: "sess-fallback",
		}).result();
		expect(a1.responseId).toBe("v1_ix_1");

		// Call 2 gets 404 -> falls back in-turn on Call 3 with full input and records diagnostic.
		const u2: Message = { role: "user", content: "Second", timestamp: 2 };
		const a2 = await stream(model, normalizeContext({ messages: [u1, a1, u2] }), {
			headers,
			fetch,
			sessionId: "sess-fallback",
		}).result();
		expect(a2.stopReason).toBe("stop");
		expect(a2.responseId).toBe("v1_ix_3");
		expect(a2.diagnostics?.[0]?.type).toBe("google_interactions_continuation_fallback");
		expect(bodies[1]?.previous_interaction_id).toBe("v1_ix_1");
		expect(bodies[2]).not.toHaveProperty("previous_interaction_id");
		expect((bodies[2]?.input as unknown[]).length).toBe(3);

		// With onResponse aborting on 404, Call 4 still evicts v1_ix_3 without resending, so Call 5 sends full input.
		const abortOn404 = new AbortController();
		const u3: Message = { role: "user", content: "Third", timestamp: 3 };
		const a3 = await stream(model, normalizeContext({ messages: [u1, a1, u2, a2, u3] }), {
			headers,
			fetch,
			sessionId: "sess-fallback",
			signal: abortOn404.signal,
			onResponse: ({ status }) => {
				if (status === 404) abortOn404.abort();
			},
		}).result();
		expect(a3.stopReason).toBe("aborted");
		expect(bodies.length).toBe(4);

		const a4 = await stream(model, normalizeContext({ messages: [u1, a1, u2, a2, u3] }), {
			headers,
			fetch,
			sessionId: "sess-fallback",
		}).result();
		expect(a4.stopReason).toBe("stop");
		expect(bodies[4]).not.toHaveProperty("previous_interaction_id");

		// A late 404 on an older interaction ID must not evict a newer interaction recorded by a concurrent request.
		let releaseSlow404!: () => void;
		const slow404Gate = new Promise<void>((resolve) => {
			releaseSlow404 = resolve;
		});
		const raceBodies: Array<Record<string, unknown>> = [];
		let raceCall = 0;
		const raceFetch: FetchFunction = async (_url, init) => {
			const myCall = ++raceCall;
			raceBodies.push(JSON.parse(String(init?.body)));
			if (myCall === 2) {
				await slow404Gate;
				return new Response('{"error":{"code":404,"message":"Interaction not found"}}', { status: 404 });
			}
			return sseResponse([
				frame({ event_type: "step.start", index: 0, step: { type: "model_output" } }),
				frame({ event_type: "step.delta", index: 0, delta: { type: "text", text: `Race-${myCall}` } }),
				frame({ event_type: "step.stop", index: 0 }),
				frame({
					event_type: "interaction.completed",
					interaction: { id: `v1_race_${myCall}`, status: "completed" },
				}),
			]);
		};

		const r1 = await stream(model, normalizeContext({ messages: [u1] }), {
			headers,
			fetch: raceFetch,
			sessionId: "sess-race",
		}).result();
		const slowPromise = stream(model, normalizeContext({ messages: [u1, r1, u2] }), {
			headers,
			fetch: raceFetch,
			sessionId: "sess-race",
			maxRetries: 0,
		}).result();
		// Wait a microtask so slowPromise dispatches myCall=2 with v1_race_1, then complete fast turn B (myCall=3 -> v1_race_3).
		await sleep(5);
		const fastReply = await stream(model, normalizeContext({ messages: [u1, r1, u2] }), {
			headers,
			fetch: raceFetch,
			sessionId: "sess-race",
		}).result();
		expect(fastReply.responseId).toBe("v1_race_3");

		releaseSlow404();
		const slowReply = await slowPromise;
		expect(slowReply.stopReason).toBe("error");

		// Next turn after fastReply still continues from v1_race_3!
		await stream(model, normalizeContext({ messages: [u1, r1, u2, fastReply, u3] }), {
			headers,
			fetch: raceFetch,
			sessionId: "sess-race",
		}).result();
		expect(raceBodies[3]?.previous_interaction_id).toBe("v1_race_3");
	});
});
