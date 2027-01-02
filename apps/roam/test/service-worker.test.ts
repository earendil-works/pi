// Pi Roam's service worker (`src/web/public/sw.js`), its rules case by case, the real script in a scope of its own
// (`test/worker-scope.ts`: in-memory caches, a network and a clock the case moves):
// - an app page comes from the network; the kept page answers when the network fails or is slower than 3 s, and the
//   network's page is still kept; with none kept a failure stays a network error;
// - an app page is what route.ts's `routeOf` reads as one (`/`, `/-/…`, `/w/<id>/…`, `/at/w/<id>/…`; the old `/me` no
//   more), checked side by side for route.test.ts's addresses and more, a modal route in the query read by neither;
//   sign-in links, plugin routes, the installable files, other paths, non-GET   requests, other origins and frames are
//   the network's, untouched;
// - in Chromium on Android, where the installed app lives under a prefix: an app page there is one; a top-level load out
//   of it by a page under it goes on under it, its method and query kept; an app page asked for from elsewhere (another
//   app, another site, a sign-in page) does once the app started there, also with a failing storage answered in place; a
//   tab's loads stay the tab's; the base's own routes never get an address under it. In every other browser no load goes
//   another way for it, whoever makes it;
// - only an app page (ok, basic, HTML, naming its base bundle) is kept, each condition on its own;
// - keeping a page keeps the web surface's files it names in its version's cache, each fetched once;
// - the web surface's files come from the cache first, a miss kept; the base hash is the network's;
// - the caches of the newest two versions stay;
// - the page's own stylesheets and fonts (Pi Roam only) come from the network, the last copy kept; that copy offline; a
//   failed write changes no answer;
// - install takes over at once and keeps the page and the stylesheets it links, waiting for all of them though one
//   fails (a stylesheet, or the page's files); activate claims the open pages and drops the caches kept under the
//   development name (`p4-app-…`), only those.

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { setImmediate as turn } from "node:timers/promises";
import { routeOf } from "../src/api/v1/web/route.ts";
import {
	ANDROID,
	appPage,
	file,
	keptIn,
	navigation,
	ORIGIN,
	subresource,
	typed,
	type WorkerScope,
	workerScope,
} from "./worker-scope.ts";

let sw: WorkerScope;

beforeEach(() => {
	sw = workerScope();
});

/** The network serves the app page at every app address used here, at base version `version`. */
function serving(version: string, names: readonly string[] = []): void {
	for (const path of ["/", "/w/pi/f", "/w/pi/team"]) sw.answer(path, appPage(version, names));
	for (const path of [`/_chord/web/base.${version}.js`, `/_chord/web/plugins.p${version}.js`, ...names])
		sw.answer(path, file(`/* ${path} */`));
	sw.answer("/tokens.css", file(":root {}", "text/css"));
}

/** The page answered for a navigation to `path`, once its work is done. */
async function opened(path: string): Promise<Response> {
	const { answer, done } = sw.fetch(navigation(path));
	assert.ok(answer !== undefined, `the worker answers the page at ${path}`);
	await done;
	return answer;
}

