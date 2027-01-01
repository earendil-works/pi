// One value of an agent tools kind's Settings (a read's line limit, a script's output budget): a `PickRow` over preset
// values, the current one among them where it is none of them (an agent may set any value within the kind's bounds).

import { PickRow } from "@earendil-works/pi-roam/v1/web";
import type { LimitRowProps } from "./row-tokens.ts";

/** `LimitRow` drawn. */
export function LimitRowView({ label, description, presets, value, format, onPick, data, pending }: LimitRowProps) {
	const values = presets.includes(value) ? presets : [...presets, value].sort((a, b) => a - b);
	return (
		<PickRow
			presentation="dropdown"
			pending={pending}
			data={data}
			description={description}
			label={label}
			onPick={onPick === undefined ? undefined : (picked) => onPick(Number(picked))}
			options={values.map((option) => ({ value: String(option), label: format(option) }))}
			value={String(value)}
		/>
	);
}
