// The owner's Plugins chip (target §21, "Plugins"): a status in the title bar, its words shown ("1 plugin
// changed", "Restart needed", "Apply failed"; on a phone, compact, short ones: "1 change", "Restart", "Failed"; the
// full words always its accessible name), from the owner's `pi.control.plugins`, in the state `chipState` says, inside
// a link to the Plugins page, the coding app's (`/-/~plugins?app=pi.coding.app`, the chrome's `PluginsPage` under the
// app's header), wherever it shows. The chrome can't import
// another plugin's files, so it builds the addresses from the apps' ids and pieces as data. A person who isn't an
// owner never holds the object (the frame's page hold asks only for an owner).

import { Chip, Link } from "@earendil-works/elanor-react";
import { CodingApp } from "@earendil-works/p4/v1/coding";
import { ControlPlugins } from "@earendil-works/p4/v1/control";
import {
	ErrorIcon,
	type Hold,
	homePath,
	type Read,
	useHeld,
	useLinkHref,
	useMe,
	useMessages,
	WarningIcon,
} from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { type ChipState, chipState } from "./chip-state.ts";
import { messages } from "./messages.ts";

/**
 * The owner's `pi.control.plugins`, the page's one reference, reading what `read` names; loading for anyone else (nothing
 * held).
 */
export function useOwnerPlugins<const R extends Read<typeof ControlPlugins>>(read: R): Hold<typeof ControlPlugins, R> {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	// Only an owner asks: the object admits nobody else, and a refused hold would be one more round trip per page.
	return useHeld(ControlPlugins, owner ? {} : undefined, read);
}

/** What the chip reads. */
const CHIP = ["marks", "failures"] as const;

/** The chip's state for the page: none for anyone but an owner. */
export function usePluginsChip(): ChipState {
	const plugins = useOwnerPlugins(CHIP);
	const marks = plugins.kind === "ready" ? plugins.held.data.marks : undefined;
	const failures = plugins.kind === "ready" ? plugins.held.data.failures : undefined;
	// One state object while the marks and the failures stay: the chrome's bars take it as a prop.
	return useMemo(
		() => (marks === undefined || failures === undefined ? NO_CHIP : chipState(marks, failures)),
		[marks, failures],
	);
}

const NO_CHIP = { kind: "none" } as const;

/** The coding app's Plugins page, in the home form (the app's id and its piece are the coding app's). */
export const PLUGINS_PAGE = homePath(["~plugins"], { kind: "app", app: CodingApp });

/**
 * The chip, for a state that shows one: its icon and words, on a phone its icon alone; its words its accessible name
 * on both (a status takes its name from its label, not from its text, and the link around it takes the status's);
 * a click opens the Plugins page (a history step).
 */
export function PluginsChip({
	state,
	compact,
}: {
	readonly state: Exclude<ChipState, { readonly kind: "none" }>;
	/** A phone's: its icon and a short word ("1 change", "Restart"); the full words stay its name. */
	readonly compact: boolean;
}) {
	const { t } = useMessages(messages);
	const short =
		state.kind === "failed"
			? t("applyFailedShort")
			: state.kind === "restart"
				? t("restartShort")
				: t("changesShort", state.count);
	const linkHref = useLinkHref();
	const text =
		state.kind === "failed"
			? t("applyFailed")
			: state.kind === "restart"
				? t("restartNeeded")
				: t("pluginsChanged", state.count);
	const Icon = state.kind === "failed" ? ErrorIcon : WarningIcon;
	return (
		<Link data-plugins-link="" href={linkHref(PLUGINS_PAGE)}>
			<Chip.Root
				aria-label={text}
				data-plugins-chip={state.kind}
				density="compact"
				role="status"
				semantic={state.kind === "failed" ? "negative" : "warning"}
				variant="soft"
			>
				<Chip.Icon>
					<Icon />
				</Chip.Icon>
				<Chip.Label>{compact ? short : text}</Chip.Label>
			</Chip.Root>
		</Link>
	);
}

/**
 * The owner's page hold (`pageHold`): `pi.control.plugins` held for the page's life, so the chip shows
 * at once.
 */
export function OwnerPluginsHold() {
	useOwnerPlugins(CHIP);
	return null;
}
