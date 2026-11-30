// The harness bench on a session's worker (see `contract.ts`): what the sessions plugin will give the harness (a
// holding with one login and the bench's tools kind, the session's settings choosing the login's first model), a login
// kind whose part gives pi-ai's Anthropic provider pointed at the stub (`P4_HBENCH_STUB`), a tools kind whose part
// gives `read` and `bash` stand-ins answering text, and the bench's object, which submits through `SessionHarness`.

import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { constant, contribute, defineFacet, defineThing, obj, str, until } from "@earendil-works/p4/v1";
import {
	defineTool,
	type HeldThing,
	HeldThings,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/p4/v1/worker";
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic";
import { HBench } from "./contract.ts";

/** The bench's login kind: its part gives one provider per held login. */
const Login = defineThing("hbench.login", { version: 1, ticks: {}, input: obj({}) });

/** The bench's tools kind. */
const Tools = defineThing("hbench.tools", { version: 1, ticks: {}, input: obj({}) });

/** About `bytes` of text. */
function text(bytes: number): string {
	return "the quick brown fox jumps over a lazy dog while the compiler checks every branch. ".repeat(bytes / 80);
}

export default defineFacet((host, facet) => {
	const stub = process.env.P4_HBENCH_STUB ?? "https://127.0.0.1:1";
	const anthropic = anthropicProvider();
	// The real provider, its key and base URL the stub's.
	const provider = {
		...anthropic,
		auth: {
			apiKey: {
				name: "stub",
				resolve: async () => ({ auth: { apiKey: "stub-key", baseUrl: stub }, source: "stub" }),
			},
		},
	};
	thingHarness(facet, Login, (things) => ({ providers: things.map(({ thing }) => ({ thing, provider })) }));
	const tools = [
		defineTool({
			name: "read",
			description: "Reads a file.",
			parameters: obj({ path: str() }),
			execute: async () => ({ output: [{ type: "text", text: text(20_000) }] }),
		}),
		defineTool({
			name: "bash",
			description: "Runs a command.",
			parameters: obj({ command: str() }),
			execute: async () => ({ output: [{ type: "text", text: text(3000) }] }),
		}),
	];
	thingHarness(facet, Tools, () => ({ tools }));
	contribute(host, "hbench.session", (self) => {
		// The parts read only a held thing's id.
		const login = { thing: "login-1" } as unknown as HeldThing;
		self.contribute(HeldThings, {
			workspace: "hbench",
			things: new Map([
				[Login.name, [login]],
				[Tools.name, []],
			]),
		});
		self.contribute(SessionSettings, {
			model: { login: "login-1", model: anthropic.getModels()[0]!.id, thinking: "off" },
			location: null,
			conversations: new Map(),
		});
	});
	host.serve(HBench, (_params, _principal, self) => {
		const harness = self.registry(SessionHarness);
		return {
			pid: constant(process.pid),
			resumed: async (_args, ctx) => {
				const open = await until(harness, (value) => value !== undefined, ctx);
				// Durable has no watchable of its scheduling: polled, each 5 ms.
				while ((await open!.durable.inspect(ctx)).scheduling !== "running") await sleep(5);
				return null;
			},
			turn: async (input, ctx) => {
				const open = await until(harness, (value) => value !== undefined, ctx);
				const id = await open!.submit(undefined, { text: input, requestId: randomUUID() }, ctx);
				const submission = await open!.durable.submission(id, ctx);
				return (await submission!.wait(ctx)).status;
			},
		};
	});
});
