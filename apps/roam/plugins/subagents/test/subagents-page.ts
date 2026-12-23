// Deploy fix at its main conversation in Chromium: codingPage opens it, the transcript-answer writer puts the
// messages there through its real worker.

import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, InputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { ROOT_CONVERSATION, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { at, codingPage, written } from "../../../test/coding-page.tsx";
import { asAgent } from "../../../test/component-world.node.ts";
import { present } from "../../../test/world-page.tsx";

/** The session's own view (no side tabs), and the session in the coding app's frame. */
export const HOSTS = [
	{ name: "the session's own view", root: "[data-transcript-session]", area: false },
	{ name: "the coding app's frame", root: "[data-coding-session]", area: true },
] as const;

/** The page and the session's writer. An agent answers its instructions and reports to main. */
export async function opened(host: (typeof HOSTS)[number], viewport: Viewport) {
	const { page, deployFix } = await codingPage(
		{ conversations: true, builtIns: ["subagents"], viewport },
		({ pi, p3, deployFix }) => ({
			address: host.area ? at([pi, p3, deployFix]) : `/w/${pi}/${p3}/${deployFix}?view=pi.transcript.session`,
		}),
	);
	await present(`${host.root} [data-composer]`);
	const writes = await written(page, deployFix);
	return {
		page,
		writes,
		subagent: async (name: string) => {
			const conversation = await writes.branch({}, context);
			await asAgent(deployFix, "addAgent", { conversation, name });
			const main: InputAuthor = { kind: "conversation", conversation: ROOT_CONVERSATION, name: "main", main: true };
			await writes.input({ text: "Review the diff in auth.ts", author: main, conversation }, context);
			await writes.answer({ text: "Found 3 issues in auth.ts.", conversation }, context);
			const author: InputAuthor = { kind: "subagent", conversation, name, outcome: "answered" };
			await writes.input({ text: "Found 3 issues in auth.ts.\nThe token refresh races.", author }, context);
			return conversation;
		},
		archive: (conversation: ConversationKey, archived = true) =>
			asAgent(deployFix, "archiveAgent", { conversation, archived }),
		setMain: (conversation: ConversationKey) => asAgent(deployFix, "setMain", { conversation }),
		deployFix,
	};
}
