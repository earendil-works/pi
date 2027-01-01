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
import { join } from "node:path";
import { it } from "node:test";
import { contractsNow } from "../scripts/contracts/contracts-now.ts";
import { releasedDeclarations } from "../scripts/contracts/released-packages.ts";
import { type ServedNow, servedBreaks } from "../scripts/contracts/served.ts";
import { type ContractBreak, contractBreaks } from "../src/plugin-kit/contracts/contract-breaks.ts";
import type { PluginContracts } from "../src/plugin-kit/contracts/contracts.ts";
import { haveReleased, RELEASED } from "./released-package.ts";

/**
 * The breaks decided on since a release, by that release: each by its key, as the test names it, with why no additive
 * way did and who agreed. Each is in `CHANGELOG.md` under "Breaking Changes" too. A release starts anew: the list of an
 * older one counts no more and may go.
 */
const DECIDED: Readonly<Record<string, Readonly<Record<string, string>>>> = {};

/** This checkout's contracts, read once. */
const now = contractsNow();

/** The newest release's contracts, as its release commit wrote them. */
const released = JSON.parse(
	readFileSync(new URL("./released-contracts.json", import.meta.url), "utf8"),
) as PluginContracts & { readonly release: string; readonly served: Readonly<Record<string, ServedNow>> };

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

for (const [release, then] of Object.entries(released.served)) {
	it(`serves what the contract files of ${release} ask for, as a plugin written for it has them`, async (t) => {
		const missing = await haveReleased(release).then(
			() => undefined,
			(error: Error) => error,
		);
		// The release commit's own run: npm gets the version after it.
		if (release === released.release && missing?.message.includes("No matching version"))
			return t.skip("not on npm yet");
		if (missing !== undefined) throw missing;
		const { serves, contracts } = await now;
		const declarations = await releasedDeclarations(join(RELEASED, release));
		// Where its own Pi Roam served each, then as its files declare them on today's base.
		// What the base's entry points export too: those only grow, so the newest release's list holds every older one's.
		const asked = new Set([...declarations.map(({ name }) => name), ...Object.keys(released.contracts)]);
		const wrong = [...servedBreaks(then, serves, asked)];
		for (const { at, kind, name, version, fingerprint } of declarations) {
			const declared = contracts[name];
			const hosts = Object.values(serves);
			const served =
				kind === "registry"
					? hosts.some(({ registries }) => registries[name]?.[version] !== undefined)
					: kind === "interface"
						? declared?.kind === "object" && declared.versions[version] === fingerprint
						: hosts.some(({ objects }) => objects[name]?.[version] === fingerprint);
			if (!served) wrong.push(`${at}: ${kind} ${name} v${version} ${fingerprint ?? ""} isn't served`);
		}
		assert.ok(wrong.length === 0, [`Plugins written for ${release} break by this:`, ...wrong].join("\n- "));
	});
}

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
