// The context plugin on the server: the context tools kind registered with the things layer (`thingServer`, target
// §4) over its switches and values, a value per thing (`ContextSettings`): written by the kind's `making` from its
// input, changed by a switch or `configure` in the value's transaction (two at once both hold), and retired with its
// thing by the base. The plugin makes no thing itself but through its `seed`.

import { arr, defineFacet, obj } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { CONTEXT_SWITCHES, ContextSwitch, ContextToolsKind, DEFAULT_SEARCH_LIMIT, SearchLimit } from "./contract.ts";
import { contextPlugin } from "./plugin.ts";

/**
 * Each context tools thing's switches off and values: every switch on and the default hit count until written. Not
 * `tools`: that name, `pi.context.tools`, is the kind's own.
 */
const ContextSettings = contextPlugin.thingValue(ContextToolsKind, "settings", {
	version: 1,
	schema: obj({ disabled: arr(ContextSwitch), searchLimit: SearchLimit }),
	empty: { disabled: [], searchLimit: DEFAULT_SEARCH_LIMIT },
});

/** The switches the kind knows among `names`, in its order (`manage` last), each once. */
const inKindOrder = (names: readonly string[]): ContextSwitch[] =>
	CONTEXT_SWITCHES.filter((name) => names.includes(name));

export default defineFacet((host) => {
	thingServer(host, ContextToolsKind, {
		values: [ContextSettings],
		implement: ({ thing, self }) => {
			const settings = ContextSettings.at(self, thing);
			return {
				disabled: () => self.derive([settings.value], ([{ disabled }]) => inKindOrder(disabled)),
				searchLimit: () => self.derive([settings.value], ([{ searchLimit }]) => searchLimit),
				switchTool: async ({ tool, on }, ctx) => {
					// The switches as this flip wrote them, the others as the value held them then.
					let written: ContextSwitch[] = [];
					await settings.update((current) => {
						const off = inKindOrder(current.disabled);
						written = inKindOrder(on ? off.filter((name) => name !== tool) : [...off, tool]);
						current.disabled = [...written];
						return current;
					}, ctx);
					return written;
				},
				configure: async (change, ctx) => {
					let searchLimit = DEFAULT_SEARCH_LIMIT;
					await settings.update((current) => {
						current.searchLimit = change.searchLimit ?? current.searchLimit;
						searchLimit = current.searchLimit;
						return current;
					}, ctx);
					return { searchLimit };
				},
			};
		},
		making: async ({ thing, input }, ctx) => {
			await ContextSettings.start(
				thing,
				{
					disabled: inKindOrder(input.disabled ?? []),
					searchLimit: input.searchLimit ?? DEFAULT_SEARCH_LIMIT,
				},
				ctx,
			);
		},
	});
});
