// What an answer mentions (`answer-mentions.ts`): the mentions known by label (the session's people, then the inputs'
// mentions, the newest of a label winning; labels longest first); `@label` in text only at a word's start and end, and
// no path in text (a path is a code span's); a code span as a known label (with or without `@`) or a path, labelled
// as written but a `file://` address as its path; `pathOf`'s path shapes (a relative one naming a file by its extension
// or a folder by its slash at its end), the `file://` scheme and a line after a path left out, code, addresses,
// branches and packages refused; Windows' paths alike (a drive's full path, `~\…`, `\` between names, a drive's file
// URL), a share and a `\` escape refused; the folders an answer names near a path, nearest first, at most three; the
// inputs' mentions read from the items, the same objects compared by identity.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INPUT_ENTRY, type SentMention } from "@earendil-works/pi-roam/v1/harness";
import { type MentionTypeName, PartyMention } from "@earendil-works/pi-roam/v1/mentions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { TranscriptItem } from "@earendil-works/pi-roam/v1/web";
import {
	codeMention,
	foldersNear,
	type Known,
	type KnownLabels,
	knownLabels,
	mentionsAfter,
	mentionsOf,
	pathOf,
	runsOf,
	sameMentions,
} from "../answer-mentions.ts";

/** The file mention type's name, as the files plugin declares it. */
const FILE = "pi.files.file" as MentionTypeName;

/** A file mention an input carries, labelled `label`. */
function fileMention(label: string, path: string, at = 0): SentMention {
	return {
		type: FILE,
		subject: { machine: "this-device", path },
		label,
		at,
		end: at + label.length + 1,
		blocks: 1,
		outcome: "expanded",
	};
}

const ANNA = { person: ids.person("anna"), name: "Anna" };
const ANNA_LEE = { person: ids.person("anna-lee"), name: "Anna Lee" };

/** Labels of Anna and Anna Lee, and a file mention `deploy.md`. */
function labels(): KnownLabels {
	return knownLabels([ANNA, ANNA_LEE], [fileMention("deploy.md", "/w/deploy.md")]);
}

describe("the mentions known by label", () => {
	it("are the session's people and the inputs' mentions, the newest of a label winning", () => {
		const older = fileMention("Anna", "/w/anna.txt");
		const newer = fileMention("Anna", "/w/anna-2.txt");
		const known = knownLabels([ANNA], [older, newer]);
		assert.deepEqual(known.byLabel.get("Anna")?.subject, newer.subject);
		const people = knownLabels([ANNA], []);
		assert.deepEqual(people.byLabel.get("Anna"), {
			type: PartyMention.name,
			subject: { kind: "person", person: ANNA.person },
			label: "Anna",
		});
	});

	it("list their labels longest first", () => {
		assert.deepEqual(labels().labels, ["deploy.md", "Anna Lee", "Anna"]);
	});

	it("come from the items' inputs, each the stored object, compared by identity", () => {
		const mention = fileMention("deploy.md", "/w/deploy.md");
		const items = [
			{ kind: "entry", entry: { kind: INPUT_ENTRY, data: { author: { kind: "pi" }, mentions: [mention] } } },
			{ kind: "entry", entry: { kind: "pi.assistant" } },
		] as unknown as TranscriptItem[];
		const found = mentionsOf(items);
		assert.equal(found[0], mention);
		assert.equal(found.length, 1);
		assert.ok(sameMentions(found, mentionsOf(items)));
		assert.ok(!sameMentions(found, [fileMention("deploy.md", "/w/deploy.md")]));
	});

	it("extend the last ones when the items grew at their end, else are read again", () => {
		const input = (path: string) =>
			({
				kind: "entry",
				entry: { kind: INPUT_ENTRY, data: { author: { kind: "pi" }, mentions: [fileMention(path, `/w/${path}`)] } },
			}) as unknown as TranscriptItem;
		const first = [input("a.md")];
		const known = mentionsOf(first);
		const grown = [...first, input("b.md")];
		const extended = mentionsAfter(grown, first, known);
		assert.equal(extended[0], known[0], "the first ones kept");
		assert.ok(sameMentions(extended, mentionsOf(grown)));
		const above = [input("z.md"), ...first];
		assert.ok(sameMentions(mentionsAfter(above, first, known), mentionsOf(above)), "a page above: read again");
	});

	// Page audit round 2 (transcript-a C2): every commit copied every mention known, also one adding none.
	it("are the last ones themselves when the items grew by entries without mentions", () => {
		const first = [
			{
				kind: "entry",
				entry: { kind: INPUT_ENTRY, data: { author: { kind: "pi" }, mentions: [fileMention("a.md", "/w/a.md")] } },
			},
		] as unknown as TranscriptItem[];
		const known = mentionsOf(first);
		const grown = [...first, { kind: "entry", entry: { kind: "pi.assistant" } }] as unknown as TranscriptItem[];
		assert.equal(mentionsAfter(grown, first, known), known);
	});
});

