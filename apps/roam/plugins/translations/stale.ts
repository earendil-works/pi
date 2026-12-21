// Lists the catalogs likely out of date: those whose English file changed after the catalog last did, by git history
// (a commit touching the English after the catalog's last commit), or has uncommitted changes while the catalog has
// none. File times can't say it: git keeps none, a checkout sets them all. With `--diff`, the English's diff since the
// catalog's last commit, so a translator sees which texts changed. Run from `apps/roam`: `npm run translations:stale --
// [--locale <locale>] [--diff]`. It decides nothing: a change that left every text alone (a comment) shows here too.

import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { languages } from "./languages.ts";
import { sources } from "./sources.ts";

/** `apps/roam`, where the sources' files are named from. */
const APP = fileURLToPath(new URL("../..", import.meta.url));

const { values } = parseArgs({ options: { locale: { type: "string" }, diff: { type: "boolean" } } });
let stale = 0;
for (const language of languages.filter((each) => values.locale === undefined || each.locale === values.locale))
	for (const source of sources) {
		const catalog = `plugins/translations/catalogs/${language.locale}/${source.catalog}.ts`;
		const last = git(["log", "-1", "--format=%H", "--", catalog]);
		// A catalog never committed was written in the change under way, from the English as it is.
		if (last === "") continue;
		const commits = git(["log", "--format=%h %s", `${last}..HEAD`, "--", source.file]);
		const uncommitted = changed(source.file) && !changed(catalog);
		if (commits === "" && !uncommitted) continue;
		stale++;
		console.log(`${language.locale} ${source.catalog}: ${source.file} changed after ${catalog}`);
		for (const line of commits.split("\n").filter((each) => each !== "")) console.log(`  ${line}`);
		if (uncommitted) console.log("  (uncommitted changes)");
		if (values.diff) console.log(git(["diff", last, "--", source.file]));
	}
console.log(stale === 0 ? "No catalog is older than its English." : `${stale} catalogs to look at.`);

/** Git's output for `args` in `apps/roam`, trimmed. */
function git(args: readonly string[]): string {
	return execFileSync("git", args, { cwd: APP, encoding: "utf8" }).trim();
}

/** Whether `file` has changes not committed, staged or not. */
function changed(file: string): boolean {
	return git(["status", "--porcelain", "--", file]) !== "";
}
