// The value of `SessionParts` (target §18): every contribution's parts in plugin order, one array; a `part` already
// taken, by another plugin or earlier in the same contribution, is reported naming both plugins and left out, so a side
// entry's segment in the address names one entry.

import type { ComposeContext, RegistryTable } from "@earendil-works/p4/v1";
import type { SessionPart } from "./contract.web.ts";

/** Every plugin's session parts in plugin order, each `part` once (the first kept, a second reported). */
export function composedSessionParts(
	table: RegistryTable<readonly SessionPart[]>,
	report: ComposeContext["report"],
): readonly SessionPart[] {
	const parts: SessionPart[] = [];
	const owners = new Map<string, string>();
	for (const { value, plugin } of table) {
		for (const part of value) {
			const taken = owners.get(part.part);
			if (taken !== undefined) {
				report({ message: `"${part.part}" is contributed twice`, plugins: [taken, plugin] });
				continue;
			}
			owners.set(part.part, plugin);
			parts.push(part);
		}
	}
	return parts;
}
