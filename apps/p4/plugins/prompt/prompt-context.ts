// `PromptContext` (`pi.prompt.context`): what one conversation's agent gets in its prompt from this plugin, served on
// the session's worker and admitted from the caller's answer on the session's agent thing (`admitBySessionAccess`), so
// everyone who may read the session reads it. Its one member, `agentsFiles`: the full paths of the AGENTS.md files the
// agent gets now, in prompt order, the home of the machine each was read on shown as `~`, and the AGENTS.md files
// thing they come from, as the worker's loads read them
// (`prompt-context-object.ts`). Nothing is stored: a
// holder always reads the worker's current read, and holding it wakes the session's worker. Plugin-internal: the
// AGENTS.md files' Settings part holds it in a session (`agents-files-form.tsx`).

import {
	arr,
	ConversationKey,
	lit,
	nul,
	obj,
	Session,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { AgentsFilesId } from "./contract.ts";
import { promptPlugin } from "./plugin.ts";

/**
 * The AGENTS.md files a conversation's agent gets: `reading` until the worker read them once; `failed` when the last
 * read failed (read again at the next change); `read` with the AGENTS.md files thing they come from (`null`: none held,
 * or no Read on it) and the files' paths in prompt order, as people read them: the home of the machine each was read on
 * shown as `~` (the prompt names a file by its full path).
 */
export const AgentsFilesRead = union([
	obj({ kind: lit("reading") }),
	obj({ kind: lit("failed") }),
	obj({
		kind: lit("read"),
		thing: union([AgentsFilesId, nul()]),
		files: arr(str()),
	}),
]);

/** The AGENTS.md files a conversation's agent gets (see `AgentsFilesRead`). */
export type AgentsFilesRead = Static<typeof AgentsFilesRead>;

/** One conversation's prompt context on the session's worker (see the file's head). */
export const PromptContext = promptPlugin.remote("context", {
	version: 1,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { agentsFiles: AgentsFilesRead },
	ticks: {
		// Named like the agent thing's Read, which every tick there gives: `admitBySessionAccess` grants it.
		read: { gives: ["agentsFiles"] },
	},
});
