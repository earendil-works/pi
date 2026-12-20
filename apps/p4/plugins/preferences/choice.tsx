// `PreferenceChoice`'s implementation (`contract.web.ts`): a preference's choice among values as a row of the kit's
// (`PickRow`), a pick saved at once and a refusal under the row.

import { ErrorLine, PickRow, useAction } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import styles from "./choice.module.css";
import type { PreferenceChoiceProps } from "./contract.web.ts";

/**
 * The choice (see `PreferenceChoice`): each pick of another value sent through an action of its own that lets picks
 * overlap, so the latest pick wins. A row's values are texts: a number value goes to the row as its text and back.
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
	// No value: the placeholder stands as the chosen one, picking it changes nothing.
	const shown = value === null ? [{ value: NONE, label: placeholder ?? "" }, ...offered] : offered;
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
				options={shown}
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

/** The placeholder's value in the row: one no option has (theirs are names, language tags, numbers, ""). */
const NONE = "\u0000";
