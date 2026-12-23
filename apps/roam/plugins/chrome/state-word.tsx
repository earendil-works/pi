// A plugin's state in a short word (the Plugins app's rows and a plugin's view).

import type { PluginEntryState } from "@earendil-works/pi-roam/v1/control";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ChromeWords, messages } from "./messages.ts";
import styles from "./plugins-page.module.css";

/** A plugin's state in a short word, at its row's end. */
export function StateWord({ state }: { readonly state: PluginEntryState }) {
	const { t } = useMessages(messages);
	const word = stateWord(state, t);
	return (
		<span className={styles.state} data-state={state.kind}>
			{word}
		</span>
	);
}

/** `state` in a short word. */
function stateWord(state: PluginEntryState, t: ChromeWords): string {
	switch (state.kind) {
		case "failed":
			return state.changedSince ? t("stateFailedChanged") : t("stateFailed");
		case "changed":
			return t("stateChanged");
		case "needs_install":
			return state.next === "apply" ? t("stateInstall") : t("stateInstallRestart");
		case "loaded":
			return t("stateRunning");
		case "refused":
			return t("stateRefused");
		case "refused_running":
			return t("stateRefusedRunning");
		case "shadowed":
			return t("stateShadowed");
		case "off":
			return t("stateOff");
		case "off_pending":
			return t("stateOffPending");
		case "on_pending":
			return t("stateOnPending");
	}
}