describe("mentions in text", () => {
	/** `text`'s runs as `kind:text` strings. */
	const runs = (text: string): string[] => runsOf(text, labels()).map((run) => `${run.kind}:${run.text}`);

	it("take a known label after @, the longest first, ending at a word's end", () => {
		assert.deepEqual(runs("Ask @Anna Lee and @Anna, not @Annabel."), [
			"words:Ask ",
			"mention:@Anna Lee",
			"words: and ",
			"mention:@Anna",
			"words:, not @Annabel.",
		]);
	});

	it("take no @ inside a word, and no label unknown", () => {
		assert.deepEqual(runs("mail anna@Anna or @Leo"), ["words:mail anna@Anna or @Leo"]);
	});

	it("take a known file's label after @", () => {
		assert.deepEqual(runs("@deploy.md is out of date"), ["mention:@deploy.md", "words: is out of date"]);
	});

	it("take no path in text: full, ~/, file:// and Windows paths stay words", () => {
		const text = "See /Users/a/x.txt, ~/notes/b.md, file:///tmp/c.txt and C:\\Users\\a\\x.txt.";
		assert.deepEqual(runs(text), [`words:${text}`]);
	});
});

describe("mentions in a code span", () => {
	it("are a known label, with or without its @", () => {
		const known = labels().byLabel.get("deploy.md") as Known;
		assert.deepEqual(codeMention("@deploy.md", labels()), { kind: "mention", known });
		assert.deepEqual(codeMention("deploy.md", labels()), { kind: "mention", known });
	});

	it("are a path, else nothing", () => {
		assert.deepEqual(codeMention("src/app.ts:12", labels()), {
			kind: "path",
			path: "src/app.ts",
			label: "src/app.ts:12",
		});
		assert.deepEqual(codeMention("file:///tmp/x.txt", labels()), {
			kind: "path",
			path: "/tmp/x.txt",
			label: "/tmp/x.txt",
		});
		assert.equal(codeMention("const a = 1", labels()), undefined);
	});
});

describe("a path's shape", () => {
	it("is full, from home, relative with a slash naming a file or a folder, or a file's name alone", () => {
		for (const [written, path] of [
			["/Users/a/x.txt", "/Users/a/x.txt"],
			["~", "~"],
			["~/x.txt", "~/x.txt"],
			["./x.txt", "./x.txt"],
			["../x.md", "../x.md"],
			["src/app.ts", "src/app.ts"],
			["src/lib/", "src/lib/"],
			["apps/.env", "apps/.env"],
			["package.json", "package.json"],
			[".gitignore", ".gitignore"],
			[".env.local", ".env.local"],
		])
			assert.equal(pathOf(written), path, written);
	});

	it("is a Windows path by the same shapes: a drive's, from home, relative with a `\\`", () => {
		for (const [written, path] of [
			["C:\\Users\\a\\x.txt", "C:\\Users\\a\\x.txt"],
			["c:/work/app.ts:12", "c:/work/app.ts"],
			["~\\x.txt", "~\\x.txt"],
			["src\\app.ts", "src\\app.ts"],
			["..\\x.md", "..\\x.md"],
			["src\\lib\\", "src\\lib\\"],
			["file:///C:/Users/a/x%20y.txt", "C:/Users/a/x y.txt"],
			// Astra B, round 1: a drive's root as a file URL is explicit (`C:\` alone in prose names nothing).
			["file:///C:/", "C:/"],
		])
			assert.equal(pathOf(written), path, written);
		for (const written of ["C:\\", "\\\\host\\share\\x", "\\n", "\\d+"])
			assert.equal(pathOf(written), undefined, written);
	});

	it("leaves out a file:// scheme and a line after the path", () => {
		for (const [written, path] of [
			["file-path.ts:27", "file-path.ts"],
			["tool-cards.tsx:40:1", "tool-cards.tsx"],
			["README.md#L3", "README.md"],
			["file:///Users/a/x%20y.txt", "/Users/a/x y.txt"],
			["file://localhost/tmp/x", "/tmp/x"],
			["src/app.ts:12", "src/app.ts"],
			["src/app.ts:12:3", "src/app.ts"],
			["src/app.ts:12-20", "src/app.ts"],
			["src/app.ts#L12", "src/app.ts"],
			["src/app.ts#L12-L20", "src/app.ts"],
		])
			assert.equal(pathOf(written), path, written);
	});

	it("refuses code, addresses, versions, words, branches and packages", () => {
		for (const written of [
			"",
			"/",
			"//host/share",
			"https://example.com/a",
			"file://other-host/x",
			"mailto:a@b.c",
			"foo(bar)",
			"a b/c",
			"npm run check",
			"*.ts",
			"1.2.3",
			"README",
			"$HOME/x",
			"~anna/x",
			"../x",
			"origin/main",
			"feat/x",
			"src/lib",
			"@earendil-works/pi-roam/v1/web",
			"@scope/pkg/index.ts",
		])
			assert.equal(pathOf(written), undefined, written);
	});
});

describe("the folders near a path", () => {
	it("are the folders the answer's other paths name, nearest first, a file's its folder", () => {
		const text = [
			"Screenshots, in `/tmp/shots/`. Notes in `~/notes/plan.md`.",
			"| `a.png` | `b.png` |",
			"Built by `scripts/shots.ts`.",
		].join("\n");
		assert.deepEqual(foldersNear(text, "a.png"), ["~/notes/", "scripts/", "/tmp/shots/"]);
	});

	it("are at most three, each once, a name alone naming none", () => {
		const text = "`/a/` `/b/x.md` `/b/` `/c/` `/d/` `y.md` `z.png`";
		assert.deepEqual(foldersNear(text, "z.png"), ["/d/", "/c/", "/b/"]);
	});

	it("are none without another path naming a folder", () => {
		assert.deepEqual(foldersNear("See `a.png` and `b.png`, `npm test`.", "a.png"), []);
	});
});