describe("app pages", () => {
	it("an app page comes from the network when it answers", async () => {
		serving("v1");
		await sw.install();
		serving("v2");
		assert.match(await (await opened("/w/pi/team")).text(), /base\.v2\.js/, "the network's page");
	});

	it("the kept page answers when the network fails", async () => {
		serving("v1");
		await sw.install();
		sw.fail("/w/pi/team");
		assert.match(await (await opened("/w/pi/team")).text(), /base\.v1\.js/, "the kept page offline");
	});

	it("the kept page answers when the network is slower than 3 s, and the network's page is kept after", async () => {
		serving("v1");
		await sw.install();
		serving("v2");
		const held = sw.hold("/w/pi/team");
		const { answer, done } = sw.fetch(navigation("/w/pi/team"));
		assert.deepEqual(sw.timers, [3000], "the worker waits 3 s for the network");
		sw.fire();
		assert.match(await (await answer!).text(), /base\.v1\.js/, "the kept page answers a slow network");
		held.release(appPage("v2")());
		await done;
		assert.match((await sw.shell()) ?? "", /base\.v2\.js/, "the network's page is kept once it came");
	});

	it("with no page kept, a failed network is a network error", async () => {
		sw.fail("/");
		assert.equal((await opened("/")).type, "error", "a network error, as without the worker");
	});

	it("an app page is what routeOf reads as one, up to a workspace's path", () => {
		// route.test.ts's addresses, and the edges of the grammar. The worker reads the path only (the query is the
		// page's); inside a workspace's path (`/w/<id>/…`, `/at/w/<id>/…`) the page resolves the rest and draws "Not
		// available" itself.
		const paths = [
			...["/", "/?app=pi.admin.app", "/-", "/-/plugins", "/-/w.coding~v.notes.notes/n1?app=pi.admin.app"],
			...["/me", "/me/", "/me//", "/me/x", "/mex", "/x", "/w", "/w/", "/w//", "/what", "/-x"],
			...["/?modal=pi.chrome.me/sign-ins", "/w/pi?app=pi.coding.app&modal=pi.chrome.me", "/x?modal=pi.chrome.me"],
			...["/w/pi", "/w/pi/f?view=v", "/w/pi/f/settings", "/w/pi/f/p/leo", "/w/pi/f/g/kids/settings", "/w/pi/t"],
			...["/w/pi/t/openai?view=logins.login", "/w/pi/coding/p3/deploy-fix/-/checklist?app=pi.coding.app"],
			...["/w/t/x", "/w/pi/settings/x", "/w/%E0%A4%A", "/_pi-roam/sign-in/owner/", "/x/acme.polls/export", "/sw.js"],
			...["/at", "/at/", "/at/w", "/at/w/", "/at/s1", "/at/w/s1?from=pi.coding.app", "/at/w/s1/t/n1/settings"],
			...["/at/w/s1/-/~space/tasks?app=acme.herd.app", "/at/w/s1/x", "/atw/s1"],
		];
		for (const path of paths) {
			const { pathname } = new URL(`https://pi.test${path}`);
			const segments = pathname.split("/").filter((segment) => segment !== "");
			const page =
				routeOf(pathname).kind !== "unknown" ||
				(segments[0] === "w" && segments.length > 1) ||
				(segments[0] === "at" && segments[1] === "w" && segments.length > 2);
			assert.equal(
				sw.fetch(navigation(path)).answer !== undefined,
				page,
				`${path} is ${page ? "" : "not "}an app page`,
			);
		}
		assert.equal(sw.fetch(navigation("/me")).answer, undefined, "the old /me is no app page");
		assert.equal(sw.fetch(navigation("/w")).answer, undefined, "a bare /w names no workspace");
	});

	it("sign-in links, plugin routes and other paths are the network's", () => {
		for (const path of [
			"/_p4/sign-in/owner/",
			"/_pi-roam/sign-in/owner/",
			"/_pi-roam/sign-out",
			"/x/acme.polls/export",
			"/sw.js",
			"/manifest.webmanifest",
			"/icons/icon-192.png",
			"/me",
			"/mex",
			"/what",
			"/_chord/web/base",
		])
			assert.equal(sw.fetch(navigation(path)).answer, undefined, `${path} is the network's`);
	});

	it("non-GET requests, other origins and frames are the network's", () => {
		assert.equal(sw.fetch({ ...navigation("/"), method: "POST" }).answer, undefined, "a POST");
		assert.equal(sw.fetch({ ...navigation("/"), url: "https://other.test/" }).answer, undefined, "another origin");
		assert.equal(
			sw.fetch({ ...subresource("/_chord/web/base.v1.js"), url: "https://other.test/_chord/web/base.v1.js" }).answer,
			undefined,
			"another origin's file",
		);
		assert.equal(sw.fetch({ ...navigation("/"), destination: "iframe" }).answer, undefined, "a frame");
	});
});

