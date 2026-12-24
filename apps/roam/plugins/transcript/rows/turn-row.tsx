// The row above an agent's turn: a plugin's `TurnHead`. The list has it only while there is one (`transcript-view.tsx`).

import type { EntryId } from "@earendil-works/pi-durable";
import { TurnHead } from "../contract.web.ts";
import { useTranscript } from "../transcript-context.ts";

export function TurnRow({ after }: { readonly after: EntryId | undefined }) {
	const { session, conversation } = useTranscript();
	return <TurnHead session={session} conversation={conversation} after={after} />;
}
