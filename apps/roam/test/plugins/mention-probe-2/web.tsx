// The second mention probe's page side (after the first in plugin order): a picks type found at once, its group after
// the first probe's own; a button in the row below the field that inserts `z`, after the first probe's three; a chip in
// the row under the composer's frame that inserts `an idea`.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { DescriptionIcon } from "@earendil-works/pi-roam/v1/web";
import { mentionType, type SourceProps } from "@earendil-works/pi-roam/v1/web/mentions";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { messages, PickMention, secondProbePlugin } from "./contract.ts";

export default defineFacet((_host, self) => {
	mentionType(self, PickMention, { title: messages.message("picks"), icon: DescriptionIcon, source: PickSource });
	composerPart(self, {
		slot: "footer",
		part: secondProbePlugin.id("footer-z"),
		component: ({ insert }) => (
			<button data-probe-button="footer-z" onClick={() => insert("z ")} type="button">
				z
			</button>
		),
	});
	composerPart(self, {
		slot: "below",
		part: secondProbePlugin.id("below-idea"),
		component: ({ insert }) => (
			<button data-probe-button="below-idea" onClick={() => insert("an idea ")} type="button">
				An idea
			</button>
		),
	});
	self.contribute(Translations, messages.translations);
});

/** One pick, "Pick one", at once. */
function PickSource({ query, report }: SourceProps<{ id: string }>) {
	useEffect(() => {
		const score = rankLabel(query, "Pick one");
		report({
			query,
			items: score > 0 ? [{ key: "one", subject: { id: "one" }, label: "Pick one", score }] : [],
			done: true,
		});
	}, [query, report]);
	return null;
}
