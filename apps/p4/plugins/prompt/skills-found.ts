// Which skills there are for one location, found on the server through the location's machine (`SkillsList`'s source,
// `skills-object.ts`): only on that machine, never the server's own unless it is that machine. Where, in pi's order
// (project skills first): the working folder's `.pi/skills`, then `.agents/skills` in the working folder and each
// folder above it up to the git root (the nearest folder holding a `.git`), or up to `/` without one (project skills);
// then the home's `.pi/p4/skills` and `.agents/skills` (user skills; the walk's `.agents/skills` in the home counts as
// a user one only). In each of these skills folders, pi's discovery: a folder holding a `SKILL.md` is a skill (nothing
// below it is looked at); any other folder is looked into, entries starting with `.` and `node_modules` skipped, links
// followed; a loose `.md` file counts too, as pi counts one: right in a `.pi` skills folder, below the top of an
// `.agents` one (a `SKILL.md` always). Each file's frontmatter (`skill-file.ts`) gives the skill's name (else its
// folder's name), its description and whether the model may invoke it; a `SKILL.md` without a description is listed as
// skipped (a loose file without a description isn't a skill at all). Every skill is listed, also one whose name an
// earlier one has: the holder settles a name clash after the switches (`offered.ts`). Entries are taken by name, so
// the same files give the same list. Not done as pi does: ignore files (`.gitignore` and the like) are not read, and a
// skill reached twice through a link counts twice (the holder leaves the second out as a name taken); a link to a
// folder holding the one it is in is not followed. The look tells what a watch must cover beyond the skills folders:
// the targets of the links it followed, and the folders (a `.git` created or removed moves them). Only an absence
// means "nothing there": any other failure fails the look (`machine-paths.ts`). Each path is full, as the agent reads
// the file.

import { type Context, lastName, parentPath } from "@earendil-works/p4/v1";
import type { ExecutionEnv } from "@earendil-works/p4/v1/server";
import { answered, entriesOf, fromRoot, present, type Where } from "./machine-paths.ts";
import type { WatchTarget } from "./project-context.ts";
import { skillFile } from "./skill-file.ts";
import type { FoundSkills, Skill, SkillSource, Skipped } from "./skills-list.ts";

/**
 * The skills found at a location, and what a watch must cover for them beyond its skills folders: the folders (`roots`,
 * which a `.git` created or removed changes) and the targets of the links the look followed (`linked`).
 */
export type FoundSkillsAt = FoundSkills & {
	readonly roots: readonly string[];
	readonly linked: readonly WatchTarget[];
};

/** The skills at `at`, in pi's order, and the skill files without a description (see the file's head). */
export async function foundSkills(at: Where, context: Context): Promise<FoundSkillsAt> {
	const roots = await rootsOf(at, context);
	const linked: WatchTarget[] = [];
	const walked = await Promise.all(
		roots.map(async (root) => {
			const real = present(await at.env.canonicalPath(root.path, context));
			return real === undefined ? [] : filesIn(at.env, root.path, pathParts(real), root, true, linked, context);
		}),
	);
	const files = walked.flatMap((paths, i) => paths.map((path) => ({ path, source: roots[i]!.source })));
	const texts = await Promise.all(files.map(({ path }) => at.env.readTextFile(path, context)));
	const skills: Skill[] = [];
	const skipped: Skipped[] = [];
	for (const [i, { path, source }] of files.entries()) {
		const text = present(texts[i]!);
		// Gone since the folder was listed: the next look (its watcher's report) sees it gone.
		if (text === undefined) continue;
		const { name, description, disableModelInvocation } = skillFile(text);
		if (description === undefined) {
			if (isSkillFile(path)) skipped.push({ path, source });
			continue;
		}
		skills.push({ name: name ?? folderName(path), description, path, source, disableModelInvocation });
	}
	return { kind: "found", skills, skipped, roots: roots.map(({ path }) => path), linked };
}

/**
 * What to watch for the skills at `at` (`found`: the last look's there, for what it reached): every skills folder, whole,
 * missing ones too (creating one is a change); each folder's `.git` from the working folder up (one created or removed
 * moves the git root, so other folders count); and the targets of the links the look followed, which a folder's watch
 * doesn't see.
 */
export async function skillsWatchTargets(
	at: Where,
	found: FoundSkillsAt | undefined,
	context: Context,
): Promise<readonly WatchTarget[]> {
	const roots = found?.roots ?? (await rootsOf(at, context)).map(({ path }) => path);
	const gits = await Promise.all(
		(await fromRoot(at.env, at.folder, context)).map(async (folder) => ({
			path: answered(await at.env.joinPath([folder, ".git"], context)),
		})),
	);
	return [...roots.map((path) => ({ path, recursive: true, exclude: EXCLUDED })), ...gits, ...(found?.linked ?? [])];
}

