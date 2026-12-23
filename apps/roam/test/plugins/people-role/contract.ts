// A plugin role people hold (test code, `plugins/things/test/share-writes.test.tsx`): the desk, whose one tick,
// Moderate, is for Admins and for Moderators, so Share offers Moderator on a person's and a group's row.

import { obj } from "@earendil-works/pi-roam/v1";
import { peopleRolePlugin } from "./plugin.ts";

const label = (key: string) => ({ namespace: peopleRolePlugin.name, key, params: [] });

/** The role that moderates a desk, for people. */
export const Moderator = peopleRolePlugin.role("moderator", { label: label("moderator") });

/** A desk: Moderate, for Admins and Moderators. */
export const DeskKind = peopleRolePlugin.thing("desk", {
	version: 1,
	ticks: { moderate: { label: label("moderate"), for: "people", atLeast: ["admin", Moderator] } },
	input: obj({}),
});
