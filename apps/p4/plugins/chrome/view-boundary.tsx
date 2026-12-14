// The boundary around the page's view: a view that throws while it renders shows that in its place, and the chrome
// around it stays. Another address, or new code for what renders it (an apply's new registry entry, a replaced
// component), renders it again. The person reads a sentence; the error's text is folded below it. Each failure is
// reported (`reportError`), as a page hold's is, and told to the frame (`onFailed`), which then puts its own items into
// the title bar over an app that placed them itself: the app's switcher and account went with its view.

import { CodeSnippet, Collapsible, EmptyState } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, reportError } from "@earendil-works/p4/v1";
import { Component, type ReactNode } from "react";

/** What the boundary shows and what it keeps: the code it renders with, and the error that threw (if any). */
type BoundaryProps = {
	/** What renders the view: the route and the registry values it came from; any of them new starts afresh. */
	readonly code: readonly unknown[];
	readonly title: string;
	readonly details: string;
	/** Told `true` when the view failed, `false` when it renders again (the frame's; none for a view within a page). */
	readonly onFailed?: (failed: boolean) => void;
	readonly children: ReactNode;
};

type BoundaryState = { readonly code: readonly unknown[]; readonly failed: { readonly error: unknown } | undefined };

/** Renders `children`, or the error they threw while rendering, until `code` changes. */
export class ViewBoundary extends Component<BoundaryProps, BoundaryState> {
	constructor(props: BoundaryProps) {
		super(props);
		this.state = { code: props.code, failed: undefined };
	}

	/** New code, or another address, starts without the old error. */
	static getDerivedStateFromProps(props: BoundaryProps, state: BoundaryState): Partial<BoundaryState> | null {
		const same =
			props.code.length === state.code.length && props.code.every((value, index) => value === state.code[index]);
		return same ? null : { code: props.code, failed: undefined };
	}

	/** The view's error, kept until something else is shown. */
	static getDerivedStateFromError(error: unknown): Partial<BoundaryState> {
		return { failed: { error } };
	}

	/** Reported once per failure. */
	componentDidCatch(error: unknown): void {
		reportError("chrome: the page's view failed", error, BACKGROUND_CONTEXT);
		this.props.onFailed?.(true);
	}

	/** A failure left behind (new code, another address): the view renders again. */
	componentDidUpdate(_props: BoundaryProps, previous: BoundaryState): void {
		if (previous.failed !== undefined && this.state.failed === undefined) this.props.onFailed?.(false);
	}

	render(): ReactNode {
		const { failed } = this.state;
		if (failed === undefined) return this.props.children;
		const text = failed.error instanceof Error ? failed.error.message : String(failed.error);
		return (
			<EmptyState.Root data-view-error="" role="alert">
				<EmptyState.Body>
					<EmptyState.Copy>
						<EmptyState.Title level={2}>{this.props.title}</EmptyState.Title>
					</EmptyState.Copy>
					<Collapsible.Root>
						<Collapsible.Trigger>{this.props.details}</Collapsible.Trigger>
						<Collapsible.Panel>
							<CodeSnippet>{text}</CodeSnippet>
						</Collapsible.Panel>
					</Collapsible.Root>
				</EmptyState.Body>
			</EmptyState.Root>
		);
	}
}
