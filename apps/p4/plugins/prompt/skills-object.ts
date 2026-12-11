// `SkillsList` served on the server (`skills-list.ts`), and behind it one server-local object per location
// (`SkillsAt`) that finds the location's skills once for every holder (`skills-found.ts`), following the location as
// every list of the plugin does (`location-lists.ts`): the machine reached through the keeper, its skills folders
// watched whole before a look (where its environment can), a look again after each report and each change of the
// keeper's machines. The list admits a person with Use on the machine at the workspace and a session's agents with
// Work there (the machine rule), with the machine's kind as its admission.

import { type Admission, constant, deny, type FacetHost, KindName, type P4Principal } from "@earendil-works/p4/v1";
import { callerOfPrincipal } from "@earendil-works/p4/v1/server";
import { MachineConnections } from "@earendil-works/p4/v1/server/environments";
import { ListedFolder, ListedMachine } from "./listed-location.ts";
import { admitByMachineRule, followLocation, LINGER_MS, type Look, READING, watchOn } from "./location-lists.ts";
import { promptPlugin } from "./plugin.ts";
import { foundSkills, type SkillsWhere, skillsWatchTargets } from "./skills-found.ts";
import { type FoundSkills, type Skill, SkillsFound, SkillsList, type Skipped } from "./skills-list.ts";

/** The skills at one location, found once for every holder (see the file's head). Server only. */
export const SkillsAt = promptPlugin.local("skills-at", {
	version: 1,
	params: { machine: ListedMachine, kind: KindName, folder: ListedFolder },
	members: { skills: SkillsFound },
});

/** Serves `SkillsList` and `SkillsAt` on `host`. */
export function serveSkillsList(host: FacetHost<P4Principal>): void {
	host.serve(
		SkillsAt,
		({ machine, kind, folder }, self) => {
			const shown = self.writable<SkillsFound>(READING);
			const keep = self.registry(MachineConnections);
			self.onLive((ctx) => followLocation({ machine, kind, folder, keep, shown }, SKILLS_LOOK, ctx));
			// A writable is a native value: the member is its JSON derive.
			return { skills: self.derive([shown], ([found]) => found) };
		},
		{ linger: LINGER_MS },
	);
	host.serve(
		SkillsList,
		({ machine, folder }, _principal, { kind }, self) => {
			const at = self.get(SkillsAt, { machine, kind, folder });
			return { skills: at.skills };
		},
		{
			admit: (params, principal, self) => {
				const caller = callerOfPrincipal(principal);
				return caller.kind === "server" ? constant(NOT_A_PARTY) : admitByMachineRule(params, caller, self);
			},
		},
	);
}

/** How the skills at a location are looked at: on its machine alone. */
const SKILLS_LOOK: Look<FoundSkills> = {
	watch: async (host, folder, poke, context) => {
		const where: SkillsWhere = { env: host.env, home: host.home, folder };
		return watchOn(host.env, await skillsWatchTargets(where, context), poke, context);
	},
	look: (host, folder, context) => foundSkills({ env: host.env, home: host.home, folder }, context),
	same: (a, b) =>
		a.skills.length === b.skills.length &&
		a.skipped.length === b.skipped.length &&
		a.skills.every((skill, i) => sameSkill(skill, b.skills[i]!)) &&
		a.skipped.every((skipped, i) => sameSkipped(skipped, b.skipped[i]!)),
};

/** Whether two skills are the same, field by field. */
function sameSkill(a: Skill, b: Skill): boolean {
	return (
		a.name === b.name &&
		a.description === b.description &&
		a.path === b.path &&
		a.source === b.source &&
		a.disableModelInvocation === b.disableModelInvocation
	);
}

/** Whether two skipped files are the same, field by field. */
function sameSkipped(a: Skipped, b: Skipped): boolean {
	const by = (skipped: typeof a) => (skipped.reason.kind === "name-taken" ? skipped.reason.by : undefined);
	return a.path === b.path && a.source === b.source && a.reason.kind === b.reason.kind && by(a) === by(b);
}

/** The denial of the server itself: the list is for people and agents, by the machine rule. */
const NOT_A_PARTY: Admission<never> = deny("prompt: the skills list is for people and agents");
