// `SkillsList` (`pi.prompt.skills-list`): the skills an agent working at one location gets, as the server finds them on
// the location's machine (`skills-found.ts`), for the skills part on a session's worker (its prompt section, the `@`
// mention's expansion) and the page (the Settings part, the `@` source, also before a session exists). Served on the
// server (`skills-object.ts`), admitted by the machine rule (a person with Use on the machine at `workspace`, a
// session's agents with Work), live: a skill created, changed or removed changes the list. Every skill either switch
// could give is listed with its source, also several of one name; the holder keeps those the switches of the skills
// thing in effect turn on and settles a name clash after them (`offered.ts`).
// Plugin-internal, data only: the server, the worker and the page import it.

import {
	bool,
	int,
	KindName,
	listOf,
	obj,
	oneOf,
	ordered,
	Server,
	type Static,
	str,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { ListedFolder, ListedMachine } from "./listed-location.ts";
import { LookStatus } from "./look-status.ts";
import { promptPlugin } from "./plugin.ts";

/** The switch a skill comes by (`SkillsSwitches`' names). */
export const SkillSource = oneOf("user", "project");

/** The switch a skill comes by. */
export type SkillSource = Static<typeof SkillSource>;

/** A skill's fields (`Skill`'s; a list's rows add their place). */
const SKILL_FIELDS = {
	name: str(),
	description: str(),
	path: str(),
	source: SkillSource,
	/** `disable-model-invocation: true`: left out of the prompt's list, still offered by `@`. */
	disableModelInvocation: bool(),
};

/** A skill: its name and description (its `SKILL.md`'s frontmatter), its file's full path, its switch. */
export const Skill = obj(SKILL_FIELDS);

/** A skill (see `Skill`). */
export type Skill = Static<typeof Skill>;

/** A skipped file's fields (`Skipped`'s; a list's rows add their place). */
const SKIPPED_FIELDS = { path: str(), source: SkillSource };

/** A `SKILL.md` left out for having no description: its full path, its switch. */
export const Skipped = obj(SKIPPED_FIELDS);

/** A skill file left out (see `Skipped`). */
export type Skipped = Static<typeof Skipped>;

/** The skills found at a location: the skills in the order they were found (project ones first), the files skipped. */
export type FoundSkills = {
	readonly kind: "found";
	readonly skills: readonly Skill[];
	readonly skipped: readonly Skipped[];
};

/** A skill as the list holds it: its place among those found (the first of a name wins, `offered.ts`) and the skill. */
export const SkillRow = obj({ position: int(), ...SKILL_FIELDS });

/** A skill as the list holds it (see `SkillRow`). */
export type SkillRow = Static<typeof SkillRow>;

/** A file skipped as the list holds it: its place among those found, and the file. */
export const SkippedRow = obj({ position: int(), ...SKIPPED_FIELDS });

/** A file skipped as the list holds it (see `SkippedRow`). */
export type SkippedRow = Static<typeof SkippedRow>;

/** The order a list's skills are found in. */
export const SkillOrder = ordered(SkillRow, { key: ["source", "path"], order: ["position"] });

/** The order a list's skipped files are found in. */
export const SkippedOrder = ordered(SkippedRow, { key: ["source", "path"], order: ["position"] });

/**
 * The skills at `machine`'s `folder` (`""`: the machine's home), for a person with Use on the machine at `workspace` or
 * a session's agents with Work there, else denied with the machine rule's message.
 */
export const SkillsList = promptPlugin.remote("skills-list", {
	// 2: `skills` and `skipped` are lists, how the look stands `status` (version 1's holders are refused).
	// 3: a folder or path in either system's spelling (`FolderPath`: a Windows one too).
	version: 3,
	params: { workspace: WorkspaceId, machine: ListedMachine, folder: ListedFolder },
	hostAddress: () => Server(),
	// The machine's kind, from the server's answer: which connector reaches it.
	admission: obj({ kind: KindName }),
	state: { status: LookStatus, skills: listOf(SkillRow), skipped: listOf(SkippedRow) },
});