describe("the installed app's prefix on Android", () => {
	beforeEach(() => {
		sw = workerScope(ANDROID);
		serving("v1");
		sw.answer("/pwa/", appPage("v1"));
		sw.answer("/pwa/w/pi/f", appPage("v1"));
	});

	/** Where a load of `path` by the page at `from` (none: no page's) is sent on to; `undefined`: nowhere else. */
	async function sentTo(path: string, from?: string, method = "GET"): Promise<string | undefined> {
		const { answer, done } = sw.fetch({ ...navigation(path), method }, from);
		const response = await answer;
		await done;
		if (response === undefined || response.status < 300 || response.status > 399) return undefined;
		return `${response.status} ${response.headers.get("location")?.replace(ORIGIN, "")}`;
	}

	it("an app page under it comes from the network, the kept one offline", async () => {
		assert.match(await (await opened("/pwa/w/pi/f")).text(), /base\.v1\.js/, "the network's");
		sw.fail("/pwa/");
		assert.match(await (await opened("/pwa/")).text(), /base\.v1\.js/, "the kept one");
		for (const path of ["/pwa/x/acme.polls/", "/pwa/_pi-roam/sign-in/owner/", "/pwax", "/pwa/sw.js"])
			assert.equal(sw.fetch(navigation(path), "/pwa/").answer, undefined, `${path} is the network's`);
	});

	it("a page's load out of it goes on under it, its method kept", async () => {
		const from = "/pwa/x/acme.polls/";
		assert.equal(await sentTo("/x/acme.polls/next?a=1", from), "307 /pwa/x/acme.polls/next?a=1", "a link stays");
		assert.equal(await sentTo("/x/acme.polls/vote", from, "POST"), "307 /pwa/x/acme.polls/vote");
		assert.equal(await sentTo("/", from), "307 /pwa/");
		assert.deepEqual(sw.fetched, [], "nothing is asked of the server twice");
		assert.equal(sw.fetch(navigation("/_pi-roam/sign-in/owner/"), from).answer, undefined, "no address under it");
	});

	it("a load by a page outside it stays outside", async () => {
		await opened("/pwa/");
		sw.fetched.length = 0;
		assert.equal(await sentTo("/x/acme.polls/next", "/x/acme.polls/"), undefined, "a tab stays a tab");
		assert.equal(await sentTo("/x/acme.polls/vote", "/x/acme.polls/", "POST"), undefined);
		assert.equal(await sentTo("/w/pi/f", "/pwax"), undefined, "the prefix is a whole segment");
		assert.deepEqual(sw.fetched, ["/x/acme.polls/next", "/x/acme.polls/vote", "/w/pi/f"], "the network's answers");
	});

	it("an app page asked for from elsewhere goes under it once the app started; a plugin's page never", async () => {
		const elsewhere = [undefined, "https://other.test/post", "/_pi-roam/sign-in/owner/"];
		for (const from of elsewhere) assert.equal(await sentTo("/w/pi/f", from), undefined, `no app yet: ${from}`);
		await opened("/pwa/");
		for (const from of elsewhere)
			assert.equal(await sentTo("/w/pi/f?a=b", from), "307 /pwa/w/pi/f?a=b", `opens the app: ${from}`);
		assert.equal(
			sw.fetch(navigation("/x/acme.polls/")).answer,
			undefined,
			"a plugin's own app starts outside the prefix",
		);
		assert.equal(await sentTo("/x/acme.polls/", "https://other.test/post"), undefined);
	});

	it("a storage that fails keeps no page from loading", async () => {
		sw.caches.has = async () => {
			throw new Error("no caches");
		};
		assert.match(await (await opened("/w/pi/f")).text(), /base\.v1\.js/);
	});
});

describe("every other browser", () => {
	it("has no load go another way for the prefix, whoever makes it", async () => {
		serving("v1");
		await opened("/");
		for (const from of ["", "/", "/x/acme.polls/", "/pwa/", "/pwa/x/acme.polls/", "https://other.test/"])
			for (const path of ["/x/acme.polls/", "/pwa", "/pwa/", "/pwa/w/pi/f", "/pwa/x/acme.polls/", "/_pi-roam/a"]) {
				assert.equal(sw.fetch(navigation(path), from).answer, undefined, `${path} by ${from} is the network's`);
				assert.equal(sw.fetch({ ...navigation(path), method: "POST" }, from).answer, undefined);
			}
		for (const from of ["", "/", "/pwa/", "https://other.test/"]) {
			const { answer } = sw.fetch(navigation("/w/pi/f"), from);
			assert.equal((await answer)?.status, 200, "no Android, no app to open");
		}
		assert.equal(await sw.caches.has("pi-roam-app-started"), false);
	});
});

