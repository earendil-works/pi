// Runs `tellOwners` over a commit's changed caches whose owners have no commit listener, for
// cache-commit.test.ts's cost guard: started with `--print-bytecode --print-bytecode-filter=tellOwners`, its output is
// the dispatch's bytecode, which must create no closure or context on that path.

import { str } from "../../src/contracts/index.ts";
import { TableCache } from "../../src/store/cache.ts";
import { CommitFeed, tellOwners } from "../../src/store/cache-commit.ts";
import { Interner } from "../../src/store/interner.ts";
import { defineTable } from "../../src/store/table.ts";

const Rows = defineTable("rows", { version: 1, columns: { id: str() }, key: ["id"] });

// Three caches of two owners, neither listening: what a commit changing three cached tables hands the dispatch.
const [quiet, other] = [new CommitFeed(), new CommitFeed()];
const caches = [quiet, quiet, other].map(
	(commits, at) => new TableCache(Rows, `rows${at}`, {}, new Interner(), commits, "worker"),
);
const changed = caches.map((cache) => ({ cache, changes: [{ key: "a", before: undefined, after: { id: "a" } }] }));
for (let round = 0; round < 3; round++) tellOwners(changed);
