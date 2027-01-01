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

/**
 * The breaks decided on since a release, by that release: each by its key, as the test names it, with why no additive
 * way did and who agreed. Each is in `CHANGELOG.md` under "Breaking Changes" too. A release starts anew: the list of an
 * older one counts no more and may go.
 */
const DECIDED: Readonly<Record<string, Readonly<Record<string, string>>>> = {
	"1.12.0": {
		"pi.ports.forwards v1: no longer served":
			"people's `open`, `setPublic` and `close` went to `ForwardsOn`, which checks the machine, not the tools' place",
		"pi.ports.forwards-on v1: no longer served":
			"its parameter `forwards` named the tools' thing, which a machine's forwards no longer depend on",
	},
};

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
	const breaks = contractBreaks(released, await contractsNow());
	const undecided = breaks.filter(({ key }) => !(key in decided));
	assert.ok(undecided.length === 0, told(undecided));
	const keys = new Set(breaks.map(({ key }) => key));
	const mended = Object.keys(decided).filter((key) => !keys.has(key));
	assert.deepEqual(mended, [], "no break any more: take it off DECIDED and out of CHANGELOG.md");
});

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
