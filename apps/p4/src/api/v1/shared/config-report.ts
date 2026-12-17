// What `pi-roam config`, `pi-roam config check` and the agents' config tool carry about each config file (target §28):
// its layers with their sources and the parts the file's display lets show, its problems, and its owners' entries, all
// value-free but where an owner validated a value; and the lines they print. Browser-safe.

import { arr, lit, obj, oneOf, opt, type Static, str, unknown } from "@earendil-works/chord";
import { ConfigLayer, ConfigProblem, ConfigSource, configSourceText } from "./config-layer.ts";

/** One config file as a report shows it. */
export const ConfigFileReport = obj({
	name: str(),
	/** The plugin that declared it (its path), or `"base"`. */
	declaredBy: str(),
	layers: arr(
		obj({
			layer: ConfigLayer,
			state: oneOf("read", "absent", "unreadable"),
			/** Where the layer was looked for: its file and drop-in folder (an absent layer's places). */
			looked: arr(str()),
			sources: arr(
				obj({
					source: ConfigSource,
					/** Where its chain of links ends, when that is elsewhere. */
					endsAt: opt(str()),
					state: oneOf("read", "kept", "unreadable"),
				}),
			),
			/** The parts the display shows: a value, or only that it is set. */
			leaves: arr(obj({ at: str(), value: opt(unknown()), present: opt(lit(true)) })),
		}),
	),
	problems: arr(ConfigProblem),
	entries: arr(
		obj({
			reporter: str(),
			at: str(),
			layer: opt(ConfigLayer),
			status: oneOf("applied", "not-applied", "waiting", "held", "next-start"),
			rule: opt(oneOf("strongest", "union", "stacked")),
			effective: opt(unknown()),
			running: opt(unknown()),
			text: str(),
		}),
	),
	/** The reporters not heard for this generation. */
	pending: arr(str()),
	/** Offline: what wasn't checked. */
	unchecked: opt(str()),
});

/** One config file as a report shows it (see the schema). */
export type ConfigFileReport = Static<typeof ConfigFileReport>;

const LAYER_LABELS: Readonly<Record<ConfigLayer, string>> = {
	admin: "device policy",
	organization: "organization",
	pi: "this Pi",
};

const STATUS_LABELS: Readonly<Record<ConfigFileReport["entries"][number]["status"], string>> = {
	applied: "applied",
	"not-applied": "not applied",
	waiting: "waiting",
	held: "held",
	"next-start": "next start",
};

const APPLIED_LABELS: Readonly<Record<ConfigProblem["applied"], string>> = {
	"last-good": "its last good content applies",
	"left-out": "left out",
	held: "held",
};

/** The lines a terminal or a transcript shows for `files`: per file its layers' sources, shown parts, problems and entries. */
export function configReportLines(files: readonly ConfigFileReport[]): string[] {
	const lines: string[] = [];
	for (const file of files) {
		lines.push(file.declaredBy === "base" ? file.name : `${file.name} (${file.declaredBy})`);
		for (const layer of file.layers) {
			const label = LAYER_LABELS[layer.layer].padEnd(14);
			if (layer.sources.length === 0) {
				lines.push(`  ${label} ${layer.looked.join(", ")}  ${layer.state}`);
				continue;
			}
			layer.sources.forEach((source, i) => {
				const where = configSourceText(source.source) + (source.endsAt === undefined ? "" : ` → ${source.endsAt}`);
				lines.push(`  ${(i === 0 ? label : "").padEnd(14)} ${where}  ${source.state}`);
			});
		}
		for (const layer of file.layers) {
			layer.leaves.forEach((leaf, i) => {
				const shown = leaf.present === true ? "(set)" : JSON.stringify(leaf.value);
				lines.push(`  ${(i === 0 ? LAYER_LABELS[layer.layer] : "").padEnd(14)} ${leaf.at.padEnd(32)} ${shown}`);
			});
		}
		for (const problem of file.problems) {
			const where =
				problem.line === undefined ? (problem.at ?? "") : `line ${problem.line}, column ${problem.column}`;
			lines.push(
				`  problem  ${configSourceText(problem.source)}${where === "" ? "" : ` ${where}`}: ${problem.text} (${APPLIED_LABELS[problem.applied]})`,
			);
		}
		for (const entry of file.entries) {
			const effective = entry.effective === undefined ? "" : ` ${JSON.stringify(entry.effective)}`;
			const running = entry.running === undefined ? "" : ` (running ${JSON.stringify(entry.running)})`;
			const rule = entry.rule === undefined ? "" : ` ${entry.rule}`;
			// Two layers' entries at one pointer (the device policy's keys and the Pi's) are told apart by their layer.
			const layer = entry.layer === undefined ? "" : ` (${LAYER_LABELS[entry.layer]})`;
			lines.push(
				`  ${entry.at.padEnd(30)} ${STATUS_LABELS[entry.status].padEnd(12)}${rule}${effective}${running} ${entry.text}${layer}  ${entry.reporter}`.trimEnd(),
			);
		}
		if (file.pending.length > 0) lines.push(`  no report yet from ${file.pending.join(", ")}`);
		if (file.unchecked !== undefined) lines.push(`  ${file.unchecked}`);
	}
	return lines;
}
