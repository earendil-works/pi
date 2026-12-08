// Closing the coding app's open dialog (`open-dialog.ts`, `closeOf`): a dialog's close clears only itself, so one
// ending late (the add sheet's make answering after the person opened Use the one above again's confirm) leaves the
// dialog open since then. The dialogs themselves run in the rail's and the settings sheet's page tests.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SetStateAction } from "react";
import { closeOf } from "../open-dialog.ts";

/** A dialog state and its setter, as `useState` gives them. */
function dialogState<T>(initial: T | undefined): {
	open(): T | undefined;
	set(next: SetStateAction<T | undefined>): void;
} {
	let open = initial;
	return {
		open: () => open,
		set: (next) => {
			open = typeof next === "function" ? (next as (prev: T | undefined) => T | undefined)(open) : next;
		},
	};
}

describe("a dialog's close", () => {
	it("clears the dialog it closes, and leaves another one opened since", () => {
		const state = dialogState<"make" | "useAbove">("make");
		const closeMake = closeOf(state.set, "make");
		closeMake();
		assert.equal(state.open(), undefined);
		state.set("make");
		state.set("useAbove");
		// The make's answer comes after the confirm opened: the confirm stays.
		closeMake();
		assert.equal(state.open(), "useAbove");
		closeOf(state.set, "useAbove")();
		assert.equal(state.open(), undefined);
	});
});
