// Where the page may go (PageNavigation.cs): the Pi's own pages and `about:` stay in the window; another site, another
// port or scheme of the same host, and mail links open outside; other schemes and addresses that are none go nowhere;
// before the app signed in, every web address opens outside. A link for a new window never stays: a web address (the
// Pi's own too) opens outside, `about:blank` and other schemes go nowhere.
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class PageNavigationTests
{
	static readonly Uri Pi = new("http://127.0.0.1:8789");

	[TestMethod]
	public void ThePisPagesAndAboutStayInTheWindow()
	{
		Assert.AreEqual(Navigation.Allow, PageNavigation.Decide("http://127.0.0.1:8789/_p3/owner#token", Pi));
		Assert.AreEqual(Navigation.Allow, PageNavigation.Decide("about:blank", Pi));
		Assert.AreEqual(Navigation.Allow, PageNavigation.Decide("about:blank", null));
	}

	[TestMethod]
	public void OtherSitesAndMailOpenOutside()
	{
		Assert.AreEqual(Navigation.OpenOutside, PageNavigation.Decide("https://earendil.com/", Pi));
		Assert.AreEqual(Navigation.OpenOutside, PageNavigation.Decide("http://127.0.0.1:8790/", Pi));
		Assert.AreEqual(Navigation.OpenOutside, PageNavigation.Decide("https://127.0.0.1:8789/", Pi));
		Assert.AreEqual(Navigation.OpenOutside, PageNavigation.Decide("mailto:someone@example.com", Pi));
		Assert.AreEqual(Navigation.OpenOutside, PageNavigation.Decide("http://127.0.0.1:8789/", null));
	}

	[TestMethod]
	public void OtherSchemesAndNonAddressesGoNowhere()
	{
		Assert.AreEqual(Navigation.Cancel, PageNavigation.Decide("file:///C:/Windows/win.ini", Pi));
		Assert.AreEqual(Navigation.Cancel, PageNavigation.Decide("javascript:alert(1)", Pi));
		Assert.AreEqual(Navigation.Cancel, PageNavigation.Decide("ms-settings:display", Pi));
		Assert.AreEqual(Navigation.Cancel, PageNavigation.Decide("not a url", Pi));
	}

	[TestMethod]
	public void ALinkForANewWindowNeverStays()
	{
		Assert.AreEqual(Navigation.OpenOutside, PageNavigation.DecideNewWindow("http://127.0.0.1:8789/w/session"));
		Assert.AreEqual(Navigation.OpenOutside, PageNavigation.DecideNewWindow("https://earendil.com/"));
		Assert.AreEqual(Navigation.OpenOutside, PageNavigation.DecideNewWindow("mailto:someone@example.com"));
		// window.open() and then a location set later would otherwise take the Pi's page away (Opus, review of chunk 2).
		Assert.AreEqual(Navigation.Cancel, PageNavigation.DecideNewWindow("about:blank"));
		Assert.AreEqual(Navigation.Cancel, PageNavigation.DecideNewWindow("file:///C:/Windows/win.ini"));
		Assert.AreEqual(Navigation.Cancel, PageNavigation.DecideNewWindow(""));
	}
}
