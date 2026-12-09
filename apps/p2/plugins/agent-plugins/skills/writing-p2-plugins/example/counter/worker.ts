// The counter's tool for the session's agent: `counter__add`, for code mode only (scripts call it as
// `tools.counter.add({ by })` or `tools.counter__add({ by })`), in the code-mode namespace `counter` its extension
// declares: the prompt lists the namespace with its description, `describeNamespace("counter")` gives its
// instructions and tools.
import { defineExtension } from "@earendil-works/pi-durable";
import { int, obj } from "@earendil-works/pi-schema";
import { contribute, defineFacet } from "@p2/app/v1";
import { defineP2Tool, Extensions, type P2Tool, workerOf } from "@p2/app/v1/worker";
import { Counter } from "./contract.ts";

export default defineFacet((host) => {
	contribute(host, "counter.tools", (self) => {
		const worker = workerOf(self);
		const extension = defineExtension<P2Tool>({
			name: "counter",
			namespace: {
				name: "counter",
				description: "The session's shared counter (the Counter view).",
				instructions: "counter__add changes the count for everyone in the session; open the view with view__open.",
			},
			tools: [
				defineP2Tool({
					name: "counter__add",
					description: "Adds `by` to the session's shared counter (the Counter view); returns the new count.",
					parameters: obj({ by: int({ minimum: -100, maximum: 100 }) }),
					replay: "unsafe",
					// Out of the model's tool list: code mode's scripts call it. Leave it out to offer it to the model too.
					callers: ["tools"],
					execute: async ({ by }, _api, context) => {
						const count = await worker().root(async (ctx) => {
							const session = worker().init.values.session.id;
							const board = await ctx.get(Counter, { session });
							await board.add({ by }, ctx);
							return board.count.value;
						}, context);
						return { output: [{ type: "text", text: `The count is ${count}.` }] };
					},
				}),
			],
		});
		self.contribute(Extensions, { [extension.name]: extension });
	});
});
