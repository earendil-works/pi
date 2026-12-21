// A seeded kind whose values and lock come from `pi.json`, for the World's tests of a lock (`world.test.ts`): a lamp
// with one value field (`on`), kept in the test's memory, Use at Viewer and Edit at Editor, Edit withheld while a
// lock is in force; anyone at Editor may make more lamps (another thing of a locked kind, blocked). Its seed's
// `making`, its `convert` and its `apply` may be held (`LAMP_HOLDS`), so a case stops a lock between its install, its
// binding and its settle. `LAMP_OFF` is its plugin with no kind (a case loads it, then reloads it with `LAMP`'s facet:
// the kind registered while a lock already waits for it).

import {
	bool,
	defineFacet,
	editor,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { type Applied, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";

const lamps = plugin("acme.lamps");
const label = (key: string) => ({ namespace: "acme.lamps", key, params: [] });

/** The lamp: seeded in Pi; Use at Viewer, Edit (its values' setter) at Editor. */
export const Lamp = lamps.thing("lamp", {
	version: 1,
	seed: { name: "Lamp", input: {} },
	make: { atLeast: editor },
	ticks: {
		use: { label: label("use"), atLeast: viewer },
		edit: { label: label("edit"), atLeast: editor },
	},
});

/** The lamp's plugin's path, as the test host names it. */
export const LAMP_PATH = ids.pluginPath("acme-lamps");

/**
 * What the lamp's hooks wait for (`undefined`: nothing): its seed's `making`, its `convert` (each given field as it
 * is), its `apply`. `making` and `convert` resolve `started` when they begin.
 */
export const LAMP_HOLDS: {
	making?: Promise<void>;
	converting?: Promise<void>;
	applying?: Promise<void>;
	started?: { readonly making?: () => void; readonly converting?: () => void };
} = {};

/** Each lamp's `on` as `apply` wrote it (none: off). */
export const LAMP_VALUES = new Map<string, boolean>();

/** Forgets every hold and value: a case starts from a lamp nobody wrote. */
export function resetLamp(): void {
	delete LAMP_HOLDS.making;
	delete LAMP_HOLDS.converting;
	delete LAMP_HOLDS.applying;
	delete LAMP_HOLDS.started;
	LAMP_VALUES.clear();
}

const WRITTEN: Applied = { kind: "written" };

/** The lamp's facet: the kind with its value hook (`on`) and its lock (Edit withheld). */
export const lampFacet = defineFacet((host) =>
	thingServer(host, Lamp, {
		implement: () => ({}),
		making: async () => {
			LAMP_HOLDS.started?.making?.();
			await LAMP_HOLDS.making;
		},
		policy: {
			value: {
				fields: { on: bool() },
				convert: async (_lamp, { on }) => {
					LAMP_HOLDS.started?.converting?.();
					await LAMP_HOLDS.converting;
					if (on === undefined) return {};
					return {
						on:
							on.kind === "given"
								? { kind: "converted", value: on.value === true }
								: { kind: "leftOut", why: on.why },
					};
				},
				read: async (lamp) => ({ on: LAMP_VALUES.get(lamp) ?? false }),
				apply: async (lamp, { on }) => {
					await LAMP_HOLDS.applying;
					if (on === undefined) return {};
					LAMP_VALUES.set(lamp, on);
					return { on: WRITTEN };
				},
			},
			lock: { withholds: ["edit"] },
		},
	}),
);

/** The lamp's plugin as a test host loads it. */
export const LAMP: PluginFacet<PiRoamPrincipal> = { name: LAMP_PATH, facet: lampFacet };

/** The lamp's plugin with no kind (reloaded with `lampFacet` later). */
export const LAMP_OFF: PluginFacet<PiRoamPrincipal> = { name: LAMP_PATH, facet: defineFacet(() => {}) };
