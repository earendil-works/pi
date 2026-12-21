// What the board tools' cards (`tool-cards.tsx`) read of a call: how many items it names, and the board a make made.

import type { CardCall } from "@earendil-works/pi-roam/v1/web/transcript";
import type { BoardId } from "./contract.ts";

/** How many items a call names (`items` or `changes`), when its arguments are whole and name some. */
export function countOf(args: CardCall["args"]): number | undefined {
	if (args.kind !== "object") return undefined;
	const listed = args.value.items ?? args.value.changes;
	return Array.isArray(listed) ? listed.length : undefined;
}

/**
 * The board a make made: its subject's (a settled script's call keeps only that), else its answer's (`{ board }`, the
 * output of a call of the run or a running script's); none for a make that failed.
 */
export function madeOf(call: {
	readonly subject?: CardCall["subject"];
	readonly output?: string;
}): BoardId | undefined {
	// A stored list's subject and an answer's text: data, checked.
	const kept = call.subject?.board;
	if (typeof kept === "string") return kept as BoardId;
	if (call.output === undefined) return undefined;
	try {
		const answer = JSON.parse(call.output) as { board?: unknown };
		return typeof answer.board === "string" ? (answer.board as BoardId) : undefined;
	} catch {
		return undefined;
	}
}
