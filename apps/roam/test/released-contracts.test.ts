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
import { readdirSync, readFileSync } from "node:fs";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { type ContractBreak, contractBreaks } from "../scripts/contracts/contract-breaks.ts";
import { contractsNow, type PluginContracts } from "../scripts/contracts/contracts-now.ts";
import { type ReleasedNames, releasedNames } from "../scripts/contracts/released-names.ts";
import { type Moved, movedSince, releasesOf } from "../src/release-contracts.ts";

/**
 * The breaks decided on since a release, by that release: each by its key, as the test names it, with why no additive
 * way did and who agreed. Each is in `CHANGELOG.md` under "Breaking Changes" too. A release starts anew: the list of an
 * older one counts no more and may go.
 */
const DECIDED: Readonly<Record<string, Readonly<Record<string, string>>>> = {};

/** This checkout's contracts, read once. */
const now = contractsNow();

/** The names that moved since each release (`src/release-contracts.ts`), and what all of them stood for in it. */
const moved = JSON.parse(readFileSync(new URL("../moved.json", import.meta.url), "utf8")) as Moved;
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

it("gives a plugin written for an earlier release every name as that release had it, and serves its contracts", async () => {
	const { serves, contracts } = await now;
	const today = await releasedNames({ dir: fileURLToPath(new URL("..", import.meta.url)), compiled: false });
	const wrong: string[] = [];
	// The names kept of each release say which there are: one missing in moved.json would be taken for the next.
	const kept = readdirSync(new URL("./released-names/", import.meta.url)).map((file) => file.replace(/\.json$/, ""));
	assert.deepEqual(
		[...releasesOf(moved)].sort(),
		kept.sort(),
		"moved.json has every release since 1.12, one nothing moved after too",
	);
	for (const release of releasesOf(moved)) {
		const since = movedSince(moved, release);
		for (const [subpath, names] of Object.entries(namesOf(release)))
			for (const [name, then] of Object.entries(names)) {
				const listed = since[subpath]?.[name];
				// Given up, as decided: the changelog says it. Not while something newer has the name: a plugin would get it.
				if (listed === null) {
					if (today[subpath]?.[name] !== undefined)
						wrong.push(`${release} ${subpath} ${name}: given up, and there`);
					continue;
				}
				const at = listed ?? name;
				const stands = today[subpath]?.[at];
				const where = `${release} ${subpath} ${name}${at === name ? "" : ` (${at})`}`;
				if (then.startsWith("interface ")) {
					if (stands !== then || listed !== undefined) wrong.push(`${where}: ${IMPLEMENTED}`);
					continue;
				}
				if (stands !== then) wrong.push(`${where}: was ${then}, is ${stands ?? "gone"}. ${KEPT}`);
				const [, wire, version, fingerprint] = /^contract (\S+) v(\d+) (\S+)$/.exec(then) ?? [];
				if (wire === undefined || contracts[wire]?.kind !== "object" || serves.objects[wire] === undefined)
					continue;
				if (
					!serves.objects[wire].some(
						(each) => String(each.version) === version && each.fingerprint === fingerprint,
					)
				)
					wrong.push(`${where}: ${wire} v${version} ${fingerprint} isn't served: name it in \`accepts\``);
			}
	}
	assert.ok(wrong.length === 0, ["Plugins written for an earlier release break by this:", ...wrong].join("\n- "));
});

it("says in the changelog which names moved, each with the name the older one has now", () => {
	const changelog = readFileSync(new URL("../CHANGELOG.md", import.meta.url), "utf8");
	const silent = Object.values(moved)
		.flatMap((release) => Object.values(release))
		.flatMap((names) => Object.entries(names))
		.filter(
			([name, now]) => !changelog.includes(`\`${name}\``) || (now !== null && !changelog.includes(`\`${now}\``)),
		);
	assert.deepEqual(silent, [], "list each under Changed: an author who raises the version looks there");
});

/** What to do about a name that stands for something else. */
const KEPT =
	"Keep what it was, exported under a name of its own (`ControlPluginsV1`), and list it in moved.json under the newest release";

/** What to do about an interface: its older version alone would hide the plugins implementing it from today's readers. */
const IMPLEMENTED =
	"plugins' kinds implement this interface, so its name may not move: put what is new beside it (a member today's readers take as maybe missing, or an interface of its own), or make every reader take the older version first, then list it";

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
