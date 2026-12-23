// The steps of `entries.ts`' conversation as the session's worker makes them (`steps.ts`), for a page's test.

import type { Step } from "../own.ts";
import { stepOf } from "../steps.ts";
import { CONVERSATION } from "./entries.ts";

/** The steps of the conversation's entries from `from` to `to` (excluded; its end unless said), as `slice` counts them. */
export async function stepsOf(from: number, to?: number): Promise<Step[]> {
	return CONVERSATION.slice(from, to).map(stepOf);
}
