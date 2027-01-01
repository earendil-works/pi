// The clock's link in the title bar of every page of Pi. It opens a new window: on Android, from Pi's own installed app,
// that is the one way out of its scope, where Chrome's menu offers what installs the clock.

import { ButtonLink } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { pageHold, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { messages } from "./messages.ts";
import { CLOCK_PATH } from "./plugin.ts";

export default defineFacet((_host, self) => {
	pageHold(self, ClockLink);
	self.contribute(Translations, messages.translations);
});

/** The link to the clock's page. */
export function ClockLink() {
	const { t } = useMessages(messages);
	return (
		<TitleBarItem>
			<ButtonLink
				hierarchy="tertiary"
				href={`${CLOCK_PATH}?install`}
				target="_blank"
				rel="noopener"
				data-clock-link=""
			>
				{t("clock")}
			</ButtonLink>
		</TitleBarItem>
	);
}
