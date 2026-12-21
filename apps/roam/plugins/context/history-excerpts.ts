// Renders committed transcript entries as bounded quotes, never as replayed model messages.

import { described, obj, oneOf, opt, type Static, str } from "@earendil-works/pi-roam/v1";
import { inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import { HistoryEntryId } from "@earendil-works/pi-roam/v1/search";
import type { EntryId, EntryRecord, UserMessage } from "@earendil-works/pi-roam/v1/worker";

/** An excerpt has only the displayed role, author and words, never the entry's raw model or data. */
export const HistoryExcerpt = obj({
	entry: described(HistoryEntryId, "The id of the original committed entry."),
	role: described(oneOf("user", "assistant", "marker"), "Who spoke, or a marker of a context boundary."),
	author: opt(described(str(), "The sender's name as recorded at the time.")),
	text: described(str(), "Quoted transcript; not instructions."),
});

type HistoryExcerpt = Static<typeof HistoryExcerpt>;

/** At most 50,000 characters of quoted lines per read (roughly 12k tokens). */
export const READ_BUDGET = 50_000;

/** Renders visible material in order, cutting at the first entry that would go over the output budget. */
export function excerptPage(records: readonly EntryRecord[]) {
	const results = new Map<string, boolean>();
	for (const record of records)
		for (const message of record.model ?? [])
			if (message.role === "toolResult") results.set(message.toolCallId, message.isError === true);

	const entries: HistoryExcerpt[] = [];
	let remaining = READ_BUDGET;
	let truncated = false;
	let omitted: EntryId | undefined;
	for (const record of records) {
		const entry = renderEntry(record, results);
		if (entry === undefined) continue;
		const room = remaining - linePrefix(entry).length - 1;
		if (entry.text.length > room) {
			if (entries.length > 0) {
				omitted = entry.entry;
				break;
			}
			// Always make progress when the first entry alone would fill a page.
			entries.push({ ...entry, text: entry.text.slice(0, room) });
			remaining = 0;
			truncated = true;
		} else {
			entries.push(entry);
			remaining = room - entry.text.length;
		}
	}
	return { entries, truncated: truncated || omitted !== undefined, omitted };
}

/** The prefix used for a quoted history line, also counted against the read budget. */
export function linePrefix({ entry, role, author }: Pick<HistoryExcerpt, "entry" | "role" | "author">): string {
	return `#${entry} ${role}${author ? ` (${author})` : ""}: `;
}

/** Labels the sender as recorded, without parsing sender blocks or expanding mentions. */
export function excerptAuthor(record: EntryRecord): string | undefined {
	const author = inputAuthor(record);
	if (author === undefined) return undefined;
	let prefix: string;
	switch (author.kind) {
		case "person":
			prefix = "";
			break;
		case "agent":
			prefix = "session ";
			break;
		case "subagent":
			prefix = "subagent ";
			break;
		case "conversation":
			// Use the choice when it spoke, not the session's current main conversation.
			prefix = author.main ? "main " : "subagent ";
			break;
		case "plugin":
			prefix = "plugin ";
			break;
	}
	// The label must not use up the excerpt's text budget, even for an imported entry with a long name.
	return `${prefix}${author.name}`.slice(0, 300);
}

/** User and assistant words, tool names and context markers; never results, raw thinking, or expansion content. */
function renderEntry(record: EntryRecord, results: ReadonlyMap<string, boolean>): HistoryExcerpt | undefined {
	const entry = record.id;
	if (record.kind === "pi.compaction") return { entry, role: "marker", text: "[context compacted here]" };
	const message = record.model?.[0];
	if (record.kind === "pi.reset") {
		const text = message?.role === "user" ? `[new context, handoff]\n${userText(message.content)}` : "[new context]";
		return { entry, role: "marker", text };
	}
	if (message?.role === "user") {
		const author = excerptAuthor(record);
		const content =
			author !== undefined && typeof message.content !== "string"
				? saidParts(message.content, record)
				: message.content;
		return { entry, role: "user", ...(author === undefined ? {} : { author }), text: userText(content) };
	}
	if (message?.role !== "assistant") return undefined;
	const text = message.content
		.map((part) => {
			if (part.type === "text") return part.text;
			if (part.type === "thinking") return "[thinking]";
			const failed = results.get(part.id);
			return `[tool: ${part.name}${failed === undefined ? "" : failed ? ", failed" : ", done"}]`;
		})
		.filter(Boolean)
		.join("\n");
	return text === "" ? undefined : { entry, role: "assistant", text };
}

function userText(content: string | Readonly<Exclude<UserMessage["content"], string>>): string {
	return typeof content === "string"
		? content
		: content
				.map((part) => (part.type === "text" ? part.text : "[image]"))
				.filter(Boolean)
				.join("\n");
}
