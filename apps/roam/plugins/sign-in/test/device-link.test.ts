// Signing in another device (`device-link.ts`, `MySignIns.linkDevice`): a person makes a link for themself at their
// page's origin (or the Pi's host name, its `PublicAddresses` host address, never a relay's); its page posts the fragment; the post signs
// one browser in as that person (a token the page keeps, no cookie) once, the sign-in listed as theirs with the
// provider's title; it is valid 10 minutes; a newer one replaces the person's previous one and leaves others' alone;
// a token naming one person with another's secret signs in no one; a removed person's link signs in no one; a page a
// relay serves gets none while the Pi has no host name, its previous link kept; a worker and the server are refused, and
// so is a sign-in whose provider makes no links (`linksDevices: false`) or that ended.

import assert from "node:assert/strict";
import { afterEach, describe, it, type TestContext } from "node:test";
import {
	AllPeople,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	isChordError,
	type PersonId,
	type PiRoamPrincipal,
	plugin,
	until,
} from "@earendil-works/pi-roam/v1";
import { Http, PublicAddresses } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, person, refused } from "@earendil-works/pi-roam/v1/testing";
import { SignInProviders, SignIns } from "../contract.server.ts";
import { MySignIns } from "../contract.ts";
import { DeviceLinks, LINK_PATH } from "../device-link.ts";
import { request, type SignInWorld, signInWorld } from "./support.ts";

let w: SignInWorld | undefined;

afterEach(async () => {
	await w?.close(context);
	w = undefined;
});

/** The page's origin on this machine, as the test server listens. */
const LOCAL = "http://127.0.0.1:4242";

/**
 * A plugin allowing the host names `hosts` besides loopback and naming the first the Pi's public address (as https), as
 * the public address does.
 */
function allowing(...hosts: string[]) {
	const named = plugin("test.hosts");
	return {
		name: named.name,
		facet: defineFacet((host) =>
			contribute(host, named.id("hosts"), (self) => {
				self.contribute(Http, { hosts });
				self.contribute(PublicAddresses, { kind: "host", origin: `https://${hosts[0]}` });
			}),
		),
	};
}

/** A plugin naming a relay's address, ranked before a host name's, as Radius's does while remote access is on. */
function relaying() {
	const named = plugin("test.relay");
	return {
		name: named.name,
		facet: defineFacet((host) =>
			contribute(host, named.id("relay"), (self) =>
				self.contribute(PublicAddresses, {
					kind: "relay",
					base: "https://pi.relay.example.net",
					joinUrl: "https://relay.example.net/j/pi",
				}),
			),
		),
	};
}

/** A person of the Pi named `name`, as their page's principal. */
async function someone(at: SignInWorld, name: string): Promise<PiRoamPrincipal> {
	const { person: id } = await person(at, { name }, context);
	return { kind: "person", person: id, name };
}

/** A device link made by `principal` on their page at `origin`. */
function linkOf(at: SignInWorld, principal: PiRoamPrincipal, origin = LOCAL) {
	return at.host.root(async (ctx) => (await ctx.get(MySignIns, {})).linkDevice({ origin }, ctx), context, {
		principal,
	});
}

/** The token in device link `url` (after `#`). */
const tokenOf = (url: string) => url.slice(url.indexOf("#") + 1);

/** Posts `token` to the link's route, as a browser signed in with `signIn` when given. */
const post = (at: SignInWorld, token: unknown, signIn?: string) =>
	at.fetch(
		request(LINK_PATH, { method: "POST", body: { token }, ...(signIn === undefined ? {} : { token: signIn }) }),
	);

/** The person the sign-in `post` answered with signs in as, `undefined` for a refusal. */
async function signedInAs(at: SignInWorld, response: Response): Promise<PersonId | undefined> {
	if (response.status !== 200) return undefined;
	assert.equal(response.headers.get("set-cookie"), null, "no cookie");
	const { token } = (await response.json()) as { token: string };
	const principal = await (await at.host.get(SignIns, {}, context)).verify(token, context);
	return principal?.kind === "person" ? principal.person : undefined;
}

/** `principal`'s person (a person's principal). */
const personOf = (principal: PiRoamPrincipal) => (principal.kind === "person" ? principal.person : undefined);