/** Whether the watchers started for `covered` cover what `found` reached: the same roots and the same links. */
export function coversSkills(covered: FoundSkillsAt | undefined, found: FoundSkillsAt): boolean {
	if (covered === undefined) return found.linked.length === 0;
	return samePaths(covered.roots, found.roots) && sameTargets(covered.linked, found.linked);
}

/** What a look never goes into, so a watch leaves it out too. */
const EXCLUDED = { hidden: true, names: ["node_modules"] };

/**
 * A skills folder: its full path, its switch, and which loose `.md` files count in it: pi's own folders count those
 * right in it (`top`), the `.agents` convention's those below its top (`below`).
 */
type Root = { readonly path: string; readonly source: SkillSource; readonly loose: "top" | "below" };

/** The skills folders at `at`, in pi's order (see the file's head). */
async function rootsOf({ env, home, folder }: Where, context: Context): Promise<readonly Root[]> {
	const join = async (parts: string[]) => answered(await env.joinPath(parts, context));
	const userAgents = await join([home, ".agents", "skills"]);
	const walked = await Promise.all(
		(await upToGitRoot(env, folder, context)).map((above) => join([above, ".agents", "skills"])),
	);
	return [
		{ path: await join([folder, ".pi", "skills"]), source: "project", loose: "top" },
		...walked
			.filter((path) => path !== userAgents)
			.map((path) => ({ path, source: "project", loose: "below" }) as const),
		{ path: await join([home, ".pi", "p4", "skills"]), source: "user", loose: "top" },
		{ path: userAgents, source: "user", loose: "below" },
	];
}

/** `folder` and the folders above it, nearest first, up to the first holding a `.git` (else up to `/`). */
async function upToGitRoot(env: ExecutionEnv, folder: string, context: Context): Promise<readonly string[]> {
	const folders = (await fromRoot(env, folder, context)).toReversed();
	const git = await Promise.all(
		folders.map(async (above) => {
			const path = answered(await env.joinPath([above, ".git"], context));
			return present(await env.fileInfo(path, context)) !== undefined;
		}),
	);
	const root = git.indexOf(true);
	return root === -1 ? folders : folders.slice(0, root + 1);
}

/**
 * The skill files in `dir` of skills folder `root` (`top`: `dir` is its top; `real`: `dir`'s real path, by parts): its
 * `SKILL.md` when it has one, else those of each folder in it and its loose `.md` files that count (see the file's
 * head), in name order. Each link followed goes into `linked` (a watch target of its own); a link to a folder holding
 * `dir` is not followed (it would list itself without end), one to anywhere else is.
 */
async function filesIn(
	env: ExecutionEnv,
	dir: string,
	real: readonly string[],
	root: Root,
	top: boolean,
	linked: WatchTarget[],
	context: Context,
): Promise<readonly string[]> {
	const entries = await entriesOf(env, dir, context);
	if (entries === undefined) return [];
	const skill = entries.findIndex((entry) => entry.name === SKILL_FILE && entry.kind === "file");
	if (skill !== -1) {
		const file = entries[skill]!;
		if (file.real !== undefined) linked.push({ path: file.real });
		return [file.path];
	}
	const loose = root.loose === (top ? "top" : "below");
	const found = await Promise.all(
		entries.map(async (entry) => {
			if (entry.name.startsWith(".") || entry.name === "node_modules") return [];
			if (entry.kind === "directory") {
				const into = entry.real === undefined ? [...real, entry.name] : pathParts(entry.real);
				if (entry.real !== undefined) {
					if (holds(into, real)) return [];
					linked.push({ path: entry.real, recursive: true, exclude: EXCLUDED });
				}
				return filesIn(env, entry.path, into, root, false, linked, context);
			}
			if (!(loose && entry.kind === "file" && entry.name.endsWith(".md"))) return [];
			if (entry.real !== undefined) linked.push({ path: entry.real });
			return [entry.path];
		}),
	);
	return found.flat();
}

/** Whether the folder of parts `outer` holds (or is) the folder of parts `inner`. */
function holds(outer: readonly string[], inner: readonly string[]): boolean {
	return outer.length <= inner.length && outer.every((part, i) => part === inner[i]);
}

/** Whether two lists of paths are the same, path by path. */
function samePaths(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((path, i) => path === b[i]);
}

/** Whether two lists of link targets are the same, target by target. */
function sameTargets(a: readonly WatchTarget[], b: readonly WatchTarget[]): boolean {
	return (
		a.length === b.length &&
		a.every((target, i) => target.path === b[i]!.path && target.recursive === b[i]!.recursive)
	);
}

/** A folder's skill file. */
const SKILL_FILE = "SKILL.md";

/** Whether `path` is a `SKILL.md` (not a loose `.md` file). */
function isSkillFile(path: string): boolean {
	return lastName(path) === SKILL_FILE;
}

/** The name of the folder holding the file at `path`: a skill's name when its frontmatter gives none. */
function folderName(path: string): string {
	// An entry's path is full on its machine: it has a folder.
	return lastName(parentPath(path)!);
}
