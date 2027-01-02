// Pi Roam's service worker: the app starts
// without the network, or before it answers (a cold start of the home-screen app, a slow connection). It keeps only the
// app itself, never data (Pi Roam keeps none on the device: everything a page shows comes over its link):
//
// - the page (`/`, `/-/…`, `/w/<id>/…`, `/at/w/<id>/…`: `src/api/v1/web/route.ts`; one shell for all of them; the modal
//   route   rides in the query, which no rule here reads):   from the network first, the last one kept when the network
//   fails or has not answered within PAGE_WAIT. Only an   app page is kept (it names its base bundle), never a sign-in
//   page or an error. A kept page with older code is   replaced by the page's own version check, as always.
// - the web surface's files (`/_chord/web/…`: the base bundle, the combined plugins file, plugin scripts, stylesheets and
//   assets): named by their content, so a kept file is never stale; from the cache first. The files of the newest two
//   base versions are kept. Not `/_chord/web/base`, the server's current base hash, which an outdated page asks.
// - the page's own stylesheets and fonts (`/tokens.css?v=…`, `/fonts/…`): from the network, the last copy
//   kept in the shell cache for when the network fails. The install keeps the stylesheets the page links
//   (each settled on its own, beside the page's files), so one visit starts offline with its colours and layout; a font
//   file is kept once a page loaded it through the worker (from the second load on).
// - on Android, where the installed app lives under a prefix (`src/api/v1/shared/app-prefix.ts`): the page under it as at
//   its own address, and a top-level load that would leave it sent on under it (`takenForApp`).
// - everything else (the base hash, the WebSocket, uploads, routes): the network, untouched.
//
// Pi Roam serves no source modules either: every file of the web bundle it keeps is content-named, and the page is
// never preferred to the network. Served as an attachment (`src/installable.ts`): Chord's inline files carry a
// `sandbox` CSP, under which a worker would have no caches.

// Pi Roam's own caches, beside any other app of the origin.
const PREFIX = "pi-roam-app-";
// The caches Pi Roam kept under its development name, which only activate drops (`keepPage` drops its own prefix's).
const OLD_PREFIX = "p4-app-";
const SHELL = `${PREFIX}shell`;
const BUNDLE = "/_chord/web/";
/** The server's current base hash: always the network's. */
const BASE = "/_chord/web/base";
// The installed app's prefix on Android, which the server takes off an app page's path and a plugin's.
const APP = "/pwa";
// Whether the installed app lives there in this browser. In every other one the worker takes what it took before.
const hasPrefix = () => /Android.* Chrome\//.test(self.navigator.userAgent);
// An empty cache, there once the app started in this browser.
const APP_STARTED = `${PREFIX}started`;
const PAGE_WAIT = 3000;
const VERSIONS = 2;

/**
 * An app page path: the root, home's piece, a workspace's path, a target's arrival address (route.ts's `routeOf` up to a workspace's path, its empty segments dropped;
 * `test/service-worker.test.ts` holds the two side by side).
 */
const isPage = (path) => /^\/(?:-(?:\/.*)?|w\/+[^/].*|at\/+w\/+[^/].*)?$/.test(path);
// Pi Roam's page names its version by its base bundle's file (Chord's content-named `base.<hash>.js`), not an
// attribute.
const versionOf = (html) => /src="\/_chord\/web\/base\.([^"/]+)\.js"/.exec(html)?.[1];
const bundleCache = (version) => `${PREFIX}bundle-${version}`;
// The page links stable stylesheets and fonts outside the bundle.
const isPageStyle = (path) => path === "/tokens.css" || path.startsWith("/fonts/");

/** The bundle version of the kept page, whose cache new bundle files go into. */
async function keptVersion() {
	const page = await (await caches.open(SHELL)).match("/");
	return page ? versionOf(await page.text()) : undefined;
}

/**
 * Keeps `response` (a fresh app page) as the shell, fetches the bundle files it names into its version's cache, and
 * drops the caches of older versions.
 */
async function keepPage(response) {
	const html = await response.clone().text();
	const version = versionOf(html);
	if (!version) return;
	await (await caches.open(SHELL)).put("/", response.clone());
	const cache = await caches.open(bundleCache(version));
	const files = [...html.matchAll(/(?:src|href)="(\/_chord\/web\/[^"]+)"/g)].map((match) => match[1]);
	await Promise.all(
		files.map(async (file) => {
			if (await cache.match(file)) return;
			const fetched = await fetch(file, { credentials: "same-origin" });
			if (fetched.ok) await cache.put(file, fetched);
		}),
	);
	const bundles = (await caches.keys()).filter((name) => name.startsWith(`${PREFIX}bundle-`));
	// Newest last in creation order; this version stays whatever its place.
	const old = bundles.filter((name) => name !== bundleCache(version)).slice(0, -(VERSIONS - 1) || undefined);
	await Promise.all(old.map((name) => caches.delete(name)));
}

const isAppPage = (response) =>
	response.ok && response.type === "basic" && (response.headers.get("Content-Type") ?? "").startsWith("text/html");

