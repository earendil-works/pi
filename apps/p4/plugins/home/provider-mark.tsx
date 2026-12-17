// The model providers' marks as Home draws them: the providers plugin's `ProviderMark` (one set of logos for every
// page), by the provider type a provider thing's kind names (the Radius plugin's models provider is Radius's); while
// that token is absent, the first letter of the provider's name.

import type { KindName } from "@earendil-works/p4/v1";
import { BUILT_IN_PROVIDERS, builtInKindOf } from "@earendil-works/p4/v1/providers";
import { RadiusModels } from "@earendil-works/p4/v1/radius";
import { useComponent } from "@earendil-works/p4/v1/web";
import { ProviderMark } from "@earendil-works/p4/v1/web/providers";
import styles from "./provider-mark.module.css";

/** The provider type of a provider thing of kind `kind`: a built-in kind's, `"radius"`, else the kind's name (no logo). */
export function markTypeOf(kind: KindName): string {
	if (kind === RadiusModels.name) return "radius";
	return (
		BUILT_IN_PROVIDERS.find((provider) => builtInKindOf(provider.providerType)?.name === kind)?.providerType ?? kind
	);
}

/** Provider type `providerType`'s mark, hidden from assistive tech (`name` stands beside it), sized by its place. */
export function Mark({ providerType, name }: { readonly providerType: string; readonly name: string }) {
	const Token = useComponent(ProviderMark);
	if (Token !== undefined) return <Token name={name} providerType={providerType} />;
	return (
		<span aria-hidden="true" className={styles.letter}>
			{name.slice(0, 1).toUpperCase()}
		</span>
	);
}
