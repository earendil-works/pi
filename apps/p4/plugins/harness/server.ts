// The harness plugin on the server: the agent tools interface registered with the things layer (`thingInterface`,
// target §7), the code mode kind served (`thingServer`, target §4) over its value per thing, and the places and things
// tools (`serveToolSwitches`, their switches a value per thing, version 1's holders given its switches alone).

import { defineFacet } from "@earendil-works/p4/v1";
import { thingInterface, thingServer } from "@earendil-works/p4/v1/server";
import { AgentToolsV1 } from "./agent-tools-interface.ts";
import { CodemodeKind, CodemodeState, FIRST_CODEMODE } from "./codemode-kind.ts";
import { PLACES_SWITCHES, PLACES_SWITCHES_V1, PlacesToolsKind } from "./places-kind.ts";
import { harnessPlugin } from "./plugin.ts";
import { MANAGE, switchesValue } from "./tool-switches.ts";
import { serveToolSwitches } from "./tool-switches-server.ts";

/** The places and things tools' switches, a value per thing (`switchesValue`): version 2 knows the kind's version 2's. */
const PlacesSwitches = harnessPlugin.thingValue(
	PlacesToolsKind,
	"switches",
	switchesValue(PLACES_SWITCHES, {
		version: 2,
		// Version 1's switches are all switches of version 2: its value, a list of them, is version 2's as it is.
		migrate: (old) => old as string[],
	}),
);

/**
 * Each code mode thing's switch, values and switches off, a value per thing: written by the kind's `making` from its
 * input, each change in the value's transaction (two changes at once both hold), retired with its thing by the base.
 * Not `codemode`: that name, `pi.harness.codemode`, is the kind's own.
 */
const CodemodeValue = harnessPlugin.thingValue(CodemodeKind, "settings", {
	version: 1,
	schema: CodemodeState,
	empty: FIRST_CODEMODE,
});

/** Code mode's switches off of `names` as the kind reads them: `manage`, the only one, once. */
function offOf(names: readonly string[]): (typeof MANAGE)[] {
	return names.includes(MANAGE) ? [MANAGE] : [];
}

export default defineFacet((host) => {
	thingInterface(host, AgentToolsV1);
	serveToolSwitches(host, PlacesToolsKind, PLACES_SWITCHES, PlacesSwitches, { 1: PLACES_SWITCHES_V1 });
	thingServer(host, CodemodeKind, {
		values: [CodemodeValue],
		implement: ({ thing, self }) => {
			const value = CodemodeValue.at(self, thing);
			const stored = value.value;
			return {
				enabled: () => self.derive([stored], ([{ enabled }]) => enabled),
				maxOutputTokens: () => self.derive([stored], ([{ maxOutputTokens }]) => maxOutputTokens),
				disabled: () => self.derive([stored], ([{ disabled }]) => offOf(disabled)),
				switchCodemode: async ({ on }, ctx) => {
					await value.update((now) => {
						now.enabled = on;
						return now;
					}, ctx);
					return on;
				},
				configure: async (change, ctx) => {
					// The values as this change wrote them, the others as the value held them then.
					let written = FIRST_CODEMODE.maxOutputTokens;
					await value.update((now) => {
						written = change.maxOutputTokens ?? now.maxOutputTokens;
						now.maxOutputTokens = written;
						return now;
					}, ctx);
					return { maxOutputTokens: written };
				},
				switchTool: async ({ on }, ctx) => {
					// `manage` is the only switch: the flip decides the switches off whole.
					const off = offOf(on ? [] : [MANAGE]);
					await value.update((now) => {
						now.disabled = [...off];
						return now;
					}, ctx);
					return off;
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await CodemodeValue.start(
				thing,
				{
					enabled: input.enabled ?? FIRST_CODEMODE.enabled,
					maxOutputTokens: input.maxOutputTokens ?? FIRST_CODEMODE.maxOutputTokens,
					disabled: offOf(input.disabled ?? []),
				},
				ctx,
			);
		},
	});
});
