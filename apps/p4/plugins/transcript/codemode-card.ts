// Code mode's card's words (ERNDL-1278; target §18, "Tool cards"): "Ran a script" ("Running a script" while it runs)
// and its summary "Ran 2 scripts"; its detail is `script-detail.tsx`'s, joined in the web facet.

import type { ToolCard } from "./contract.web.ts";
import { messages } from "./messages.ts";

/** Code mode's card's words. */
export const codemodeWords: Pick<ToolCard, "describe" | "running" | "summary"> = {
	describe: () => ({ label: { kind: "script", verb: messages.message("ranScript") } }),
	running: () => ({ kind: "script", verb: messages.message("runningScript") }),
	summary: (count) => ({ message: messages.message("ranScripts", count), count }),
};
