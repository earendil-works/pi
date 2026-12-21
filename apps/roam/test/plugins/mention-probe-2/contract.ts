// The second mention probe's shared names (a repository of its own, after the first in plugin order): a mention type
// found at once, and its texts.

import { obj, plugin, str } from "@earendil-works/pi-roam/v1";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";

/** The maker of the probe's names. */
export const secondProbePlugin = plugin("roam-test-mention-probe-2");

/** Picks, found at once. */
export const PickMention = defineMentionType(secondProbePlugin.id("pick"), obj({ id: str() }));

/** The probe's texts. */
export const messages = secondProbePlugin.messages({ en: { picks: "Picks" } });
