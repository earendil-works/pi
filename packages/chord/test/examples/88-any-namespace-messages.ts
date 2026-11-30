// A message of any plugin in the reader's language (ERNDL-1320): a page shows messages other plugins made (a denial,
// a tick's label, an author line) with `renderMessage(message, language)`, which renders exactly as the message's own
// plugin's `t` would: the host's catalogs down the language's chain, then the plugin's own, then its first catalog,
// every message function inside the language (so `formatTime` formats for the reader), a broken translation reported
// and skipped. Times use one formatter per language and options object: declare the options once.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/88-any-namespace-messages.ts
import { BACKGROUND_CONTEXT } from "../../src/context/index.ts";
import {
	createHost,
	createLanguage,
	defineFacet,
	defineMessages,
	formatTime,
	type MessagesReport,
	renderMessage,
	Translations,
	translationsFacet,
} from "../../src/index.ts";

const context = BACKGROUND_CONTEXT;

// 1. The notes plugin's messages, in its shared `messages.ts`. Its time format is a constant: the language keeps one
//    formatter for it.
const WRITTEN: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" };
const notes = defineMessages("example.notes", {
	en: {
		written: (author: string, at: number) => `${author} · ${formatTime(at, WRITTEN)}`,
		tickRead: "Read",
		tickWrite: "Write",
	},
	de: {
		written: (author, at) => `${author} · ${formatTime(at, WRITTEN)}`,
		tickRead: "Lesen",
		tickWrite: "Schreiben",
	},
});

// 2. A page: the kit's Translations registry, the notes plugin's web facet contributing its own catalogs, and a
//    translation pack overriding part of German, one of its messages broken.
const page = createHost({ onError: console.error });
await page.load(
	[
		{ name: "chord.translations", facet: translationsFacet() },
		{
			name: "@example/notes",
			facet: defineFacet((_host, self) => self.contribute(Translations, notes.translations)),
		},
		{
			name: "@example/better-german",
			facet: defineFacet((_host, self) =>
				self.contribute(Translations, [
					{
						namespace: "example.notes",
						locale: "de",
						override: true,
						messages: {
							tickRead: "Ansehen",
							tickWrite: () => {
								throw new Error("a broken translation");
							},
						},
					},
				]),
			),
		},
	],
	context,
);

// 3. The reader's language over what the page composed (a page gets it from `hostLanguage(host)`).
const reports: MessagesReport[] = [];
const index = (await page.registry(Translations, context)).value;
const german = createLanguage("de", index, (report) => reports.push(report));

// 4. Messages as another plugin got them, as data (a list of ticks, an author line from a link).
const at = Date.UTC(2026, 10, 3, 14, 5);
const shown = [notes.message("written", "Ada", at), notes.message("tickRead"), notes.message("tickWrite")];
console.log(
	"4. German:",
	shown.map((message) => renderMessage(message, german)),
);
console.log(
	"   the plugin's own t says the same:",
	shown.map((message) => notes.in(german).render(message)),
);
console.log(
	"   reported:",
	reports.map((report) =>
		report.kind === "failed" ? `${report.kind} ${report.key} (${report.plugin})` : report.kind,
	),
);

// 5. What no catalog here knows shows its key: a namespace whose plugin is not on this page, an inherited name.
console.log("5.", [
	renderMessage({ namespace: "example.absent", key: "hello", params: [] }, german),
	renderMessage({ namespace: "example.notes", key: "constructor", params: [] }, german),
]);

await page.close(context);
