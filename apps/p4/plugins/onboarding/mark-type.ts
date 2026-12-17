// The provider type a provider thing's kind names (`markTypeOf`), which a provider's mark takes: the tour's squares
// and rows draw providers' marks as Home does (its `markTypeOf`, the same rule).

import type { KindName } from "@earendil-works/p4/v1";
import { BUILT_IN_PROVIDERS, builtInKindOf } from "@earendil-works/p4/v1/providers";
import { RadiusModels } from "@earendil-works/p4/v1/radius";

/** The provider type of a provider thing of kind `kind`: a built-in kind's, `"radius"`, else the kind's name (no logo). */
export function markTypeOf(kind: KindName): string {
	if (kind === RadiusModels.name) return "radius";
	return (
		BUILT_IN_PROVIDERS.find((provider) => builtInKindOf(provider.providerType)?.name === kind)?.providerType ?? kind
	);
}
