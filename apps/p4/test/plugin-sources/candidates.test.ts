// The candidate check of a publication (`src/plugin-sources/candidates.ts`): a batch's staged plugins judged with
// today's plugins by the selection's rules, each changed source's old plugins left out; a change whose plugin wouldn't
// be chosen is dropped, and the rest judged again without it (its old claims back) until nothing more drops.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Plugin } from "@earendil-works/chord/plugins";
import type { PluginManifest, PluginName } from "@earendil-works/p4/v1";
import type { CandidateRead } from "../../src/plugin-selection.ts";
import { judgeCandidates } from "../../src/plugin-sources/candidates.ts";
import type { StagedPlugin } from "../../src/plugin-sources/staging.ts";

const ROOT = "/data/plugin-sources";

/** Chord's record of a directory plugin `name` in `root`. */
function plugin(name: string, root: string): Plugin {
	const dir = `${root}/${name}`;
	return { name, dir, root, repo: dir, required: false, layout: "directory", facets: {}, package: undefined };
}

/** A manifest naming `name`. */
function manifest(name: string): PluginManifest {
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
		);
		assert.deepEqual([...refused.keys()].sort(), [one, two]);
	});

	it("never refuses a removal", () => {
		const refused = judgeCandidates(
			[{ link: "npm-gone-fffffffffffff", origin: "installed", plugins: [] }],
			[today("npm-gone-fffffffffffff", "acme.gone", ROOT)],
			ROOT,
		);
		assert.deepEqual([...refused], []);
	});
});
