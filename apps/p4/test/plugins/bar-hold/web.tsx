// A page hold with a compact title-bar link on every page, for the frame and shared phone bar tests.

import { ButtonLink } from "@earendil-works/elanor-react";
import { defineFacet } from "@earendil-works/p4/v1";
import { homePath, pageHold, useLinkHref } from "@earendil-works/p4/v1/web";
import { TitleBarItem } from "@earendil-works/p4/v1/web/chrome";

/** The control, in the bar wherever the page is. */
function BarHold() {
	const href = useLinkHref();
	return (
		<TitleBarItem>
			<ButtonLink data-bar-hold="" density="compact" hierarchy="tertiary" href={href(homePath([]))}>
				Aa
			</ButtonLink>
		</TitleBarItem>
	);
}

export default defineFacet((_host, self) => {
	pageHold(self, BarHold);
});
