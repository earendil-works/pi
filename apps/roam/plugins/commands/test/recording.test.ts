// Recording a key by pressing it (`recording.ts`): a press holding a modifier (or a function key) is a first step;
// any press within a second of it is its second, a later one starts a new key; plain keys type (left to the field);
// Escape cancels, Enter takes the key, Tab moves on.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { EMPTY_RECORDING, recordPress } from "../recording.ts";

function event(init: Partial<KeyboardEvent> & { key: string; code: string }): KeyboardEvent {
	return {
		metaKey: false,
		ctrlKey: false,
		altKey: false,
		shiftKey: false,
		isComposing: false,
		...init,
	} as KeyboardEvent;
}

const MOD_K = event({ key: "k", code: "KeyK", metaKey: true });
const S = event({ key: "s", code: "KeyS" });

describe("recordPress", () => {
	it("records a step holding a modifier, or a function key, and leaves a plain key to the field", () => {
		const recorded = recordPress(EMPTY_RECORDING, MOD_K, true, 0);
		assert.ok(
			recorded.kind === "recorded" && recorded.recording.text === "mod+k" && recorded.recording.first?.at === 0,
		);
		assert.equal(recordPress(EMPTY_RECORDING, event({ key: "F2", code: "F2" }), true, 0).kind, "recorded");
		assert.equal(recordPress(EMPTY_RECORDING, S, true, 0).kind, "leave");
		assert.equal(
			recordPress(EMPTY_RECORDING, event({ key: "Meta", code: "MetaLeft", metaKey: true }), true, 0).kind,
			"leave",
		);
	});

	it("takes any press within a second as the second step, and starts over after it", () => {
		const first = recordPress(EMPTY_RECORDING, MOD_K, true, 100);
		assert.equal(first.kind, "recorded");
		if (first.kind !== "recorded") return;
		const second = recordPress(first.recording, S, true, 900);
		assert.deepEqual(second, { kind: "recorded", recording: { text: "mod+k s", first: undefined } });
		assert.equal(recordPress(first.recording, S, true, 1200).kind, "leave", "a plain key a second later types");
	});

	it("cancels on Escape, takes the key on Enter, and leaves Tab", () => {
		assert.equal(recordPress(EMPTY_RECORDING, event({ key: "Escape", code: "Escape" }), true, 0).kind, "cancel");
		assert.equal(recordPress(EMPTY_RECORDING, event({ key: "Enter", code: "Enter" }), true, 0).kind, "commit");
		assert.equal(
			recordPress(EMPTY_RECORDING, event({ key: "Tab", code: "Tab", shiftKey: true }), true, 0).kind,
			"leave",
		);
	});
});
