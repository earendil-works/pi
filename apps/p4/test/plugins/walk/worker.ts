// The walk's worker facet: the provider kind's part (a faux provider per provider thing, scripted with the document
// tools' turn: a code-mode script writing Eggs, then Eggs and Coffee, to the document, waiting at the gate between
// them), the `walk__wait` tool, and `Walk`, through which the test sends to the main conversation.

import { allow, constant, defineFacet, deny, obj, type PersonId, type Provider, until } from "@earendil-works/p4/v1";
import type { DocumentId } from "@earendil-works/p4/v1/markdown-documents";
import { chord, defineExtension, fauxAssistantMessage, fauxProvider, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { defineTool, HarnessPlugins, SessionHarness, thingHarness } from "@earendil-works/p4/v1/worker/harness";
import { Walk, WalkGate, WalkProvider } from "./contract.ts";

/**
 * The document tools' script for document `document`, waiting at the gate between its two writes: each whole, from
 * the version before it (a make with no Markdown is an empty version 1).
 */
const script = (document: DocumentId) => {
	const write = (markdown: string, base: number) =>
		`await tools.pi__markdown_documents__document__write(${JSON.stringify({ document, markdown, base })});`;
	return [write("Eggs", 1), "await tools.walk__wait({});", write("Eggs\nCoffee", 2)].join("\n");
};

/** The document the next send names (the script is the provider's next answer, asked only after a send). */
const next: { document?: DocumentId } = {};

/** Who the walk's inputs are from: a person (a fixture's id: a test plugin mints its own). */
const WALKER = { kind: "person", person: "walker" as PersonId, name: "Walker" } as const;

export default defineFacet((host, self) => {
	// One faux provider per provider thing (a part is called again at every change of the holding).
	const providers = new Map<string, Provider>();
	thingHarness(self, WalkProvider, (things) => ({
		providers: things.map(({ thing }) => {
			let provider = providers.get(thing);
			if (provider === undefined) {
				const faux = fauxProvider({ provider: thing, models: [{ id: "m1" }] });
				faux.setResponses([
					() =>
						fauxAssistantMessage([fauxToolCall("codemode", { code: script(next.document!) })], {
							stopReason: "toolUse",
						}),
					() => fauxAssistantMessage("done"),
				]);
				provider = faux.provider;
				providers.set(thing, provider);
			}
			return provider;
		}),
	}));
	self.contribute(HarnessPlugins, [
		defineExtension({
			name: "walk",
			tools: [
				defineTool({
					name: "walk__wait",
					description: "Waits at the test's gate.",
					parameters: obj({}),
					structuredOutputSchema: obj({}),
					execute: async (_args, _api, context) =>
						chord(async (ctx) => {
							const gate = await ctx.get(WalkGate, {});
							await gate.enter(ctx);
							await until(gate.opened, (opened) => opened, ctx);
							return { output: [{ type: "text", text: "{}" }], structuredOutput: {} };
						}, context),
				}),
			],
		}),
	]);
	host.serve(
		Walk,
		(_params, _principal, _admitted, objectSelf) => {
			const harnesses = objectSelf.registry(SessionHarness);
			return {
				send: async ({ text, document }, ctx) => {
					next.document = document;
					const harness = (await until(harnesses, (value) => value !== undefined, ctx))!;
					const id = await harness.submit(
						undefined,
						{ text, requestId: `walk-${Date.now()}`, author: WALKER },
						ctx,
					);
					const settled = await (await harness.durable.submission(id, ctx))!.wait(ctx);
					const root = await harness.durable.root(ctx);
					// Newest first (the entries' default order): the last tool result is the first found.
					const page = await root.entries({}, 50, undefined, ctx);
					const tool = page.items
						.flatMap(({ model }) => model ?? [])
						.filter((message) => message.role === "toolResult")
						.map((message) => message.content.map((part) => (part.type === "text" ? part.text : "")).join(""))
						.at(0);
					return {
						status: settled.status === "unanswered" ? `unanswered: ${settled.reason}` : settled.status,
						tool: tool ?? "",
					};
				},
				documentTools: async (ctx) => {
					const harness = (await until(harnesses, (value) => value !== undefined, ctx))!;
					return (await (await harness.durable.root(ctx)).agent(ctx)).extensions
						.flatMap(({ tools }) => (tools ?? []).map(({ name }) => name))
						.filter((name) => name.startsWith("pi__markdown_documents__document__"))
						.sort();
				},
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "server" ? allow({}) : deny("the server sends")) },
	);
});
