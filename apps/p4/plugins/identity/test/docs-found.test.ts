// The docs found in plugin folders (`docs-found.ts`): a plugin's `README.md` first, under its path, then its
// `docs/*.md` by name, under `<plugin>:<topic>`, plugins in path order; a doc's title is its first `# ` line, its summary
// the paragraph right after it (none when a list or code comes first), its size bytes / 3.5; plugins without docs and
// the roots given are answered; a read answers a listed doc whole and refuses any other id, a path among them.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { isChordError, type PluginRow } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { listDocs, readDoc } from "../docs-found.ts";
import type { DocId } from "../own.ts";

let root: string;
let rows: PluginRow[];

/** Where plugins live, as the server gives them. */
const ROOTS = { builtIn: "/built-in", own: "/own" };

/** Writes `text` at `path` under the root. */
async function put(path: string, text: string): Promise<void> {
	await mkdir(dirname(join(root, path)), { recursive: true });
	await writeFile(join(root, path), text);
}

/** A row of plugin `plugin` in the root. */
const row = (plugin: string): PluginRow => ({ plugin: ids.pluginPath(plugin), root, facets: ["server"] });

/** `id` typed as a doc's id, as a caller sends it. */
const doc = (id: string) => id as DocId;

beforeEach(async () => {
	root = await mkdtemp(join(tmpdir(), "p4-identity-"));
	await put("polls/README.md", "# Polls\n\nVotes people cast.\nOne per person.\n\n## More\n\nDetails.\n");
	await put("polls/docs/voting.md", "# Voting\n\n- a list first\n");
	await put("polls/docs/admin.md", "No title here.\n");
	await put("polls/docs/notes.txt", "not a doc");
	await put("acme/stats/docs/charts.md", "# Charts\n\n```ts\ncode\n```\n");
	await mkdir(join(root, "bare"), { recursive: true });
	rows = [row("polls"), row("bare"), row("acme/stats")];
});

afterEach(() => rm(root, { recursive: true, force: true }));

describe("the listing", () => {
	it("lists each plugin's README, then its topics by name, plugins in path order, with titles and summaries", async () => {
		const listed = await listDocs(rows, ROOTS);
		assert.deepEqual(
			listed.docs.map(({ doc, title, summary }) => ({ doc, title, summary })),
			[
				{ doc: "acme/stats:charts", title: "Charts", summary: "" },
				{ doc: "polls", title: "Polls", summary: "Votes people cast. One per person." },
				{ doc: "polls:admin", title: "polls:admin", summary: "No title here." },
				{ doc: "polls:voting", title: "Voting", summary: "" },
			],
		);
		assert.equal(listed.docs.find((found) => found.doc === "polls:admin")?.tokens, Math.ceil(15 / 3.5));
	});

	it("names the plugins without docs, and answers the roots", async () => {
		const listed = await listDocs(rows, ROOTS);
		assert.deepEqual(listed.undocumented, ["bare"]);
		assert.deepEqual(listed.roots, ROOTS);
	});

	it("takes a plugin whose folder is gone as one without docs", async () => {
		assert.deepEqual((await listDocs([row("gone")], ROOTS)).undocumented, ["gone"]);
	});
});

describe("a read", () => {
	it("answers a listed doc whole, with its title", async () => {
		assert.deepEqual(await readDoc(rows, doc("polls:voting")), {
			doc: "polls:voting",
			title: "Voting",
			text: "# Voting\n\n- a list first\n",
		});
	});

	it("refuses an id the listing has not, a path too, saying where the ids are", async () => {
		await put("secret.md", "# Secret\n");
		for (const id of ["polls:notes.txt", "polls:../../secret", "../secret.md", "nope"])
			await assert.rejects(
				readDoc(rows, doc(id)),
				(error) =>
					isChordError(error) && error.code === "invalid" && /docs__list lists the docs/.test(error.message),
				id,
			);
	});
});
