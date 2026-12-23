// The people-role plugin on the page (test code): its texts, which Share names the role by.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { peopleRolePlugin } from "./plugin.ts";

/** The plugin's texts. */
const messages = peopleRolePlugin.messages({ en: { moderator: "Moderator", moderate: "Moderate" } });

export default defineFacet((_host, self) => self.contribute(Translations, messages.translations));