describe("what is kept", () => {
	it("only an app page is kept: not a page without a base bundle, not an error", async () => {
		sw.answer("/", () => new Response("<!doctype html><p>Sign in</p>", { headers: { "Content-Type": "text/html" } }));
		await opened("/");
		assert.equal(await sw.shell(), undefined, "a page naming no base bundle is not kept");
		sw.answer(
			"/",
			() => new Response(appPage("v1")().body, { status: 503, headers: { "Content-Type": "text/html" } }),
		);
		await opened("/");
		assert.equal(await sw.shell(), undefined, "an error is not kept");
		sw.answer("/", () => new Response(appPage("v1")().body, { headers: { "Content-Type": "text/plain" } }));
		await opened("/");
		assert.equal(await sw.shell(), undefined, "a non-HTML answer is not kept");
		sw.answer("/", () => typed(appPage("v1")(), "cors"));
		await opened("/");
		assert.equal(await sw.shell(), undefined, "an answer other than basic is not kept");
		serving("v1");
		await opened("/");
		assert.match((await sw.shell()) ?? "", /base\.v1\.js/, "the app page is kept");
	});

	it("keeping a page keeps the files it names in its version's cache, each fetched once", async () => {
		const names = ["/fonts/elanor/niphra-sans.css", "/_chord/web/base.v1.css"];
		serving("v1", names);
		await opened("/");
		assert.deepEqual(
			keptIn(sw, "pi-roam-app-bundle-v1"),
			["/_chord/web/base.v1.css", "/_chord/web/base.v1.js", "/_chord/web/plugins.pv1.js"],
			"the page's files kept in its version's cache",
		);
		const before = sw.fetched.length;
		await opened("/w/pi/f");
		assert.deepEqual(sw.fetched.slice(before), ["/w/pi/f"], "a kept file is not fetched again");
	});
});

describe("the web surface's files", () => {
	it("come from the cache first; a miss is fetched and kept; the base hash is the network's", async () => {
		serving("v1");
		await sw.install();
		const before = sw.fetched.length;
		const kept = sw.fetch(subresource("/_chord/web/base.v1.js"));
		assert.equal(await (await kept.answer!).text(), "/* /_chord/web/base.v1.js */");
		assert.deepEqual(sw.fetched.slice(before), [], "the kept file, no network");
		sw.answer("/_chord/web/plugin/notes.abc.js", file("notes"));
		const missed = sw.fetch(subresource("/_chord/web/plugin/notes.abc.js"));
		assert.equal(await (await missed.answer!).text(), "notes");
		await missed.done;
		assert.ok(keptIn(sw, "pi-roam-app-bundle-v1")?.includes("/_chord/web/plugin/notes.abc.js"), "the miss is kept");
		sw.fail("/_chord/web/plugin/notes.abc.js");
		assert.equal(await (await sw.fetch(subresource("/_chord/web/plugin/notes.abc.js")).answer!).text(), "notes");
		assert.equal(
			sw.fetch(subresource("/_chord/web/base")).answer,
			undefined,
			"the server's base hash goes to the network",
		);
	});

	it("the caches of the newest two versions stay", async () => {
		for (const version of ["v1", "v2", "v3"]) {
			serving(version);
			await opened("/");
		}
		const bundles = (await sw.caches.keys()).filter((name) => name.startsWith("pi-roam-app-bundle-"));
		assert.deepEqual(
			bundles,
			["pi-roam-app-bundle-v2", "pi-roam-app-bundle-v3"],
			"the newest two versions' caches stay",
		);
		serving("v2");
		await opened("/");
		assert.deepEqual(
			(await sw.caches.keys()).filter((name) => name.startsWith("pi-roam-app-bundle-")),
			["pi-roam-app-bundle-v2", "pi-roam-app-bundle-v3"],
			"an older version back keeps its cache and the newest other",
		);
	});
});

