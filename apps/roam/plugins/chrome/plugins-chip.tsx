// The owner's Plugins status in the title bar links to the Plugins page. The full label names the link and
// the live status, including on a phone where only changes and updates show a count.
// A person who isn't an owner never holds the object (the frame's page hold asks only for an owner).

import { ButtonLink } from "@earendil-works/elanor-react";
import { ControlPlugins, type PluginsStatus } from "@earendil-works/pi-roam/v1/control";
import {
	ErrorIcon,
	type Hold,
	homePath,
	PolicyIcon,
	PublishedWithChangesIcon,
	type Read,
	RestartAltIcon,
	ShapesIcon,
	useHeld,
	useLinkHref,
	useMe,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useId } from "react";
import { PluginsApp } from "./contract.web.ts";
import { type ChromeWords, messages } from "./messages.ts";
import styles from "./top-bar.module.css";

/**
 * The owner's `pi.control.plugins`, the page's one reference, reading what `read` names; loading for anyone else (nothing
 * held).
 */
export function useOwnerPlugins<const R extends Read<typeof ControlPlugins>>(read: R): Hold<typeof ControlPlugins, R> {
	const owner = useOwner();
	// Only an owner asks: the object admits nobody else, and a refused hold would be one more round trip per page.
	return useHeld(ControlPlugins, owner ? {} : undefined, read);
}

/** Whether the person signed in is an owner: the ways into the Plugins page show only for one. */
export function useOwner(): boolean {
	const me = useMe();
	return me?.kind === "person" && me.owner;
}

/** What the chip reads: the status the server works out. */
const CHIP = ["status"] as const;

/**
 * The chip's state for the page, as the server says it (one object while it says the same: the chrome's bars take it
 * as a prop); none for anyone but an owner, or while it isn't known.
 */
export function usePluginsChip(): PluginsStatus {
	const plugins = useOwnerPlugins(CHIP);
	return plugins.kind === "ready" ? plugins.held.data.status : NO_CHIP;
}

const NO_CHIP: PluginsStatus = { kind: "none" };

/** The owner's Plugins app's page, in the home form. */
export const PLUGINS_PAGE = homePath([], PluginsApp);

const ICONS = {
	updates: ShapesIcon,
	changed: PublishedWithChangesIcon,
	restart: RestartAltIcon,
	failed: ErrorIcon,
	policy: PolicyIcon,
};

/** A link to Plugins, never an action on the pending changes. */
export function PluginsChip({
	state,
	compact,
}: {
	readonly state: Exclude<PluginsStatus, { readonly kind: "none" }>;
	readonly compact: boolean;
}) {
	const { t } = useMessages(messages);
	const linkHref = useLinkHref();
	const id = useId();
	const text = chipText(state, t);
	const Icon = ICONS[state.kind];
	const counted = compact && (state.kind === "changed" || state.kind === "updates");
	return (
		<ButtonLink
			aria-labelledby={id}
			className={compact ? styles.compact : styles.plugins}
			data-plugins-link=""
			hierarchy="tertiary"
			href={linkHref(PLUGINS_PAGE)}
			semantic={state.kind === "failed" || state.kind === "policy" ? "negative" : "neutral"}
		>
			<output aria-label={text} aria-live="polite" className={styles.status} data-plugins-chip={state.kind} id={id}>
				<Icon />
				{counted ? (
					<span
						className={styles.count}
						data-plugins-count={state.count > 9 ? "overflow" : ""}
						aria-hidden="true"
						dir="ltr"
					>
						{t("pluginCount", state.count)}
					</span>
				) : null}
				{compact ? null : <span className={styles.label}>{text}</span>}
			</output>
		</ButtonLink>
	);
}

/** The short status for the Plugins row in Settings. */
export function chipShort(state: Exclude<PluginsStatus, { readonly kind: "none" }>, t: ChromeWords): string {
	switch (state.kind) {
		case "failed":
			return t("applyFailedShort");
		case "policy":
			return t("policyShort");
		case "restart":
			return t("restartShort");
		case "changed":
			return t("changesShort", state.count);
		case "updates":
			return t("updatesShort", state.count);
	}
}

/** A status in its full words. */
function chipText(state: Exclude<PluginsStatus, { readonly kind: "none" }>, t: ChromeWords): string {
	switch (state.kind) {
		case "failed":
			return t("pluginsFailed", state.count);
		case "policy":
			return t("policyProblem");
		case "restart":
			return t("restartNeeded");
		case "changed":
			return t("pluginsChanged", state.count);
		case "updates":
			return t("updatesAvailable", state.count);
	}
}

/**
 * The owner's page hold (`pageHold`): `pi.control.plugins` held for the page's life, so the chip shows
 * at once.
 */
export function OwnerPluginsHold() {
	useOwnerPlugins(CHIP);
	return null;
}
