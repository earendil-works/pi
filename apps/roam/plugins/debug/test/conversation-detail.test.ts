// The prompt in effect (`conversation-detail.ts`, `promptInEffect`): the context's system messages replayed in order,
// a changed section in its place, a removed one gone, tools removed and added, as the model has them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Message } from "@earendil-works/pi-roam/v1/worker";
import { promptInEffect } from "../conversation-detail.ts";
import { entry } from "./entries.ts";

/** A system message setting `sections` and adding tools named `added`, removing `removed`. */
function system(sections: Record<string, string | null>, added: string[] = [], removed: string[] = []): Message {
	return {
		role: "system",
		content: "",
		sections,
		toolsAdded: added.map((name) => ({ name, description: `${name} does it`, parameters: { type: "object" } })),
		toolsRemoved: removed.map((name) => ({ name })),
		timestamp: 1,
	} as Message;
}

describe("the prompt in effect", () => {
	it("replays sections and tools in the model's order", () => {
		const messages = [
			system({ a: "A1", b: "B1", c: "C1" }, ["read", "bash"]),
			system({ a: "A2", b: null }, ["write"], ["bash"]),
			system({ b: "B2" }),
		];
		const entries = messages.map((_, at) => entry(at + 1, "pi.system", []));
		const prompt = promptInEffect({ entries, contributions: messages.map((message) => [message]) });
		assert.deepEqual(prompt.sections, [
			{ key: "a", text: "A2" },
			{ key: "c", text: "C1" },
			{ key: "b", text: "B2" },
		]);
		assert.deepEqual(
			prompt.tools.map((tool) => tool.name),
			["read", "write"],
		);
		assert.deepEqual(prompt.systemEntries, [1, 2, 3]);
	});

	it("skips entries that contribute no system message", () => {
		const user: Message = { role: "user", content: "hi", timestamp: 1 };
		const prompt = promptInEffect({ entries: [entry(1, "pi.user", [])], contributions: [[user]] });
		assert.deepEqual([prompt.sections, prompt.tools, prompt.systemEntries], [[], [], []]);
	});
});
