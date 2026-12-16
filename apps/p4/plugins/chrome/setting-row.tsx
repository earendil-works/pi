// The rows of the person's own modal route (`me-modal-route.tsx` and its sections), on Elanor's grid of four columns:
// a row's label, the line under it, over the first two; a column of room; its control or its value in the last, at
// the row's end. Where the grid itself is narrower than 40rem (a phone's sheet), a control stacks under its label at
// the row's whole width (room for a dropdown's value, a field's text, a finger), while a value stays beside its label
// at the row's end, as a list's does. A row about one thing with an act on it (a sign-in's Sign out) gives its name and
// line the first three columns and keeps the act beside them at the row's end at every width. The modal route owns
// the row; what stands at its end (a preference's control) gets only the ids that name it.

import { Grid } from "@earendil-works/elanor-react";
import type { RowData } from "@earendil-works/p4/v1/web/kit";
import type { PreferenceControlProps } from "@earendil-works/p4/v1/web/preferences";
import { type ReactNode, useId } from "react";
import styles from "./setting-row.module.css";

/** A group's rows, on one grid of four columns. */
export function SettingRows({ children, data }: { readonly children: ReactNode; readonly data?: RowData }) {
	return (
		<Grid.Root className={styles.rows} columns={4} {...data}>
			{children}
		</Grid.Root>
	);
}

/**
 * A setting changed in place: `label` (with `description` under it) at the start, at the end the control `children`
 * draws from the ids naming it (`aria-labelledby`, `aria-describedby`); under the label in a narrow grid.
 */
export function SettingRow({
	label,
	description,
	data,
	children,
}: {
	readonly label: ReactNode;
	readonly description?: ReactNode;
	readonly data?: RowData;
	readonly children: (named: PreferenceControlProps) => ReactNode;
}) {
	const labelledBy = useId();
	const described = useId();
	const describedBy = description === undefined ? undefined : described;
	return (
		<Grid.Subgrid className={styles.row} {...data}>
			<Grid.Item className={styles.start} span={STACKED_LABEL}>
				<span className={styles.label} id={labelledBy}>
					{label}
				</span>
				{description === undefined ? null : (
					<span className={styles.description} id={describedBy}>
						{description}
					</span>
				)}
			</Grid.Item>
			<Grid.Item className={styles.end} span={STACKED_END} start={END}>
				{children({ labelledBy, describedBy })}
			</Grid.Item>
		</Grid.Subgrid>
	);
}

/** A setting read only: `label` at the start, `value` at the end, beside it at every width. */
export function SettingValueRow({
	label,
	value,
	data,
}: {
	readonly label: ReactNode;
	readonly value: ReactNode;
	readonly data?: RowData;
}) {
	return (
		<Grid.Subgrid className={styles.row} {...data}>
			<Grid.Item className={styles.start} span={BESIDE_LABEL}>
				<span className={styles.label}>{label}</span>
			</Grid.Item>
			<Grid.Item className={`${styles.end} ${styles.beside}`} span={BESIDE_END} start="end">
				<span className={styles.value}>{value}</span>
			</Grid.Item>
		</Grid.Subgrid>
	);
}

/**
 * A row about one thing with an act on it at its end (a sign-in's Sign out): `label` with `description` under it over
 * the first three columns, the act `children` at the row's end in the last, beside them at every width.
 */
export function SettingActRow({
	label,
	description,
	data,
	children,
}: {
	readonly label: ReactNode;
	readonly description: ReactNode;
	readonly data?: RowData;
	readonly children: ReactNode;
}) {
	return (
		<Grid.Subgrid className={styles.row} {...data}>
			<Grid.Item className={styles.start} span={ACT_LABEL}>
				<span className={styles.label}>{label}</span>
				<span className={styles.description}>{description}</span>
			</Grid.Item>
			<Grid.Item className={`${styles.end} ${styles.act}`} span={1} start="end">
				{children}
			</Grid.Item>
		</Grid.Subgrid>
	);
}

/** A control's label: the row's whole width in a narrow grid, else the first two of four columns. */
const STACKED_LABEL = { base: "full", xSmall: 2 } as const;

/** A control: under its label in a narrow grid, else the last of four columns. */
const STACKED_END = { base: "full", xSmall: 1 } as const;

/** An end at the row's end, from the grid's width where it stands beside its label. */
const END = { xSmall: "end" } as const;

/** A value's label: the first two of four columns at every width. */
const BESIDE_LABEL = 2;

/** A value: the last two of four columns in a narrow grid, else the last one. */
const BESIDE_END = { base: 2, xSmall: 1 } as const;

/** An act's thing: its name and its line over the first three of four columns at every width. */
const ACT_LABEL = 3;
