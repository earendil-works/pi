// A sent input back as the composer's value (target §18): its said text with each mention as its chip again, by the
// positions the input stored (`data.mentions`' `at` and `end`), never by reading the text. The inverse of a send:
// what recalling or resending a message starts from.

import type { JsonValue } from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY, inputMentions, saidParts } from "@earendil-works/pi-roam/v1/harness";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import type { MentionChip } from "./contract.web.ts";

/**
 * Input entry `entry`'s said text as a composer value: words, and each mention as a new chip; `undefined` for an entry
 * that is no input with said text. A mention whose stored range doesn't hold its words stays words.
 */
export function sentValue(entry: EntryRecord): readonly (string | MentionChip)[] | undefined {
	if (entry.kind !== INPUT_ENTRY) return undefined;
	const content = entry.model?.[0]?.content;
	if (content === undefined || typeof content === "string") return undefined;
	// The first model message of an input entry is its user message: its content text and image parts.
	const said = saidParts<{ readonly type: string; readonly text?: string }>(content, entry)[0];
	const text = said?.text;
	if (text === undefined) return undefined;
	const value: (string | MentionChip)[] = [];
	let from = 0;
	for (const mention of inputMentions(entry)) {
		if (mention.at < from || text.slice(mention.at, mention.end) !== `@${mention.label}`) continue;
		if (mention.at > from) value.push(text.slice(from, mention.at));
		const { label, type, subject } = mention;
		// The editor's id of the chip: a key within the draft, never sent nor a stored record's id. The subject was sent
		// as JSON (its type's schema checked it then), which the entry's `unknown` hides from TypeScript.
		value.push({ kind: "mention", id: crypto.randomUUID(), label, type, subject: subject as JsonValue });
		from = mention.end;
	}
	if (from < text.length) value.push(text.slice(from));
	return value;
}
