import { CodeSnippet as ElanorCodeSnippet } from "@earendil-works/elanor-react";
import type { ComponentProps } from "react";

// elanor-react 0.1.1 does not export `CodeSnippetProps`; its props, from the component.
type ElanorCodeSnippetProps = ComponentProps<typeof ElanorCodeSnippet>;

export interface CodeSnippetProps extends ElanorCodeSnippetProps {
	/** The code's language (a code fence's name or alias: `ts`, `json`, `sh`), as `data-language`. */
	readonly language?: string | undefined;
}

/**
 * Elanor's `CodeSnippet`, its code as plain text. PORT: p2 Elanor highlighted the code with Shiki in Elanor's code
 * syntax colours (Elanor's `feat/code-snippet-highlighting` branch, ahead of its release). Shiki is no host package and
 * a built-in plugin has no packages of its own, so the code stays plain until Elanor ships its highlighting.
 */
export function CodeSnippet({ language, ...props }: CodeSnippetProps) {
	return <ElanorCodeSnippet {...props} data-language={language} />;
}
