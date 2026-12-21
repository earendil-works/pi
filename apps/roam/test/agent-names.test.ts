// The agent form of declared names (`src/api/v1/shared/agent-names.ts`, target §6 "Names"): `.` written `__`, `-`
// written `_`, tools `<form>__<verb>`; both ways for the table and every built-in name `/v1` exports; generated names
// of the declared grammar (kebab parts starting with a letter) round-trip, are identifiers code mode leaves as they
// are, and never meet in one identifier; texts no declared name gives are refused.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { toCodemodeIdentifier } from "@earendil-works/pi-codemode";
import * as v1 from "@earendil-works/pi-roam/v1";
import { agentKind, agentTool, kindOfAgent, toolOfAgent } from "@earendil-works/pi-roam/v1";
import * as documents from "@earendil-works/pi-roam/v1/markdown-documents";

/** Declared names and their agent forms. */
const TABLE: readonly (readonly [string, string])[] = [
	["pi.markdown-documents.document", "pi__markdown_documents__document"],
	["pi.environments.this-device", "pi__environments__this_device"],
	["acme.polls.poll", "acme__polls__poll"],
	["acme.team-tools.polls.cast-vote", "acme__team_tools__polls__cast_vote"],
	["a1.b2-3c.x9", "a1__b2_3c__x9"],
];

/** A seeded generator (mulberry32): the same names on every run. */
function seeded(seed: number): () => number {
	let state = seed;
	return () => {
		state = (state + 0x6d2b79f5) | 0;
		let t = Math.imul(state ^ (state >>> 15), 1 | state);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const LETTERS = "abcdefghijklmnopqrstuvwxyz";
const CHARS = `${LETTERS}0123456789`;

/** A declared name of the grammar: 2-4 kebab parts, each starting with a letter, words after `-` may start with a digit. */
function generated(next: () => number): string {
	const pick = (from: string) => from[Math.floor(next() * from.length)]!;
	const word = (first: string) =>
		pick(first) + Array.from({ length: Math.floor(next() * 3) }, () => pick(CHARS)).join("");
	const part = () => [word(LETTERS), ...Array.from({ length: Math.floor(next() * 3) }, () => word(CHARS))].join("-");
	return Array.from({ length: 2 + Math.floor(next() * 3) }, part).join(".");
}

describe("the agent form", () => {
	it("the table, both ways", () => {
		for (const [name, form] of TABLE) {
			assert.equal(agentKind(name), form);
			assert.equal(kindOfAgent(form), name);
		}
	});

	it("a tool on a name reads back into the name and its kebab-case verb", () => {
		assert.equal(agentTool("pi.markdown-documents.document", "write"), "pi__markdown_documents__document__write");
		assert.equal(agentTool("acme.polls.poll", "cast-vote"), "acme__polls__poll__cast_vote");
		assert.deepEqual(toolOfAgent("acme__polls__poll__cast_vote"), { name: "acme.polls.poll", verb: "cast-vote" });
		assert.deepEqual(toolOfAgent("pi__providers__model_provider__models"), {
			name: "pi.providers.model-provider",
			verb: "models",
		});
	});

	it("every built-in name `/v1` and a contract export round-trips and is an identifier as it is", () => {
		const names = [...Object.values(v1), ...Object.values(documents)]
			.filter((value): value is { name: string } => typeof value === "object" && value !== null && "name" in value)
			.map(({ name }) => name)
			.filter((name) => typeof name === "string" && name.startsWith("pi."));
		assert.ok(
			names.includes("pi.markdown-documents.document") &&
				names.includes("pi.things.workspace") &&
				names.includes("pi.things.pi"),
		);
		for (const name of names) {
			assert.equal(kindOfAgent(agentKind(name)), name, name);
			assert.equal(toCodemodeIdentifier(agentKind(name)), agentKind(name), name);
		}
	});

	it("generated names of the declared grammar round-trip, are fixed points of code mode's identifier, never meet", () => {
		const next = seeded(1547);
		const identifiers = new Map<string, string>();
		for (let i = 0; i < 5000; i++) {
			const name = generated(next);
			const form = agentKind(name);
			assert.equal(kindOfAgent(form), name, name);
			assert.equal(toCodemodeIdentifier(form), form, name);
			const tool = agentTool(name, "cast-vote");
			assert.equal(toCodemodeIdentifier(tool), tool, name);
			assert.deepEqual(toolOfAgent(tool), { name, verb: "cast-vote" });
			const other = identifiers.get(form);
			assert.ok(other === undefined || other === name, `${name} and ${other} read ${form}`);
			identifiers.set(form, name);
		}
	});

	it("refuses what no declared name gives", () => {
		for (const form of [
			"",
			"pi",
			"pi__notes__",
			"__pi__notes",
			"pi___notes",
			"pi__notes_",
			"_pi__notes",
			"Pi__notes",
			"pi__Notes",
			"2d__polls__note",
			"pi__1notes",
			"pi.notes.notes",
			"pi__notes-x",
		])
			assert.equal(kindOfAgent(form), undefined, form);
		for (const tool of [
			"add",
			"pi__notes__",
			"pi__notes__notes__",
			"pi__notes__notes__Add",
			"pi__notes__notes__a-b",
			"pi__notes__notes___add",
		])
			assert.equal(toolOfAgent(tool), undefined, tool);
	});
});
