// An agents-only override kind with a plugin role for agents (test code, from Astra's step-3 fixture): `kit`, whose one
// tick, Run, is for a session's agents at Admin or the Operator role. No person is let in on a kit at any rung, so a
// manager sees one from above as a bare row: neither movable (from above) nor hideable (an override kind), only
// shareable, its Settings face Share alone; and Share's More roles offers Operator on an agents' row only.

import { obj } from "@earendil-works/pi-roam/v1";
import { agentKitPlugin } from "./plugin.ts";

const label = (key: string) => ({ namespace: agentKitPlugin.name, key, params: [] });

/** The role that runs a kit, for a session's agents. */
export const Operator = agentKitPlugin.role("operator", { label: label("operator") });

/** A kit: an override kind whose one tick is for agents. */
export const KitKind = agentKitPlugin.thing("kit", {
	make: { atLeast: "admin", for: "people" },
	override: true,
	version: 1,
	ticks: { run: { label: label("run"), for: "agents", atLeast: ["admin", Operator] } },
	input: obj({}),
});
