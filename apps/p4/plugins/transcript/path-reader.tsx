// The path reader of a shown conversation (`PathMentions`, `path-mentions.ts`): the first mention type in plugin order
// with a `PathReader`, rendered once beside the transcript's rows, its reports taken as the conversation's reader.

import type { JsonValue } from "@earendil-works/p4/v1";
import type { MentionWhere } from "@earendil-works/p4/v1/mentions";
import type { PathRead } from "@earendil-works/p4/v1/web/mentions";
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
		types === undefined ? undefined : [...types.values()].find((item) => item.value.page.PathReader)?.value;
	const type = entry?.type.name;
	const report = useMemo(
		() => (read: PathRead<JsonValue> | undefined) =>
			paths.setReader(type === undefined || read === undefined ? undefined : { type, read }),
		[paths, type],
	);
	// A reader gone (its plugin removed or reloaded without one) reads nothing more.
	useEffect(() => () => report(undefined), [report]);
	const PathReader = entry?.page.PathReader;
	return PathReader === undefined ? null : <PathReader report={report} where={where} />;
}
