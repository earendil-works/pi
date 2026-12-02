// An app's registry compose (`app-entries.ts`): Chord's table in its order, each contribution's array in turn, the
// first entry per workspace kind kept and every later one left out and reported, naming both plugins.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { RegistryConflict } from "@earendil-works/p4/v1";
import { composeAppEntries } from "../app-entries.ts";

describe("composeAppEntries", () => {
	it("keeps the first entry per workspace kind and reports the others", () => {
		const reported: RegistryConflict[] = [];
		const value = composeAppEntries(
			[
				{
					plugin: "coding",
					version: 1,
					value: [
						{ kind: "coding.project", by: "coding" },
						{ kind: "sessions.session", by: "coding" },
					],
				},
				{
					plugin: "extra",
					version: 1,
					value: [
						{ kind: "sessions.session", by: "extra" },
						{ kind: "extra.board", by: "extra" },
					],
				},
			],
			{ report: (conflict: RegistryConflict) => reported.push(conflict) },
		);
		assert.deepEqual(
			[...value.values()].map(({ kind, by }) => [kind, by]),
			[
				["coding.project", "coding"],
				["sessions.session", "coding"],
				["extra.board", "extra"],
			],
		);
		assert.deepEqual(reported, [{ message: '"sessions.session" is shown twice', plugins: ["coding", "extra"] }]);
	});
});
