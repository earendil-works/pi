// The transcript plugin's view and app tokens (target §2, "Names"; §21): what other plugins name its views by. Data
// only (`@earendil-works/pi-roam/v1/transcript`): every facet imports it.

import { transcriptPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** A session's own view (`pi.transcript.session`): its transcript above its composer. */
export const SessionView = transcriptPlugin.view("session");
