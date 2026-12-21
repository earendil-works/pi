// The path reader of a shown conversation: the first mention type in plugin order with a `PathReader`,
// rendered once beside the rows.

import type { JsonValue } from "@earendil-works/pi-roam/v1";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import type { PathReading } from "@earendil-works/pi-roam/v1/web/mentions";
import { useEffect, useMemo } from "react";
import { useMentionTypes } from "./mention-chip.tsx";
import type { PathMentions } from "./path-mentions.ts";

/**
 * Renders the first mention type's `PathReader` (in plugin order) for the conversation shown at `where`, its reports
 * going to `paths`; none: no path is read.
 */
export function ConversationPathReader({
	paths,
	where,
}: {
	readonly paths: PathMentions;
	readonly where: MentionWhere;
}) {
	const types = useMentionTypes();
	const entry =
		types === undefined ? undefined : [...types.values()].find((item) => item.value.page.pathReader)?.value;
	const type = entry?.type.name;
	const report = useMemo(
		() => (reading: PathReading<JsonValue> | undefined) =>
			paths.setReader(type === undefined || reading === undefined ? undefined : { type, reading }),
		[paths, type],
	);
	// A reader gone (its plugin removed or reloaded without one) places nothing more.
	useEffect(() => () => report(undefined), [report]);
	const PathReader = entry?.page.pathReader;
	return PathReader === undefined ? null : <PathReader report={report} where={where} />;
}
