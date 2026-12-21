// The model providers' marks as Home draws them: the providers plugin's `ProviderMark` (one set of logos for every
// page, another plugin's kind drawn by its own icon: Radius's symbol is the Radius plugin's), by the provider thing's
// kind; while that token is absent, the first letter of the provider's name. And how Home sizes a mark in its squares
// (`markShapeOf`): Radius's symbol and OpenRouter's glyph at sizes of their own, every other mark alike.

import type { KindName } from "@earendil-works/pi-roam/v1";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { RadiusModels } from "@earendil-works/pi-roam/v1/radius";
import { useComponent } from "@earendil-works/pi-roam/v1/web";
import { ProviderMark } from "@earendil-works/pi-roam/v1/web/providers";
import styles from "./provider-mark.module.css";

/** The mark of a provider thing of kind `kind`, hidden from assistive tech (`name` stands beside it), sized by its place. */
export function Mark({ kind, name }: { readonly kind: KindName; readonly name: string }) {
	const Token = useComponent(ProviderMark);
	if (Token !== undefined) return <Token kind={kind} name={name} />;
	return (
		<span aria-hidden="true" className={styles.letter}>
			{name.slice(0, 1).toUpperCase()}
		</span>
	);
}

/** How Home sizes a mark in its squares and the flight (thing-square.module.css, `landingBox`). */
export type MarkShape = "radius" | "openrouter" | "logo";

/** The shape of the mark of a provider thing of kind `kind` (see `MarkShape`). */
export function markShapeOf(kind: KindName): MarkShape {
	if (kind === RadiusModels.name) return "radius";
	return kind === OPENROUTER ? "openrouter" : "logo";
}

/** OpenRouter's built-in kind's name. */
const OPENROUTER = builtInKindOf("openrouter")?.name;
