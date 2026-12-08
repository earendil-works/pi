// The installable app (target-api §21, "The chrome"): what makes p4's page an app a phone or a desktop adds to its home
// screen and starts without the network. The files in `src/web/public/` (the web manifest, the Pi mark's icons, the
// service worker), served by the base to anyone: a home screen fetches them without the page's sign-in (Chrome fetches
// the manifest without credentials, iOS the touch icon on its own), and a sign-in page in place of an image leaves a
// screenshot or a letter as the icon; they hold nothing private. Then the page head's tags naming them, and the CSP
// directives that let the page load the manifest and register the worker (Chord's baseline is `default-src 'none'`,
// its scripts only the web surface's files).

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ROOT } from "./install.ts";
import type { PageAsset } from "./server.ts";

/** Where the installable app's files are, in a checkout and in a release (`src/web` ships as source). */
const PUBLIC = join(ROOT, "src", "web", "public");

/**
 * How long a browser keeps the page's stable files (the fonts, the tokens, the manifest, the icons): a day; they change
 * only with an update of p4, and a changed icon shows after that.
 */
export const A_DAY = "public, max-age=86400";

/** A file of `PUBLIC` served at `path`, as `asset` says. */
type InstallableFile = { readonly path: string; readonly file: string; readonly asset: Omit<PageAsset, "bytes"> };

/** The manifest and the icons: shown inline (with Chord's `sandbox` CSP), kept a day. */
const shown = (path: string, file: string, mime: string): InstallableFile => ({
	path,
	file,
	asset: { mime, cacheControl: A_DAY, disposition: "inline" },
});

/** The installable app's files. */
const FILES: readonly InstallableFile[] = [
	shown("/manifest.webmanifest", "manifest.webmanifest", "application/manifest+json"),
	shown("/icons/favicon.svg", "icons/favicon.svg", "image/svg+xml"),
	shown("/icons/apple-touch-icon.png", "icons/apple-touch-icon.png", "image/png"),
	shown("/icons/icon-192.png", "icons/icon-192.png", "image/png"),
	shown("/icons/icon-512.png", "icons/icon-512.png", "image/png"),
	// iOS asks for these at the root when a page names no touch icon (a sign-in link's page).
	shown("/apple-touch-icon.png", "icons/apple-touch-icon.png", "image/png"),
	shown("/apple-touch-icon-precomposed.png", "icons/apple-touch-icon.png", "image/png"),
	// The service worker: always checked for changes, so a new one applies with the next page. An attachment, never
	// inline: a worker under a `sandbox` CSP runs in an opaque origin, with no caches and no requests of its own origin.
	{
		path: "/sw.js",
		file: "sw.js",
		asset: { mime: "text/javascript; charset=utf-8", cacheControl: "no-cache", disposition: "attachment" },
	},
];

/** The installable app's files by path, read once (they change with an update of p4, which restarts the server). */
export async function installableFiles(): Promise<ReadonlyMap<string, PageAsset>> {
	const files = new Map<string, PageAsset>();
	for (const { path, file, asset } of FILES) files.set(path, { ...asset, bytes: await readFile(join(PUBLIC, file)) });
	return files;
}

/**
 * The page head's tags for the installable app: the manifest, the icons, the bar's colour by the system's scheme (the
 * `pi` brand's canvas, `--semantic-color-background-canvas`: graphite-25 light, graphite-900 dark), and its name on a
 * home screen.
 */
export const INSTALLABLE_HEAD: readonly string[] = [
	'<link rel="manifest" href="/manifest.webmanifest">',
	'<link rel="icon" href="/icons/favicon.svg" type="image/svg+xml">',
	'<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">',
	'<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f8f8f8">',
	'<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#161616">',
	'<meta name="apple-mobile-web-app-title" content="Pi">',
	'<meta name="mobile-web-app-capable" content="yes">',
	'<meta name="apple-mobile-web-app-capable" content="yes">',
];

/**
 * The CSP sources the installable app needs on the page: its manifest, and its service worker (`/sw.js`, outside the
 * web surface's script path). `worker-src 'self'` lets any script of this origin served with a JavaScript type run as a
 * worker (before, workers fell back to `script-src`: the web surface's files and the nonce): a CSP source can't name
 * one path without its origin, and registering one still takes a script the page runs.
 */
export const INSTALLABLE_CSP: Readonly<Record<string, readonly string[]>> = {
	"manifest-src": ["'self'"],
	"worker-src": ["'self'"],
};