describe("a device link", () => {
	it("is made at the page's origin; its page posts the fragment; it signs one browser in as its maker once", async () => {
		w = await signInWorld(context);
		const ada = await someone(w, "Ada");
		const { url, expiresAt } = await linkOf(w, ada);
		assert.ok(url.startsWith(`${LOCAL}${LINK_PATH}#`), url);
		assert.ok(expiresAt > Date.now() && expiresAt <= Date.now() + 10 * 60_000);
		const page = await w.fetch(request(LINK_PATH));
		assert.equal(page.status, 200);
		const html = await page.text();
		assert.ok(
			html.includes("location.hash") && html.includes(`fetch(${JSON.stringify(LINK_PATH)}, { method: 'POST'`),
		);
		const token = tokenOf(url);
		assert.equal(await signedInAs(w, await post(w, token)), personOf(ada));
		assert.equal((await post(w, token)).status, 403, "used up");
	});

	it("lists the browser it signed in among its maker's sign-ins, by the provider's title", async () => {
		w = await signInWorld(context);
		const ada = await someone(w, "Ada");
		const { url } = await linkOf(w, ada);
		assert.equal((await post(w, tokenOf(url))).status, 200);
		await w.host.root(
			async (ctx) => {
				const mine = await ctx.get(MySignIns, {});
				const { rows } = await until(mine.list, (list) => list.rows.length === 1, ctx);
				assert.equal(rows[0]?.provider, "link");
				assert.deepEqual(rows[0]?.via, { namespace: "pi.sign-in", key: "link", params: [] });
			},
			context,
			{ principal: ada },
		);
	});

	it("is valid 10 minutes", async (t: TestContext) => {
		w = await signInWorld(context);
		const { url } = await linkOf(w, await someone(w, "Ada"));
		const later = Date.now() + 10 * 60_000 + 1;
		t.mock.method(Date, "now", () => later);
		assert.equal((await post(w, tokenOf(url))).status, 403);
	});

	it("is replaced by its maker's next one, and leaves another person's alone", async () => {
		w = await signInWorld(context);
		const ada = await someone(w, "Ada");
		const bo = await someone(w, "Bo");
		const first = await linkOf(w, ada);
		const bos = await linkOf(w, bo);
		const second = await linkOf(w, ada);
		assert.equal((await post(w, tokenOf(first.url))).status, 403, "replaced");
		assert.equal(await signedInAs(w, await post(w, tokenOf(second.url))), personOf(ada));
		assert.equal(await signedInAs(w, await post(w, tokenOf(bos.url))), personOf(bo));
	});

	it("signs in only as its maker: another person's id with its secret, or a wrong body, signs in no one", async () => {
		w = await signInWorld(context);
		const ada = await someone(w, "Ada");
		const bo = await someone(w, "Bo");
		const { url } = await linkOf(w, ada);
		await linkOf(w, bo);
		const secret = tokenOf(url).slice(tokenOf(url).lastIndexOf(".") + 1);
		assert.equal((await post(w, `${personOf(bo)}.${secret}`)).status, 403, "Bo's id, Ada's secret");
		assert.equal((await post(w, "no-token")).status, 403);
		assert.equal((await post(w, 42)).status, 403);
		assert.equal(await signedInAs(w, await post(w, tokenOf(url))), personOf(ada), "Ada's still good");
	});

	it("signs in no one once its maker was removed", async () => {
		w = await signInWorld(context);
		const ada = await someone(w, "Ada");
		const { url } = await linkOf(w, ada);
		const { person: owning, name } = await owner(w, context);
		await w.host.root(
			async (ctx) => (await ctx.get(AllPeople, {})).removePerson({ person: personOf(ada)! }, ctx),
			context,
			{ principal: { kind: "person", person: owning, name } },
		);
		assert.equal((await post(w, tokenOf(url))).status, 403);
	});

	it("is forgotten with its maker's removal", async () => {
		w = await signInWorld(context);
		const ada = await someone(w, "Ada");
		const links = await w.host.get(DeviceLinks, {}, context);
		const { token } = await links.mint({ person: personOf(ada)! }, context);
		await links.forget({ persons: [personOf(ada)!] }, context);
		assert.equal(await links.redeem(token, context), null);
	});

	it("names the person a browser is still signed in as when it is refused", async () => {
		w = await signInWorld(context);
		const ada = await someone(w, "Ada");
		const signIns = await w.host.get(SignIns, {}, context);
		const kept = await signIns.issue(
			{ person: personOf(ada)!, name: "Ada", provider: "test", subject: "ada", label: "t", kind: "browser" },
			context,
		);
		const response = await post(w, "wrong", kept.token);
		assert.deepEqual(
			{ status: response.status, body: await response.json() },
			{
				status: 403,
				body: { signedIn: "Ada" },
			},
		);
	});
});

