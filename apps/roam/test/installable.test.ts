// The installable app (`src/installable.ts`): its files served to anyone, signed in or not (a home screen fetches
// them without the page's sign-in), each with its type and how long a browser keeps it (the worker always checked);
// the manifest naming the app and icons that load; the page's head naming the manifest, the icons and the bar's
// colours; the page's CSP letting it load the manifest and register the worker; the page naming its base bundle as
// the worker reads its version (`src="/_chord/web/base.<hash>.js"`).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { APP_PREFIX } from "../src/api/v1/shared/app-prefix.ts";

describe("the installable app", () => {
	let t: TestServer;
	before(async () => {
		t = await testServer({}, context);
	});
	after(() => t.close(context));

	/** `path` fetched without a sign-in. */
	const get = (path: string) => fetch(`http://127.0.0.1:${t.port}${path}`);

	it("serves its files to anyone, each with its type and Cache-Control", async () => {
		const expected: readonly (readonly [string, string, string])[] = [
			["/manifest.webmanifest", "application/manifest+json", "public, max-age=86400"],
			["/manifest-android.webmanifest", "application/manifest+json", "public, max-age=86400"],
			["/icons/favicon.svg", "image/svg+xml", "public, max-age=86400"],
			["/icons/apple-touch-icon.png", "image/png", "public, max-age=86400"],
			["/icons/icon-192.png", "image/png", "public, max-age=86400"],
			["/icons/icon-512.png", "image/png", "public, max-age=86400"],
			["/apple-touch-icon.png", "image/png", "public, max-age=86400"],
			["/apple-touch-icon-precomposed.png", "image/png", "public, max-age=86400"],
			["/sw.js", "text/javascript; charset=utf-8", "no-cache"],
		];
		for (const [path, type, cache] of expected) {
			const response = await get(path);
			assert.equal(response.status, 200, path);
			assert.equal(response.headers.get("content-type"), type, path);
			assert.equal(response.headers.get("cache-control"), cache, path);
			assert.ok((await response.arrayBuffer()).byteLength > 0, path);
		}
		const worker = await get("/sw.js");
		assert.match(await worker.text(), /addEventListener\("fetch"/, "the worker's script");
		// Under a `sandbox` CSP (Chord's inline files) the worker would run in an opaque origin: no caches.
		assert.doesNotMatch(
			worker.headers.get("content-security-policy") ?? "",
			/sandbox/,
			"the worker is served without a sandbox",
		);
	});

	it("serves the page's and the plugins' paths under the installed app's prefix too, and nothing else", async () => {
		const page = await (await get("/w/pi")).text();
		const isPage = async (path: string) => {
			const response = await get(path);
			const html = await response.text();
			return (
				response.status === 200 && html.replaceAll(/nonce="[^"]*"/g, "") === page.replaceAll(/nonce="[^"]*"/g, "")
			);
		};
		for (const path of ["", "/", "/-/x", "/w/pi", "/at/w/pi"]) assert.ok(await isPage(APP_PREFIX + path), path);
		// An address the page finds nothing at: each has one address of its own, where its route answers.
		for (const path of [
			"/_pi-roam/invite/",
			"/_pi-roam/sign-in/owner/",
			"/%5Fpi-roam/invite/",
			"/%255Fpi-roam/invite/",
			"/_PI-ROAM/invite/",
			"//_pi-roam/invite/",
			"/x/../_pi-roam/invite/",
			"/x/%2e%2e/%5Fpi-roam/invite/",
			"/_p4/invite/",
			"/_p4/sign-in/owner/",
			"/%78/acme.polls/",
			"/icons/icon-192.png",
			"/sw.js",
			"/_chord/web/base",
		])
			assert.ok(await isPage(APP_PREFIX + path), `${path} reaches no route there`);
		const invite = await (await get("/_pi-roam/invite/")).text();
		assert.ok(invite.includes("<form id=join"), "the invite page at its own address");
		for (const path of ["/_pi-roam/invite/", "/_pi-roam/sign-out", "/_p4/sign-in/owner/"]) {
			const posted = await fetch(`http://127.0.0.1:${t.port}${APP_PREFIX}${path}`, { method: "POST", body: "{}" });
			assert.equal(posted.status, 404, `no post reaches ${path} there`);
		}
	});

	it("gives Android the same app under the prefix, and everybody else the whole Pi", async () => {
		const read = async (path: string) => (await get(path)).json();
		const everywhere = await read("/manifest.webmanifest");
		const android = await read("/manifest-android.webmanifest");
		assert.deepEqual([everywhere.start_url, everywhere.scope], ["/", "/"]);
		assert.deepEqual(android, { ...everywhere, start_url: `${APP_PREFIX}/`, scope: `${APP_PREFIX}/` });
		assert.equal(android.id, "/", "one app: a phone that has it updates it");
	});

	it("names the app in its manifest, with icons that load at their sizes", async () => {
		const manifest = (await (await get("/manifest.webmanifest")).json()) as {
			name: string;
			start_url: string;
			display: string;
			icons: { src: string; sizes: string; type: string; purpose: string }[];
		};
		assert.equal(manifest.name, "Pi Roam");
		assert.equal(manifest.start_url, "/");
		assert.equal(manifest.display, "standalone");
		assert.deepEqual(
			manifest.icons.map((icon) => icon.purpose),
			["any", "any", "maskable"],
		);
		for (const icon of manifest.icons) {
			const response = await get(icon.src);
			assert.equal(response.headers.get("content-type"), icon.type, icon.src);
			// A PNG's width and height: big-endian at bytes 16 and 20 (its IHDR chunk).
			const png = Buffer.from(await response.arrayBuffer());
			assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, icon.sizes, icon.src);
		}
	});

	it("names the manifest, the icons and the bar's colours in the page's head", async () => {
		const html = await (await get("/")).text();
		const head = html.slice(0, html.indexOf("</head>"));
		for (const tag of [
			'<link rel="manifest" href="/manifest.webmanifest?v=3">',
			'<link rel="icon" href="/icons/favicon.svg" type="image/svg+xml">',
			'<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">',
			'<meta name="color-scheme" content="light dark">',
			'<meta name="theme-color" media="(prefers-color-scheme: light)" content="#fcfcfc">',
			'<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#1b1b1b">',
			'<meta name="apple-mobile-web-app-title" content="Pi Roam">',
		])
			assert.ok(head.includes(tag), tag);
		assert.match(
			head,
			/src="\/_chord\/web\/base\.[^"/]+\.js"/,
			"the base bundle, by which the worker keeps the page",
		);
	});

	it("lets the page load its manifest and register its worker", async () => {
		const policy = (await get("/w/pi")).headers.get("content-security-policy") ?? "";
		const directives = new Map(
			policy.split("; ").map((directive) => [directive.split(" ")[0], directive.split(" ").slice(1)]),
		);
		assert.deepEqual(directives.get("manifest-src"), ["'self'"], "the page may load its manifest");
		assert.deepEqual(directives.get("worker-src"), ["'self'"], "the page may register its worker");
	});
});
