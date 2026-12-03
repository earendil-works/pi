// `markOf` from the sessions plugin's page contract, run alone (`contract.web.test.ts`, the session-lists bench): its
// module imports `/v1/web`, which loads the page's modules a Node process can't, so the function's source is taken
// from the file and run with `ReadAt`'s name.

import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { runInNewContext } from "node:vm";
import { ReadAt } from "../contract.ts";
import type { RowStatus, SessionStatus } from "../contract.web.ts";

/** `markOf` as `contract.web.ts` declares it. */
export function loadMarkOf(): (row: RowStatus) => SessionStatus {
	const file = readFileSync(new URL("../contract.web.ts", import.meta.url), "utf8");
	const from = file.indexOf("export function markOf");
	const code = stripTypeScriptTypes(file.slice(from, file.indexOf("\n}\n", from) + 3)).replace("export ", "");
	return runInNewContext(`${code}; markOf`, { ReadAt: { name: ReadAt.name } });
}