async function page(event) {
	const request = event.request;
	const network = fetch(request).then(async (response) => {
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
		// Slow: the kept page if there is one; the network still updates it.
		return (await kept()) ?? (await network);
	} catch {
		return (await kept()) ?? Response.error();
	}
}

async function bundleFile(request) {
	const hit = await caches.match(request);
	if (hit) return hit;
	const response = await fetch(request);
	if (response.ok) {
		const version = await keptVersion();
		if (version) await (await caches.open(bundleCache(version))).put(request, response.clone());
	}
	return response;
}

// A page stylesheet or font (`isPageStyle`): the network's, its last copy kept in the shell cache (a failed write changes no
// answer); that copy when the network fails.
async function pageStyle(request) {
	let response;
	try {
		response = await fetch(request);
	} catch {
		// Another version of it (`?v=`, the tokens') is better than none.
		return (await (await caches.open(SHELL)).match(request, { ignoreSearch: true })) ?? Response.error();
	}
	if (response.ok) await keepStyle(request, response.clone()).catch(() => {});
	return response;
}

// Keeps `response` (a page stylesheet or font) as the shell cache's last copy of `request`.
// Its versions before (`?v=`) go once it is kept.
async function keepStyle(request, response) {
	const shell = await caches.open(SHELL);
	await shell.put(request, response);
	const address = new URL(typeof request === "string" ? request : request.url, self.location.href);
	const kept = await shell.keys(request, { ignoreSearch: true });
	// An old page can still get yesterday's /tokens.css from the browser. Keep the last
	// versioned copy in cache order even when the plain one came in after it.
	const versioned =
		address.pathname === "/tokens.css" ? kept.findLast(({ url }) => new URL(url).searchParams.has("v")) : undefined;
	const keep = versioned?.url ?? address.href;
	await Promise.all(kept.filter(({ url }) => url !== keep).map((old) => shell.delete(old)));
}

// The stylesheets an app page links outside the bundle (the first page loads them before the worker
// controls it), kept with the install; each settles on its own, so a failed one never ends the install's wait for the
// rest.
async function keepStyles(response) {
	const html = await response.clone().text();
	const styles = [...html.matchAll(/href="(\/tokens\.css(?:\?v=\w+)?|\/fonts\/[^"]+)"/g)].map((match) => match[1]);
	await Promise.allSettled(
		styles.map(async (style) => {
			const fetched = await fetch(style, { credentials: "same-origin" });
			if (fetched.ok) await keepStyle(style, fetched);
		}),
	);
}

self.addEventListener("install", (event) => {
	self.skipWaiting();
	// The first install keeps the app at once, so the very next start works without the network.
	event.waitUntil(
		fetch("/", { credentials: "same-origin" })
			// The page's stylesheets too (`keepStyles`), settled apart, so a failed one never ends the wait
			// for the page's own files.
			.then((response) =>
				isAppPage(response) ? Promise.allSettled([keepPage(response), keepStyles(response)]) : undefined,
			)
			.catch(() => {}),
	);
});

// The caches of a worker from before the rename (`OLD_PREFIX`), which nothing else would ever drop.
async function dropOldCaches() {
	const old = (await caches.keys()).filter((name) => name.startsWith(OLD_PREFIX));
	await Promise.all(old.map((name) => caches.delete(name)));
}

self.addEventListener("activate", (event) => event.waitUntil(Promise.all([self.clients.claim(), dropOldCaches()])));

/** Whether `path` lies under the installed app's prefix. */
const isInApp = (path) => path === APP || path.startsWith(`${APP}/`);

/**
 * Takes the top-level loads the installed app's prefix is about, answering whether `event` is one. An app page under the
 * prefix is the page's. One outside it, and a plugin's page asked for by a page, may belong under it (`loadForApp`).
 */
function takenForApp(event) {
	const { clientId, request } = event;
	const url = new URL(request.url);
	if (request.mode !== "navigate" || request.destination !== "document" || url.origin !== self.location.origin)
		return false;
	const isApp = isInApp(url.pathname);
	const isPageLoad = request.method === "GET" && isPage(isApp ? url.pathname.slice(APP.length) || "/" : url.pathname);
	if (isApp && isPageLoad) {
		// Android's `start_url`.
		if (url.pathname === `${APP}/`) event.waitUntil(caches.open(APP_STARTED));
		event.respondWith(page(event));
		return true;
	}
	if (isApp || !(isPageLoad || (clientId !== "" && url.pathname.startsWith("/x/")))) return false;
	event.respondWith(loadForApp(event, url, isPageLoad));
	return true;
}

// A load outside the prefix. The app's window shows a browser's bar for one outside its scope, so a load made by a page
// under the prefix (a plugin's page following an absolute link, sending a form, setting `location`) goes on under it. An
// app page asked for from elsewhere (a link in another app, whose tab may show another site, or the end of a sign-in,
// whose pages have no address under the prefix) does once the app started here: Chrome opens the app for a redirect into its scope, and in a
// tab the page takes the prefix off again. 307 keeps the method and the body.
async function loadForApp(event, url, isPageLoad) {
	const from = event.clientId === "" ? undefined : await self.clients.get(event.clientId);
	const at = from && new URL(from.url).pathname;
	const isForApp =
		at === undefined || at.startsWith("/_")
			? isPageLoad && (await caches.has(APP_STARTED).catch(() => false))
			: isInApp(at);
	if (isForApp) return Response.redirect(new URL(`${APP}${url.pathname}${url.search}`, url), 307);
	return isPageLoad ? page(event) : fetch(event.request);
}

self.addEventListener("fetch", (event) => {
	const request = event.request;
	if (hasPrefix() && takenForApp(event)) return;
	if (request.method !== "GET") return;
	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;
	if (request.mode === "navigate" && request.destination === "document" && isPage(url.pathname))
		event.respondWith(page(event));
	else if (url.pathname.startsWith(BUNDLE) && url.pathname !== BASE) event.respondWith(bundleFile(request));
	else if (isPageStyle(url.pathname)) event.respondWith(pageStyle(request));
});
