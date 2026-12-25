// A sign-in's links on Pi Roam's real server: a page links with its token as the second subprotocol and the server
// answers the first (`pi-roam`, the page's), never echoing the token, and whichever name a page offers there; a link
// without a token is refused; a revoke closes the links of that sign-in and no other's, also of another device of the
// same person, and also after the sign-in plugin reloaded since the link opened (the base keeps the link table); the
// page and its scripts load signed out, and a request carrying only a cookie is anonymous (no sign-in rides in a
// cookie). What a rename does to them: `renamed.test.ts`.
// roam-test: heavy (launches a copy of Pi Roam or applies with builds: a few at once, scripts/test-plan.ts)
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	type PiRoamPrincipal,
	webSocketLink,
} from "@earendil-works/pi-roam/v1";
import { ids, person, testServer } from "@earendil-works/pi-roam/v1/testing";
import { kindE2E } from "../../../test/things/kind-e2e.ts";
import { SignIns } from "../contract.server.ts";

/**
 * The guard of a case whose work is builds, CPU-bound: its reload builds and applies the plugin: 3 s alone, up to 52 s
 * in the gates and timed out at load 100-160 (ERNDL-1516; ERNDL-1515 would cut the work). A hang still fails it.
 */
const BUILDS = { timeout: 600_000 };

/** A WebSocket to the server's links endpoint offering `protocols`, once it opened or failed. */
async function linkAt(port: number, protocols: readonly string[]): Promise<WebSocket> {
	const socket = new WebSocket(`ws://127.0.0.1:${port}/chord`, [...protocols]);
	await new Promise<void>((resolve) => {
		socket.addEventListener("open", () => resolve(), { once: true });
		socket.addEventListener("error", () => resolve(), { once: true });
		socket.addEventListener("close", () => resolve(), { once: true });
	});
	return socket;
}

/** Resolves once `socket` closed. */
const closedOf = (socket: WebSocket) =>
	socket.readyState === WebSocket.CLOSED
		? Promise.resolve()
		: new Promise<void>((resolve) => socket.addEventListener("close", () => resolve(), { once: true }));

describe("a sign-in's links", () => {
	it("open with the token as a subprotocol, answered `pi-roam`; a revoke closes that sign-in's and no other's", async () => {
		const server = await testServer({}, context);
		try {
			const ada = (await person(server, { name: "Ada" }, context)).person;
			const [laptop, phone] = await server.host.root(async (ctx) => {
				const signIns = await ctx.get(SignIns, {});
				const issue = (label: string) =>
					signIns.issue({ person: ada, name: "Ada", provider: "test", subject: ada, label, kind: "browser" }, ctx);
				return [await issue("laptop"), await issue("phone")] as const;
			}, context);
			const refused = await linkAt(server.port, ["pi-roam"]);
			assert.notEqual(refused.readyState, WebSocket.OPEN, "no token: refused");
			const first = await linkAt(server.port, ["pi-roam", `pi.token.${laptop.token}`]);
			const second = await linkAt(server.port, ["pi-roam", `pi.token.${phone.token}`]);
			assert.equal(first.readyState, WebSocket.OPEN);
			assert.equal(first.protocol, "pi-roam", "the token is never echoed");
			await server.host.root(
				async (ctx) => (await ctx.get(SignIns, {})).revoke({ person: ada, signIn: laptop.signIn }, ctx),
				context,
			);
			await closedOf(first);
			assert.equal(second.readyState, WebSocket.OPEN, "another device's sign-in stays");
			second.close();
		} finally {
			await server.close(context);
		}
	});
	// The name is the page's to choose (`LINK_PROTOCOL`): the server answers whichever it offers first.
	it("open under any link subprotocol, answered the one offered", async () => {
		const server = await testServer({}, context);
		try {
			const ada = (await person(server, { name: "Ada" }, context)).person;
			const { token } = await server.host.root(
				async (ctx) =>
					(await ctx.get(SignIns, {})).issue(
						{ person: ada, name: "Ada", provider: "test", subject: ada, label: "laptop", kind: "browser" },
						ctx,
					),
				context,
			);
			for (const offered of ["pi-roam", "another"]) {
				const link = await linkAt(server.port, [offered, `pi.token.${token}`]);
				assert.equal(link.readyState, WebSocket.OPEN, offered);
				assert.equal(link.protocol, offered);
				link.close();
				await closedOf(link);
			}
		} finally {
			await server.close(context);
		}
	});

	it(
		"closes a sign-in's open link on its revoke also after the sign-in plugin reloaded since it opened",
		BUILDS,
		async () => {
			const e = await kindE2E(["sign-in"], context);
			try {
				const ada = await e.person("Ada");
				const issued = await e.t.host.root(
					async (ctx) =>
						(await ctx.get(SignIns, {})).issue(
							{
								person: ada.person,
								name: ada.name,
								provider: "test",
								subject: ada.person,
								label: "laptop",
								kind: "browser",
							},
							ctx,
						),
					context,
				);
				const link = await linkAt(e.t.port, ["pi-roam", `pi.token.${issued.token}`]);
				assert.equal(link.readyState, WebSocket.OPEN);
				// A client on the link answers the heartbeat, as a page's does: a silent link closes after 30 s, and the
				// reload below takes longer than that on a loaded machine.
				const client = createHost<PiRoamPrincipal>({ onError: () => {} });
				client.connect(webSocketLink(link), { principal: { kind: "server" } }, context);
				const applied = await e.reload("sign-in");
				// The sign-ins' object restarted with the plugin's new code (an object without params is named by its
				// type).
				const [server] = applied.steps.find(({ name }) => name === "server")?.hosts ?? [];
				assert.ok(
					server?.kind === "reloaded" &&
						server.report.objects.some(
							({ object, kind }) => object === "pi.sign-in.sign-ins" && kind === "restarted",
						),
					JSON.stringify(server),
				);
				assert.equal(link.readyState, WebSocket.OPEN, "a reload of the plugin keeps the link");
				await e.t.host.root(
					async (ctx) => (await ctx.get(SignIns, {})).revoke({ person: ada.person, signIn: issued.signIn }, ctx),
					context,
				);
				await closedOf(link);
				await client.close(context);
			} finally {
				await e.close();
			}
		},
	);

	it("serves the page and its scripts signed out; a request carrying only a cookie is anonymous", async () => {
		const server = await testServer({}, context);
		try {
			const page = await fetch(`http://127.0.0.1:${server.port}/`);
			assert.equal(page.status, 200);
			assert.match(await page.text(), /<script/);
			const cookieOnly = await fetch(`http://127.0.0.1:${server.port}/_pi-roam/signed-in`, {
				headers: {
					cookie: `p3.sign-in=${server.token({ kind: "person", person: ids.person("ada"), name: "Ada" })}`,
				},
			});
			assert.equal(cookieOnly.status, 401);
			const bearer = await fetch(`http://127.0.0.1:${server.port}/_pi-roam/signed-in`, {
				headers: {
					authorization: `Bearer ${server.token({ kind: "person", person: ids.person("ada"), name: "Ada" })}`,
				},
			});
			assert.equal(bearer.status, 200);
		} finally {
			await server.close(context);
		}
	});
});
