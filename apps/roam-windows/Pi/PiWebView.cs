// How the app makes a Pi's web view: on the Pi's own WebView2 profile (PiProfile in Pi.Core), persistent. One place for
// the app (PageHost.cs) and the profile tests (Pi.UITests, which link this file), so the tests check what the app does.
using Microsoft.Web.WebView2.Core;
using Pi.Core;

namespace Pi;

/// <summary>The options of a Pi's web view.</summary>
static class PiWebView
{
	/// <summary>
	/// A web view's options in <paramref name="environment"/> for the Pi with <paramref name="key"/>: the Pi's own
	/// profile in the app's user data folder (no Pi receives another's cookies), persistent (the Pi's sign-in and the
	/// page's storage outlive the run).
	/// </summary>
	public static CoreWebView2ControllerOptions ControllerOptions(CoreWebView2Environment environment, string key)
	{
		var options = environment.CreateCoreWebView2ControllerOptions();
		options.ProfileName = PiProfile.Name(key);
		options.IsInPrivateModeEnabled = false;
		return options;
	}
}
