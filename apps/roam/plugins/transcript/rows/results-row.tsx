// What a turn's calls made for the reader (Max's Transcript spec, "Result"), each as its tool's card draws it, in
// place right after its call (a settled script's calls' at the script's place): nothing shows after the answer. Each
// re-renders at the frames that change its own call's slot.

import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { nestedToolCall, toolCallOf } from "../cards.ts";
import { type NestedCall, ToolCards } from "../contract.web.ts";
import type { CallRef, ResultRef } from "../rows.ts";
import { useCallSlots, useCallStatus, useTranscript } from "../transcript-context.ts";
import styles from "./rows.module.css";

/** `results`, in place, one below the other: one call's result, or a settled script's calls'. */
export function ResultsRow({ results }: { readonly results: readonly ResultRef[] }) {
	return (
		<div className={styles.results} data-transcript-results="">
			{results.map((result) =>
				result.kind === "call" ? (
					<Result key={result.call.toolCall} call={result.call} />
				) : (
					<NestedResult key={result.nested.toolCall} nested={result.nested} />
				),
			)}
		</div>
	);
}

/** One call's result, by its card. */
function Result({ call }: { readonly call: CallRef }) {
	const { session } = useTranscript();
	const [slot, nested] = useCallSlots(call);
	const status = useCallStatus(call);
	const Card = useRegistry(ToolCards)?.get(call.name)?.value.card.result;
	const tool = useMemo(() => toolCallOf(call, slot, nested, status, session), [call, slot, nested, status, session]);
	return Card === undefined ? null : <Card call={tool} inline />;
}

/**
 * A settled script's call `nested` (built once with the rows, `resultPlacement`): its result by its tool's card, as a
 * call of the run.
 */
function NestedResult({ nested }: { readonly nested: NestedCall }) {
	const Card = useRegistry(ToolCards)?.get(nested.name)?.value.card.result;
	const tool = useMemo(() => nestedToolCall(nested), [nested]);
	return Card === undefined ? null : <Card call={tool} inline />;
}
