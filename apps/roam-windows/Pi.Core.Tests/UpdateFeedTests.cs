// The channel's feed as the updater reads it (UpdateFeed.cs): a newer version of this package over HTTPS, at the
// channel's address, is offered; an equal or lower one is not newer; a malformed file (another schema, no own version,
// update settings or other packages beside the bundle), another package's, one at another address and one with an
// address that is not HTTPS are refused, as are a DTD and a file over the size cap.
using System.Text;
using Pi.Core;

namespace Pi.Core.Tests;

[TestClass]
public sealed class UpdateFeedTests
{
	/// <summary>The dev variant's nightly channel on dl.earendil.com.</summary>
	const string Channel = "https://dl.earendil.com/pi-roam-windows-dev/nightly/";

	/// <summary>The bundle the channel offers, as pack.ps1 names it.</summary>
	const string NewBundle = Channel + "files/Pi-Roam-Dev_2026.1208.1700.0.msixbundle";

	static readonly ChannelFeed Pi = new(
		new(Channel + "Pi.appinstaller"),
		"Earendil.PiRoamDev",
		"CN=Earendil Inc, O=Earendil Inc, L=Wilmington, S=Delaware, C=US");
	static readonly PackageVersion Running = new(2026, 1208, 1614, 0);

	/// <summary>A feed as the channel publishes it, with the given attributes of its bundle.</summary>
	static string Feed(
		string version = "2026.1208.1700.0",
		string name = "Earendil.PiRoamDev",
		string publisher = "CN=Earendil Inc, O=Earendil Inc, L=Wilmington, S=Delaware, C=US",
		string bundle = NewBundle,
		string feed = Channel + "Pi.appinstaller",
		string ns = "http://schemas.microsoft.com/appx/appinstaller/2021") => $"""
		<?xml version="1.0" encoding="utf-8"?>
		<AppInstaller xmlns="{ns}" Version="{version}" Uri="{feed}">
		  <MainBundle Name="{name}" Publisher="{publisher}" Version="{version}" Uri="{bundle}" />
		</AppInstaller>
		""";

	static FeedReading Read(string text) => UpdateFeed.Read(text, Pi, Running);

	[TestMethod]
	public void ANewerVersionIsOffered()
	{
		Assert.AreEqual(
			new FeedReading.Offer(
				new PackageVersion(2026, 1208, 1700, 0),
				new Uri(NewBundle)),
			Read(Feed()));
		// Every schema of App Installer's.
		foreach (var ns in new[] { "2017", "2017/2", "2018", "2021" })
			Assert.IsInstanceOfType<FeedReading.Offer>(
				Read(Feed(ns: "http://schemas.microsoft.com/appx/appinstaller/" + ns)), ns);
	}

	[TestMethod]
	public void AnEqualOrLowerVersionIsNotNewer()
	{
		Assert.AreEqual(new FeedReading.NotNewer(), Read(Feed(version: "2026.1208.1614.0")));
		Assert.AreEqual(new FeedReading.NotNewer(), Read(Feed(version: "2026.1208.959.0")));
		Assert.IsInstanceOfType<FeedReading.NotNewer>(
			UpdateFeed.Read(Feed(), Pi, new PackageVersion(2026, 1208, 1700, 0)), "the version staged already");
	}

	[TestMethod]
	public void AVersionPartWithMoreDigitsIsNewer() =>
		// Compared as text, 1614 would pass 10000 (not a time, but a version the feed may write).
		Assert.IsInstanceOfType<FeedReading.Offer>(Read(Feed(version: "2026.1208.10000.0")));

	[TestMethod]
	public void AMalformedFileIsRefused()
	{
		var malformed = new FeedReading.Refused(FeedRefusal.Malformed);
		foreach (var text in new[]
		{
			"",
			"not xml",
			"<AppInstaller",
			Feed().Replace("<AppInstaller", "<Installer", StringComparison.Ordinal)
				.Replace("</AppInstaller>", "</Installer>", StringComparison.Ordinal),
			Feed(ns: "http://example.com/appinstaller/2021"),
			Feed(ns: "http://schemas.microsoft.com/appx/appinstaller/typo"),
			Feed().Replace("2021\" Version=\"2026.1208.1700.0\"", "2021\"", StringComparison.Ordinal),
			Feed().Replace($" Uri=\"{Channel}Pi.appinstaller\"", "", StringComparison.Ordinal),
			Feed().Replace("MainBundle", "MainPackage", StringComparison.Ordinal),
			Feed().Replace("</AppInstaller>", Bundle() + "</AppInstaller>", StringComparison.Ordinal),
			Feed().Replace(
				"</AppInstaller>", "<UpdateSettings><OnLaunch /></UpdateSettings></AppInstaller>",
				StringComparison.Ordinal),
			Feed().Replace("</AppInstaller>", "<OptionalPackages>" + Bundle().Replace("MainBundle", "Bundle",
				StringComparison.Ordinal) + "</OptionalPackages></AppInstaller>", StringComparison.Ordinal),
			Feed(version: "2026.1208.1700"),
			Feed(version: "2026.1208.70000.0"),
			Feed(bundle: "").Replace(" Uri=\"\"", "", StringComparison.Ordinal),
			Feed().Replace(" Publisher=", " X=", StringComparison.Ordinal),
			Feed().Replace(" Name=", " X=", StringComparison.Ordinal),
		})
			Assert.AreEqual(malformed, Read(text), text);
	}

