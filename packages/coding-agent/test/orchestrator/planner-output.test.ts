import { describe, expect, it } from "vitest";
import { parsePlannerOutput } from "../../src/core/orchestrator/planner-output.ts";

describe("parsePlannerOutput", () => {
	it("parses JSON surrounded by prose and code fences", () => {
		const text = 'Here is the plan:\n```json\n{"id":"p","tasks":[]}\n```\nDone.';
		expect(parsePlannerOutput(text)).toEqual({ id: "p", tasks: [] });
	});

	it("takes the first complete object and ignores a later brace", () => {
		const text = '{"id":"p","tasks":[]} and then {"other":true}';
		expect(parsePlannerOutput(text)).toEqual({ id: "p", tasks: [] });
	});

	it("handles braces and escaped quotes inside strings", () => {
		const text = '{"id":"p","summary":"use { and } and \\"quotes\\"","tasks":[]}';
		expect(parsePlannerOutput(text)).toEqual({ id: "p", summary: 'use { and } and "quotes"', tasks: [] });
	});

	it("removes trailing commas", () => {
		const text = '{"id":"p","tasks":[],}';
		expect(parsePlannerOutput(text)).toEqual({ id: "p", tasks: [] });
		expect(parsePlannerOutput('{"tasks":[{"id":"a",},],}')).toEqual({ tasks: [{ id: "a" }] });
	});

	it("normalizes smart double quotes", () => {
		const text = "{“id”:“p”,“tasks”:[]}";
		expect(parsePlannerOutput(text)).toEqual({ id: "p", tasks: [] });
	});

	it("rejects output without an object", () => {
		expect(() => parsePlannerOutput("no json here")).toThrow("did not return a complete JSON object");
	});

	it("rejects truncated output with an actionable message", () => {
		expect(() => parsePlannerOutput('{"id":"p","tasks":[{"id":"a"')).toThrow("did not return a complete JSON object");
	});

	it("rejects malformed JSON that repairs cannot fix", () => {
		expect(() => parsePlannerOutput('{"id": p}')).toThrow("invalid JSON");
	});
});
