// `SkillsList` (`pi.prompt.skills-list`): the skills an agent working at one location gets, found on its machine.
// Live, admitted by the machine rule (a person with Use on the machine at `workspace`, a session's agents with Work).
// Every skill either switch could give is listed, also several of one name: the holder keeps those the switches of the
// skills thing in effect turn on and settles a name clash after them (`offered.ts`).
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
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ListedFolder, ListedMachine, LookWithin } from "./listed-location.ts";
import { lookedOf } from "./looked.ts";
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

/** A `SKILL.md` left out for having no description: its full path, its switch. */
export const Skipped = obj({ path: str(), source: SkillSource });

/** A skill file left out (see `Skipped`). */
export type Skipped = Static<typeof Skipped>;

/**
 * The skills found at a location, in the order they were found (project ones first; the first of a name wins,
 * `offered.ts`), and the files skipped, in theirs.
 */
export const FoundSkills = obj({ kind: lit("found"), skills: arr(Skill), skipped: arr(Skipped) });

/** The skills found at a location (see `FoundSkills`). */
export type FoundSkills = Static<typeof FoundSkills>;

/**
 * The skills at `machine`'s `folder` (`""`: the machine's home), for a person with Use on the machine at `workspace` (or
 * Read, with `folder` in the place's folders) or a session's agents with Work there, else denied with the words of the
 * rule that refused.
 */
export const SkillsList = promptPlugin.remote("skills-list", {
	// 2: how the look stands and what it found are one value, `looked` (version 1's holders are refused).
	version: 2,
	params: { workspace: WorkspaceId, machine: ListedMachine, folder: ListedFolder },
	hostAddress: () => Server(),
	// The machine's kind, from the server's answer: which connector reaches it.
	admission: obj({ kind: KindName, within: LookWithin }),
	state: { looked: lookedOf(FoundSkills) },
});
