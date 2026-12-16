// The harness plugin's own names, which its facets share: not its public API (its contract files), so no other plugin
// imports them.

import type { InputAuthor } from "./contract.ts";

/** The model-only tool that hands work off to a fresh context. */
export const HISTORY_HANDOFF_TOOL = "history_handoff";

/**
 * The sender block the model reads first (`<sender kind="person" person="p1" name="Anna"/>`), its attributes in a fixed
 * order per kind (the same author is the same text, for the prompt cache) and every value escaped: names are chosen by
 * people. The system prompt's `senders` section says how to read it; nothing reads it back.
 */
export function senderText(author: InputAuthor): string {
	switch (author.kind) {
		case "person":
			return block([
				["kind", "person"],
				["person", author.person],
				["name", author.name],
			]);
		case "agent":
			return block([
				["kind", "agent"],
				["session", author.session],
				["name", author.name],
			]);
		case "subagent":
			return block([
				["kind", "subagent"],
				["conversation", author.conversation],
				["name", author.name],
				["outcome", author.outcome],
			]);
		case "conversation":
			return block([
				["kind", "conversation"],
				["conversation", author.conversation],
				["name", author.name],
			]);
		case "plugin":
			return block([
				["kind", "plugin"],
				["plugin", author.plugin],
				["name", author.name],
			]);
	}
}

/** A sender block of `attributes`, each value escaped. */
function block(attributes: readonly (readonly [string, string])[]): string {
	return `<sender ${attributes.map(([name, value]) => `${name}="${escapeAttribute(value)}"`).join(" ")}/>`;
}

/** `value` safe inside a double-quoted attribute: no `&`, `"`, `<` or `>` of its own. */
function escapeAttribute(value: string): string {
	return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}