describe("the page's own stylesheets and fonts (Pi Roam only)", () => {
	it("come from the network, the last copy kept; that copy when the network fails", async () => {
		const font = "/fonts/elanor/files/NiphraSans-latin.woff2";
		sw.answer(font, file("font v1", "font/woff2"));
		await sw.fetch(subresource(font, "font")).done;
		sw.answer(font, file("font v2", "font/woff2"));
		const fresh = sw.fetch(subresource(font, "font"));
		assert.equal(await (await fresh.answer!).text(), "font v2", "the network's first");
		await fresh.done;
		sw.fail(font);
		assert.equal(
			await (await sw.fetch(subresource(font, "font")).answer!).text(),
			"font v2",
			"the last copy offline",
		);
		sw.fail("/tokens.css");
		assert.equal(
			(await sw.fetch(subresource("/tokens.css", "style")).answer!).type,
			"error",
			"one never kept is a network error, as without the worker",
		);
	});

	it("the tokens' newest version replaces the one before, and answers offline for any", async () => {
		// Their address says what is in them (`?v=`): a page after an update asks for another.
		sw.answer("/tokens.css", file(":root { --ink: blue }", "text/css"));
		await sw.fetch(subresource("/tokens.css?v=1", "style")).done;
		sw.answer("/tokens.css", file(":root { --ink: green }", "text/css"));
		await sw.fetch(subresource("/tokens.css?v=2", "style")).done;
		const kept = await (await sw.caches.open("pi-roam-app-shell")).keys("/tokens.css", { ignoreSearch: true });
		assert.deepEqual(
			kept.map(({ url }) => new URL(url).search),
			["?v=2"],
			"one version kept",
		);
		sw.fail("/tokens.css");
		assert.equal(
			await (await sw.fetch(subresource("/tokens.css?v=3", "style")).answer!).text(),
			":root { --ink: green }",
			"offline, the last version rather than none",
		);
	});

	it("an old page's plain tokens never replace the versioned ones offline", async () => {
		const plain = subresource("/tokens.css", "style");
		const current = subresource("/tokens.css?v=2", "style");
		const held = sw.hold("/tokens.css");
		const old = sw.fetch(plain);
		sw.answer("/tokens.css", file(":root { --ink: green }", "text/css"));
		await sw.fetch(current).done;
		// The browser can still answer the old page with yesterday's colours.
		held.release(file(":root { --ink: blue }", "text/css")());
		assert.equal(await (await old.answer!).text(), ":root { --ink: blue }", "the old page gets its answer");
		await old.done;
		const shell = await sw.caches.open("pi-roam-app-shell");
		assert.equal(await shell.match(plain), undefined, "no plain copy beside the versioned one");

		sw.fail("/tokens.css");
		for (const request of [current, plain]) {
			assert.equal(
				await (await sw.fetch(request).answer!).text(),
				":root { --ink: green }",
				"the versioned colours offline",
			);
		}
	});

	it("a failed write of the copy changes no answer", async () => {
		sw.answer("/tokens.css", file(":root { --ink: blue }", "text/css"));
		await sw.fetch(subresource("/tokens.css", "style")).done;
		(await sw.caches.open("pi-roam-app-shell")).put = async () => {
			throw new DOMException("storage quota exceeded", "QuotaExceededError");
		};
		sw.answer("/tokens.css", file(":root { --ink: green }", "text/css"));
		const answer = sw.fetch(subresource("/tokens.css", "style")).answer!;
		assert.equal(
			await answer.then((response) => response.text(), String),
			":root { --ink: green }",
			"the network's answer despite a full cache",
		);
	});
});

