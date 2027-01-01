// Pi on an iPhone's home screen, the server's side (`home-screen.ts`): a person's own sign-in makes a start, which signs
// one icon in as them, once, within a day, as a sign-in of its own; kept as its hash alone. It signs in nobody once the
// sign-in that made it ended (signed out, all ended, the person removed), also when that ends while the icon signs in.
// No sign-in, one without an id, and one whose provider signs in no other device make none. The pages hold no secret,
// let no page frame them and come in the reader's language. Through a relay: `relayed.test.ts`. In a browser:
// `home-screen-page.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	AllPeople,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	HOME_SCREEN_PATH,
	type PersonId,
	plugin,
	Translations,
} from "@earendil-works/pi-roam/v1";
import { hashToken } from "@earendil-works/pi-roam/v1/server";
import { owner, person } from "@earendil-works/pi-roam/v1/testing";
import { SignInProviders, SignIns } from "../contract.server.ts";
import { DeviceLinks, LINK_PATH } from "../device-link.ts";
import { HOME_SCREEN_START_MS, HomeScreenStarts, signInIcon } from "../home-screen.ts";
import { request, type SignInWorld, signInWorld } from "./support.ts";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148";

let w: SignInWorld | undefined;

afterEach(async () => {
	await w?.close(context);
	w = undefined;
});

/** A person of the Pi and a browser of theirs, signed in by `provider`. */
async function signedIn(at: SignInWorld, name: string, provider = "test") {
	const { person: id } = await person(at, { name }, context);
	const signIns = await at.host.get(SignIns, {}, context);
	const args = { person: id, name, provider, subject: id, label: "Safari · iPhone", kind: "browser" } as const;
	return { person: id, ...(await signIns.issue(args, context)) };
}

/** Posts `body` to the provider's route `to`, signed in with `token` when given. */
const post = (at: SignInWorld, to: "start" | "open", body: unknown, token?: string) =>
	at.fetch(request(HOME_SCREEN_PATH + to, { method: "POST", body, ...(token === undefined ? {} : { token }) }));

/** A start made with sign-in `token`. */
async function startOf(at: SignInWorld, token: string): Promise<string> {
	const response = await post(at, "start", {}, token);
	assert.equal(response.status, 200);
	assert.equal(response.headers.get("cache-control"), "no-store");
	return ((await response.json()) as { readonly start: string }).start;
}

/** Who the icon that opens `start` is signed in as, `undefined` for nobody. */
async function opens(at: SignInWorld, start: unknown) {
	const response = await post(at, "open", { start });
	const { token } = (await response.json()) as { readonly token?: string };
	assert.equal(response.status, token === undefined ? 403 : 200);
	if (token === undefined) return undefined;
	const principal = await (await at.host.get(SignIns, {}, context)).verify(token, context);
	return principal?.kind === "person" ? principal : undefined;
}

/** The sign-ins of `id`, the latest used first. */
async function signInsOf(at: SignInWorld, id: PersonId) {
	const { rows } = await at.host.get(SignIns, {}, context);
	return (await rows.ofPersonByLastUse.page({ person: id }, 10, context)).items;
}

