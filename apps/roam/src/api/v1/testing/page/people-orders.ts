// The orders a page stand-in keeps a person's groups and a group's members in (`Person.groups`, `Group.members`): by
// group, by person. The real lists are whole queries ordered by group (person) then source, a second source a second
// row; a stand-in seeds one row per group (person), keyed by it, so a case about a second source stays in the browser.

import { GroupMember, ordered, PersonGroup } from "@earendil-works/pi-roam/v1";

/** A person's groups, by group. */
export const PersonGroupOrder = ordered(PersonGroup, { key: ["group"] });

/** A group's members, by person. */
export const GroupMemberOrder = ordered(GroupMember, { key: ["person"] });
