// What the owner's Plugins chip says (target §21, "Plugins"), the first that applies: "Apply failed" (a
// plugin failing now on a running host, by the control plugin's own rule, `failingPlugins` over `failures`), "Restart
// needed" (base files changed: only a restart loads them, and it rebuilds every changed plugin too), "n plugins
// changed" (changed or needing install, each once), else no chip.

import type { HostFailures, PluginMarks } from "@earendil-works/p4/v1";
import { failingPlugins } from "@earendil-works/p4/v1/control";

/** What the chip says: a failure, a restart needed, how many plugins changed, or nothing. */
export type ChipState =
	| { readonly kind: "failed" }
	| { readonly kind: "restart" }
	| { readonly kind: "changed"; readonly count: number }
	| { readonly kind: "none" };

/** The chip's state over the plugins' marks and each running host's failures now (see the file's head). */
export function chipState(marks: PluginMarks, failures: readonly HostFailures[]): ChipState {
	if (failingPlugins(failures).size > 0) return FAILED;
	if (marks.base.length > 0) return RESTART;
	const changed = new Set([...marks.dirty, ...marks.install]).size;
	return changed > 0 ? { kind: "changed", count: changed } : NONE;
}

// One object per state without data, so a reader keyed on the state runs again only when it changes.
const FAILED: ChipState = { kind: "failed" };
const RESTART: ChipState = { kind: "restart" };
const NONE: ChipState = { kind: "none" };
