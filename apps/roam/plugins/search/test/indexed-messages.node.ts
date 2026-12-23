// Messages in the server's search index, as a session's worker feeds it, without starting one: what the message search's
// component tests look for.

import { BACKGROUND_CONTEXT as context, epochOf, type SessionId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { caseServer } from "../../../test/case-server.ts";
import { SearchIndex } from "../own.server.ts";

/** Indexes `messages` of `session`'s conversation `conversation`, a person's, undated, by their entries in order. */
export async function indexMessages(
	session: SessionId,
	conversation: string,
	messages: readonly { readonly entry: number; readonly text: string }[],
): Promise<void> {
	const index = await caseServer().host.get(SearchIndex, {}, context);
	const transcript = { session, conversation: ids.conversation(conversation) };
	const start = (await index.bookmark(transcript, context))!;
	await index.index(
		{
			...transcript,
			generation: start.generation,
			after: start.through,
			through: ids.entry(messages.at(-1)!.entry),
			messages: messages.map(({ entry, text }) => ({
				entry: ids.entry(entry),
				role: "user" as const,
				messageAt: epochOf(0),
				text,
			})),
		},
		context,
	);
}
