// The candidate check of a publication (`src/plugin-sources/candidates.ts`): a batch's staged plugins judged with
// today's plugins by the selection's rules, each changed source's old plugins left out; a change whose plugin wouldn't
// be chosen is dropped, and the rest judged again without it (its old claims back) until nothing more drops; the
// required set over the projection refuses what a batch breaks (never what was broken before it), keeping in order each
// change with which it holds, and a batch that holds only whole passes whole.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Plugin } from "@earendil-works/chord/plugins";
import type { PluginManifestV2, PluginName } from "@earendil-works/pi-roam/v1";
import type { CandidateRead, FolderVerdict } from "../../src/plugin-selection.ts";
import { judgeCandidates, type RequiredCheck } from "../../src/plugin-sources/candidates.ts";
import type { StagedPlugin } from "../../src/plugin-sources/staging.ts";

const ROOT = "/data/plugin-sources";

/** A required set that always holds. */
const HOLDS: RequiredCheck = () => [];

/** A required set of `names`: each one no chosen folder claims is a problem; `always` problems besides. */
function requiring(names: readonly string[], always: readonly string[] = []): RequiredCheck {
	return (verdicts: readonly FolderVerdict[]) => {
		const chosen = new Set(verdicts.flatMap(({ verdict, claim }) => (verdict.kind === "chosen" ? [claim] : [])));
		return [
			...always,
			...names.filter((name) => !chosen.has(name as PluginName)).map((name) => `${name} is missing`),
		];
	};
}

/** Chord's record of a directory plugin `name` in `root`. */
function plugin(name: string, root: string): Plugin {
	const dir = `${root}/${name}`;
	return { name, dir, root, repo: dir, required: false, layout: "directory", facets: {}, package: undefined };
}

/** A manifest naming `name`. */
function manifest(name: string): PluginManifestV2 {
	return {
		name: name as PluginName,
		version: "1.0.0",
		title: name,
		description: name,
		icon: null,
		requires: [],
		default: "on",
	};
}

/** Today's plugin `chord` in `root`, claiming `name`. */
function today(chord: string, name: string, root = "/home/ana/.config/pi/plugins"): CandidateRead {
	return {
		plugin: plugin(chord, root),
		root: { origin: "yours", required: false, layer: "own" },
		manifest: { kind: "read", manifest: manifest(name), warnings: [] },
		maker: { kind: "name", name },
		lastClaim: undefined,
		docs: { readme: false, changelog: false },
	};
}

/** A staged plugin at link `link` claiming `name`. */
function staged(link: string, name: string): StagedPlugin {
	const record = plugin(link, "/tmp/scratch");
	return {
		path: "",
		chordName: link,
		dir: record.dir,
		facets: ["server"],
		manifest: manifest(name),
		requires: [],
		plugin: record,
	};
}

describe("judgeCandidates", () => {
	it("passes a batch whose plugins claim names no other folder holds; an update replaces its own source's plugins", () => {
		const current = [today("notes", "ana.notes"), { ...today("npm-polls-aaaaaaaaaaaaa", "acme.polls", ROOT) }];
		const refused = judgeCandidates(
			[
				{
					link: "npm-polls-aaaaaaaaaaaaa",
					origin: "installed",
					plugins: [staged("npm-polls-aaaaaaaaaaaaa", "acme.polls")],
				},
				{
					link: "git-suite-bbbbbbbbbbbbb",
					origin: "installed",
					plugins: [staged("git-suite-bbbbbbbbbbbbb", "acme.suite")],
				},
			],
			current,
			ROOT,
			HOLDS,
		);
		assert.deepEqual([...refused], []);
	});

	it("refuses a change whose plugin claims a name another folder holds", () => {
		const refused = judgeCandidates(
			[
				{
					link: "npm-notes-ccccccccccccc",
					origin: "installed",
					plugins: [staged("npm-notes-ccccccccccccc", "ana.notes")],
				},
			],
			[today("notes", "ana.notes")],
			ROOT,
			HOLDS,
		);
		assert.match(refused.get("npm-notes-ccccccccccccc") ?? "", /"ana.notes" is also claimed by/);
	});

	it("judges the rest again once a change drops: the dropped source's old claims come back", () => {
		// S1 (link one) holds acme.y today and would move to acme.x, which notes holds: S1 drops. S2 claims acme.y, free
		// only while S1 moves: it drops in the second round.
		const one = "npm-one-ddddddddddddd";
		const two = "npm-two-eeeeeeeeeeeee";
		const refused = judgeCandidates(
			[
				{ link: one, origin: "installed", plugins: [staged(one, "acme.x")] },
				{ link: two, origin: "installed", plugins: [staged(two, "acme.y")] },
			],
			[today("notes", "acme.x"), today(one, "acme.y", ROOT)],
			ROOT,
			HOLDS,
		);
		assert.deepEqual([...refused.keys()].sort(), [one, two]);
	});

	it("never refuses a removal by the selection's rules", () => {
		const refused = judgeCandidates(
			[{ link: "npm-gone-fffffffffffff", origin: "installed", plugins: [] }],
			[today("npm-gone-fffffffffffff", "acme.gone", ROOT)],
			ROOT,
			HOLDS,
		);
		assert.deepEqual([...refused], []);
	});
});

describe("the required set", () => {
	const one = "git-one-ggggggggggggg";
	const two = "git-two-hhhhhhhhhhhhh";

	// Astra, ERNDL-1737 final review (2): an update breaking the required set committed; the next start was refused.
	it("refuses a change that breaks it, the batch's others passing", () => {
		const refused = judgeCandidates(
			[
				{ link: one, origin: "installed", plugins: [staged(one, "acme.z")] },
				{ link: two, origin: "installed", plugins: [staged(two, "acme.y")] },
			],
			[today(one, "acme.x", ROOT)],
			ROOT,
			requiring(["acme.x"]),
		);
		assert.deepEqual([...refused], [[one, "acme.x is missing"]]);
	});

	it("passes a batch that holds it only whole: a name one change gives up another takes", () => {
		const refused = judgeCandidates(
			[
				{ link: one, origin: "installed", plugins: [staged(one, "acme.z")] },
				{ link: two, origin: "installed", plugins: [staged(two, "acme.x")] },
			],
			[today(one, "acme.x", ROOT)],
			ROOT,
			requiring(["acme.x"]),
		);
		assert.deepEqual([...refused], []);
	});

	it("refuses a removal that breaks it", () => {
		const refused = judgeCandidates(
			[{ link: one, origin: "installed", plugins: [] }],
			[today(one, "acme.x", ROOT)],
			ROOT,
			requiring(["acme.x"]),
		);
		assert.deepEqual([...refused.keys()], [one]);
	});

	it("never refuses a change for a problem today's plugins have without it", () => {
		const refused = judgeCandidates(
			[{ link: two, origin: "installed", plugins: [staged(two, "acme.y")] }],
			[today(one, "acme.x", ROOT)],
			ROOT,
			requiring(["acme.w"], ["the shipped folder is gone"]),
		);
		assert.deepEqual([...refused], []);
	});
});
