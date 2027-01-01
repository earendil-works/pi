// The agents' docs tools (`pi__docs__tools__list`, `pi__docs__tools__read`), behind code mode in the namespace `pi__docs__tools`: each call holds the
// server's `Docs` for its call scope (`chord`). Both are reads, so a restart runs them again.

import { bool, described, int, invalid, obj, opt, str, union } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { DOC_ID_MAX, type DocId, DocOutline, Docs, DocsList, DocText, SECTION_ARG_MAX } from "./own.ts";
import { DOCS_LIST, DOCS_READ } from "./tool-names.ts";

/** The namespace's one line in every request's `codemode` section. */
export const DOCS_DESCRIPTION = "Pi Roam's documentation and every plugin's: how Pi Roam works, how to build a plugin.";

/**
 * What every docs tool needs, on demand (`api("pi__docs__tools")`): the docs' ids, which `list` answers and `read`
 * takes. A tool's own rules are in its description, gone with it while its switch is off. Under code mode's 400
 * characters, past which it drops them.
 */
export const DOCS_INSTRUCTIONS =
	"Ids: pi:<topic> is Pi Roam's own (start: pi:pi-roam; writing a plugin: pi:writing-plugins; what an " +
	"update broke: pi:changelog); a plugin's " +
	"README is its name (pi.markdown-documents), its other docs <name>:<topic>. A kind " +
	"pi.markdown-documents.document is plugin pi.markdown-documents's.";

/** The docs tools. */
export function docsTools() {
	return [listTool(), readTool()];
}

function listTool() {
	return defineTool({
		name: DOCS_LIST,
		description:
			"Lists Pi Roam's documentation and every plugin's docs (guides: how Pi Roam works, how to build or write a " +
			"plugin): each doc's id, title, summary and size; each plugin's title, description and state. `prefix` lists " +
			"only plugins whose name starts with it; return only what you need from it.",
		parameters: obj({
			prefix: opt(described(str({ min: 1, max: DOC_ID_MAX }), "Only the plugins whose name starts with this.")),
		}),
		structuredOutputSchema: DocsList,
		replay: "safe",
		execute: async ({ prefix }, _api, context) =>
			answered(
				await chord(
					async (ctx) => (await ctx.get(Docs, {})).list(prefix === undefined ? {} : { prefix }, ctx),
					context,
				),
			),
	});
}

/** What `pi__docs__tools__read` answers: a doc's text (or a section's, or a part), or a page of its outline. */
const ReadAnswer = union([DocText, DocOutline]);

function readTool() {
	return defineTool({
		name: DOCS_READ,
		description:
			"Reads a doc (or a `section`: an outline key or a heading) as Markdown text, whole within the script; `part` " +
			"gives the n-th of `parts` pieces of at most 30,000 characters to return to yourself; `outline: true` lists " +
			"the headings with their keys and sizes, by `page`. A script's answer is cut past 40,000 characters: return " +
			"a part's .text or what you searched out, not whole docs. pi:target-api, pi:things and pi:sessions are read by " +
			"`section` only.",
		parameters: obj({
			doc: described(str<DocId>({ min: 1, max: DOC_ID_MAX }), `The doc's id, from ${DOCS_LIST} (a row's \`doc\`).`),
			section: opt(
				described(
					str({ min: 1, max: SECTION_ARG_MAX }),
					"A key from the outline (h0, h1, ...) or a heading's exact text: only that section.",
				),
			),
			part: opt(described(int({ min: 1 }), "Only this piece (1 to `parts`) of the text.")),
			outline: opt(described(bool(), "The doc's headings with their keys and sizes, instead of its text.")),
			page: opt(described(int({ min: 1 }), "The outline's page (1 to `pages`).")),
		}),
		structuredOutputSchema: ReadAnswer,
		replay: "safe",
		execute: async ({ doc, section, part, outline, page }, _api, context) => {
			if (outline === true) {
				if (section !== undefined || part !== undefined)
					throw invalid("args", `docs: an outline takes no section or part: ${DOCS_READ}({ doc, outline: true })`);
				return answered(
					await chord(
						async (ctx) => (await ctx.get(Docs, {})).outline(page === undefined ? { doc } : { doc, page }, ctx),
						context,
					),
				);
			}
			if (page !== undefined) throw invalid("args", "docs: `page` is an outline's: add outline: true");
			const args = { doc, ...(section === undefined ? {} : { section }), ...(part === undefined ? {} : { part }) };
			return answered(await chord(async (ctx) => (await ctx.get(Docs, {})).read(args, ctx), context));
		},
	});
}
