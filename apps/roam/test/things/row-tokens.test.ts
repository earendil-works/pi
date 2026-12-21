// The settings rows' props (`src/things/row-tokens.ts`, `/v1/web`), checked by the type checker: a pressed row is a
// link or an action, never both, and a link takes no `disabled`; the knobs nobody used are gone (`TitleRow`'s `end`,
// `CheckRow`'s and `InputRow`'s `Icon`). Each refused shape is a `@ts-expect-error` that `npm run check` fails on once
// the type takes it again; the test itself only counts the shapes the types take.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ActionRow, CheckRow, ChoiceRow, InputRow, TitleRow, ValueRow } from "@earendil-works/pi-roam/v1/web";
import type { ComponentProps } from "react";

type ActionProps = ComponentProps<typeof ActionRow>;
type ChoiceProps = ComponentProps<typeof ChoiceRow>;
type ValueProps = ComponentProps<typeof ValueRow>;

const press = () => {};

describe("a row's press", () => {
	it("is a link or an action, never both", () => {
		const taken: unknown[] = [
			{ label: "Open", href: "/t/plan" } satisfies ActionProps,
			{ label: "Delete", onChoose: press, disabled: true } satisfies ActionProps,
			{ Icon: undefined, name: "Team", href: "/w/team" } satisfies ChoiceProps,
			{ Icon: undefined, name: "Team", onChoose: press, disabled: false } satisfies ChoiceProps,
			// The current choice: inert.
			{ Icon: undefined, name: "Here", current: true } satisfies ChoiceProps,
			{ label: "Owner", value: "Anna", href: "/p/anna" } satisfies ValueProps,
			{ label: "Model", value: "Opus", onChoose: press } satisfies ValueProps,
			// A value shown.
			{ label: "Size", value: "2 kB" } satisfies ValueProps,
		];
		// @ts-expect-error a link runs no press beside the page following it
		const linkPressed: ActionProps = { label: "Open", href: "/t/plan", onChoose: press };
		// @ts-expect-error a link can't be held
		const linkHeld: ActionProps = { label: "Open", href: "/t/plan", disabled: true };
		// @ts-expect-error an action row presses something
		const actionNone: ActionProps = { label: "Open" };
		// @ts-expect-error a link runs no press beside the page following it
		const choiceLinkPressed: ChoiceProps = { Icon: undefined, name: "Team", href: "/w/team", onChoose: press };
		// @ts-expect-error a link can't be held
		const choiceLinkHeld: ChoiceProps = { Icon: undefined, name: "Team", href: "/w/team", disabled: true };
		// @ts-expect-error a link runs no press beside the page following it
		const valueLinkPressed: ValueProps = { label: "Owner", href: "/p/anna", onChoose: press };
		assert.equal(taken.length, 8);
		assert.equal([linkPressed, linkHeld, actionNone, choiceLinkPressed, choiceLinkHeld, valueLinkPressed].length, 6);
	});
});

describe("the knobs nobody used", () => {
	it("are gone", () => {
		// @ts-expect-error a title row ends with its gear
		const titleEnd: ComponentProps<typeof TitleRow> = { name: "Plan", level: 1, end: null };
		// @ts-expect-error a check row has no icon
		const checkIcon: ComponentProps<typeof CheckRow> = { label: "Start", checked: true, onChange: press, Icon: Box };
		const inputIcon: ComponentProps<typeof InputRow> = {
			label: "Code",
			value: "",
			onChange: press,
			// @ts-expect-error an input row has no icon
			Icon: Box,
		};
		assert.equal([titleEnd, checkIcon, inputIcon].length, 3);
	});
});

/** An icon. */
function Box() {
	return null;
}
