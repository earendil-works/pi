// How the command menu ranks commands for a typed query (`menu-rank.ts`): a command matches by its title or a keyword,
// the best counting, the title's on a tie; higher scores first, then a title match before a keyword match, then the
// prominent commands, then by title. The session commands' titles as the built-ins write them in English.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { byCommandRank, commandMatch, type RankedCommand } from "../menu-rank.ts";

/** A command as the menu ranks it for `query`: `title`, its `keywords`, and whether it is prominent. */
function ranked(query: string, title: string, keywords: readonly string[] = [], prominent = false): RankedCommand {
	return { title, match: commandMatch(query, title, keywords), prominent };
}

/** The titles of the commands matching `query`, in the menu's order. */
function order(query: string, commands: readonly [string, readonly string[], boolean][]): readonly string[] {
	return commands
		.map(([title, keywords, prominent]) => ranked(query, title, keywords, prominent))
		.filter((command) => command.match.score > 0)
		.sort(byCommandRank)
		.map((command) => command.title);
}

const SESSIONS: readonly [string, readonly string[], boolean][] = [
	["Archive session", [], false],
	["New session", [], true],
	["Pin session", [], false],
	["Rename session", [], false],
	["Restore session…", [], false],
	["Switch session…", ["Change session"], true],
	["Change model…", [], false],
	["Change location…", [], false],
];

describe("a command's match", () => {
	it("matches by its title, or by a keyword that matches better", () => {
		assert.deepEqual(commandMatch("switch", "Switch session…", ["Change session"]), { score: 80, by: "title" });
		assert.deepEqual(commandMatch("change sess", "Switch session…", ["Change session"]), {
			score: 80,
			by: "keyword",
		});
		assert.deepEqual(commandMatch("change session", "Switch session…", ["Change session"]), {
			score: 100,
			by: "keyword",
		});
	});

	it("counts the title's on a tie", () => {
		assert.deepEqual(commandMatch("session", "Switch session…", ["Change session"]), { score: 60, by: "title" });
	});

	it("is no match when neither the title nor a keyword matches", () => {
		assert.equal(commandMatch("zz", "Switch session…", ["Change session"]).score, 0);
		assert.equal(commandMatch("change", "Switch session…", []).score, 0);
	});
});

describe("the menu's order", () => {
	it("lists the prominent commands first among those matching as well", () => {
		assert.deepEqual(order("session", SESSIONS), [
			"New session",
			"Switch session…",
			"Archive session",
			"Pin session",
			"Rename session",
			"Restore session…",
		]);
	});

	it("lists a better match first, prominent or not", () => {
		assert.deepEqual(order("rename", SESSIONS), ["Rename session"]);
		assert.deepEqual(order("re", SESSIONS).slice(0, 2), ["Rename session", "Restore session…"]);
	});

	it("lists a command found by its title before one found as well by a keyword", () => {
		assert.deepEqual(order("change", SESSIONS), ["Change location…", "Change model…", "Switch session…"]);
	});

	it("finds a command by its keyword alone", () => {
		assert.deepEqual(order("change session", SESSIONS), ["Switch session…"]);
	});
});
