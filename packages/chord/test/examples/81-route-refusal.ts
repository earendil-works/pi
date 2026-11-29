// Route refusal: a stop asked while an address's worker starts. A resolve that completes while the address is still
// suspended serves nobody: the route refuses its link (it calls the resolve result's `refused` and closes the link, so
// the starter stops that worker as a stop, not a crash), and a rejection (the worker died first) is no failure of the
// route. `recover` is `retry` except that it leaves a suspended address as it is.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/81-route-refusal.ts
import { BACKGROUND_CONTEXT } from "../../src/context/index.ts";
import { arr, hostKind, remote, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { memoryLinkPair } from "../../src/link/index.ts";
import { constant } from "../../src/state/index.ts";

const context = BACKGROUND_CONTEXT;

type P = { kind: "server" } | { kind: "worker"; session: string };

const Server = hostKind("server");
const Session = hostKind("session", { id: str() });

// Notes live on their session's worker.
const Notes = remote("example.notes", {
	version: 1,
	params: { session: str() },
	hostAddress: ({ session }) => Session({ id: session }),
	state: { notes: arr(str()) },
});

const workerFacet = defineFacet<P>((host) => {
	host.serve(Notes, () => ({ notes: constant(["milk"]) }));
});

/** Lets every queued link message and promise settle. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 10));

// 1. A route whose `resolve` is a slow start (the gate stands for a worker booting). Its result names `refused`: what
// the starter does with a worker whose link the route does not take (a runner stops that process cleanly).
const server = createHost<P>({
	address: Server(),
	principal: { kind: "server" },
	onError: (error) => console.log("server onError:", error.kind),
});
let boot = Promise.withResolvers<void>();
let starts = 0;
const route = server.route(
	Session,
	{
		authorize: () => true,
		resolve: async (address) => {
			const start = ++starts;
			console.log(`start #${start} of ${address.key}`);
			await boot.promise;
			if (address.params.id === "S3" && start === 4) throw new Error("the worker died while it booted");
			const [up, down] = memoryLinkPair();
			const worker = createHost<P>({
				address,
				principal: { kind: "worker", session: address.params.id },
				onError: console.error,
			});
			worker.connect(down, { principal: { kind: "server" }, trusted: true }, context);
			void worker.load([{ name: "@example/worker", facet: workerFacet }], context);
			return {
				link: up,
				principal: { kind: "worker", session: address.params.id },
				trusted: true,
				refused: () => {
					console.log(`start #${start} refused: its worker is stopped, no crash`);
					void worker.close(context);
				},
			};
		},
	},
	context,
);
await server.load([], context);

// 2. A holder makes the route start S1's worker. While it boots, S1 is stopped: `suspend` (a workers component or a
// runner does this in its `stop`).
const notes = server.hold(Notes, { session: "S1" }, context);
await settled();
route.suspend(Session({ id: "S1" }));

// 3. The start returns its link: S1 is still suspended, so the route refuses it (`refused`, then the close). The holder
// was never served by it; it waits `failed { waiting }`, "suspended".
boot.resolve();
await settled();
console.log("after the refusal:", JSON.stringify(notes.state.value));

// 4. `recover` (a rollout clearing failures) never ends a suspension: nothing starts.
route.recover(Session({ id: "S1" }));
await settled();
console.log("after recover:", notes.state.value.kind, "starts:", starts);

// 5. `retry` (the owner's Retry button) ends it: a new start, and the holder binds its link.
boot = Promise.withResolvers<void>();
boot.resolve();
route.retry(Session({ id: "S1" }));
await settled();
console.log("after retry:", notes.state.value.kind, notes.notes.value, "starts:", starts);

// 6. A suspension lifted while a start runs takes its link as usual: S2 is stopped and retried during its start.
boot = Promise.withResolvers<void>();
const other = server.hold(Notes, { session: "S2" }, context);
await settled();
route.suspend(Session({ id: "S2" }));
route.retry(Session({ id: "S2" }));
boot.resolve();
await settled();
console.log("S2, its suspension lifted during the start:", other.state.value.kind, "starts:", starts);

// 7. S3 is stopped while its worker boots, and the worker dies before it returned its link: the rejection served
// nobody either. Nothing reaches `onError`, and the holder waits suspended (not failed with the start's error).
boot = Promise.withResolvers<void>();
const third = server.hold(Notes, { session: "S3" }, context);
await settled();
route.suspend(Session({ id: "S3" }));
boot.resolve();
await settled();
console.log("S3, its start rejected while suspended:", JSON.stringify(third.state.value));

notes.release();
other.release();
third.release();
await server.close(context);
