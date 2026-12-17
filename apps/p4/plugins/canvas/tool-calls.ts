// What the board tools' cards (`tool-cards.tsx`) read of a call: how many items it names, and the board it was on.

import type { CardCall } from "@earendil-works/p4/v1/web/transcript";
import type { BoardId } from "./contract.ts";

/** How many items a call names (`items` or `changes`), when its arguments are whole and name some. */
export function countOf(args: CardCall["args"]): number | undefined {
	if (args.kind !== "object") return undefined;
	const listed = args.value.items ?? args.value.changes;
	return Array.isArray(listed) ? listed.length : undefined;
}

/** The board a call was on: its `board` argument, or a make's answer (`{ board }`). */
export function boardOf(
	call: { readonly args: CardCall["args"]; readonly output: string },
	made: boolean,
): BoardId | undefined {
	if (!made) {
		const board = call.args.kind === "object" ? call.args.value.board : undefined;
		return typeof board === "string" ? (board as BoardId) : undefined;
	}
	try {
		const answer = JSON.parse(call.output) as { board?: unknown };
		return typeof answer.board === "string" ? (answer.board as BoardId) : undefined;
	} catch {
		return undefined;
	}
}
