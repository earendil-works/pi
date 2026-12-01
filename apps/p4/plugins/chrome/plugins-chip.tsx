// The owner's Plugins chip (target §21 "Super Admin", Plugins): a status in the top bar, not a button (its text is its
// accessible name), from the owner's `control.plugins`, in the state `chipState` says. A person who isn't an owner
// never holds the object (the frame's page hold asks only for an owner).

import { Chip } from "@earendil-works/elanor-react";
import { ControlPlugins, type Reference } from "@earendil-works/p4/v1";
import {
	ErrorIcon,
	type LiveRef,
	useHeld,
	useLive,
	useMe,
	useMessages,
	useWatch,
	WarningIcon,
} from "@earendil-works/p4/v1/web";
import { type ChipState, chipState } from "./chip-state.ts";
import { messages } from "./messages.ts";

/** The owner's `control.plugins`, the page's one reference; `undefined` for anyone else and while it loads. */
export function useOwnerPlugins(): Reference<typeof ControlPlugins> | undefined {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	// Only an owner asks: the object admits nobody else, and a refused hold would be one more round trip per page.
	const ref = useHeld(ControlPlugins, owner ? {} : undefined);
	return useLive(ref as (Reference<typeof ControlPlugins> & LiveRef) | undefined);
}

/** The chip's state for the page: none for anyone but an owner. */
export function usePluginsChip(): ChipState {
	const plugins = useOwnerPlugins();
	const marks = useWatch(plugins?.marks);
	const failedAtStart = useWatch(plugins?.failedAtStart);
	const lastApply = useWatch(plugins?.lastApply);
	if (marks === undefined || failedAtStart === undefined || lastApply === undefined) return { kind: "none" };
	return chipState(marks, { failedAtStart, lastApply });
}

/** The chip, for a state that shows one: its icon and words, on a phone its icon alone (the words its name). */
export function PluginsChip(props: {
	readonly state: Exclude<ChipState, { readonly kind: "none" }>;
	readonly narrow: boolean;
}) {
	const { state, narrow } = props;
	const { t } = useMessages(messages);
	const text =
		state.kind === "failed"
			? t("applyFailed")
			: state.kind === "restart"
				? t("restartNeeded")
				: t("pluginsChanged", state.count);
	const Icon = state.kind === "failed" ? ErrorIcon : WarningIcon;
	return (
		<Chip.Root
			aria-label={narrow ? text : undefined}
			data-plugins-chip={state.kind}
			density="compact"
			role="status"
			semantic={state.kind === "failed" ? "negative" : "warning"}
			variant="soft"
		>
			<Chip.Icon>
				<Icon />
			</Chip.Icon>
			{narrow ? null : <Chip.Label>{text}</Chip.Label>}
		</Chip.Root>
	);
}

/** The owner's page hold (`pageHold`): `control.plugins` held for the page's life, so the chip shows at once. */
export function OwnerPluginsHold() {
	useOwnerPlugins();
	return null;
}
