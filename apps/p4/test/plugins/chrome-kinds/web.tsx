// The chrome's thing fixtures on the page (test code, plain elements with `data-` hooks): the card's two views (its
// front beside the navigation, its poster the whole page), the shape's interface view (its outline), the tag's title
// and icon with no view (it opens in its Settings face), and a second view of a person and of a group (beside the test
// app's one each), so their view choices are two.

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
		icon: DescriptionIcon,
		views: [
			{
				id: chromeKindsPlugin.view("front"),
				title: label("front"),
				area: "main",
				route: {
					parse: (piece: readonly string[]) => ({ value: piece[0] ?? "", inner: piece.slice(1) }),
					format: (value: string) => (value === "" ? [] : [value]),
				},
				component: () => <p data-card="front" />,
			},
			{
				id: chromeKindsPlugin.view("poster"),
				title: label("poster"),
				area: "page",
				component: () => <p data-card="poster" />,
			},
		],
	});
	thingPage(self, TagKind, { title: label("tag"), icon: DescriptionIcon, views: [], configuration: true });
	interfaceViews(self, ShapeV1, [
		{
			id: chromeKindsPlugin.view("outline"),
			title: label("outline"),
			area: "main",
			component: () => <p data-card="outline" />,
		},
	]);
	personView(self, {
		id: chromeKindsPlugin.view("badge"),
		title: label("badge"),
		component: ({ person }) => <p data-badge={person} />,
	});
	groupView(self, {
		id: chromeKindsPlugin.view("badge"),
		title: label("badge"),
		component: ({ group }) => <p data-badge={group} />,
	});
});
