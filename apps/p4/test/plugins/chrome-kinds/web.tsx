// The chrome's thing fixtures on the page (test code, plain elements with `data-` hooks): the card's two views (its
// front beside the navigation, its poster the whole page), the shape's interface view (its outline), the tag's title
// and icon with no view (it opens in its Settings face), and a second view of a person and of a group (beside the test
// app's one each), so their View menus have two choices.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { DescriptionIcon, groupView, interfaceViews, personView, thingPage } from "@earendil-works/p4/v1/web";
import { CardKind, label, ShapeV1, TagKind } from "./contract.ts";
import { chromeKindsPlugin } from "./plugin.ts";

/** The fixtures' texts. */
const messages = chromeKindsPlugin.messages({
	en: {
		shape: "Shape",
		use: "Use",
		front: "Front",
		poster: "Poster",
		outline: "Outline",
		card: "Card",
		badge: "Badge",
		tag: "Tag",
	},
});

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, CardKind, {
		title: label("card"),
		Icon: DescriptionIcon,
		views: [
			{
				view: chromeKindsPlugin.view("front"),
				title: label("front"),
				area: "main",
				route: {
					parse: (piece: readonly string[]) => ({ value: piece[0] ?? "", inner: piece.slice(1) }),
					format: (value: string) => (value === "" ? [] : [value]),
				},
				View: () => <p data-card="front" />,
			},
			{
				view: chromeKindsPlugin.view("poster"),
				title: label("poster"),
				area: "page",
				View: () => <p data-card="poster" />,
			},
		],
	});
	thingPage(self, TagKind, { title: label("tag"), Icon: DescriptionIcon, views: [] });
	interfaceViews(self, ShapeV1, [
		{
			view: chromeKindsPlugin.view("outline"),
			title: label("outline"),
			area: "main",
			View: () => <p data-card="outline" />,
		},
	]);
	personView(self, {
		view: chromeKindsPlugin.view("badge"),
		title: label("badge"),
		View: ({ person }) => <p data-badge={person} />,
	});
	groupView(self, {
		view: chromeKindsPlugin.view("badge"),
		title: label("badge"),
		View: ({ group }) => <p data-badge={group} />,
	});
});
