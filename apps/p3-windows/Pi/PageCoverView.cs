// The cover over the web view while the page loads: the page's background colour until the page said it rendered
// (PageCover in Pi.Core decides when). A panel has no automation peer of its own, so this one gives it one: UI
// Automation sees the cover (`loading`) while it is up, as the macOS app's loading view.
using Microsoft.UI.Xaml.Automation;
using Microsoft.UI.Xaml.Automation.Peers;
using Microsoft.UI.Xaml.Controls;

namespace Pi;

/// <summary>The cover over the web view while the page loads.</summary>
public sealed partial class PageCoverView : Grid
{
	/// <summary>A cover UI Automation finds as <c>loading</c>.</summary>
	public PageCoverView() => AutomationProperties.SetAutomationId(this, "loading");

	/// <inheritdoc/>
	protected override AutomationPeer OnCreateAutomationPeer() => new FrameworkElementAutomationPeer(this);
}
