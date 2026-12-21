// Prints the English texts every language of this plugin translates, as one JSON document: by catalog file name, its
// namespace, the file declaring it and each key's text; a text with values (a plural, a date) as its function's source.
// With `--missing <locale>`, only the keys that language's catalogs leave untranslated, so a translator starts from
// what is left. Run from `apps/roam`: `npm run translations:english -- [--missing <locale>] > english.json`.

import { parseArgs } from "node:util";
import type { MessageValue } from "@earendil-works/pi-roam/v1";
import { languages } from "./languages.ts";
import { sources, untranslated } from "./sources.ts";

/** A catalog's texts as printed: where it comes from and its keys' texts. */
type Printed = { namespace: string; file: string; messages: Record<string, string | { function: string }> };

const { values } = parseArgs({ options: { missing: { type: "string" } } });
const locale = values.missing;
const language = languages.find((each) => each.locale === locale);
if (locale !== undefined && language === undefined)
	process.stderr.write(`No catalogs for ${locale} yet: printing every key.\n`);
const entries =
	locale === undefined
		? sources.flatMap((source) =>
				Object.entries(source.messages.translations[0]!.messages).map(([key, english]) => ({
					source,
					key,
					english,
				})),
			)
		: untranslated(language?.catalogs ?? []);
const printed: Record<string, Printed> = {};
for (const { source, key, english } of entries) {
	printed[source.catalog] ??= { namespace: source.messages.namespace, file: source.file, messages: {} };
	printed[source.catalog]!.messages[key] = shown(english);
}
process.stdout.write(`${JSON.stringify(printed, null, "\t")}\n`);

/**
 * A text as it is; a function as its source, its body's indentation dropped and its head (to an arrow's `=>` or a
 * declaration's `{`) without the runs of blanks its stripped types left (the formatter writes no two blanks there).
 */
function shown(english: MessageValue): string | { function: string } {
	if (typeof english === "string") return english;
	const source = String(english);
	const end = source.startsWith("function") ? source.indexOf("{") : source.indexOf("=>");
	if (end === -1) return { function: source };
	const head = source
		.slice(0, end)
		.replace(/ {2,}(?=[,)])/g, "")
		.replace(/ {2,}/g, " ");
	return { function: `${head}${source.slice(end).replace(/\n\t+/g, "\n")}` };
}
