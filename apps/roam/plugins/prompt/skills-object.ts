// `SkillsList` served on the server, over one server-local object per location (`SkillsAt`) that finds its skills once
// for every holder. The skills folders are watched whole before a look (where the environment can). Admitted by the
// machine rule, with the machine's kind as its admission.

import { type Admission, deny, type FacetHost, KindName, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { inFolders } from "@earendil-works/pi-roam/v1/server/files";
import { ListedFolder, ListedMachine, ListedPlace } from "./listed-location.ts";
import {
	admitPartiesByMachineRule,
	followLocation,
	LINGER_MS,
	type Look,
	type Looked,
	listedPlace,
	lookBound,
	orderedRows,
	READING,
	statusOf,
	watchOn,
} from "./location-lists.ts";
import { LookStatus } from "./look-status.ts";
import type { Where } from "./machine-paths.ts";
import { promptPlugin } from "./plugin.ts";
import { coversSkills, type FoundSkillsAt, foundSkills, skillsWatchTargets } from "./skills-found.ts";
import { SkillOrder, SkillsList, SkippedOrder } from "./skills-list.ts";

/** The skills at one location, found once for every holder (see the file's head). Server only. */
export const SkillsAt = promptPlugin.local("skills-at", {
	// 3: a folder or path in either system's spelling (`FolderPath`: a Windows one too); 4: `within`; 5: `place` (a look bound to a place).
	version: 5,
	params: { machine: ListedMachine, kind: KindName, folder: ListedFolder, place: ListedPlace },
	members: { status: LookStatus, skills: SkillOrder, skipped: SkippedOrder },
});

/** Serves `SkillsList` and `SkillsAt` on `host`. */
export function serveSkillsList(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SkillsAt,
		({ machine, kind, folder, place }, self) => {
			const bound = lookBound(place, machine, self);
			const shown = self.writable<Looked<FoundSkillsAt>>(READING);
			const keep = self.registry(MachineConnections);
			self.onLive((ctx) => followLocation({ machine, kind, folder, bound, keep, shown }, SKILLS_LOOK, ctx));
			return {
				status: self.derive([shown], ([looked]) => statusOf(looked)),
				skills: self.ordered(orderedRows(shown, SkillOrder, (found) => found.skills)),
				skipped: self.ordered(orderedRows(shown, SkippedOrder, (found) => found.skipped)),
			};
		},
		{ linger: LINGER_MS },
	);
	host.serve(
		SkillsList,
		({ workspace, machine, folder }, _principal, { kind, within }, self) => {
			const at = self.get(SkillsAt, { machine, kind, folder, place: listedPlace(within, workspace) });
			// Read whole: Settings shows every skill and a worker needs every name.
			return {
				status: at.status,
				skills: self.list("skills", at.skills).value,
				skipped: self.list("skipped", at.skipped).value,
			};
		},
		{
			admit: (params, principal, self) => admitPartiesByMachineRule(params, principal, self, NOT_A_PARTY),
		},
	);
}

/** How the skills at a location are looked at: on its machine alone. */
const SKILLS_LOOK: Look<FoundSkillsAt> = {
	watch: async (host, folder, found, poke, context) => {
		const where: Where = { env: host.env, home: host.home, folder };
		return watchOn(host.env, await skillsWatchTargets(where, found, context), poke, context);
	},
	look: (host, folder, context) => foundSkills({ env: host.env, home: host.home, folder }, context),
	inside: (found, folders) => ({
		...found,
		skills: found.skills.filter((skill) => inFolders(folders, skill.path)),
		skipped: found.skipped.filter((file) => inFolders(folders, file.path)),
	}),
	sameWatch: coversSkills,
};

/** The denial of the server itself: the list is for people and agents, by the machine rule. */
const NOT_A_PARTY: Admission<never> = deny("prompt: the skills list is for people and agents");
