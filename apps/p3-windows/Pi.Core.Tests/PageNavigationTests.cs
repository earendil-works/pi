// Where the page may go (PageNavigation.cs): the Pi's own pages and `about:` stay in the window, also on a page's
// script or a redirect; another site, another port or scheme of the same host, and mail links a person follows open
// outside; the same from a page's script or a redirect open nothing; other schemes and addresses that are none go
// nowhere; before the app signed in, every web address a person follows opens outside. A link for a new window never
// stays: a web address (the Pi's own too) a person opens opens outside, one a page's script opens opens nothing,
// `about:blank` and other schemes go nowhere. Another app's scheme WebView2 would launch is never launched.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PageNavigationTests
{
	static readonly Uri Pi = new("http://127.0.0.1:8789");
	static readonly NavigationCause Click = new(UserInitiated: true, Redirected: false);
	static readonly NavigationCause Script = new(UserInitiated: false, Redirected: false);
	static readonly NavigationCause Redirect = new(UserInitiated: true, Redirected: true);

	static Navigation Outside(string uri) => new Navigation.OpenOutside(new Uri(uri));

	[TestMethod]
	public void ThePisPagesAndAboutStayInTheWindow()
	{
		foreach (var cause in new[] { Click, Script, Redirect })
		{
			Assert.AreEqual(new Navigation.Allow(), PageNavigation.Decide("http://127.0.0.1:8789/_p3/owner#t", cause, Pi));
			Assert.AreEqual(new Navigation.Allow(), PageNavigation.Decide("about:blank", cause, Pi));
			Assert.AreEqual(new Navigation.Allow(), PageNavigation.Decide("about:blank", cause, null));
		}
	}

	[TestMethod]
	public void OtherSitesAndMailAPersonFollowsOpenOutside()
	{
		foreach (var uri in new[]
		{
			"https://earendil.com/", "http://127.0.0.1:8790/", "https://127.0.0.1:8789/", "mailto:someone@example.com",
		})
		{
			Assert.AreEqual(Outside(uri), PageNavigation.Decide(uri, Click, Pi));
		}
		Assert.AreEqual(Outside("http://127.0.0.1:8789/"), PageNavigation.Decide("http://127.0.0.1:8789/", Click, null));
	}

	[TestMethod]
	public void APagesScriptOrARedirectOpensNothing()
	{
		foreach (var cause in new[] { Script, Redirect })
		{
			Assert.AreEqual(new Navigation.Cancel(), PageNavigation.Decide("https://earendil.com/", cause, Pi));
			Assert.AreEqual(new Navigation.Cancel(), PageNavigation.Decide("mailto:someone@example.com", cause, Pi));
		}
	}

	[TestMethod]
	public void OtherSchemesAndNonAddressesGoNowhere()
	{
		Assert.AreEqual(new Navigation.Cancel(), PageNavigation.Decide("file:///C:/Windows/win.ini", Click, Pi));
		Assert.AreEqual(new Navigation.Cancel(), PageNavigation.Decide("javascript:alert(1)", Click, Pi));
		Assert.AreEqual(new Navigation.Cancel(), PageNavigation.Decide("ms-settings:display", Click, Pi));
		Assert.AreEqual(new Navigation.Cancel(), PageNavigation.Decide("not a url", Click, Pi));
		Assert.AreEqual(new Navigation.Cancel(), PageNavigation.ExternalScheme());
	}

	[TestMethod]
	public void ALinkForANewWindowNeverStays()
	{
		foreach (var uri in new[] { "http://127.0.0.1:8789/w/session", "https://earendil.com/", "mailto:a@example.com" })
		{
			Assert.AreEqual(Outside(uri), PageNavigation.DecideNewWindow(uri, userInitiated: true));
			Assert.AreEqual(new Navigation.Cancel(), PageNavigation.DecideNewWindow(uri, userInitiated: false));
		}
		// window.open() and then a location set later would otherwise take the Pi's page away (Opus, review of chunk 2).
		Assert.AreEqual(new Navigation.Cancel(), PageNavigation.DecideNewWindow("about:blank", userInitiated: true));
		Assert.AreEqual(
			new Navigation.Cancel(), PageNavigation.DecideNewWindow("file:///C:/Windows/win.ini", userInitiated: true));
		Assert.AreEqual(new Navigation.Cancel(), PageNavigation.DecideNewWindow("", userInitiated: true));
	}
}
