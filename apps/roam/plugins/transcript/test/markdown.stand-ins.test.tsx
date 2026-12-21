// The transcript's Markdown links (`answer-markdown.tsx`) on page stand-ins (`transcript-stand-ins.tsx`: the probe's
// page, its answer written through Durable): under a framing host's link base (`test/plugins/framing-host`) an
// own-origin link takes the base, its path and query (the fragment dropped), also as the base changes, the same links
// kept; another origin's stays as written, and without a base all do. The addresses of GitHub's HTML (an `<a>`'s
// `href`, an `<img>`'s `src`, drawn as a link to the picture) go the same way.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { BASE_EVENT, LINK_BASE } from "../../../test/plugins/framing-host/link-base.ts";
import framingHost from "../../../test/plugins/framing-host/web.tsx";
import { type TranscriptWorld, transcriptWorld } from "./transcript-stand-ins.tsx";

const LINKS_SESSION = ids.workspace("links");

/** Another base the framing host gives. */
const OTHER_BASE = "https://shell.test/pi/acme/p2";

/** A link to another origin, as written in the answer. */
const OTHER = "https://other.example/docs?page=2#intro";

/** The answer's links. */
const LINKS = '[data-transcript-answer="final"] [data-transcript-markdown] a';

let w: TranscriptWorld | undefined;

afterEach(async () => {
	const opened = w;
	w = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.page.errors, []);
	} finally {
		await opened.close(context);
	}
});

/**
 * The probe's page on a session whose answer links to the page's own origin and to `OTHER`, then to its own origin
 * again in HTML and to a picture there, the framing host beside it when `framed`; drawn. Answers the links' addresses
 * as written.
 */
async function linked(framed: boolean): Promise<readonly string[]> {
	w = await transcriptWorld(
		{
			sessions: [{ session: LINKS_SESSION, name: "Links" }],
			query: `?session=${LINKS_SESSION}&other=`,
			facets: framed ? [{ name: "framing-host", facet: framingHost }] : [],
		},
		context,
	);
	const own = `${location.origin}/w/a?view=b#section`;
	const picture = `${location.origin}/w/a/p.png`;
	const text = `See [ours](${own}) and [theirs](${OTHER}); <a href="${own}">ours</a>, <img src="${picture}" alt="p">.`;
	await w.conversations.get(LINKS_SESSION)!.probe.stream({ text, deltas: 1 }, context);
	w.show();
	return [own, OTHER, own, picture];
}

/** The answer's links' addresses under link base `base`. */
const under = (base: string) => [`${base}/w/a?view=b`, OTHER, `${base}/w/a?view=b`, `${base}/w/a/p.png`];

/** Has the framing host give `base` (`null`: none) from now on, as the browser case's `changeBase` does. */
const changeBase = (base: string | null) => dispatchEvent(new CustomEvent(BASE_EVENT, { detail: base }));

/** The answer's links' hrefs, joined by a space. */
const hrefs = () => [...document.querySelectorAll(LINKS)].map((a) => a.getAttribute("href")).join(" ");

/** Waits until the answer's links' hrefs are `expected`, named `what` (a first render draws without the base). */
const hrefsAre = (expected: readonly string[], what: string) =>
	waitFor(() => assert.equal(hrefs(), expected.join(" "), what));

describe("the transcript's Markdown links on stand-ins", () => {
	it("go to the page's own pages under a framing host's link base, the fragment dropped; others as written", async () => {
		await linked(true);
		await hrefsAre(under(LINK_BASE), "an own link under the link base");
	});

	it("follow a change of the link base in the same block", async () => {
		const written = await linked(true);
		await hrefsAre(under(LINK_BASE), "an own link under the link base");
		const before = [...document.querySelectorAll(LINKS)];
		changeBase(OTHER_BASE);
		await hrefsAre(under(OTHER_BASE), "an own link under the other base");
		changeBase(null);
		await hrefsAre(written, "an own link as written without a base");
		const after = [...document.querySelectorAll(LINKS)];
		assert.ok(after.length === before.length && after.every((a, i) => a === before[i]), "the same links");
	});

	it("stay as written without a link base", async () => {
		await hrefsAre(await linked(false), "an own link as written");
	});
});
