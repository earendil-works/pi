// `/compact` in the composer's `/` list (target §18, "Completions"), beside the prompt templates: offered at the very
// start of a message in a conversation whose reader has Configure there. A pick inserts `/compact ` as plain text; the
// composer runs it at the send (`compact-command.ts`).

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation, COMPACT_COMMAND } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect } from "react";
import { composerPart, type TextSourceProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { transcriptPlugin } from "./plugin.ts";

/** Contributes `/compact` to the composer's `/` list. */
export function compactCompletion(self: FacetSelf): void {
	composerPart(self, {
		slot: "suggestions",
		part: transcriptPlugin.id("commands"),
		trigger: { character: "/", position: "start" },
		completes: { kind: "text", title: messages.message("commandsTitle"), source: CompactSource },
	});
}

/** A hold reading no member: only what the reader may do. */
const NO_READ = [] as const;

/** `/compact` when the query matches it and the reader may compact the composer's conversation; else nothing. */
function CompactSource({ query, where, report }: TextSourceProps) {
	const { t } = useMessages(messages);
	const { session, conversation } = where;
	// The composer's own hold of its feed (no second reference); none outside a conversation (a start screen).
	const params = session === undefined || conversation === undefined ? undefined : { session, conversation };
	const hold = useHeld(AgentConversation, params, NO_READ);
	const known = params === undefined || hold.kind !== "loading";
	const compacts = hold.kind === "ready" && hold.held.can.configure !== undefined;
	const hint = t("compactHint");
	useEffect(() => {
		const score = rankLabel(query, COMPACT_COMMAND);
		const items =
			compacts && score > 0
				? [{ key: COMPACT_COMMAND, label: COMPACT_COMMAND, hint, score, insert: `/${COMPACT_COMMAND} ` }]
				: [];
		report({ query, items, done: known });
	}, [query, report, compacts, known, hint]);
	return null;
}
