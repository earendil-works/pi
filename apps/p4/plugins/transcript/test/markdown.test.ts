// The transcript's Markdown links (`stand-ins/markdown.tsx`) on a page with the transcript probe's answer: under a
// framing host's link base (`test/plugins/framing-host`) an own-origin link takes the base, path and query, also as the
// base changes, another origin's stays as written, and without a base all do. Skipped without `P4_BROWSER_TESTS=1`
// and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type Source, sessionOf } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { BROWSER_SKIP, ids } from "@earendil-works/p4/v1/testing";
import { hrefIs } from "../../../test/plugins/framing-host/href-is.ts";
import { changeBase, LINK_BASE } from "../../../test/plugins/framing-host/link-base.ts";
import { TranscriptProbe } from "../../../test/plugins/transcript-probe/contract.ts";
import { type PageWorld, pageWorld } from "../../things/test/page-world.ts";

const PROBE = fileURLToPath(new URL("../../../test/plugins/transcript-probe/", import.meta.url));
const FRAMING_HOST = fileURLToPath(new URL("../../../test/plugins/framing-host/", import.meta.url));

/** Who makes the session: the test. */
const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** Another base the framing host gives. */
const OTHER_BASE = "https://shell.test/pi/acme/p2";

/** A link to another origin, as written in the answer. */
const OTHER = "https://other.example/docs?page=2#intro";

describe("the transcript's Markdown links", { skip: BROWSER_SKIP }, () => {
	let w: PageWorld | undefined;

	afterEach(async () => {
		try {
			assert.deepEqual(w?.page.browser.errors, []);
		} finally {
			await w?.close();
			w = undefined;
		}
	});

	/** The selector of the answer's links. */
	const LINKS = '[data-transcript-answer="final"] [data-transcript-markdown] a';

	/**
	 * Opens a session whose answer links to the page's own origin and to `OTHER`, with `plugins` beside the probe; its
	 * own link as written, and `hrefsAre`: waits until the links' hrefs are `hrefs` (`hrefIs`), named `what`.
	 */
	async function linked(plugins: readonly string[]): Promise<{
		own: string;
		hrefsAre(hrefs: readonly string[], what: string): Promise<void>;
	}> {
		w = await pageWorld({ plugins: [PROBE, ...plugins] });
		const world = w;
		const own = `http://127.0.0.1:${world.page.server.port}/w/a?view=b#section`;
		const session = sessionOf(
			await world.store((store, ctx) =>
				store.makeWorkspace(
					{ kind: SessionWorkspace.name, workspace: world.team, name: "Links", input: {}, by: BY },
					ctx,
				),
			),
		);
		await world.page.server.host.root(
			async (ctx) =>
				(await ctx.get(TranscriptProbe, { session })).stream(
					{ text: `See [ours](${own}) and [theirs](${OTHER}).`, deltas: 1 },
					ctx,
				),
			context,
		);
		await world.page.open(`/probe?session=${session}&other=`);
		const read = async () =>
			(
				await world.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll(${JSON.stringify(LINKS)})].map((a) => a.getAttribute("href"))`,
				)
			).join(" ");
		return {
			own,
			hrefsAre: (hrefs, what) => hrefIs(read, hrefs.join(" "), what),
		};
	}

	it("go to the page's own pages under a framing host's link base, the fragment dropped; others as written", async () => {
		const { hrefsAre } = await linked([FRAMING_HOST]);
		await hrefsAre([`${LINK_BASE}/w/a?view=b`, OTHER], "an own link under the link base");
	});

	it("follow a change of the link base in the same block", async () => {
		const { own, hrefsAre } = await linked([FRAMING_HOST]);
		const under = (base: string) => [`${base}/w/a?view=b`, OTHER];
		await hrefsAre(under(LINK_BASE), "an own link under the link base");
		const browser = w!.page.browser;
		await browser.evaluate(`for (const a of document.querySelectorAll(${JSON.stringify(LINKS)})) a.kept = true`);
		await browser.evaluate(changeBase(OTHER_BASE));
		await hrefsAre(under(OTHER_BASE), "an own link under the other base");
		await browser.evaluate(changeBase(null));
		await hrefsAre([own, OTHER], "an own link as written without a base");
		assert.equal(
			await browser.evaluate(
				`[...document.querySelectorAll(${JSON.stringify(LINKS)})].every((a) => a.kept === true)`,
			),
			true,
			"the same links",
		);
	});

	it("stay as written without a link base", async () => {
		const { own, hrefsAre } = await linked([]);
		await hrefsAre([own, OTHER], "an own link as written");
	});
});