describe("install and activate", () => {
	it("install keeps the page at once, with its files", async () => {
		serving("v1");
		await sw.install();
		assert.match((await sw.shell()) ?? "", /base\.v1\.js/, "the page kept at the install");
		assert.ok(
			keptIn(sw, "pi-roam-app-bundle-v1")?.includes("/_chord/web/base.v1.js"),
			"the page's files kept at the install",
		);
	});

	it("install keeps the stylesheets the page links, so one visit starts offline with them", async () => {
		serving("v1", ["/fonts/elanor/niphra-sans.css"]);
		sw.answer("/fonts/elanor/niphra-sans.css", file("@font-face {}", "text/css"));
		await sw.install();
		sw.fail("/tokens.css");
		sw.fail("/fonts/elanor/niphra-sans.css");
		assert.equal(
			await (await sw.fetch(subresource("/tokens.css", "style")).answer!).text(),
			":root {}",
			"the tokens kept at the install",
		);
		assert.equal(
			await (await sw.fetch(subresource("/fonts/elanor/niphra-sans.css", "style")).answer!).text(),
			"@font-face {}",
			"the font stylesheet kept at the install",
		);
	});

	it("install still waits for the page's files when a stylesheet fails", async () => {
		const base = "/_chord/web/base.a.js";
		sw.answer("/", appPage("a"));
		sw.answer("/_chord/web/plugins.pa.js", file("plugins"));
		sw.fail("/tokens.css");
		const held = sw.hold(base);
		let done = false;
		const installed = sw.install().then(() => {
			done = true;
		});
		while (!sw.fetched.includes(base)) await turn();
		await turn();
		const endedBeforeBase = done;
		held.release(file("healthy base")());
		await installed;
		assert.equal(endedBeforeBase, false, "install wait was released while its base fetch was still in progress");
	});

	it("install still waits for every stylesheet when another one fails", async () => {
		const sheet = "/fonts/elanor/niphra-sans.css";
		sw.answer("/", appPage("a", [sheet]));
		sw.answer("/_chord/web/base.a.js", file("healthy base"));
		sw.answer("/_chord/web/plugins.pa.js", file("plugins"));
		sw.fail("/tokens.css");
		const held = sw.hold(sheet);
		let done = false;
		const installed = sw.install().then(() => {
			done = true;
		});
		while (!sw.fetched.includes(sheet) || !(await sw.caches.match("/_chord/web/base.a.js"))) await turn();
		await turn();
		const endedBeforeSheet = done;
		held.release(file("healthy sheet", "text/css")());
		await installed;
		assert.equal(
			endedBeforeSheet,
			false,
			"install wait was released while another linked stylesheet was still in progress",
		);
	});

	it("install still waits for a stylesheet when the page's files fail", async () => {
		const base = "/_chord/web/base.a.js";
		sw.answer("/", appPage("a"));
		sw.answer("/_chord/web/plugins.pa.js", file("plugins"));
		sw.fail(base);
		const held = sw.hold("/tokens.css");
		let done = false;
		const installed = sw.install().then(() => {
			done = true;
		});
		while (!sw.fetched.includes(base) || !sw.fetched.includes("/tokens.css")) await turn();
		await turn();
		const endedBeforeSheet = done;
		held.release(file("healthy sheet", "text/css")());
		await installed;
		assert.equal(endedBeforeSheet, false, "install wait was released before the stylesheet settled");
	});

	it("install asks to take over at once", async () => {
		await sw.install();
		assert.equal(sw.skippedWaiting(), true, "the new worker skips waiting");
	});

	it("install with the network down keeps nothing and fails nothing", async () => {
		sw.fail("/");
		await sw.install();
		assert.equal(await sw.shell(), undefined, "nothing kept");
	});

	it("activate claims the open pages", async () => {
		assert.equal(await sw.activate(), true, "the open pages claimed");
	});

	it("activate drops the caches kept under the development name, and only those", async () => {
		serving("v1");
		await sw.install();
		await (await sw.caches.open("p4-app-shell")).put("/", appPage("v0")());
		await sw.caches.open("p4-app-bundle-v0");
		await sw.caches.open("another-app");
		await sw.activate();
		assert.deepEqual(
			(await sw.caches.keys()).sort(),
			["another-app", "pi-roam-app-bundle-v1", "pi-roam-app-shell"],
			"the old caches gone, the current ones and another app's kept",
		);
	});
});
