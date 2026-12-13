// How the file tools turn a model's path into the file they touch: writes take the path as written; reads try it first,
// then the spellings a model commonly gets wrong (macOS screenshot and accent forms, Unicode spaces typed as plain ones
// or the reverse).
import type { Context } from "@earendil-works/chord/context";
import { type ExecutionEnv, getOrThrow } from "../env/index.ts";

/** `path` placed in the environment exactly as written: what `write` creates or replaces. */
export async function resolveWriteToolPath(env: ExecutionEnv, path: string, context: Context): Promise<string> {
	return getOrThrow(await env.absolutePath(path, context));
}

const UNICODE_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

/**
 * The existing file `path` names, for tools that need one (`read`, `edit`): the path as written, then its variants,
 * then the path with its Unicode spaces as plain ones and that path's variants; the first that exists wins. A name
 * that really holds U+3000 or U+00A0 is found as written; a model that typed a plain space where the name has U+202F,
 * or the reverse, still finds the file. Without a match, the path as written, so the error names it.
 */
export async function resolveReadToolPath(env: ExecutionEnv, path: string, context: Context): Promise<string> {
	const written = await resolveWriteToolPath(env, path, context);
	const spaced = path.replace(UNICODE_SPACES, " ");
	const candidates = [...variants(written)];
	if (spaced !== path) candidates.push(...variants(await resolveWriteToolPath(env, spaced, context)));
	for (const candidate of new Set(candidates)) {
		if (getOrThrow(await env.exists(candidate, context))) return candidate;
	}
	return written;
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
