// p4's service worker (`src/web/public/sw.js`), its rules case by case, the real script in a scope of its own
// (`test/worker-scope.ts`: in-memory caches, a network and a clock the case moves):
// - an app page comes from the network; the kept page answers when the network fails or is slower than 3 s, and the
//   network's page is still kept; with none kept a failure stays a network error;
// - every app address (`/`, `/me`, `/-/…`, `/w/…`) is a page; sign-in links, plugin routes, the installable files,
//   other paths, non-GET requests and other origins are the network's, untouched;
// - only an app page (200, HTML, naming its base bundle) is kept;
// - keeping a page keeps the files it names in its version's cache, each fetched once;
// - the web surface's files come from the cache first, a miss kept; the base hash is the network's;
// - the caches of the newest two versions stay;
// - the page's own stylesheets and fonts come from the network, kept; the kept copy when the network fails;
// - install keeps the page at once; activate claims the open pages.

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import { appPage, file, keptIn, navigation, subresource, type WorkerScope, workerScope } from "./worker-scope.ts";

let sw: WorkerScope;

beforeEach(() => {
	sw = workerScope();
});

/** The network serves the app page at every app address used here, at base version `version`. */
function serving(version: string, names: readonly string[] = []): void {
	for (const path of ["/", "/me", "/w/pi/team"]) sw.answer(path, appPage(version, names));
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

	it("every app address is a page; sign-in links, plugin routes and other paths are the network's", () => {
		for (const path of ["/", "/me", "/-", "/-/plugins", "/w/pi", "/w/pi/team/t/notes/settings"])
			assert.ok(sw.fetch(navigation(path)).answer !== undefined, `${path} is an app page`);
		for (const path of [
			"/_p4/sign-in/owner/",
			"/_p4/sign-out",
			"/x/acme.polls/export",
			"/sw.js",
			"/manifest.webmanifest",
			"/icons/icon-192.png",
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
		sw.answer("/", file("base.v1.js", "application/json"));
		await opened("/");
		assert.equal(await sw.shell(), undefined, "a non-HTML answer is not kept");
		serving("v1");
		await opened("/");
		assert.match((await sw.shell()) ?? "", /base\.v1\.js/, "the app page is kept");
	});

	it("keeping a page keeps the files it names in its version's cache, each fetched once", async () => {
		const names = ["/fonts/inter/index.css", "/_chord/web/base.v1.css"];
		serving("v1", names);
		await opened("/");
		assert.deepEqual(
			keptIn(sw, "p4-app-bundle-v1"),
			[
				"/_chord/web/base.v1.css",
				"/_chord/web/base.v1.js",
				"/_chord/web/plugins.pv1.js",
				"/fonts/inter/index.css",
				"/tokens.css",
			],
			"the page's files kept in its version's cache",
		);
		const before = sw.fetched.length;
		await opened("/me");
		assert.deepEqual(sw.fetched.slice(before), ["/me"], "a kept file is not fetched again");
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
		assert.ok(keptIn(sw, "p4-app-bundle-v1")?.includes("/_chord/web/plugin/notes.abc.js"), "the miss is kept");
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
		const bundles = (await sw.caches.keys()).filter((name) => name.startsWith("p4-app-bundle-"));
		assert.deepEqual(bundles, ["p4-app-bundle-v2", "p4-app-bundle-v3"], "the newest two versions' caches stay");
		serving("v2");
		await opened("/");
		assert.deepEqual(
			(await sw.caches.keys()).filter((name) => name.startsWith("p4-app-bundle-")),
			["p4-app-bundle-v2", "p4-app-bundle-v3"],
			"an older version back keeps its cache and the newest other",
		);
	});
});

describe("the page's own stylesheets and fonts", () => {
	it("come from the network, each kept; the kept copy when the network fails", async () => {
		serving("v1");
		await sw.install();
		const font = "/fonts/inter/files/inter-latin-wght-normal.woff2";
		sw.answer(font, file("font v1", "font/woff2"));
		const online = sw.fetch(subresource(font, "font"));
		assert.equal(await (await online.answer!).text(), "font v1");
		await online.done;
		sw.answer(font, file("font v2", "font/woff2"));
		const fresh = sw.fetch(subresource(font, "font"));
		assert.equal(await (await fresh.answer!).text(), "font v2", "the network's first");
		await fresh.done;
		sw.fail(font);
		sw.fail("/tokens.css");
		assert.equal(
			await (await sw.fetch(subresource(font, "font")).answer!).text(),
			"font v2",
			"the kept copy offline",
		);
		assert.equal(
			await (await sw.fetch(subresource("/tokens.css", "style")).answer!).text(),
			":root {}",
			"the kept tokens offline",
		);
	});

	it("one never kept is a network error offline", async () => {
		sw.fail("/fonts/elanor/commit-mono.css");
		assert.equal(
			(await sw.fetch(subresource("/fonts/elanor/commit-mono.css", "style")).answer!).type,
			"error",
			"a network error, as without the worker",
		);
	});
});

describe("install and activate", () => {
	it("install keeps the page at once, with its files", async () => {
		serving("v1");
		await sw.install();
		assert.match((await sw.shell()) ?? "", /base\.v1\.js/, "the page kept at the install");
		assert.ok(
			keptIn(sw, "p4-app-bundle-v1")?.includes("/_chord/web/base.v1.js"),
			"the page's files kept at the install",
		);
	});

	it("install with the network down keeps nothing and fails nothing", async () => {
		sw.fail("/");
		await sw.install();
		assert.equal(await sw.shell(), undefined, "nothing kept");
	});

	it("activate claims the open pages", async () => {
		assert.equal(await sw.activate(), true, "the open pages claimed");
	});
});
