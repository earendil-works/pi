// A removed method's replacement (ERNDL-1358): v2 of a machine contract renames `exec` to `run`, and the provider
// keeps serving v1's `exec` through a replacement in `accepts`. The replacement gets the object's current members, so
// each machine's `exec` runs that machine's own `run` and reads its own state; it is the provider's own code (no
// second argument check), and it runs on the provider's host for a v1 tab over a link.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/89-replacements.ts
import { BACKGROUND_CONTEXT } from "../../src/context/index.ts";
import { evolve, hostKind, method, obj, remote, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet, type FacetHost } from "../../src/host/index.ts";
import { memoryLinkPair } from "../../src/link/index.ts";
import { constant } from "../../src/state/index.ts";

const context = BACKGROUND_CONTEXT;

type Principal = { readonly kind: "server" } | { readonly kind: "owner" };

const Server = hostKind("server");

// The shared contract: v1 runs a command with `exec` and answers `whoami`; v2 runs it in a directory with `run` and
// shows the machine's name as state instead.
const MachineV1 = remote("example.machine", {
	version: 1,
	params: { id: str() },
	hostAddress: () => Server(),
	state: { name: str() },
	methods: { exec: method(obj({ command: str() }), str()), whoami: method(undefined, str()) },
});
const MachineV2 = evolve(MachineV1, (e) =>
	e
		.removeMethod("exec")
		.removeMethod("whoami")
		.addMethod("run", obj({ command: str(), cwd: str() }), str()),
);

/** The machines plugin at v2: one object per machine; v1's methods served through each object's current members. */
function machines(host: FacetHost<Principal>): void {
	host.serve(
		MachineV2,
		({ id }) => ({
			name: constant(`machine ${id}`),
			run: async ({ command, cwd }) => `[${id}] ${cwd}$ ${command}`,
		}),
		{
			accepts: {
				1: {
					methods: {
						// `current` is this machine's members as its factory returned them: its own `run`, typed by v2.
						exec: { call: (args, ctx, current) => current.run({ command: args.command, cwd: "~" }, ctx) },
						// A method removed in favour of a state member reads it.
						whoami: { call: async (_args, _ctx, current) => current.name.value },
					},
				},
			},
		},
	);
}

// 1. A server on v2 and a tab still built against v1, connected.
const server = createHost<Principal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
await server.load([{ name: "@example/machines", facet: defineFacet<Principal>(machines) }], context);
const tab = createHost<Principal>({ onError: () => {} });
await tab.load([], context);
const [up, down] = memoryLinkPair();
server.accept(up, { principal: { kind: "owner" } }, context);
tab.connect(down, { principal: { kind: "server" } }, context);

// 2. Two machines, held by the tab at v1: each `exec` reaches its own machine's `run`.
const a = await tab.get(MachineV1, { id: "a" }, context);
const b = await tab.get(MachineV1, { id: "b" }, context);
console.log("1. a.exec:", await a.exec({ command: "ls" }, context));
console.log("   b.exec:", await b.exec({ command: "pwd" }, context));

// 3. `whoami`, removed for the state member `name`, answers from it.
console.log("2. a.whoami:", await a.whoami(context), "| b.whoami:", await b.whoami(context));

await tab.close(context);
await server.close(context);
