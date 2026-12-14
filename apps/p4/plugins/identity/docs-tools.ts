// The agents' docs tools (`docs__list`, `docs__read`), behind code mode in the namespace `docs`: each call holds the
// server's `Docs` for its call scope (`chord`). Both are reads, so a restart runs them again.

import { described, obj } from "@earendil-works/p4/v1";
import { chord } from "@earendil-works/p4/v1/worker";
import { answered, defineTool } from "@earendil-works/p4/v1/worker/harness";
import { DocId, Docs, DocsList, DocText } from "./own.ts";
import { DOCS_LIST, DOCS_READ } from "./tool-names.ts";

/** The namespace's one line in every request's `codemode` section. */
export const DOCS_DESCRIPTION =
	"Pi Roam's docs and every installed plugin's: list them with their summaries, read one.";

/** How to use the docs, on demand (`api("docs")`). */
export const DOCS_INSTRUCTIONS =
	"Pi Roam's own docs are the identity plugin's: start with `identity:pi-roam`. A plugin's README has the plugin's " +
	"path as its id, its other docs `<plugin>:<topic>`; a kind `pi.<plugin>.<kind>` is the built-in plugin " +
	`\`<plugin>\`'s. ${DOCS_LIST} first (each doc's size in tokens), then ${DOCS_READ} only what the question needs.`;

/** The docs tools. */
export function docsTools() {
	return [list(), read()];
}

function list() {
	return defineTool({
		name: DOCS_LIST,
		description:
			"Lists Pi Roam's docs and every installed plugin's: id, title, summary and size in tokens; the plugins " +
			"without docs; and `roots`: `builtIn`, the built-in plugins' sources, and `own`, the folder where the owner's own " +
			"plugins go (one folder each). Answers `{ docs, undocumented, roots }`.",
		parameters: obj({}),
		structuredOutputSchema: DocsList,
		replay: "safe",
		execute: async (_args, _api, context) =>
			answered(await chord(async (ctx) => (await ctx.get(Docs, {})).list({}, ctx), context)),
	});
}

function read() {
	return defineTool({
		name: DOCS_READ,
		description: `Reads one doc whole, as Markdown. Answers \`{ doc, title, text }\`.`,
		parameters: obj({ doc: described(DocId, `The doc's id, from ${DOCS_LIST} (a row's \`doc\`).`) }),
		structuredOutputSchema: DocText,
		replay: "safe",
		execute: async ({ doc }, _api, context) =>
			answered(await chord(async (ctx) => (await ctx.get(Docs, {})).read({ doc }, ctx), context)),
	});
}
