// The mention probe's shared names: its two mention types (plans the agent reads but the secret one; a slow search the
// test answers) and its texts.

import { obj, plugin, str } from "@earendil-works/pi-roam/v1";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";

/** The maker of the probe's names. */
export const mentionProbePlugin = plugin("roam-test-mention-probe");

/** Plans, found at once; the agent reads every one but `secret`. */
export const PlanMention = defineMentionType(mentionProbePlugin.id("plan"), obj({ id: str() }));

/** Things found by a search the test answers (`window.probeSearches`). */
export const SlowMention = defineMentionType(mentionProbePlugin.id("slow"), obj({ id: str() }));

/** The probe's texts. */
export const messages = mentionProbePlugin.messages({
	en: { plans: "Plans", slow: "Slow finds", templates: "Templates" },
});