	static string Bundle() =>
		"<MainBundle Name=\"Earendil.PiRoamDev\" " +
		"Publisher=\"CN=Earendil Inc, O=Earendil Inc, L=Wilmington, S=Delaware, C=US\" " +
		"Version=\"2026.1208.1800.0\" Uri=\"https://dl.earendil.com/pi-roam-windows-dev/nightly/files/b.msixbundle\" />";

	[TestMethod]
	public void ADtdAndAnOversizedFileAreRefused()
	{
		var malformed = new FeedReading.Refused(FeedRefusal.Malformed);
		string dtd = "<?xml version=\"1.0\"?><!DOCTYPE a [<!ENTITY x \"Earendil.PiRoamDev\">]>" +
			Feed().Replace("<?xml version=\"1.0\" encoding=\"utf-8\"?>", "", StringComparison.Ordinal)
				.Replace("Name=\"Earendil.PiRoamDev\"", "Name=\"&x;\"", StringComparison.Ordinal);
		Assert.AreEqual(malformed, Read(dtd));
		string padding = $"<!--{new string('x', UpdateFeed.MaxLength)}-->";
		string padded = Feed().Replace("</AppInstaller>", padding + "</AppInstaller>", StringComparison.Ordinal);
		Assert.AreEqual(malformed, Read(padded));
	}

	[TestMethod]
	public void AnotherPackageIsRefused()
	{
		var other = new FeedReading.Refused(FeedRefusal.OtherPackage);
		Assert.AreEqual(other, Read(Feed(name: "Earendil.Pi")));
		Assert.AreEqual(other, Read(Feed(name: "earendil.pidev")), "told apart as written");
		Assert.AreEqual(other, Read(Feed(publisher: "CN=Someone Else")));
		Assert.AreEqual(other, Read(Feed(publisher: "CN=Earendil Inc, O=Earendil Inc (test signing), C=US")));
	}

	[TestMethod]
	public void AFeedAtAnotherAddressIsRefused()
	{
		// App Installer reads the file again from its own address at Restart to Update: it must be the channel's.
		var other = new FeedReading.Refused(FeedRefusal.OtherAddress);
		Assert.AreEqual(other, Read(Feed(feed: "https://dl.earendil.com/pi-roam-windows-dev/stable/Pi.appinstaller")));
		Assert.AreEqual(other, Read(Feed(feed: "https://example.com/pi-roam-windows-dev/nightly/Pi.appinstaller")));
	}

	[TestMethod]
	public void AnAddressThatIsNotHttpsIsRefused()
	{
		var notHttps = new FeedReading.Refused(FeedRefusal.NotHttps);
		Assert.AreEqual(
			notHttps,
			Read(Feed(bundle: "http://dl.earendil.com/pi-roam-windows-dev/nightly/files/Pi-Roam-Dev.msixbundle")));
		Assert.AreEqual(notHttps, Read(Feed(bundle: "file:///C:/Pi.msixbundle")));
		Assert.AreEqual(notHttps, Read(Feed(bundle: "Pi.msixbundle")), "relative");
		Assert.AreEqual(notHttps, Read(Feed(feed: "http://dl.earendil.com/pi-roam-windows-dev/nightly/Pi.appinstaller")));
	}

	[TestMethod]
	public void AFeedIsUtf8ItsByteOrderMarkDropped()
	{
		// pack.ps1's file, written by Windows PowerShell, starts with one, which XML takes as malformed (the last line).
		byte[] bytes = Encoding.UTF8.GetBytes(Feed());
		Assert.IsInstanceOfType<FeedReading.Offer>(Read(UpdateFeed.Decode([.. Encoding.UTF8.Preamble, .. bytes])));
		Assert.IsInstanceOfType<FeedReading.Offer>(Read(UpdateFeed.Decode(bytes)));
		Assert.AreEqual("ü", UpdateFeed.Decode([0xC3, 0xBC]));
		Assert.AreEqual(new FeedReading.Refused(FeedRefusal.Malformed), Read("\uFEFF" + Feed()), "a kept mark");
	}

	[TestMethod]
	public void ThePackagesFeedNamesItsAddress()
	{
		Assert.AreEqual(new Uri(Channel + "Pi.appinstaller"), UpdateFeed.Address(Feed()));
		Assert.IsNull(
			UpdateFeed.Address(Feed(feed: "http://dl.earendil.com/pi-roam-windows-dev/nightly/Pi.appinstaller")));
		Assert.IsNull(UpdateFeed.Address(Feed(ns: "http://example.com/appinstaller/2021")));
		Assert.IsNull(UpdateFeed.Address("not xml"));
	}
}
