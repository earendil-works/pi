// The transcript on the server: the person's detail level and the chat switch's check for another sender.

import { allow, constant, defineFacet, deny, Group, ShareList } from "@earendil-works/pi-roam/v1";
import { callerKey, givesTo, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { Preferences } from "@earendil-works/pi-roam/v1/server/preferences";
import { ChatMember, NO_GROUP } from "./chat-member.ts";
import { DetailLevel } from "./detail.ts";

export default defineFacet((host, self) => {
	self.contribute(Preferences, [DetailLevel]);
	host.serve(
		ChatMember,
		({ session, thing }, _principal, { member, size }, self) => {
			if (member === null) return { result: constant({ sends: false, size }) };
			const given = givesTo(self, session, { kind: "person", person: member });
			return {
				result: self.derive([given], ([answers]) => ({
					sends: answers[thing]?.ticks.includes("send") === true,
					size,
				})),
			};
		},
		{
			// Derive the person from the caller's own live lists, never from a person id supplied by the page.
			// A row can disappear or move before the page drops its hold.
			admit: ({ session, thing, row, group, index }, principal, self) => {
				if (principal.kind !== "person") return constant(deny("transcript: only people have chat mode"));
				const mine = self.get(SessionAccess, { session, callerKey: callerKey(principal) }).answer;
				const share = self.get(ShareList, { workspace: session, thing }).list;
				const members = group === NO_GROUP ? constant(null) : self.get(Group, { group }).members;
				return self.derive([mine, share, members], ([access, list, people]) => {
					if (access?.agentThing !== thing || !access.ticks.includes("send"))
						return allow({ member: null, size: 0 });
					const party = list.rows[row]?.party;
					if (party?.kind === "person" && group === NO_GROUP && index === 0)
						return allow({ member: party.person === principal.person ? null : party.person, size: 1 });
					if (party?.kind !== "group" || party.group !== group || people === null)
						return allow({ member: null, size: 0 });
					const person = people.rows[index]?.person;
					return allow({
						member: person === principal.person ? null : (person ?? null),
						size: people.rows.length,
					});
				});
			},
		},
	);
});
