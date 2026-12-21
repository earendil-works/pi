// The mention probe's page side: a slow type registered first (its group arrives late and must join below), a plans
// type found at once, a second `@` entry naming the plans only (its trigger with Elanor's defaults written out: merged
// with the mentions plugin's `{ character: "@" }`), a `/` plain completion, two `#` plain completions that report only
// when the test says (`window.probeDirect[x | y].report(query, labels)`, done unless it says the source still searches;
// the query each was last rendered with in `.query`), a button beside Send and three in the row below that insert their
// letter (a phone shows two and More).
// The slow source's searches wait for the test: `window.probeSearches[query].answer(labels)` (or `.refuse(why)`, a
// refusal); `aborted` says whether its context was cancelled.

import { defineFacet, invalid, Translations } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { DescriptionIcon, SearchIcon } from "@earendil-works/pi-roam/v1/web";
import { mentionType, type SourceProps, useMentionSearch } from "@earendil-works/pi-roam/v1/web/mentions";
import { composerPart, type TextSourceProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect } from "react";
import { mentionProbePlugin, messages, PlanMention, SlowMention } from "./contract.ts";

declare global {
	interface Window {
		/** The slow source's searches by query: answer one with labels, or refuse it; whether its context was cancelled. */
		probeSearches: Record<
			string,
			{ answer: (labels: readonly string[]) => void; refuse: (why: string) => void; aborted: boolean }
		>;
		/** The `#` sources by name: the query each was last rendered with, and a report for any query (done by default). */
		probeDirect: Record<
			string,
			{ query: string; report: (query: string, labels: readonly string[], done?: boolean) => void }
		>;
	}
}

/** The plans, by id and label. */
const PLANS = [
	{ id: "open", label: "Open plan" },
	{ id: "secret", label: "Secret plan" },
];

export default defineFacet((_host, self) => {
	mentionType(self, SlowMention, { title: messages.message("slow"), icon: SearchIcon, source: SlowSource });
	mentionType(self, PlanMention, { title: messages.message("plans"), icon: DescriptionIcon, source: PlanSource });
	composerPart(self, {
		slot: "suggestions",
		part: mentionProbePlugin.id("plans"),
		trigger: { character: "@", position: "word-start", spaces: 2 },
		completes: { kind: "mentions", types: [PlanMention.name] },
	});
	composerPart(self, {
		slot: "suggestions",
		part: mentionProbePlugin.id("templates"),
		trigger: { character: "/", position: "start" },
		completes: { kind: "text", title: messages.message("templates"), source: TemplateSource },
	});
	for (const name of ["x", "y"])
		composerPart(self, {
			slot: "suggestions",
			part: mentionProbePlugin.id(`direct-${name}`),
			trigger: { character: "#" },
			completes: { kind: "text", title: messages.message("templates"), source: directSource(name) },
		});
	composerPart(self, {
		slot: "controls",
		part: mentionProbePlugin.id("voice"),
		component: ({ insert }) => (
			<button data-probe-button="voice" onClick={() => insert("hello ")} type="button">
				voice
			</button>
		),
	});
	for (const name of ["a", "b", "c"])
		composerPart(self, {
			slot: "footer",
			part: mentionProbePlugin.id(`footer-${name}`),
			component: ({ insert }) => (
				<button data-probe-button={`footer-${name}`} onClick={() => insert(`${name} `)} type="button">
					{name}
				</button>
			),
		});
	self.contribute(Translations, messages.translations);
});

/** The plans matching the query, at once. */
function PlanSource({ query, report }: SourceProps<{ id: string }>) {
	useEffect(() => {
		const items = PLANS.flatMap(({ id, label }) => {
			const score = rankLabel(query, label);
			return score > 0 ? [{ key: id, subject: { id }, label, score }] : [];
		});
		report({ query, items, done: true });
	}, [query, report]);
	return null;
}

/** A search the test answers. */
function SlowSource(props: SourceProps<{ id: string }>) {
	const search = useCallback(
		(query: string, ctx: { readonly abortSignal?: AbortSignal | undefined }) =>
			new Promise<readonly { key: string; subject: { id: string }; label: string; score: number }[]>(
				(resolve, reject) => {
					window.probeSearches ??= {};
					const entry = {
						answer: (labels: readonly string[]) =>
							resolve(labels.map((label) => ({ key: label, subject: { id: label }, label, score: 50 }))),
						refuse: (why: string) => reject(invalid("args", why)),
						aborted: false,
					};
					window.probeSearches[query] = entry;
					ctx.abortSignal?.addEventListener("abort", () => {
						entry.aborted = true;
					});
				},
			),
		[],
	);
	useMentionSearch(props, search);
	return null;
}

/** One template, `hello`, inserted as its text. */
function TemplateSource({ query, report }: TextSourceProps) {
	useEffect(() => {
		const score = rankLabel(query, "hello");
		report({
			query,
			items: score > 0 ? [{ key: "hello", label: "hello", score, insert: "hello world" }] : [],
			done: true,
		});
	}, [query, report]);
	return null;
}

/** A `#` source named `name` that reports only when the test calls `window.probeDirect[name].report`. */
function directSource(name: string) {
	return function DirectSource({ query, report }: TextSourceProps) {
		useEffect(() => {
			window.probeDirect ??= {};
			window.probeDirect[name] = {
				query,
				report: (asked, labels, done = true) =>
					report({
						query: asked,
						items: labels.map((label) => ({ key: label, label, score: 50, insert: label })),
						done,
					}),
			};
		}, [query, report, name]);
		return null;
	};
}
