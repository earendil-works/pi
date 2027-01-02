// The bench's page: the app's transcript (`TranscriptView`, its model, rows and styles as they are in this checkout)
// on a host of its own, with no app around it and no server behind it, over the list the address names. The bars are
// plain elements outside React: they cost no frame.

import "../src/web/page.css";
import "./bench.css";
import { createHost } from "@earendil-works/chord";
import { HostProvider } from "@earendil-works/chord/react";
import { translationsFacet } from "../../../packages/chord/src/surfaces/index.ts";
import { followLanguage } from "../../../packages/chord/src/web/language.ts";
import { MarkdownEnginesProvider } from "@earendil-works/elanor-markdown/react";
import { CSPProvider } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, type SessionId } from "@earendil-works/pi-roam/v1";
import { createRoot } from "react-dom/client";
import filesWeb from "../plugins/files/web.tsx";
import mentionsWeb from "../plugins/mentions/web.tsx";
import preferencesWeb from "../plugins/preferences/web.tsx";
import toolsWeb from "../plugins/tools/web.tsx";
import { ConversationModels } from "../plugins/transcript/conversation-model.ts";
import { FRAMES } from "../plugins/transcript/live-store.ts";
import rowStyles from "../plugins/transcript/rows/rows.module.css";
import { TranscriptView } from "../plugins/transcript/transcript-view.tsx";
import transcriptWeb from "../plugins/transcript/web.tsx";
import { CodeTokenizerContext } from "../src/api/v1/web/code-colors.ts";
import { PageCommandScope } from "../src/api/v1/web/command-scope.ts";
import { RemountAtApplies } from "../src/api/v1/web/remount.ts";
import { startPageHistory } from "../src/api/v1/web/route.ts";
import { thingsPageFacet } from "../src/things/page-registries.ts";
import { type PageEngines, pageEngines } from "../src/web/engines.ts";
import { pageFacet } from "../src/web/page-facet.ts";
import { unscopeProse } from "../src/web/prose-rules.ts";
import { bars } from "./bars.ts";
import { BENCH, installBench, rowsBox, scroller } from "./bench.ts";
import { PARAMS } from "./params.ts";
import { mark, record } from "./record.ts";
import { LISTS, PLUG, SERVER } from "./start.ts";

const html = document.documentElement;
html.dataset.list = PLUG?.styledAs ?? PARAMS.list;
if (PLUG?.page) html.dataset.scrolls = "page";
if (PARAMS.ground !== undefined) {
	html.dataset.ground = "";
	html.style.setProperty("--bench-ground", PARAMS.ground);
}
for (const name of ["fades", "touch", "layers", "bounce"] as const)
	if (PARAMS[name] !== "app") html.dataset[name] = PARAMS[name];
// What the app's own page does as it starts (`src/web/page.tsx`), which this one stands in for.
if (PARAMS.prose === "plain") mark("Prose's rules without @scope", { rules: unscopeProse(document.styleSheets) });

// Put in only when asked for: WebKit marks rows by such a rule wherever it stands, also behind a condition that doesn't hold.
if (PARAMS.siblings === "old") {
	const old = document.createElement("style");
	old.textContent = `.${rowStyles.working} + * :where([data-semantic]) > svg { display: none; }`;
	document.head.append(old);
}

document.title = `${PARAMS.list} · ${PARAMS.tokens} · code ${PARAMS.code} · rows ${PARAMS.rows} · ${document.title}`;

const root = document.getElementById("root")!;
if (PLUG === undefined) {
	root.textContent = `No list "${PARAMS.list}". There are: ${Object.keys(LISTS).join(", ")}`;
} else {
	record(scroller, rowsBox, () => {
		const { none, asleep } = BENCH.missing();
		return [BENCH.uncoloured().px, none, asleep];
	});
	installBench();
	bars(SERVER);
	void start();
}

/** No colouring: Markdown's code stays one text, and so does a step's. */
const PLAIN: PageEngines = {
	markdown: {},
	code: { grammar: () => ({ kind: "plain" }), load: async () => ({ kind: "plain" }), warm: async () => {} },
};

async function start(): Promise<void> {
	startPageHistory();
	// Without a server nothing outside the page answers: what waits for it is said once and is no fault here.
	const host = createHost({ onError: (error) => console.info("bench host:", error) });
	const { failed } = await host.load(
		[
			{ name: "chord.translations", facet: translationsFacet() },
			{ name: "pi.page", facet: pageFacet({ now: () => "connected", follow: () => {} }) },
			{ name: "pi.things", facet: thingsPageFacet },
			{ name: "pi.preferences", facet: preferencesWeb },
			{ name: "pi.mentions", facet: mentionsWeb },
			{ name: "pi.transcript", facet: transcriptWeb },
			{ name: "pi.tools", facet: toolsWeb },
			{ name: "pi.files", facet: filesWeb },
		] as never,
		BACKGROUND_CONTEXT,
	);
	for (const each of failed) console.error("bench:", each);
	await followLanguage(host, (report) => console.info("bench words:", report), BACKGROUND_CONTEXT);
	const engines = PARAMS.code === "plain" ? PLAIN : pageEngines();
	const parts = { models: new ConversationModels(FRAMES), visits: new Map() };
	createRoot(root).render(
		<CSPProvider disableStyleElements>
			<MarkdownEnginesProvider engines={engines.markdown}>
				<CodeTokenizerContext value={engines.code}>
					<HostProvider host={host}>
						<RemountAtApplies>
							<PageCommandScope>
								<TranscriptView
									session={"bench-session" as SessionId}
									conversation={"bench" as never}
									onQuote={() => {}}
									parts={parts}
								/>
							</PageCommandScope>
						</RemountAtApplies>
					</HostProvider>
				</CodeTokenizerContext>
			</MarkdownEnginesProvider>
		</CSPProvider>,
	);
}
