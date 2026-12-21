// Plugin sources as people write them (`src/plugin-sources/source.ts`): each form parsed to its spec, its lossless
// request (which parses back to the same spec), its key (no transport, account or want), its label and whether it is
// pinned; credentials and option-like texts refused at ingress; the symlink names and their reserved namespace; a
// folder told apart as a repository or a folder of several.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT, type PluginSourceKey } from "@earendil-works/pi-roam/v1";
import {
	folderKind,
	parseSource,
	requestOf,
	reservedSourceName,
	type SourceSpec,
	sourceKey,
	sourceLabel,
	sourceLabels,
	symlinkName,
} from "../../src/plugin-sources/source.ts";

/** The spec of `text`, failing the test when it is refused. */
function spec(text: string, base?: string): SourceSpec {
	const parsed = parseSource(text, base);
	assert.notEqual(parsed.kind, "refused", `${text}: ${parsed.kind === "refused" ? parsed.why : ""}`);
	return parsed as SourceSpec;
}

/** Why `text` is refused, failing the test when it parses. */
function why(text: string, base?: string): string {
	const parsed = parseSource(text, base);
	assert.equal(parsed.kind, "refused", `${text} parsed`);
	return parsed.kind === "refused" ? parsed.why : "";
}

const HOME = "/home/ana";

