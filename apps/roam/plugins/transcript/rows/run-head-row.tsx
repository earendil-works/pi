// The row above a run of the agent: a plugin's `RunHead`. The list has it only while there is one (`transcript-view.tsx`).

import type { EntryId } from "@earendil-works/pi-durable";
import { RunHead } from "../contract.web.ts";
import { useTranscript } from "../transcript-context.ts";

export function RunHeadRow({ after }: { readonly after: EntryId | undefined }) {
	const { session, conversation } = useTranscript();
	return <RunHead session={session} conversation={conversation} after={after} />;
}
