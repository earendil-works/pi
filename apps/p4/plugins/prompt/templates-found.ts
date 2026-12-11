// Which prompt templates there are for one location, found on the server through the location's machine
// (`TemplatesList`'s source, `templates-object.ts`): only on that machine, never the server's own unless it is that
// machine. Where, project ones first (the first template of a name wins, so project templates beat user ones): the
// working folder's `.pi/prompts` (project templates), then the home's `.pi/p4/prompts` (user templates). In each, pi's
// rule: only the folder's direct `.md` files, links followed, nothing below. A template's name is its file's less
// `.md`; its file (`template-file.ts`) gives its description and argument hint. A file whose name a template found
// before has is listed as left out, naming that template's file. Entries are taken by name, so the same files give the
// same list. Only an absence means "nothing there": any other failure fails the look (`machine-paths.ts`). Each path is
// full, as the worker reads the file.

import type { Context } from "@earendil-works/p4/v1";
import { answered, entriesOf, present, type Where } from "./machine-paths.ts";
import type { WatchTarget } from "./project-context.ts";
import { templateFile } from "./template-file.ts";
import type { FoundTemplates, LeftOutTemplate, Template, TemplateSource } from "./templates-list.ts";

/** The prompt templates at `at`, project ones first, and the template files left out (see the file's head). */
export async function foundTemplates(at: Where, context: Context): Promise<FoundTemplates> {
	const folders = await foldersOf(at, context);
	const files = (
		await Promise.all(
			folders.map(async ({ path, source }) =>
				((await entriesOf(at.env, path, context)) ?? [])
					.filter((entry) => entry.kind === "file" && entry.name.endsWith(MD))
					.map((entry) => ({ name: entry.name.slice(0, -MD.length), path: entry.path, source })),
			),
		)
	).flat();
	const texts = await Promise.all(files.map(({ path }) => at.env.readTextFile(path, context)));
	const templates: Template[] = [];
	const skipped: LeftOutTemplate[] = [];
	const named = new Map<string, string>();
	for (const [i, { name, path, source }] of files.entries()) {
		const text = present(texts[i]!);
		// Gone since the folder was listed: the next look (its watcher's report) sees it gone.
		if (text === undefined) continue;
		const by = named.get(name);
		if (by !== undefined) {
			skipped.push({ path, source, by });
			continue;
		}
		named.set(name, path);
		const { description, argumentHint } = templateFile(text);
		templates.push({ name, description, ...(argumentHint === undefined ? {} : { argumentHint }), path, source });
	}
	return { kind: "found", templates, skipped };
}

/** What to watch for the templates at `at`: each templates folder's entries, missing ones too (creating one is one). */
export async function templatesWatchTargets(at: Where, context: Context): Promise<readonly WatchTarget[]> {
	return (await foldersOf(at, context)).map(({ path }) => ({ path }));
}

/** A template file's ending. */
const MD = ".md";

/** A templates folder: its full path and its switch. */
type Folder = { readonly path: string; readonly source: TemplateSource };

/** The templates folders at `at`, project first. */
async function foldersOf({ env, home, folder }: Where, context: Context): Promise<readonly Folder[]> {
	const join = async (parts: string[]) => answered(await env.joinPath(parts, context));
	return [
		{ path: await join([folder, ".pi", "prompts"]), source: "project" },
		{ path: await join([home, ".pi", "p4", "prompts"]), source: "user" },
	];
}
