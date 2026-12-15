// SqliteStorage.commit() over its batch path (src/storage/sqlite/commit.ts): random batch calls compared against the
// memory reference storage, seeds 2, 4, 6 (seeds 1, 3, 5 in sqlite-commit.test.ts).

import { describe, it } from "vitest";
import { agreesWithReference } from "./sqlite-commit-support.ts";

describe("SqliteStorage batch commits against the memory reference", () => {
	for (const seed of [2, 4, 6]) {
		it(`agrees with MemoryStorage on random batch calls (seed ${seed})`, () => agreesWithReference(seed));
	}
});
