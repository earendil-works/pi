// Plugins built against the newest release keep working (root `AGENTS.md`, "Working on Pi Roam"): what they use of
// every facet, page-only contract files too, still fits. A contract version the release had is as it was and served; a
// registry takes the release's entries and gives what its readers read; a component takes and gives the release's
// props. What the release had is in `released-contracts.json`, which the release script writes with the new version
// (`scripts/write-released-contracts.ts`), so the test needs neither network nor tags and compares with the newest
// release by itself from the release commit on. What counts as a break: `contract-breaks.test.ts`.
//
// Left out: contracts only their own plugin uses (`own*.ts`), which no contract file exports, and what no shape says: a
// tick's rungs, a default, when something is drawn.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
import { type ContractBreak, contractBreaks } from "../scripts/contracts/contract-breaks.ts";
import { contractsNow, type PluginContracts } from "../scripts/contracts/contracts-now.ts";
import type { ReleasedNames } from "../scripts/contracts/released-names.ts";
import { RELEASES, releasedDeclarations } from "../scripts/contracts/released-packages.ts";

/**
 * The breaks decided on since a release, by that release: each by its key, as the test names it, with why no additive
 * way did and who agreed. Each is in `CHANGELOG.md` under "Breaking Changes" too. A release starts anew: the list of an
 * older one counts no more and may go.
 */
const DECIDED: Readonly<Record<string, Readonly<Record<string, string>>>> = {};

/** This checkout's contracts, read once. */
const now = contractsNow();

/** What every name of release `release` stood for in it. */
const namesOf = (release: string) =>
	JSON.parse(readFileSync(new URL(`./released-names/${release}.json`, import.meta.url), "utf8")) as ReleasedNames;

/** The newest release's contracts, as its release commit wrote them. */
const released = JSON.parse(
	readFileSync(new URL("./released-contracts.json", import.meta.url), "utf8"),
) as PluginContracts & { readonly release: string };

it("compares with the newest release: the one whose version Pi Roam has", () => {
	const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
	assert.equal(
		released.release,
		version,
		`released-contracts.json is ${released.release}'s. The release script writes it with the new version; for a release made on another branch (a hotfix) take it from the tag, never write it here: git show v${version}:apps/roam/test/released-contracts.json > apps/roam/test/released-contracts.json`,
	);
});

it("breaks no plugin built against the newest release, but for what was decided", async () => {
	const decided = DECIDED[released.release] ?? {};
	const breaks = contractBreaks(released, await now);
	const undecided = breaks.filter(({ key }) => !(key in decided));
	assert.ok(undecided.length === 0, told(undecided));
	const keys = new Set(breaks.map(({ key }) => key));
	const mended = Object.keys(decided).filter((key) => !keys.has(key));
	assert.deepEqual(mended, [], "no break any more: take it off DECIDED and out of CHANGELOG.md");
});

for (const release of RELEASES)
	it(`serves every contract and registry that ${release}'s files ask for, as they make them on today's base`, async () => {
		const { serves, contracts } = await now;
		const then = Object.values(namesOf(release)).flatMap((names) => Object.values(names));
		const wrong: string[] = [];
		for (const { at, exported, kind, name, version, fingerprint } of await releasedDeclarations(release)) {
			const line = `${kind === "interface" ? "interface " : ""}contract ${name} v${version} ${fingerprint}`;
			// What a base module makes of the same file changed: an exported schema, or what `plugin()` or `obj()` answer.
			if (exported && kind !== "registry" && !then.includes(line) && DRIFTED[`${release} ${name}`] === undefined)
				wrong.push(
					`${at}: ${line} is another declaration than it was: a base module or a schema it exports changed`,
				);
			const declared = contracts[name];
			const served =
				kind === "registry"
					? (serves.registries[name] ?? [declared?.kind === "registry" ? declared.version : version]).includes(
							version,
						)
					: kind === "interface"
						? declared?.kind === "object" && declared.versions[version] === fingerprint
						: serves.objects[name]?.some(
								(each) => each.version === version && each.fingerprint === fingerprint,
							) === true;
			if (!served) wrong.push(`${at}: ${kind} ${name} v${version} ${fingerprint ?? ""} isn't served`);
		}
		assert.ok(wrong.length === 0, ["Plugins written for an earlier release break by this:", ...wrong].join("\n- "));
	});

/** What 1.11.0's files no longer make as it released them, by release and name: 1.12.0 changed base schemas in them. */
const DRIFTED: Readonly<Record<string, string>> = {
	"1.11.0 pi.control.plugins": "`PluginMarks`, `ApplyRecord` and `Rollout` of `/v1`",
};

/** What the author of `breaks` reads. */
function told(breaks: readonly ContractBreak[]): string {
	const each = breaks.map(
		({ key, through, instead }) =>
			`- ${key}\n    in ${through.slice(0, 3).join("; ")}${through.length > 3 ? ` and ${through.length - 3} more` : ""}\n    Instead: ${instead}.`,
	);
	return [
		`Plugins built against Pi Roam ${released.release} break by this:`,
		...each,
		'How, with code: docs/recipes.md, "I want to change a contract other plugins use"; the rule: docs/process.md, "What plugins use".',
		'If it must break: Mario\'s yes, an entry under "### Breaking Changes" in CHANGELOG.md, then the line above, from after its dash, in DECIDED (test/released-contracts.test.ts) with the reason.',
	].join("\n");
}
