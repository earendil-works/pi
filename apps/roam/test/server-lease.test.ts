// A case's lease of a test server (`src/api/v1/testing/server-lease.ts`), over a server whose answers the test gives: what
// it asked for, comes late and would be the next case's to meet is refused and let go of, and work under way as it ends
// keeps the server from the next case. On real servers: `kept-servers.test.ts`, `component-tests.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerLease } from "../src/api/v1/testing/server-lease.ts";
import type { TestServer } from "../src/api/v1/testing/test-server.ts";

/** A server that answers `get`, `client` and `root` once told to, `hold` at once; its references count their releases. */
function server() {
	const answers = Promise.withResolvers<void>();
	const released: string[] = [];
	const after = (name: string) => async () => {
		await answers.promise;
		return { release: () => released.push(name), close: async () => released.push(name) };
	};
	const base = {
		port: 1234,
		errors: [],
		host: {
			get: after("get"),
			root: after("root"),
			hold: () => ({ release: () => released.push("hold") }),
		},
		client: after("client"),
		token: () => "token",
	} as unknown as TestServer;
	return { base, released, answer: () => answers.resolve() };
}

const ENDED = /the case "A" has ended/;
/** Asks the lease's server for something; the arguments are nothing the stand-in server reads. */
type Ask = (server: TestServer) => Promise<unknown>;
const ASKS: Readonly<Record<string, Ask>> = {
	"a reference": ({ host }) => host.get({} as never, {} as never, context),
	"a client": ({ client }) => client({ kind: "server" }, context),
	"code on the host": ({ host }) => host.root(async () => {}, context),
};

describe("a case's lease of a server", () => {
	for (const [what, ask] of Object.entries(ASKS))
		it(`keeps the server from the next case while ${what} is still asked for`, async () => {
			const { base, answer } = server();
			const lease = new ServerLease(base, "A");
			const asked = ask(lease.server).catch(() => {});
			lease.end();
			assert.equal(lease.spent, "its case's code was still at work on it");
			answer();
			await asked;
		});

	it("refuses a reference and a client that come after its end, and lets go of the reference", async () => {
		const { base, released, answer } = server();
		const lease = new ServerLease(base, "A");
		const [reference, client] = [ASKS["a reference"]!(lease.server), ASKS["a client"]!(lease.server)];
		lease.end();
		answer();
		await assert.rejects(reference, ENDED);
		await assert.rejects(client, ENDED);
		assert.deepEqual(released, ["get"]);
	});

	it("lets go of what the case has as it ends, and leaves the server to the next", async () => {
		const { base, released, answer } = server();
		const lease = new ServerLease(base, "A");
		answer();
		await ASKS["a reference"]!(lease.server);
		await ASKS["a client"]!(lease.server);
		lease.server.host.hold({} as never, {} as never, context);
		await lease.closeClients(context);
		assert.deepEqual(released, ["client"]);
		lease.end();
		assert.deepEqual(released, ["client", "get", "hold"]);
		assert.equal(lease.spent, undefined);
	});

	it("refuses every hold on the server from then on, also one taken before; its port stays readable", () => {
		const lease = new ServerLease(server().base, "A");
		const { host, token } = lease.server;
		lease.end();
		assert.throws(() => host.hold({} as never, {} as never, context), ENDED);
		assert.throws(() => token({ kind: "server" }), ENDED);
		assert.throws(() => lease.server.host, ENDED);
		assert.throws(() => lease.server.errors, ENDED);
		assert.equal(lease.server.port, 1234);
	});
});
