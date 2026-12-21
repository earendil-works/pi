// Which prompt templates there are for one location, found on the server through the location's machine.
// Only on that machine, never the server's own unless it is that machine. Project ones first; in each folder, pi's
// rule: only its direct `.md` files, links followed (their targets watched too), nothing below. Every file is listed,
// also one whose name an earlier one has: the holder settles a name clash after the switches (`offered.ts`). Entries
// are taken by name, so the same files give the same list. Only an absence means "nothing there": any other failure
// fails the look. Each path is full, as the worker reads the file.

import type { Context } from "@earendil-works/pi-roam/v1";
import { answered, entriesOf, present, type Where } from "./machine-paths.ts";
import type { WatchTarget } from "./project-context.ts";
import { templateFile } from "./template-file.ts";
import type { FoundTemplates, Template, TemplateSource } from "./templates-list.ts";

/**
 * The prompt templates found at a location, and the targets of the links the look followed (`linked`), which a watch of
 * the templates folders doesn't see.
 */
export type FoundTemplatesAt = FoundTemplates & { readonly linked: readonly WatchTarget[] };

/** The prompt templates at `at`, project ones first (see the file's head). */
export async function foundTemplates(at: Where, context: Context): Promise<FoundTemplatesAt> {
	const folders = await foldersOf(at, context);
	const entries = (
		await Promise.all(
			folders.map(async ({ path, source }) =>
				((await entriesOf(at.env, path, context)) ?? [])
					.filter((entry) => entry.kind === "file" && entry.name.endsWith(MD))
					.map((entry) => ({ entry, source })),
			),
		)
	).flat();
	const files = entries.map(({ entry, source }) => ({
		name: entry.name.slice(0, -MD.length),
		path: entry.path,
		source,
	}));
	const linked = entries.flatMap(({ entry }) => (entry.real === undefined ? [] : [{ path: entry.real }]));
	const texts = await Promise.all(files.map(({ path }) => at.env.readTextFile(path, context)));
	const templates: Template[] = [];
	for (const [i, { name, path, source }] of files.entries()) {
		const text = present(texts[i]!);
		// Gone since the folder was listed: the next look (its watcher's report) sees it gone.
		if (text === undefined) continue;
		const { description, argumentHint } = templateFile(text);
		templates.push({ name, description, ...(argumentHint === undefined ? {} : { argumentHint }), path, source });
	}
	return { kind: "found", templates, linked };
}

/**
 * What to watch for the templates at `at` (`found`: the last look's there): each templates folder's entries, missing
 * ones too (creating one is one), and the files the look's links reached.
 */
export async function templatesWatchTargets(
	at: Where,
	found: FoundTemplatesAt | undefined,
	context: Context,
): Promise<readonly WatchTarget[]> {
	return [...(await foldersOf(at, context)).map(({ path }) => ({ path })), ...(found?.linked ?? [])];
}

/** Whether the watchers started for `covered` cover the links `found` followed. */
export function coversTemplates(covered: FoundTemplatesAt | undefined, found: FoundTemplatesAt): boolean {
	const before = covered?.linked ?? [];
	return before.length === found.linked.length && before.every((target, i) => target.path === found.linked[i]!.path);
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
		{ path: await join([home, ".config", "pi", "prompts"]), source: "user" },
	];
}