describe("parseSource: the forms", () => {
	const cases: readonly { text: string; request: string; key: string; label: string; want: unknown }[] = [
		{
			text: "npm:@acme/polls@1.2.0",
			request: "npm:@acme/polls@1.2.0",
			key: "npm:@acme/polls",
			label: "npm:@acme/polls@1.2.0",
			want: { kind: "version", version: "1.2.0" },
		},
		{
			text: "npm:@acme/polls@^1.2",
			request: "npm:@acme/polls@^1.2",
			key: "npm:@acme/polls",
			label: "npm:@acme/polls@^1.2",
			want: { kind: "range", range: "^1.2" },
		},
		{
			text: "npm:@acme/polls@1.x",
			request: "npm:@acme/polls@1.x",
			key: "npm:@acme/polls",
			label: "npm:@acme/polls@1.x",
			want: { kind: "range", range: "1.x" },
		},
		{
			text: "npm:@acme/polls@next",
			request: "npm:@acme/polls@next",
			key: "npm:@acme/polls",
			label: "npm:@acme/polls@next",
			want: { kind: "tag", tag: "next" },
		},
		{
			text: "npm:polls",
			request: "npm:polls",
			key: "npm:polls",
			label: "npm:polls",
			want: { kind: "tag", tag: "latest" },
		},
		{
			text: "git:github.com/acme/suite@v3",
			request: "git:https://github.com/acme/suite@v3",
			key: "git:github.com/acme/suite",
			label: "git:github.com/acme/suite@v3",
			want: { kind: "ref", ref: "v3" },
		},
		{
			text: `git:github.com/acme/suite@${"a".repeat(40)}`,
			request: `git:https://github.com/acme/suite@${"a".repeat(40)}`,
			key: "git:github.com/acme/suite",
			label: `git:github.com/acme/suite@${"a".repeat(40)}`,
			want: { kind: "commit", commit: "a".repeat(40) },
		},
		{
			text: "git:github.com/acme/suite",
			request: "git:https://github.com/acme/suite",
			key: "git:github.com/acme/suite",
			label: "git:github.com/acme/suite",
			want: { kind: "head" },
		},
		{
			text: "git:github.com/acme/suite@heads/main",
			request: "git:https://github.com/acme/suite@heads/main",
			key: "git:github.com/acme/suite",
			label: "git:github.com/acme/suite@heads/main",
			want: { kind: "branch", branch: "main" },
		},
		{
			text: "git:github.com/acme/suite@tags/v3",
			request: "git:https://github.com/acme/suite@tags/v3",
			key: "git:github.com/acme/suite",
			label: "git:github.com/acme/suite@tags/v3",
			want: { kind: "tag", tag: "v3" },
		},
		{
			text: "https://GitHub.com/acme/suite.git/@v3",
			request: "git:https://github.com/acme/suite@v3",
			key: "git:github.com/acme/suite",
			label: "git:github.com/acme/suite@v3",
			want: { kind: "ref", ref: "v3" },
		},
		{
			text: "ssh://git@host.example:2222/acme/suite@main",
			request: "git:ssh://git@host.example:2222/acme/suite@main",
			key: "git:host.example:2222/acme/suite",
			label: "git:host.example:2222/acme/suite@main",
			want: { kind: "ref", ref: "main" },
		},
		{
			text: "git@github.com:acme/suite.git@v3",
			request: "git:git@github.com:acme/suite@v3",
			key: "git:github.com/acme/suite",
			label: "git:github.com/acme/suite@v3",
			want: { kind: "ref", ref: "v3" },
		},
		{
			text: "~/code/my-plugin",
			request: `dir:${join(homedir(), "code/my-plugin")}`,
			key: `dir:${join(homedir(), "code/my-plugin")}`,
			label: homedir() === HOME ? "~/code/my-plugin" : join(homedir(), "code/my-plugin"),
			want: undefined,
		},
	];
	for (const { text, request, key, label, want } of cases) {
		it(`${text}: request, key, label, want`, () => {
			const parsed = spec(text);
			assert.equal(requestOf(parsed), request);
			assert.equal(sourceKey(parsed), key);
			assert.equal(sourceLabel(parsed, HOME), label);
			if (parsed.kind !== "dir") assert.deepEqual(parsed.want, want);
		});
		it(`${text}: the request parses back to the same spec`, () => {
			const parsed = spec(text);
			assert.deepEqual(spec(requestOf(parsed)), parsed);
		});
	}

	it("a folder: absolute, from home, relative to a base, dir:", () => {
		assert.deepEqual(spec("/home/ana/code/x/"), { kind: "dir", path: "/home/ana/code/x" });
		assert.deepEqual(spec("./x", "/work"), { kind: "dir", path: "/work/x" });
		assert.deepEqual(spec("../x", "/work/sub"), { kind: "dir", path: "/work/x" });
		assert.deepEqual(spec("dir:/opt/plugins/x"), { kind: "dir", path: "/opt/plugins/x" });
		assert.equal(sourceLabel(spec("/home/ana/code/x"), HOME), "~/code/x");
		assert.equal(sourceLabel(spec("/home/anabel/x"), HOME), "/home/anabel/x");
	});

	it("a changed account or transport is a changed request with the same key", () => {
		const texts = [
			"https://github.com/acme/suite",
			"ssh://git@github.com/acme/suite",
			"ssh://ana@github.com/acme/suite",
			"git@github.com:acme/suite",
			"deploy@github.com:acme/suite",
		];
		const requests = new Set(texts.map((text) => requestOf(spec(text))));
		const keys = new Set(texts.map((text) => sourceKey(spec(text))));
		assert.equal(requests.size, texts.length);
		assert.deepEqual([...keys], ["git:github.com/acme/suite"]);
	});

	it("a changed want is a changed request with the same key", () => {
		const texts = ["npm:polls", "npm:polls@1.2.0", "npm:polls@^1", "npm:polls@next"];
		assert.equal(new Set(texts.map((text) => requestOf(spec(text)))).size, texts.length);
		assert.equal(new Set(texts.map((text) => sourceKey(spec(text)))).size, 1);
	});
});

