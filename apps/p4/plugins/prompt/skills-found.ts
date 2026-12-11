// Which skills there are for one location, found on the server through the location's machine (`SkillsList`'s source,
// `skills-object.ts`): only on that machine, never the server's own unless it is that machine. Where, in pi's order
// (the first skill of a name wins, so project skills beat user ones): the working folder's `.pi/skills`, then
// `.agents/skills` in the working folder and each folder above it up to the git root (the nearest folder holding a
// `.git`), or up to `/` without one (project skills); then the home's `.pi/p4/skills` and `.agents/skills` (user skills;
// the walk's `.agents/skills` in the home counts as a user one only). In each of these skills folders, pi's discovery:
// a folder holding a `SKILL.md` is a skill (nothing below it is looked at); any other folder is looked into, entries
// starting with `.` and `node_modules` skipped, links followed; a loose `.md` file counts too, as pi counts one: right
// in a `.pi` skills folder, below the top of an `.agents` one (a `SKILL.md` always). Each file's frontmatter
// (`skill-file.ts`) gives the skill's name (else its folder's name), its description and whether the model may invoke
// it; a `SKILL.md` without a description, or with a name a skill found before has, is listed as skipped with why (a
// loose file without a description isn't a skill at all). Entries are taken by name, so the same files give the same
// list. Not done as pi does: ignore files (`.gitignore` and the like) are not read, and a skill reached twice through a
// link counts twice (the second as a name taken). Only an absence means "nothing there": any other failure fails the
// look (`machine-paths.ts`). Each path is full, as the agent reads the file.

import type { Context } from "@earendil-works/p4/v1";
import type { ExecutionEnv } from "@earendil-works/p4/v1/server";
import { answered, fromRoot, present } from "./machine-paths.ts";
import type { WatchTarget } from "./project-context.ts";
import { skillFile } from "./skill-file.ts";
import type { FoundSkills, Skill, SkillSource, Skipped } from "./skills-list.ts";

/** Where to look: the location's machine, its home and the working folder, both full paths. */
export type SkillsWhere = { readonly env: ExecutionEnv; readonly home: string; readonly folder: string };

/** The skills at `at`, in pi's order, and the skill files left out (see the file's head). */
export async function foundSkills(at: SkillsWhere, context: Context): Promise<FoundSkills> {
	const roots = await rootsOf(at, context);
	const files = (await Promise.all(roots.map((root) => filesIn(at.env, root.path, root, true, context)))).flatMap(
		(paths, i) => paths.map((path) => ({ path, source: roots[i]!.source })),
	);
	const texts = await Promise.all(files.map(({ path }) => at.env.readTextFile(path, context)));
	const skills: Skill[] = [];
	const skipped: Skipped[] = [];
	const named = new Map<string, string>();
	for (const [i, { path, source }] of files.entries()) {
		const text = present(texts[i]!);
		// Gone since the folder was listed: the next look (its watcher's report) sees it gone.
		if (text === undefined) continue;
		const file = skillFile(text);
		const declared = isSkillFile(path);
		if (file.description === undefined) {
			if (declared) skipped.push({ path, source, reason: { kind: "no-description" } });
			continue;
		}
		const name = file.name ?? folderName(path);
		const by = named.get(name);
		if (by !== undefined) {
			skipped.push({ path, source, reason: { kind: "name-taken", by } });
			continue;
		}
		named.set(name, path);
		const { description, disableModelInvocation } = file;
		skills.push({ name, description, path, source, disableModelInvocation });
	}
	return { kind: "found", skills, skipped };
}

/** What to watch for the skills at `at`: every skills folder, whole, missing ones too (creating one is a change). */
export async function skillsWatchTargets(at: SkillsWhere, context: Context): Promise<readonly WatchTarget[]> {
	return (await rootsOf(at, context)).map(({ path }) => ({ path, recursive: true, exclude: EXCLUDED }));
}

/** What a look never goes into, so a watch leaves it out too. */
const EXCLUDED = { hidden: true, names: ["node_modules"] };

/**
 * A skills folder: its full path, its switch, and which loose `.md` files count in it: pi's own folders count those
 * right in it (`top`), the `.agents` convention's those below its top (`below`).
 */
type Root = { readonly path: string; readonly source: SkillSource; readonly loose: "top" | "below" };

/** The skills folders at `at`, in pi's order (see the file's head). */
async function rootsOf({ env, home, folder }: SkillsWhere, context: Context): Promise<readonly Root[]> {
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
 * The skill files in `dir` of skills folder `root` (`top`: `dir` is its top): its `SKILL.md` when it has one, else
 * those of each folder in it and its loose `.md` files that count (see the file's head), in name order.
 */
async function filesIn(
	env: ExecutionEnv,
	dir: string,
	root: Root,
	top: boolean,
	context: Context,
): Promise<readonly string[]> {
	const listed = present(await env.listDir(dir, context));
	if (listed === undefined) return [];
	const entries = listed.toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	const kinds = await Promise.all(entries.map((entry) => kindOf(env, entry, context)));
	const skill = entries.findIndex((entry, i) => entry.name === SKILL_FILE && kinds[i] === "file");
	if (skill !== -1) return [entries[skill]!.path];
	const loose = root.loose === (top ? "top" : "below");
	const found = await Promise.all(
		entries.map(async (entry, i) => {
			if (entry.name.startsWith(".") || entry.name === "node_modules") return [];
			if (kinds[i] === "directory") return filesIn(env, entry.path, root, false, context);
			return loose && kinds[i] === "file" && entry.name.endsWith(".md") ? [entry.path] : [];
		}),
	);
	return found.flat();
}

/** A folder's skill file. */
const SKILL_FILE = "SKILL.md";

/** A folder's entry, as the machine lists it. */
type Entry = Extract<Awaited<ReturnType<ExecutionEnv["fileInfo"]>>, { ok: true }>["value"];

/** An entry's kind, through a link: a file, a folder, or `undefined` (a broken link). */
async function kindOf(env: ExecutionEnv, entry: Entry, context: Context): Promise<Entry["kind"] | undefined> {
	if (entry.kind !== "symlink") return entry.kind;
	// Resolved first: `fileInfo` doesn't follow a link.
	const real = present(await env.canonicalPath(entry.path, context));
	return real === undefined ? undefined : present(await env.fileInfo(real, context))?.kind;
}

/** Whether `path` is a `SKILL.md` (not a loose `.md` file). */
function isSkillFile(path: string): boolean {
	return pathParts(path).at(-1) === SKILL_FILE;
}

/** The name of the folder holding the file at `path`: a skill's name when its frontmatter gives none. */
function folderName(path: string): string {
	return pathParts(path).at(-2) ?? "";
}

/** `path`'s parts, by either separator (a Windows machine writes `\`). */
function pathParts(path: string): readonly string[] {
	return path.split(/[\\/]/);
}
