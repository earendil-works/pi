// p4's service worker (served at `/sw.js`, registered by the page's entry, `src/web/page.tsx`): the app starts without
// the network, or before it answers (a cold start of the home-screen app, a slow connection). It keeps only the app
// itself, never data (everything a page shows comes over its link):
//
// - the page at an app address (`/`, `/me`, `/-/…`, `/w/…`: `src/api/v1/route.ts`; the same page at every one): from
//   the network first, the kept one when the network fails or has not answered within PAGE_WAIT. Only an app page is
//   kept (a 200 HTML page naming its base bundle), never a sign-in link's page or an error. A kept page with older code
//   is replaced by the page's own check of the base hash, as always.
// - the web surface's files (`/_chord/web/…`: the base bundle, the combined plugins file, plugin scripts, stylesheets
//   and assets): named by their content, so a kept file is never stale; from the cache first. The files of the newest
//   two base versions are kept. Not `/_chord/web/base`, the server's current base hash, which an outdated page asks.
// - the page's own stylesheets and fonts (`/tokens.css`, `/fonts/…`): not named by their content (they change with an
//   update of p4), so from the network first, each answer kept with the page's version; the kept copy when the network
//   fails, so an offline start keeps its look after the browser's own cache of them expired.
// - everything else (non-GET requests, other origins, the WebSocket, sign-in and plugin routes, the base hash, the
//   installable app's files): the network, untouched.

const PREFIX = "p4-app-";
const SHELL = `${PREFIX}shell`;
const BUNDLES = `${PREFIX}bundle-`;
const WEB = "/_chord/web/";
/** The server's current base hash: always the network's. */
const BASE = "/_chord/web/base";
const PAGE_WAIT = 3000;
const VERSIONS = 2;

/** An app address: the root, the person's own page, home's piece, a workspace's path (`route.ts`'s `routeOf`). */
const isPage = (path) => /^\/(?:(?:-|w)(?:\/.*)?|me)?$/.test(path);
/** The page's own stylesheets and the fonts they name (`PAGE_STYLESHEETS`, `pageAssets` in `src/server.ts`). */
const isPageStyle = (path) => path === "/tokens.css" || path.startsWith("/fonts/");
/** A page's version: the hash of the base bundle it loads, Chord's content-named `base.<hash>.js`. */
const versionOf = (html) => /src="\/_chord\/web\/base\.([^"/]+)\.js"/.exec(html)?.[1];
const bundleCache = (version) => `${BUNDLES}${version}`;
/** The files a page names that are kept with it: the web surface's, and its own stylesheets. */
const NAMED = /(?:src|href)="(\/_chord\/web\/[^"]+|\/tokens\.css|\/fonts\/[^"]+)"/g;

/** The version of the kept page, whose cache the files fetched later go into. */
async function keptVersion() {
	const page = await (await caches.open(SHELL)).match("/");
	return page ? versionOf(await page.text()) : undefined;
}

/** Keeps `response` (a file the page loaded) in the kept page's version's cache, when a page is kept. */
async function keepFile(request, response) {
	const version = await keptVersion();
	if (version) await (await caches.open(bundleCache(version))).put(request, response);
}

const isAppPage = (response) => response.ok && (response.headers.get("Content-Type") ?? "").startsWith("text/html");

/**
 * Keeps `response` (a fresh app page) as the shell, fetches the files it names into its version's cache, and drops the
 * caches of all but the newest two versions.
 */
async function keepPage(response) {
	const html = await response.clone().text();
	const version = versionOf(html);
	if (!version) return;
	await (await caches.open(SHELL)).put("/", response.clone());
	const cache = await caches.open(bundleCache(version));
	const files = [...html.matchAll(NAMED)].map((match) => match[1]);
	await Promise.all(
		files.map(async (file) => {
			if (await cache.match(file)) return;
			const fetched = await fetch(file, { credentials: "same-origin" });
			if (fetched.ok) await cache.put(file, fetched);
		}),
	);
	const bundles = (await caches.keys()).filter((name) => name.startsWith(BUNDLES));
	// Oldest first (CacheStorage keeps creation order); this version stays wherever it is.
	const old = bundles.filter((name) => name !== bundleCache(version)).slice(0, -(VERSIONS - 1) || undefined);
	await Promise.all(old.map((name) => caches.delete(name)));
}

/** An app page: the network's, else (failed, or slower than PAGE_WAIT) the kept one. */
async function page(event) {
	const network = fetch(event.request).then(async (response) => {
		if (isAppPage(response)) await keepPage(response).catch(() => {});
		return response;
	});
	// When the kept page answers first, the worker stays alive until the network's page is kept too: the next start
	// gets the current version, instead of the kept one again whenever the network is slower than PAGE_WAIT.
	event.waitUntil(network.catch(() => {}));
	const kept = () => caches.open(SHELL).then((cache) => cache.match("/"));
	const waited = new Promise((resolve) => setTimeout(resolve, PAGE_WAIT, "waited"));
	try {
		const first = await Promise.race([network, waited]);
		if (first !== "waited") return first;
		return (await kept()) ?? (await network);
	} catch {
		return (await kept()) ?? Response.error();
	}
}

/** A web surface file: the kept one, else the network's, kept. */
async function webFile(event) {
	const hit = await caches.match(event.request);
	if (hit) return hit;
	const response = await fetch(event.request);
	if (response.ok) event.waitUntil(keepFile(event.request, response.clone()));
	return response;
}

/** A page stylesheet or font: the network's, kept; the kept one when the network fails. */
async function pageStyle(event) {
	try {
		const response = await fetch(event.request);
		if (response.ok) event.waitUntil(keepFile(event.request, response.clone()));
		return response;
	} catch {
		return (await caches.match(event.request)) ?? Response.error();
	}
}

self.addEventListener("install", (event) => {
	self.skipWaiting();
	// The first install keeps the app at once, so the very next start works without the network.
	event.waitUntil(
		fetch("/", { credentials: "same-origin" })
			.then((response) => (isAppPage(response) ? keepPage(response) : undefined))
			.catch(() => {}),
	);
});

self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
	const request = event.request;
	if (request.method !== "GET") return;
	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;
	if (request.mode === "navigate" && request.destination === "document" && isPage(url.pathname))
		event.respondWith(page(event));
	else if (url.pathname.startsWith(WEB) && url.pathname !== BASE) event.respondWith(webFile(event));
	else if (isPageStyle(url.pathname)) event.respondWith(pageStyle(event));
});
