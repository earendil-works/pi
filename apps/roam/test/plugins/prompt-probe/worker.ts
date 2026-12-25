// The prompt probe's worker facet: the prompt's changes read from the conversation as Durable stores it.

import { allow, constant, defineFacet, deny, SystemEntry, until } from "@earendil-works/pi-roam/v1";
import { SessionHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { PromptProbe } from "./contract.ts";

export default defineFacet((host) => {
	host.serve(
		PromptProbe,
		(_params, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			return {
				changes: async (section, ctx) => {
					const open = await until(harness, (value) => value !== undefined, ctx);
					const root = await open!.durable.root(ctx);
					const { items } = await root.entries({ order: "ascending" }, 100, undefined, ctx);
					return items.filter(SystemEntry.is).flatMap(({ model }) =>
						(model ?? []).flatMap((message) => {
							const text = message.role === "system" ? message.sections?.[section] : undefined;
							return text === undefined ? [] : [text];
						}),
					);
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("prompt probe: the server only")),
		},
	);
});
