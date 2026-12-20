// `PreferenceChoice`'s implementation (`contract.web.ts`): a preference's choice among values as a row of the kit's
// (`PickRow`), a pick saved at once and a refusal under the row.

import { ErrorLine, PickRow, useAction } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import styles from "./choice.module.css";
import type { PreferenceChoiceProps } from "./contract.web.ts";

/** No value in the row: one no option has (theirs are names, language tags, numbers, ""), so the placeholder shows. */
const NONE = "\u0000";

/**
 * The choice (see `PreferenceChoice`): each pick of another value sent through an action of its own that lets picks
 * overlap, so the latest pick wins. A row's values are texts: a number value goes to the row as its text and back (a
 * choice's values are all texts or all numbers, so no two share one). No value: the placeholder stands as the value,
 * never among the options.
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
					if (next !== undefined && next !== value) action.overlap((ctx) => onPick(next, ctx));
				}}
				options={offered}
				{...(placeholder === undefined ? {} : { placeholder })}
				value={value === null ? NONE : String(value)}
			/>
			{action.error === undefined ? null : (
				<li className={styles.failure}>
					<ErrorLine text={action.error} />
				</li>
			)}
		</>
	);
}
