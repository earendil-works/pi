// `SkillsList` (`pi.prompt.skills-list`): the skills an agent working at one location gets, as the server finds them on
// the location's machine (`skills-found.ts`), for the skills part on a session's worker (its prompt section, the `@`
// mention's expansion) and the page (the Settings part, the `@` source, also before a session exists). Served on the
// server (`skills-object.ts`), admitted by the machine rule (a person with Use on the machine at `workspace`, a
// session's agents with Work), live: a skill created, changed or removed changes the list. Every skill either switch
// could give is listed with its source; the holder keeps those the switches of the skills thing in effect turn on.
// Plugin-internal, data only: the server, the worker and the page import it.

import {
	arr,
	bool,
	KindName,
	lit,
	obj,
	oneOf,
	Server,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { ListedFolder, ListedMachine } from "./listed-location.ts";
import { promptPlugin } from "./plugin.ts";

/** The switch a skill comes by (`SkillsSwitches`' names). */
export const SkillSource = oneOf("user", "project");

/** The switch a skill comes by. */
export type SkillSource = Static<typeof SkillSource>;

/** A skill: its name and description (its `SKILL.md`'s frontmatter), its file's full path, its switch. */
export const Skill = obj({
	name: str(),
	description: str(),
	path: str(),
	source: SkillSource,
	/** `disable-model-invocation: true`: left out of the prompt's list, still offered by `@`. */
	disableModelInvocation: bool(),
});

/** A skill (see `Skill`). */
export type Skill = Static<typeof Skill>;

/** Why a skill file was left out: it has no description, or a skill found before it has its name (`by`: its path). */
export const SkippedReason = union([obj({ kind: lit("no-description") }), obj({ kind: lit("name-taken"), by: str() })]);

/** Why a skill file was left out (see `SkippedReason`). */
export type SkippedReason = Static<typeof SkippedReason>;

/** A skill file left out: its full path, its switch, and why. */
export const Skipped = obj({ path: str(), source: SkillSource, reason: SkippedReason });

/** A skill file left out (see `Skipped`). */
export type Skipped = Static<typeof Skipped>;

/**
 * The skills found at a location: `reading` until the first look; `failed` when the machine can't be reached now;
 * `found` with the skills in the order they were found (project ones first) and the files left out.
 */
export const SkillsFound = union([
	obj({ kind: lit("reading") }),
	obj({ kind: lit("failed") }),
	obj({ kind: lit("found"), skills: arr(Skill), skipped: arr(Skipped) }),
]);

/** The skills found at a location (see `SkillsFound`). */
export type SkillsFound = Static<typeof SkillsFound>;

/** A look that found the skills (see `SkillsFound`). */
export type FoundSkills = Extract<SkillsFound, { readonly kind: "found" }>;

/**
 * The skills at `machine`'s `folder` (`""`: the machine's home), for a person with Use on the machine at `workspace` or
 * a session's agents with Work there, else denied with the machine rule's message.
 */
export const SkillsList = promptPlugin.remote("skills-list", {
	version: 1,
	params: { workspace: WorkspaceId, machine: ListedMachine, folder: ListedFolder },
	hostAddress: () => Server(),
	// The machine's kind, from the server's answer: which connector reaches it.
	admission: obj({ kind: KindName }),
	state: { skills: SkillsFound },
});
