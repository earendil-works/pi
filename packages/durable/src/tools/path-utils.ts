// How the file tools turn a model's path into the file they touch: writes take the path as written; reads try it first,
// then the spellings a model commonly gets wrong (macOS screenshot and accent forms, Unicode spaces typed as plain ones
// or the reverse).
import type { Context } from "@earendil-works/chord/context";
import { type ExecutionEnv, getOrThrow } from "../env/index.ts";

/** A file a tool works on: the spelling that names it (the path as written, or one varied from it) and its place. */
export type ToolPath = { readonly spelling: string; readonly absolutePath: string };

/** `path` placed in the environment exactly as written: what `write` creates or replaces. */
export async function resolveWriteToolPath(env: ExecutionEnv, path: string, context: Context): Promise<string> {
	return getOrThrow(await env.absolutePath(path, context));
}

/**
 * The existing file `path` names, for tools that need one (`read`, `edit`): the path as written, then its variants,
 * then the path with its Unicode spaces as plain ones and that path's variants; the first that exists wins. Only the
 * given spelling is varied (a `file://` URL's decoded path), never the working folder or home folder it is placed in;
 * each is placed only once the ones before it named nothing. A name that really holds U+3000 or U+00A0 is found as
 * written; a model that typed a plain space where the name has U+202F, or the reverse, still finds the file. Without a
 * match, or for a path with no other spelling (which is not looked up: opening it reports what is wrong), the path as
 * written.
 */
export async function resolveReadToolPath(env: ExecutionEnv, path: string, context: Context): Promise<ToolPath> {
	const [written, ...others] = spellings(path);
	const writtenPath = { spelling: written, absolutePath: await resolveWriteToolPath(env, written, context) };
	if (others.length === 0) return writtenPath;
	if (getOrThrow(await env.exists(writtenPath.absolutePath, context))) return writtenPath;
	const tried = new Set([writtenPath.absolutePath]);
	for (const spelling of others) {
		const absolutePath = await resolveWriteToolPath(env, spelling, context);
		if (tried.has(absolutePath)) continue;
		tried.add(absolutePath);
		if (getOrThrow(await env.exists(absolutePath, context))) return { spelling, absolutePath };
	}
	return writtenPath;
}

/**
 * `path`'s spellings in the order tried, each once: the path as written first. A `file://` URL as given, then its
 * changed forms as URLs, so the environment still places each; a malformed one is an ordinary path, as the
 * environment keeps it.
 */
function spellings(path: string): string[] {
	const urls = path.startsWith("file://") ? urlForms(path) : undefined;
	return [...new Set(urls === undefined ? forms(path) : [path, ...urls])];
}

/** How many spellings `forms` gives every path. */
const FORMS = 10;

/**
 * The changed spellings of file URL `href`: the forms of its decoded path, name by name, each name written back
 * percent-encoded, so its `%`, `\`, `?`, `#`, tab or an encoded `/` stays part of it, and the host and a drive (`C:`)
 * stay as they are. `undefined` for a malformed URL.
 */
function urlForms(href: string): string[] | undefined {
	let url: URL;
	let names: string[][];
	try {
		url = new URL(href);
		names = url.pathname.split("/").map((name) => forms(decodeURIComponent(name)));
	} catch {
		return undefined;
	}
	const changed: string[] = [];
	for (let form = 1; form < FORMS; form++) {
		if (names.every((name) => name[form] === name[0])) continue;
		const varied = new URL(url);
		varied.pathname = names.map((name) => encodeURIComponent(name[form]).replace(/%3A/gi, ":")).join("/");
		changed.push(varied.href);
	}
	return changed;
}

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

/**
 * `path`'s variants, then those of `path` with its Unicode spaces as plain ones: always `FORMS` of them, in that
 * order (repeats included), so a file URL's names are varied alike, form by form. Callers drop the repeats.
 */
function forms(path: string): string[] {
	return [...variants(path), ...variants(path.replace(UNICODE_SPACES, " "))];
}

const NARROW_NO_BREAK_SPACE = "\u202F";

/**
 * `path` and the spellings macOS gives names a model types otherwise: a narrow no-break space before AM/PM in
 * screenshot names, decomposed (NFD) accents, and a curly apostrophe (`Capture d’écran`). NFD is only looked up, never
 * written.
 */
function variants(path: string): string[] {
	const decomposed = path.normalize("NFD");
	return [
		path,
		path.replace(/ (AM|PM)\./gi, `${NARROW_NO_BREAK_SPACE}$1.`),
		decomposed,
		path.replace(/'/g, "\u2019"),
		decomposed.replace(/'/g, "\u2019"),
	];
}