describe("a start", () => {
	it("signs one icon in as the person who made it, once, as a sign-in of its own", async () => {
		w = await signInWorld(context);
		const ada = await signedIn(w, "Ada");
		await signedIn(w, "Bo");
		const start = await startOf(w, ada.token);
		const icon = await opens(w, start);
		assert.equal(icon?.person, ada.person);
		assert.notEqual(icon?.signIn, ada.signIn);
		const own = (await signInsOf(w, ada.person)).find(({ signIn }) => signIn === icon?.signIn);
		assert.deepEqual([own?.provider, own?.subject, own?.kind], ["home-screen", ada.person, "browser"]);
		assert.equal(await opens(w, start), undefined, "used up");
	});

	it("signs in one of two icons that open it at once", async () => {
		w = await signInWorld(context);
		const start = await startOf(w, (await signedIn(w, "Ada")).token);
		const both = await Promise.all([opens(w, start), opens(w, start)]);
		assert.equal(both.filter((each) => each !== undefined).length, 1);
	});

	it("leaves the person's other starts good: two devices, or one tried twice", async () => {
		w = await signInWorld(context);
		const ada = await signedIn(w, "Ada");
		const [first, second] = [await startOf(w, ada.token), await startOf(w, ada.token)];
		assert.equal((await opens(w, first))?.person, ada.person);
		assert.equal((await opens(w, second))?.person, ada.person);
	});

	it("is good for a day", async (t) => {
		w = await signInWorld(context);
		const ada = await signedIn(w, "Ada");
		const [early, late] = [await startOf(w, ada.token), await startOf(w, ada.token)];
		const made = Date.now();
		const now = t.mock.method(Date, "now", () => made + HOME_SCREEN_START_MS - 60_000);
		assert.equal((await opens(w, early))?.person, ada.person);
		now.mock.mockImplementation(() => made + HOME_SCREEN_START_MS + 1);
		assert.equal(await opens(w, late), undefined, "a day old");
	});

	it("is kept as its hash alone, and nobody's guess opens one", async () => {
		w = await signInWorld(context);
		const start = await startOf(w, (await signedIn(w, "Ada")).token);
		for (const wrong of [hashToken(start), `${start}x`, "", 42, null]) assert.equal(await opens(w, wrong), undefined);
		assert.notEqual(await opens(w, start), undefined, "still good");
	});

	it("signs in nobody once the sign-in that made it was signed out, also with others of the person left", async () => {
		w = await signInWorld(context);
		const ada = await signedIn(w, "Ada");
		const signIns = await w.host.get(SignIns, {}, context);
		await signIns.issue(
			{ person: ada.person, name: "Ada", provider: "test", subject: "b", label: "b", kind: "browser" },
			context,
		);
		const start = await startOf(w, ada.token);
		await signIns.revoke({ person: ada.person, signIn: ada.signIn }, context);
		assert.equal(await opens(w, start), undefined);
		assert.equal((await signInsOf(w, ada.person)).length, 1, "none is left");
		assert.deepEqual(w.closed, [ada.signIn], "none was made");
	});

	it("signs in nobody after End sign-ins, which ends the icons signed in too", async () => {
		w = await signInWorld(context);
		const ada = await signedIn(w, "Ada");
		const [used, unused] = [await startOf(w, ada.token), await startOf(w, ada.token)];
		await opens(w, used);
		await (await w.host.get(SignIns, {}, context)).revokeOf({ persons: [ada.person] }, context);
		assert.equal(await opens(w, unused), undefined);
		assert.deepEqual(await signInsOf(w, ada.person), []);
	});

	it("names the icon's sign-in by its device, where an icon says no browser and an iPad that it is a Mac", async () => {
		w = await signInWorld(context);
		const ada = await signedIn(w, "Ada");
		for (const [agent, label] of [
			[IPHONE, "iPhone"],
			["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)", "iPad"],
			["Mozilla/5.0 (iPad; CPU OS 26_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148", "iPad"],
			[
				"Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/149.0.0.0 Mobile Safari/537.36",
				"Chrome · Android",
			],
			[null, ""],
		] as const) {
			assert.notEqual(await w.host.root((ctx) => signInIcon(ada, agent, ctx), context), undefined);
			const made = (await signInsOf(w, ada.person)).filter(({ provider }) => provider === "home-screen");
			assert.ok(
				made.some((row) => row.label === label),
				`${label}: ${made.map((row) => row.label).join()}`,
			);
		}
	});

	it("leaves no sign-in when the one that made it ends while the icon signs in", async () => {
		w = await signInWorld(context);
		const ada = await signedIn(w, "Ada");
		const signIns = await w.host.get(SignIns, {}, context);
		// The start was redeemed, and then its maker ended.
		await signIns.revoke({ person: ada.person, signIn: ada.signIn }, context);
		const token = await w.host.root((ctx) => signInIcon(ada, IPHONE, ctx), context);
		assert.equal(token, undefined, "its maker ended");
		assert.deepEqual(await signInsOf(w, ada.person), []);
	});

	it("goes with its person's removal", async () => {
		w = await signInWorld(context);
		const ada = await signedIn(w, "Ada");
		const start = await startOf(w, ada.token);
		const { person: owning, name } = await owner(w, context);
		await w.host.root(
			async (ctx) => (await ctx.get(AllPeople, {})).removePerson({ person: ada.person }, ctx),
			context,
			{
				principal: { kind: "person", person: owning, name },
			},
		);
		assert.equal(await opens(w, start), undefined);
		const starts = await w.host.get(HomeScreenStarts, {}, context);
		const bo = await signedIn(w, "Bo");
		const bos = await starts.mint({ person: bo.person, signIn: bo.signIn }, context);
		await starts.forget({ persons: [bo.person] }, context);
		assert.equal(await starts.redeem(bos!, context), null, "its row is gone, not only its sign-in");
	});
});

