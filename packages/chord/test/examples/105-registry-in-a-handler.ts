// A registry read where it is used: `ctx.registry(R)` in a handler. A registry may hand out functions: the plugin that
// serves it changes one for everybody, plugins built long ago too. An object that only needs it in one call doesn't
// declare it (`self.registry` would make the provider a dependency the object waits for): the call reads it, and reads
// `.value` at each use, so after a reload it runs the new function, not one kept from before.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/105-registry-in-a-handler.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { local, method, obj, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { defineRegistry } from "../../src/registries/index.ts";

/** What the texts plugin does for everybody: nobody contributes, it gives the functions itself. */
type Texts = { readonly redacted: (text: string) => string };
const Texts = defineRegistry<never, Texts>("example.texts", { version: 1 });

const Log = local("example.log", {
	version: 1,
	params: {},
	members: { line: method(obj({ text: str() }), str()) },
});

const texts = (mark: string) =>
	defineFacet((host) =>
		host.serve(Texts, { compose: () => ({ redacted: (text) => text.replace(/key-\w+/g, mark) }) }),
	);
const log = {
	name: "log",
	facet: defineFacet((host) =>
		host.serve(Log, () => ({
			line: async ({ text }, ctx) => (await ctx.registry(Texts)).value.redacted(text),
		})),
	),
};

// 1. No plugin serves the registry yet: the log is live all the same, and its call waits.
const host = createHost({ onError: (error) => console.error(error) });
await host.load([log], context);
const reference = await host.get(Log, {}, context);
const waiting = reference.line({ text: "sent key-123" }, context);

// 2. The plugin comes: the call goes on with its function.
await host.reload([log, { name: "texts", facet: texts("***") }], context);
console.log(await waiting); // "sent ***"

// 3. It is updated; the log isn't: its next call runs the new function.
await host.reload([log, { name: "texts", facet: texts("[hidden]") }], context);
console.log(await reference.line({ text: "sent key-123" }, context)); // "sent [hidden]"

await host.close(context);