describe("a device link's address", () => {
	it("is the Pi's host name, as https, for a page on loopback or a relay's, also while a relay ranks first", async () => {
		w = await signInWorld(context, [allowing("pi.example.com", "other.example.com"), relaying()]);
		const ada = await someone(w, "Ada");
		for (const origin of [LOCAL, "https://relay.example.net"]) {
			const { url } = await linkOf(w, ada, origin);
			assert.ok(url.startsWith(`https://pi.example.com${LINK_PATH}#`), url);
		}
	});

	it("is the page's own where the page is on one of the Pi's host names", async () => {
		w = await signInWorld(context, [allowing("pi.example.com", "other.example.com")]);
		const { url } = await linkOf(w, await someone(w, "Ada"), "https://other.example.com");
		assert.ok(url.startsWith(`https://other.example.com${LINK_PATH}#`), url);
	});

	it("is refused, with the words why, on a relay's page while the Pi has no host name: the previous link stays", async () => {
		w = await signInWorld(context);
		const ada = await someone(w, "Ada");
		const { url } = await linkOf(w, ada);
		await refused(linkOf(w, ada, "https://relay.example.net"), "invalid", "linkNoAddress");
		await refused(linkOf(w, ada, "javascript:alert(1)"), "invalid");
		assert.equal(await signedInAs(w, await post(w, tokenOf(url))), personOf(ada));
	});
});

describe("making a device link", () => {
	it("is refused to a sign-in whose provider says so, with the words why, and to an ended one; the person's others and an unregistered provider's may", async () => {
		const kiosk = plugin("test.kiosk");
		w = await signInWorld(context, [
			{
				name: "test-kiosk",
				facet: defineFacet((host) =>
					contribute(host, kiosk.id("provider"), (self) =>
						self.contribute(SignInProviders, {
							name: "kiosk",
							title: { namespace: "test", key: "kiosk", params: [] },
							linksDevices: false,
							routes: {},
						}),
					),
				),
			},
		]);
		const ada = await someone(w, "Ada");
		const { url } = await linkOf(w, ada);
		const signIns = await w.host.get(SignIns, {}, context);
		const as = async (provider: string): Promise<PiRoamPrincipal> => {
			const { signIn } = await signIns.issue(
				{ person: personOf(ada)!, name: "Ada", provider, subject: "s", label: "x", kind: "browser" },
				context,
			);
			return { kind: "person", person: personOf(ada)!, name: "Ada", signIn };
		};
		const kioskSignIn = await as("kiosk");
		await refused(linkOf(w, kioskSignIn), "invalid", "linkNotHere");
		assert.equal(await signedInAs(w, await post(w, tokenOf(url))), personOf(ada), "the previous link stays");
		// The object is one for all of a person's devices: each call is judged by its own sign-in, whichever had it made.
		const browser = await as("owner");
		for (const [first, second] of [
			[kioskSignIn, browser],
			[browser, kioskSignIn],
		] as const) {
			await w.host.root(
				async (ctx) => {
					await ctx.get(MySignIns, {});
					if (second === browser) assert.ok((await linkOf(w!, second)).url, "the browser beside the kiosk");
					else await refused(linkOf(w!, second), "invalid", "linkNotHere");
				},
				context,
				{ principal: first },
			);
		}
		assert.ok((await linkOf(w, await as("a-roster"))).url, "an unregistered provider's");
		const ended = await as("kiosk");
		if (ended.kind === "person") await signIns.revoke({ person: ended.person, signIn: ended.signIn! }, context);
		await refused(linkOf(w, ended), "invalid", "linkNotHere");
	});

	it("is refused to a worker (a session's agents) and the server", async () => {
		w = await signInWorld(context);
		for (const principal of [{ kind: "worker", session: ids.session("s1") }, { kind: "server" }] as const) {
			await assert.rejects(
				linkOf(w!, principal),
				(error: unknown) => isChordError(error) && error.code === "forbidden",
			);
		}
	});
});
