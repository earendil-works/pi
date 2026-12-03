// The harness plugin's contract for every facet: the entry kind of each input to a session's conversations
// (`INPUT_ENTRY`) and its data, who sent the input (`InputAuthor`), and the text of a subagent's report. The harness
// writes them (its `submit`, the subagents' reporters); the transcripts and the backup read them. Browser-safe; `/v1`
// re-exports it.

import type { Caller } from "@earendil-works/p3/v1";

/** The entry kind of every input the harness places; an input placed before authors were recorded is `pi.user`. */
export const INPUT_ENTRY = "harness.input";

/** How a subagent's report ends: with its answer, or with why the message to it failed. */
export type ReportOutcome = "answered" | "failed";

/**
 * Who sent an input, by key, not by display name (names change; the page looks them up): the transcript Send's
 * admitted caller (a person, a session's agent, the server); a subagent reporting to the conversation that wrote to it
 * (its conversation; its name when it reported, since the page cannot read the roster; the report's outcome); or a
 * conversation of the session writing to its subagent.
 */
export type InputAuthor =
	| Caller
	| {
			readonly kind: "subagent";
			readonly conversation: number;
			readonly name: string;
			readonly outcome: ReportOutcome;
	  }
	| { readonly kind: "conversation"; readonly conversation: number };

/** An input entry's data. Later fields come beside `author`, optional: entries written before them stay valid. */
type InputData = { readonly author: InputAuthor };

/** The entry an input by `author` is placed as (Durable's `InputEntry`). */
export function inputEntry(author: InputAuthor) {
	return { kind: INPUT_ENTRY, data: { author } satisfies InputData };
}

/** Who sent the input `entry` records; `undefined` for any other entry, an input placed as `pi.user` among them. */
export function inputAuthor(entry: { readonly kind: string; readonly data?: unknown }): InputAuthor | undefined {
	// Cast: only the harness writes this kind, always with `InputData` (`inputEntry`).
	return entry.kind === INPUT_ENTRY ? (entry.data as InputData).author : undefined;
}

/** A subagent's report as the agent reads it: the subagent's name and the outcome, around the answer or why it failed. */
export function reportText(name: string, outcome: ReportOutcome, body: string): string {
	const [head, tail] = frameOf(name, outcome);
	return `${head}${body}${tail}`;
}

/** The answer or failure of report `text` (`reportText`'s), without the name and outcome its sender line shows. */
export function reportBody(
	text: string,
	{ name, outcome }: { readonly name: string; readonly outcome: ReportOutcome },
) {
	const [head, tail] = frameOf(name, outcome);
	return text.slice(head.length, text.length - tail.length);
}

/** What `reportText` puts before and after a report's body. */
function frameOf(name: string, outcome: ReportOutcome): readonly [string, string] {
	return outcome === "answered" ? [`[subagent ${name} answered] `, ""] : [`[subagent ${name} failed: `, "]"];
}
