// One value of an agent tools kind's Settings (a read's line limit, a script's output budget): a `PickRow` over preset
// values, the current one among them where it is none of them (an agent may set any value within the kind's bounds).

import { PickRow } from "@earendil-works/pi-roam/v1/web";
import type { ReactNode } from "react";

/** What a `LimitRow` takes: its presets, its value and how a value reads; read only without `onPick`. */
export type LimitRowProps = {
	readonly label: ReactNode;
	readonly description?: ReactNode;
	/** The values offered, in ascending order. */
	readonly presets: readonly number[];
	readonly value: number;
	/** A value as the person reads it (`2,000 lines`, `50 KB`). */
	readonly format: (value: number) => string;
	/** Hold further picks while saving without taking the trigger away. */
	readonly pending?: boolean;
	readonly onPick?: (value: number) => void;
	readonly data?: Readonly<Record<`data-${string}`, string | undefined>>;
};

/** A value picked among `presets` (and the value itself), shown as `format` reads it. */
export function LimitRow({ label, description, presets, value, format, onPick, data, pending }: LimitRowProps) {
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