describe("making a start", () => {
	it("is refused without a sign-in, and to one that ended", async () => {
		w = await signInWorld(context);
		const ada = await signedIn(w, "Ada");
		await (await w.host.get(SignIns, {}, context)).revoke({ person: ada.person, signIn: ada.signIn }, context);
		for (const token of [undefined, "no.token", ada.token]) {
			const response = await post(w, "start", {}, token);
			assert.deepEqual([response.status, await response.json()], [403, { refused: "signed-out" }]);
		}
		const starts = await w.host.get(HomeScreenStarts, {}, context);
		assert.equal(await starts.mint({ person: ada.person, signIn: ada.signIn }, context), null, "ended since");
	});

	it("is refused to a sign-in whose provider signs in no other device", async () => {
		const kiosk = plugin("test.kiosk");
		const facet = defineFacet((host) =>
			contribute(host, kiosk.id("provider"), (self) =>
				self.contribute(SignInProviders, {
					name: "kiosk",
					title: { namespace: "test", key: "kiosk", params: [] },
					linksDevices: false,
					routes: {},
				}),
			),
		);
		w = await signInWorld(context, [{ name: "test-kiosk", facet }]);
		const response = await post(w, "start", {}, (await signedIn(w, "Ada", "kiosk")).token);
		assert.deepEqual([response.status, await response.json()], [403, { refused: "not-here" }], "none for a kiosk's");
	});

	it("is an icon's right too: it is the person's whole Pi", async () => {
		w = await signInWorld(context);
		const ada = await signedIn(w, "Ada");
		const response = await post(w, "open", { start: await startOf(w, ada.token) });
		const { token } = (await response.json()) as { readonly token: string };
		assert.equal((await opens(w, await startOf(w, token)))?.person, ada.person);
	});
});

describe("the pages", () => {
	it("hold no secret, are framed by no page and kept by no cache", async () => {
		w = await signInWorld(context);
		const ada = await signedIn(w, "Ada");
		for (const path of ["", "open"]) {
			const response = await w.fetch(request(HOME_SCREEN_PATH + path, { token: ada.token }));
			assert.equal(response.status, 200);
			assert.equal(response.headers.get("cache-control"), "no-store");
			assert.match(response.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
			assert.doesNotMatch(await response.text(), new RegExp(ada.token));
		}
	});

	it("come in the language asked for, else the browser's, else in English", async () => {
		const locales = ["de", "fr", "zh-Hans", "zh-Hant"];
		const catalogs = locales.map((locale) => ({
			namespace: "pi.sign-in",
			locale,
			messages: { homeTitle: `Title in ${locale} & <b>` },
		}));
		const facet = defineFacet((_host, self) => self.contribute(Translations, catalogs));
		w = await signInWorld(context, [{ name: "test-translations", facet }]);
		for (const [query, accept, lang, title] of [
			["?language=de", "fr", "de", "Title in de &amp; &lt;b>"],
			["", "sv, fr-CH;q=0.9, de;q=0.5", "fr", "Title in fr &amp; &lt;b>"],
			["", "zh-TW", "zh-Hant", "Title in zh-Hant &amp; &lt;b>"],
			["", "en-GB, de", "en", "Add Pi to your home screen"],
			["?language=<script>", "*", "en", "Add Pi to your home screen"],
		] as const) {
			const asked = request(HOME_SCREEN_PATH + query);
			asked.headers.set("accept-language", accept);
			const html = await (await w.fetch(asked)).text();
			assert.ok(html.includes(`<html lang="${lang}">`) && html.includes(`>${title}</h1>`), `${query} ${accept}`);
		}
	});

	it("come after a device link on an iPhone, which just signed in; Pi elsewhere", async () => {
		w = await signInWorld(context);
		const { person: id } = await person(w, { name: "Ada" }, context);
		const links = await w.host.get(DeviceLinks, {}, context);
		for (const [agent, open] of [
			[IPHONE, HOME_SCREEN_PATH],
			["Mozilla/5.0 (Linux; Android 16) Chrome/149", "/"],
		] as const) {
			const { token } = await links.mint({ person: id }, context);
			const posted = request(LINK_PATH, { method: "POST", body: { token } });
			posted.headers.set("user-agent", agent);
			assert.equal(((await (await w.fetch(posted)).json()) as { readonly open: string }).open, open);
		}
	});
});
