// The boundary around one page hold (`pageHold`): a hold that throws renders nothing more and is reported, and the
// frame and every other hold go on; new code for it (an apply's new component) tries it again.

import { BACKGROUND_CONTEXT, reportError } from "@earendil-works/p4/v1";
import { Component, type ComponentType, type ReactNode } from "react";

type HoldProps = { readonly plugin: string; readonly Hold: ComponentType };

type HoldState = { readonly Hold: ComponentType; readonly failed: boolean };

/** Renders `Hold`, or nothing once it threw, until `Hold` is another component. */
export class HoldBoundary extends Component<HoldProps, HoldState> {
	constructor(props: HoldProps) {
		super(props);
		this.state = { Hold: props.Hold, failed: false };
	}

	/** New code starts without the old failure. */
	static getDerivedStateFromProps(props: HoldProps, state: HoldState): Partial<HoldState> | null {
		return props.Hold === state.Hold ? null : { Hold: props.Hold, failed: false };
	}

	/** The hold failed: it renders nothing more. */
	static getDerivedStateFromError(): Partial<HoldState> {
		return { failed: true };
	}

	/** Reported once per failure, naming its plugin. */
	componentDidCatch(error: unknown): void {
		reportError(`chrome: a page hold of ${this.props.plugin} failed`, error, BACKGROUND_CONTEXT);
	}

	render(): ReactNode {
		const { Hold } = this.props;
		return this.state.failed ? null : <Hold />;
	}
}
