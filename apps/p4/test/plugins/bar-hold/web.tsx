// A page hold with a title-bar control (`plugins/chrome/test/frame.test.ts`, "a page hold's title-bar item"): a
// plugin's control on every page, as a font switcher in the bar would be.

import { defineFacet } from "@earendil-works/p4/v1";
import { pageHold } from "@earendil-works/p4/v1/web";
import { TitleBarItem } from "@earendil-works/p4/v1/web/chrome";

/** The control, in the bar wherever the page is. */
function BarHold() {
	return (
		<TitleBarItem>
			<button data-bar-hold="" type="button">
				Aa
			</button>
		</TitleBarItem>
	);
}

export default defineFacet((_host, self) => {
	pageHold(self, BarHold);
});
