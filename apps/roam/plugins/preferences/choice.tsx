// `PreferenceChoice`'s implementation (`contract.web.ts`): a preference's choice among values as a row of the kit's
// (`PickRow`), a pick saved at once and a refusal under the row.

import { ErrorLine, PickRow, useAction } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useRef, useState } from "react";
import styles from "./choice.module.css";
import type { PreferenceChoiceProps } from "./contract.web.ts";

/** No value in the row: one no option has (theirs are names, language tags, numbers, ""), so the placeholder shows. */
const NONE = "\u0000";

/**
 * The choice (see `PreferenceChoice`): each pick of another value sent through an action of its own that lets picks
 * overlap, so the latest pick wins, and the latest pick's refusal alone shows (a pick takes the one before away). A
 * row's values are texts: a number value goes to the row as its text and back (a choice's values are all texts or all
 * numbers, so no two share one). No value: the placeholder stands as the value, never among the options.
 */
export function PreferenceChoicePart({
	label,
	description,
	value,
	placeholder,
	options,
	onPick,
	data,
}: PreferenceChoiceProps<string | number>) {
	const action = useAction();
	// The latest pick's refusal alone: an earlier pick refused after a later one says nothing any more.
	const [refusal, setRefusal] = useState<string>();
	const latest = useRef(0);
	// The value picked last: while a pick is out it, not the value shown, is what another pick changes.
	const picked = useRef<string | number | null>(null);
	const pick = async (next: string | number) => {
		const mine = ++latest.current;
		picked.current = next;
		setRefusal(undefined);
		const saved = await action.overlap((ctx) => onPick(next, ctx));
		if (mine === latest.current) setRefusal(saved.kind === "failed" ? saved.error : undefined);
	};
	const offered = useMemo(
		() => options.map((option) => ({ value: String(option.value), label: option.label })),
		[options],
	);
	return (
		<>
			<PickRow
				data={data}
				description={description}
				label={label}
				onPick={(text) => {
					const next = options.find((option) => String(option.value) === text)?.value;
					if (next !== undefined && next !== (action.pending ? picked.current : value)) void pick(next);
				}}
				options={offered}
				{...(placeholder === undefined ? {} : { placeholder })}
				value={value === null ? NONE : String(value)}
			/>
			{refusal === undefined ? null : (
				<li className={styles.failure}>
					<ErrorLine text={refusal} />
				</li>
			)}
		</>
	);
}
