// A person renamed while their pages are open: their name is part of the principal each link was stamped with, their id
// alone is the principal key. `host.updatePrincipal` says what each open link's principal is now; nothing closes. The
// next call on the same hold runs under the new name, also at a worker behind a route, which gets a `principal` message;
// a call under way keeps the name it started with. Each device keeps what is its own (its sign-in), and an update that
// would make someone another party is refused. A handler reads the name from `ctx.principal`: its factory's principal is
// the one of the factory's run.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/104-principal-update.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { hostKind, method, obj, remote, str } from "../../src/contracts/index.ts";
import type { ChordError } from "../../src/data/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { memoryLinkPair } from "../../src/link/index.ts";

type P =
	| { kind: "server" }
	| { kind: "worker"; session: string }
	| { kind: "person"; person: string; name: string; signIn: string };

/** The same function on every host: a person is one caller on every device and under every name. */
const principalKey = (p: P) =>
	p.kind === "person" ? `person:${p.person}` : p.kind === "worker" ? `worker:${p.session}` : "server";

const Server = hostKind("server");
const Session = hostKind("session", { id: str() });

const Chat = remote("example.chat", {
	version: 1,
	params: { session: str() },
	hostAddress: ({ session }) => Session({ id: session }),
	methods: { send: method(obj({ text: str() }), str()), sendSlowly: method(obj({ text: str() }), str()) },
});

const author = (p: P | undefined) => (p?.kind === "person" ? `${p.name} (${p.signIn})` : p?.kind);
const slow = Promise.withResolvers<void>();

const chatFacet = defineFacet<P>((host) =>
	host.serve(Chat, () => ({
		// The call's principal, never the factory's: that one is as old as the object.
		send: async ({ text }, ctx) => `${author(ctx.principal)}: ${text}`,
		sendSlowly: async ({ text }, ctx) => {
			await slow.promise;
			return `${author(ctx.principal)}: ${text}`;
		},
	})),
);

// 1. A server routing sessions to in-process workers.
const server = createHost<P>({
	address: Server(),
	principal: { kind: "server" },
	principalKey,
	onError: console.error,
});
server.route(
	Session,
	{
		authorize: () => true,
		resolve: async (address) => {
			const [up, down] = memoryLinkPair();
			const principal = { kind: "worker", session: address.params.id } as const;
			const worker = createHost<P>({ address, principal, principalKey, onError: console.error });
			worker.connect(up, { principal: { kind: "server" }, trusted: true }, context);
			void worker.load([{ name: "@example/chat", facet: chatFacet }], context);
			return { link: down, principal, trusted: true };
		},
	},
	context,
);
await server.load([], context);

// 2. Ann's laptop and phone, each link stamped with her name of that moment and its own sign-in.
async function device(signIn: string) {
	const page = createHost<P>({ onError: console.error });
	await page.load([], context);
	const [a, b] = memoryLinkPair();
	server.accept(a, { principal: { kind: "person", person: "p1", name: "Mario", signIn } }, context);
	page.connect(b, { principal: { kind: "server" } }, context);
	return page.get(Chat, { session: "S1" }, context);
}
const [laptop, phone] = [await device("laptop"), await device("phone")];
console.log("before:", await laptop.send({ text: "hi" }, context));
const underWay = laptop.sendSlowly({ text: "a long one" }, context);
// It reaches the worker and starts there.
await new Promise((resolve) => setTimeout(resolve, 10));

// 3. The rename: what each open link's principal is now (`undefined`: as it is).
server.updatePrincipal((p) => (p.kind === "person" && p.person === "p1" ? { ...p, name: "Leo" } : undefined), context);
console.log("after, laptop:", await laptop.send({ text: "hi" }, context));
console.log("after, phone:", await phone.send({ text: "hi" }, context));
slow.resolve();
console.log("under way meanwhile:", await underWay);

// 4. Another key is another party: refused, nothing changed.
try {
	server.updatePrincipal((p) => (p.kind === "person" ? { ...p, person: "p2" } : undefined), context);
} catch (error) {
	console.log("refused:", (error as ChordError).message);
}

await server.close(context);
