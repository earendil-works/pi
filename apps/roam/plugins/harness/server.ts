// The harness plugin on the server: the agent tools interface registered with the things layer (`thingInterface`,
// target §7), the code mode kind served (`thingServer`, target §4) over its value per thing, and the places and things
// tools (`places-tools.ts`, their switches a value per thing, an older version's holders given its switches alone).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingInterface, thingServer } from "@earendil-works/pi-roam/v1/server";
import { AgentToolsV1 } from "./agent-tools-interface.ts";
import { CodemodeKind, CodemodeState, FIRST_CODEMODE } from "./codemode-kind.ts";
import { servePlacesTools } from "./places-tools.ts";
import { harnessPlugin } from "./plugin.ts";
import { MANAGE } from "./tool-switches.ts";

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
	servePlacesTools(host);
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
