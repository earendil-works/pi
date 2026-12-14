// A call reads the origin its link was admitted from: `host.accept(link, { principal, admittedOrigin })` names the web
// origin an entry point admitted the link from (Chord's HTTP links endpoint gives the upgrade's `request.origin`), and
// every call arriving on that link reads it as `ctx.admittedOrigin`. A page's sign-in uses it to decide where the
// browser comes back to: Pi's own address on this machine, or its public https one. One person's two tabs, one on each
// origin, share one object; each call sees its own link's origin. The server's own call, and a local object the
// handler calls (it acts as the host), have none. It prints what each call saw.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/100-admitted-origin.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { hostKind, local, method, remote, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { memoryLinkPair } from "../../src/link/index.ts";

type Principal = { kind: "server" } | { kind: "person"; person: string };

const Server = hostKind("server");

// 1. A person's sign-ins, served on the server: `start` answers where the browser would come back to.
const SignIns = remote("example.sign-ins", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	methods: { start: method(undefined, str()), viaLocal: method(undefined, str()) },
});
const Log = local("example.log", { version: 1, params: {}, members: { origin: method(undefined, str()) } });

const callback = (origin: string | undefined) => (origin === undefined ? "no catcher" : `${origin}/callback`);

const server = createHost<Principal>({ address: Server(), principal: { kind: "server" }, onError: console.error });
await server.load(
	[
		{
			name: "@example/sign-ins",
			facet: defineFacet<Principal>((h) => {
				h.serve(Log, () => ({ origin: async (ctx) => callback(ctx.admittedOrigin) }));
				h.serve(SignIns, () => ({
					start: async (ctx) => callback(ctx.admittedOrigin),
					// A local object acts as the host: the origin stays with the call that arrived on the link.
					viaLocal: async (ctx) => (await ctx.get(Log, {})).origin(ctx),
				}));
			}),
		},
	],
	context,
);

// 2. Two tabs of one person: the entry point admitted one on loopback, the other on Pi's public name.
async function tab(admittedOrigin: string) {
	const page = createHost<Principal>({ onError: console.error });
	await page.load([], context);
	const [a, b] = memoryLinkPair();
	server.accept(a, { principal: { kind: "person", person: "ann" }, admittedOrigin }, context);
	page.connect(b, { principal: { kind: "server" } }, context);
	return page.get(SignIns, {}, context);
}
const laptop = await tab("http://127.0.0.1:8788");
const phone = await tab("https://pi.example.com");

// 3. Each call sees its own link's origin; the server's own call has none, and so has the local object's.
console.log("laptop:", await laptop.start(context));
console.log("phone:", await phone.start(context));
console.log("server:", await (await server.get(SignIns, {}, context)).start(context));
console.log("phone, through a local object:", await phone.viaLocal(context));

await server.close(context);
