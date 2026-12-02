// The notes plugin's worker facet: serves `Notes`, its count kept in a document.

import { constant, defineDocument, defineFacet, int, obj } from "@earendil-works/chord";
import { Notes } from "../contracts/contract.ts";
import { label } from "./label.ts";

const Count = defineDocument("count", { schema: obj({ n: int() }), version: 1, initial: () => ({ n: 0 }) });

export default defineFacet((host) =>
	host.serve(Notes, (_params, _principal, self) => {
		const count = self.document(Count);
		return {
			label: constant(label),
			count: self.derive([count], ([value]) => value.n),
			add: async (ctx) => {
				await count.change((draft) => {
					draft.n += 1;
				}, ctx);
				return count.value.n;
			},
		};
	}),
);
