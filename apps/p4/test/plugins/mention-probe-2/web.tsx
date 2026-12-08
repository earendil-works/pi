// The second mention probe's page side (after the first in plugin order): a picks type found at once, its group after
// the first probe's own; a button in the row below the field that inserts `z`, after the first probe's three.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import { composerPart, DescriptionIcon, mentionType, rankLabel, type SourceProps } from "@earendil-works/p4/v1/web";
import { useEffect } from "react";
import { messages, PickMention, secondProbePlugin } from "./contract.ts";

export default defineFacet((_host, self) => {
	mentionType(self, PickMention, { title: messages.message("picks"), Icon: DescriptionIcon, Source: PickSource });
	composerPart(self, {
		slot: "footer",
		part: secondProbePlugin.id("footer-z"),
		Button: ({ insert }) => (
			<button data-probe-button="footer-z" onClick={() => insert("z ")} type="button">
				z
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
