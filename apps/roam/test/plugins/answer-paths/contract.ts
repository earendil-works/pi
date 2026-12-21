// The answer paths probe's shared names: a mention type whose page side reads the paths an answer writes (`web.tsx`).

import { obj, plugin, str } from "@earendil-works/pi-roam/v1";
import { defineMentionType } from "@earendil-works/pi-roam/v1/mentions";

/** The maker of the probe's names. */
export const pathProbePlugin = plugin("roam-test-answer-paths");

/** A path the probe knows: every one with a `known` folder at its start (`/known/…`, `~/known/…`, `known/…`). */
export const KnownPath = defineMentionType(pathProbePlugin.id("path"), obj({ path: str() }));

/** The probe's texts. */
export const messages = pathProbePlugin.messages({ en: { paths: "Known paths" } });
