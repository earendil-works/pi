// How the command menu ranks the commands it offers for a typed query (target §21, "Commands and keys"): a command
// matches by its title or by one of its keywords (`Command.keywords`), each scored by `rankLabel`, the best counting.
// Higher scores first; at an equal score a match on the title before one on a keyword (the words typed are the
// command's name), then a prominent command (`Command.prominent`) before the rest, then by title. So "session" lists
// New session and Switch session… first among the session commands, all matching it as a word; "change" lists the
// titles starting with it before Switch session…, found by its keyword "Change session".

import { rankLabel } from "@earendil-works/p4/v1/mentions";

/** How a command matches a query: its score on `rankLabel`'s scale (0: no match) and what matched it. */
export type CommandMatch = { readonly score: number; readonly by: "title" | "keyword" };

/** A command as the menu ranks it: its title as written for the reader, how it matched, whether it is prominent. */
export type RankedCommand = {
	readonly title: string;
	readonly match: CommandMatch;
	readonly prominent: boolean;
};

/** How `query` matches a command titled `title` with `keywords`: the best of them, the title's on a tie. */
export function commandMatch(query: string, title: string, keywords: readonly string[]): CommandMatch {
	let best: CommandMatch = { score: rankLabel(query, title), by: "title" };
	for (const keyword of keywords) {
		const score = rankLabel(query, keyword);
		if (score > best.score) best = { score, by: "keyword" };
	}
	return best;
}

/** Orders two commands matching a typed query as the menu lists them (see the file's head). */
export function byCommandRank(a: RankedCommand, b: RankedCommand): number {
	return (
		b.match.score - a.match.score ||
		Number(a.match.by === "keyword") - Number(b.match.by === "keyword") ||
		Number(b.prominent) - Number(a.prominent) ||
		a.title.localeCompare(b.title)
	);
}
