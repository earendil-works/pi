// The link base's way back (`src/api/v1/web/links.ts`): `ownAddress` names the address a link's URL goes to,
// `useLinkHref`'s inverse, each case `{ name, url, base, expected }` (an arrival address, `/at/w/…`, as any address the
// router reads). On the page's own origin it is the path and query; under the link base what follows the base at a
// segment boundary (the base itself is `/`) and the query; the fragment is dropped. Anything else is no address of the
// page's: a URL elsewhere, one only starting like the base, one that does not parse, one that is not http(s) (`blob:`,
// `javascript:`), one whose address is not one local path (`//`, `//host/x`, `//host/w/pi`), and an address the router
// does not read (`/x/<plugin>/…`, `/_pi-roam/…`, `/fonts/…`, on the origin or under the base), but for a modal route
// over the page shown (`here`), whatever that page is (one at an address the router does not read too). A base that is
// a bare origin takes every path on it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ownAddress } from "../src/api/v1/web/links.ts";

/** The page's own origin. */
const ORIGIN = "http://pi.test:4100";

/** A framing host's link base, as the host bridge checks it: no trailing `/`. */
const BASE = "https://shell.test/pi/acme/p1";

/** The address the page is at, unless a case names another. */
const HERE = "/w/pi";

/**
 * One case: a link's URL, the link base (`null`: none), the address the page is at (`here`, by default `HERE`), the
 * address expected (`undefined`: the browser's).
 */
type Case = {
	readonly name: string;
	readonly url: string;
	readonly base: string | null;
	readonly here?: string;
	readonly expected: string | undefined;
};