describe("parseSource: refusals", () => {
	it("refuses a credential in a URL: a password, a user part of https, a query, a fragment", () => {
		for (const text of [
			"https://ana:tok@github.com/acme/suite",
			"https://tok@github.com/acme/suite",
			"ssh://ana:secret@github.com/acme/suite",
			"https://github.com/acme/suite?token=x",
			"https://github.com/acme/suite#x",
		]) {
			assert.match(why(text), /credential helper/, text);
		}
	});

	it("refuses anything that would reach git or npm as an option", () => {
		for (const text of [
			"npm:-polls",
			"npm:polls@-1",
			"git:github.com/acme/suite@-x",
			"git:github.com/-acme/suite",
			"git:-host/acme/suite",
			"-oProxyCommand=x@host:path",
		]) {
			why(text);
		}
	});

	it("refuses no known form, an npm name npm refuses, a bad ref, an unsupported scheme", () => {
		assert.match(why("polls"), /no plugin source/);
		assert.match(why("npm:Polls"), /not an npm package name/);
		assert.match(why("npm:polls@"), /no version, range or tag/);
		assert.match(why("git:github.com/acme/suite@a..b"), /no git ref/);
		assert.match(why("git:github.com/acme/suite@has space"), /space/);
		assert.match(why("http://github.com/acme/suite"), /not supported/);
		assert.match(why("git:github.com"), /no repository path/);
		assert.match(why(""), /empty/);
	});

	it("refuses a relative folder without a base", () => {
		assert.match(why("./x"), /relative/);
		assert.match(why("dir:x"), /not a full path/);
	});
});

describe("sourceLabels", () => {
	it("labels raw entries, keeps a relative folder as written, never shows a refused entry's text", () => {
		assert.deepEqual(
			sourceLabels(
				[
					"npm:@acme/polls@^1.2",
					"./plugins/x",
					"https://ana:tok@github.com/acme/suite",
					42,
					"git@github.com:acme/suite@v3",
					"/home/ana/code/y",
				],
				HOME,
			),
			[
				"npm:@acme/polls@^1.2",
				"./plugins/x",
				"invalid source",
				"invalid source",
				"git:github.com/acme/suite@v3",
				"~/code/y",
			],
		);
		assert.deepEqual(sourceLabels({ sources: [] }, HOME), []);
	});
});

describe("symlinkName", () => {
	const PATTERN = /^(npm|git|dir)-[a-z0-9-]*-[a-z2-7]{13}$/;

	it("is bounded, lower case, one level, reserved, and one per key", () => {
		const keys = [
			"npm:@acme/polls",
			"npm:polls",
			"git:github.com/acme/suite",
			"git:github.com/Acme/Suite",
			`dir:/home/ana/${"Very Long Plugin Folder Name ".repeat(4)}`,
			"dir:/",
		] as PluginSourceKey[];
		const names = keys.map(symlinkName);
		for (const name of names) {
			assert.match(name, PATTERN);
			assert.ok(name.length <= 51, name);
			assert.ok(reservedSourceName(name));
		}
		assert.equal(new Set(names).size, keys.length);
		assert.match(names[0] ?? "", /^npm-polls-/);
		assert.match(names[2] ?? "", /^git-suite-/);
		assert.equal(symlinkName(keys[0]!), names[0]);
	});

	it("reserves the source names and their temporary links, nothing else", () => {
		const name = symlinkName("npm:@acme/polls" as PluginSourceKey);
		assert.ok(reservedSourceName(`.${name}.019b2c.tmp`));
		for (const other of ["polls", "npm-polls", `${name}x`, `.${name}`, "notes", `npm-polls-${"A".repeat(13)}`]) {
			assert.equal(reservedSourceName(other), false, other);
		}
	});
});

describe("folderKind", () => {
	it("tells one repository, a folder of several, and neither apart", async () => {
		const root = await mkdtemp(join(tmpdir(), "pi-roam-folder-kind-"));
		try {
			const one = join(root, "one");
			await mkdir(join(one, "src"), { recursive: true });
			await writeFile(join(one, "src", "server.ts"), "");
			const pkg = join(root, "pkg");
			await mkdir(pkg);
			await writeFile(join(pkg, "package.json"), "{}");
			const several = join(root, "several");
			await mkdir(join(several, "a"), { recursive: true });
			await writeFile(join(several, "a", "web.tsx"), "");
			const none = join(root, "none");
			await mkdir(join(none, "docs"), { recursive: true });
			await writeFile(join(none, "notes.md"), "");
			assert.equal(await folderKind(one, BACKGROUND_CONTEXT), "repository");
			assert.equal(await folderKind(pkg, BACKGROUND_CONTEXT), "repository");
			assert.equal(await folderKind(several, BACKGROUND_CONTEXT), "repositories");
			assert.equal(await folderKind(none, BACKGROUND_CONTEXT), "none");
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	});
});