const CASES: readonly Case[] = [
	{ name: "home on the origin", url: `${ORIGIN}/`, base: null, expected: "/" },
	{
		name: "an arrival address on the origin",
		url: `${ORIGIN}/at/w/s1?from=pi.coding.app`,
		base: null,
		expected: "/at/w/s1?from=pi.coding.app",
	},
	{
		name: "an arrival address under the base, a piece and a choice kept",
		url: `${BASE}/at/w/s1/-/~space/tasks?app=acme.herd.app`,
		base: BASE,
		expected: "/at/w/s1/-/~space/tasks?app=acme.herd.app",
	},
	{ name: "an arrival address no link writes", url: `${ORIGIN}/at/s1`, base: null, expected: undefined },
	{ name: "a path on the origin, a base given", url: `${ORIGIN}/w/pi`, base: BASE, expected: "/w/pi" },
	{
		name: "a path and query on the origin, the fragment dropped",
		url: `${ORIGIN}/w/pi/ws?app=pi.coding.app#top`,
		base: null,
		expected: "/w/pi/ws?app=pi.coding.app",
	},
	{
		name: "home's piece on the origin",
		url: `${ORIGIN}/-/~settings?app=pi.coding.app`,
		base: BASE,
		expected: "/-/~settings?app=pi.coding.app",
	},
	{ name: "the base is home", url: BASE, base: BASE, expected: "/" },
	{ name: "the base with its slash is home", url: `${BASE}/`, base: BASE, expected: "/" },
	{ name: "an address under the base, stripped", url: `${BASE}/w/pi`, base: BASE, expected: "/w/pi" },
	{
		name: "a path and query under the base, the fragment dropped",
		url: `${BASE}/w/pi/ws?app=pi.coding.app#x`,
		base: BASE,
		expected: "/w/pi/ws?app=pi.coding.app",
	},
	{
		name: "a query right after the base is home's",
		url: `${BASE}?app=pi.home.app`,
		base: BASE,
		expected: "/?app=pi.home.app",
	},
	{ name: "the base's first characters, no segment boundary", url: `${BASE}x/w/pi`, base: BASE, expected: undefined },
	{ name: "a path beside the base", url: "https://shell.test/pi/acme/w/pi", base: BASE, expected: undefined },
	{
		name: "the base's path under another scheme",
		url: "http://shell.test/pi/acme/p1/w/pi",
		base: BASE,
		expected: undefined,
	},
	{ name: "another origin", url: "https://other.example/w/pi", base: BASE, expected: undefined },
	{ name: "the base's URL with no base given", url: `${BASE}/w/pi`, base: null, expected: undefined },
	{ name: "another port", url: "http://pi.test:4101/w/pi", base: null, expected: undefined },
	{ name: "a URL that does not parse", url: "http://[not a host/w/pi", base: BASE, expected: undefined },
	{ name: "//host/x on the origin", url: `${ORIGIN}//host/x`, base: BASE, expected: undefined },
	{ name: "//host/x under the base", url: `${BASE}//host/x`, base: BASE, expected: undefined },
	// One the router would read as its own path (`/w/pi`) against an origin of its own: the guard's case.
	{ name: "//host/w/pi on the origin", url: `${ORIGIN}//host/w/pi`, base: BASE, expected: undefined },
	{ name: "//host/w/pi under the base", url: `${BASE}//host/w/pi`, base: BASE, expected: undefined },
	{ name: "// on the origin", url: `${ORIGIN}//`, base: BASE, expected: undefined },
	{ name: "// under the base", url: `${BASE}//`, base: BASE, expected: undefined },
	{ name: "a blob: URL of the origin", url: `blob:${ORIGIN}/w/pi`, base: BASE, expected: undefined },
	{ name: "a blob: URL of the origin naming //host", url: `blob:${ORIGIN}//host/x`, base: BASE, expected: undefined },
	{ name: "a javascript: URL", url: "javascript:void(0)", base: BASE, expected: undefined },
	{
		name: "a plugin's route on the origin",
		url: `${ORIGIN}/x/pi.markdown-documents/save`,
		base: BASE,
		expected: undefined,
	},
	{
		name: "a plugin's route under the base",
		url: `${BASE}/x/pi.markdown-documents/save`,
		base: BASE,
		expected: undefined,
	},
	{ name: "the base's route on the origin", url: `${ORIGIN}/_pi-roam/signed-in`, base: BASE, expected: undefined },
	{ name: "the base's route under the base", url: `${BASE}/_pi-roam/signed-in`, base: BASE, expected: undefined },
	{ name: "a font on the origin", url: `${ORIGIN}/fonts/elanor/niphra-sans.css`, base: BASE, expected: undefined },
	{ name: "an address the router does not read on the origin", url: `${ORIGIN}/me`, base: BASE, expected: undefined },
	{
		name: "an address the router does not read under the base",
		url: `${BASE}/me/more`,
		base: BASE,
		expected: undefined,
	},
	{ name: "home under a bare-origin base", url: "https://shell.test/", base: "https://shell.test", expected: "/" },
	{
		name: "a path under a bare-origin base",
		url: "https://shell.test/w/pi",
		base: "https://shell.test",
		expected: "/w/pi",
	},
	{
		name: "a modal route over the page shown",
		url: `${ORIGIN}/w/pi?modal=pi.chrome.me/sign-ins`,
		base: null,
		expected: "/w/pi?modal=pi.chrome.me/sign-ins",
	},
	{
		name: "a modal route over the page shown at an address the router does not read",
		url: `${BASE}/no-such-screen?modal=pi.chrome.me`,
		base: BASE,
		here: "/no-such-screen",
		expected: "/no-such-screen?modal=pi.chrome.me",
	},
	{
		name: "a modal route over another address the router does not read",
		url: `${ORIGIN}/no-such-screen?modal=pi.chrome.me`,
		base: null,
		expected: undefined,
	},
	{
		name: "a modal route over a plugin's route",
		url: `${ORIGIN}/x/pi.markdown-documents/save?modal=pi.chrome.me`,
		base: null,
		expected: undefined,
	},
	{
		name: "a field named so over the page shown names no modal route",
		url: `${ORIGIN}/no-such-screen?modality=pi.chrome.me`,
		base: null,
		here: "/no-such-screen",
		expected: undefined,
	},
];

describe("ownAddress", () => {
	for (const c of CASES) {
		it(c.name, () => {
			assert.equal(ownAddress(c.url, ORIGIN, c.base, c.here ?? HERE), c.expected, `${c.name}: the address answered`);
		});
	}
});
