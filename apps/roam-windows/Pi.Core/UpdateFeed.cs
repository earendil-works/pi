// The channel's `.appinstaller` file as the updater reads it (ERNDL-1388): untrusted input from the network, so it is
// parsed with no DTD, no external resolution and a size cap, and taken only when it is a file of App Installer's
// schemas that names this app's package (`Name` and `Publisher` as the running package has them), its own address the
// channel's (App Installer reads the file again from there at Restart to Update, measured) and every address HTTPS.
// The app reads the file itself: Windows' `CheckUpdateAvailabilityAsync` works only for a package installed from an
// `.appinstaller` (measured, ERNDL-1219). Windows checks the bundle's signature and hashes when it downloads it; this
// only decides whether to ask it to.
//
//   <AppInstaller xmlns="http://schemas.microsoft.com/appx/appinstaller/2021" Version="2026.1208.1614.0"
//       Uri="https://dl.earendil.com/pi-roam-windows-dev/nightly/Pi.appinstaller">
//     <MainBundle Name="Earendil.PiRoamDev" Publisher="CN=…" Version="2026.1208.1614.0"
//       Uri="https://dl.earendil.com/pi-roam-windows-dev/nightly/files/Pi-Roam-Dev_2026.1208.1614.0.msixbundle" />
//   </AppInstaller>
using System.Text;
using System.Xml;
using System.Xml.Linq;

namespace Pi.Core;

/// <summary>
/// The channel's feed as the running package knows it: its <paramref name="Address"/> (the package's own
/// <c>Pi.appinstaller</c> names it) and the package it must name, <paramref name="Name"/> and
/// <paramref name="Publisher"/>.
/// </summary>
public sealed record ChannelFeed(Uri Address, string Name, string Publisher);

/// <summary>The channel's <c>.appinstaller</c> file.</summary>
public static class UpdateFeed
{
	/// <summary>
	/// The most the app reads of a feed, in bytes: ours is under 1 KB, so a larger answer is not a feed of ours.
	/// </summary>
	public const int MaxLength = 64 * 1024;

	/// <summary>
	/// <paramref name="text"/> read as <paramref name="channel"/>'s feed: its bundle offered when its version is newer
	/// than <paramref name="newerThan"/> (the running version, or the one known already), not newer, or refused:
	/// malformed (see <see cref="FeedRefusal.Malformed"/>), another package, another address than the channel's, or an
	/// address that is not HTTPS.
	/// </summary>
	public static FeedReading Read(string text, ChannelFeed channel, PackageVersion newerThan)
	{
		if (Root(text) is not { } root ||
			(string?)root.Attribute("Version") is not { } rootVersion || PackageVersion.Parse(rootVersion) is null ||
			(string?)root.Attribute("Uri") is not { } feedText)
			return new FeedReading.Refused(FeedRefusal.Malformed);
		// The shape the channel publishes (Package/Pi.appinstaller): one MainBundle and nothing else, so no update
		// settings and no other package that Windows would take at Restart to Update, which hands it the whole file.
		if (root.Elements().ToList() is not [var bundle] || bundle.Name != root.Name.Namespace + "MainBundle" ||
			(string?)bundle.Attribute("Name") is not { } name ||
			(string?)bundle.Attribute("Publisher") is not { } publisher ||
			(string?)bundle.Attribute("Version") is not { } versionText ||
			PackageVersion.Parse(versionText) is not { } version ||
			(string?)bundle.Attribute("Uri") is not { } bundleText)
			return new FeedReading.Refused(FeedRefusal.Malformed);
		if (!string.Equals(name, channel.Name, StringComparison.Ordinal) ||
			!string.Equals(publisher, channel.Publisher, StringComparison.Ordinal))
			return new FeedReading.Refused(FeedRefusal.OtherPackage);
		if (Https(bundleText) is not { } bundleUri || Https(feedText) is not { } feedUri)
			return new FeedReading.Refused(FeedRefusal.NotHttps);
		if (feedUri != channel.Address) return new FeedReading.Refused(FeedRefusal.OtherAddress);
		return version > newerThan ? new FeedReading.Offer(version, bundleUri) : new FeedReading.NotNewer();
	}

	/// <summary>
	/// <paramref name="offer"/> confirmed by the identity its bundle's own manifest names (BundleManifest; none: not
	/// readable as a bundle's): offered only when it is <paramref name="channel"/>'s package at the offered version
	/// (owner, 2026-12-07): Windows would install another signer's bundle as a second app.
	/// </summary>
	public static FeedReading Confirm(FeedReading.Offer offer, BundleIdentity? identity, ChannelFeed channel) =>
		identity is not null && identity.Version == offer.Version &&
		string.Equals(identity.Name, channel.Name, StringComparison.Ordinal) &&
		string.Equals(identity.Publisher, channel.Publisher, StringComparison.Ordinal)
			? offer
			: new FeedReading.Refused(FeedRefusal.OtherBundle);

	/// <summary>
	/// A feed's bytes as text: UTF-8, as App Installer files are, a byte order mark dropped (Windows PowerShell writes
	/// one, and XML takes text with one as malformed); bytes that are not UTF-8 become replacement characters.
	/// </summary>
	public static string Decode(ReadOnlySpan<byte> body) =>
		Encoding.UTF8.GetString(body.StartsWith(Encoding.UTF8.Preamble) ? body[Encoding.UTF8.Preamble.Length..] : body);

	/// <summary>
	/// The feed's own address in <paramref name="text"/> (its <c>AppInstaller</c>'s <c>Uri</c>, HTTPS): read from the
	/// channel's <c>Pi.appinstaller</c> the package carries, where the app checks for updates; null when there is none.
	/// </summary>
	public static Uri? Address(string text) =>
		Root(text) is { } root && (string?)root.Attribute("Uri") is { } address ? Https(address) : null;

	/// <summary>App Installer's schemas, every version: a feed in another namespace is not one.</summary>
	static readonly string[] Namespaces =
	[
		"http://schemas.microsoft.com/appx/appinstaller/2017",
		"http://schemas.microsoft.com/appx/appinstaller/2017/2",
		"http://schemas.microsoft.com/appx/appinstaller/2018",
		"http://schemas.microsoft.com/appx/appinstaller/2021",
	];

	/// <summary>
	/// The file's <c>AppInstaller</c> element, in one of App Installer's schemas; null when the file is longer than
	/// <see cref="MaxLength"/>, not well-formed XML, declares a DTD or holds another element.
	/// </summary>
	static XElement? Root(string text) =>
		text.Length <= MaxLength && Parse(text) is { Root: { } root } && root.Name.LocalName == "AppInstaller" &&
		Namespaces.Contains(root.Name.NamespaceName)
			? root
			: null;

	/// <summary>The document, or null when it is not well-formed XML or declares a DTD.</summary>
	static XDocument? Parse(string text)
	{
		var settings = new XmlReaderSettings
		{
			DtdProcessing = DtdProcessing.Prohibit,
			XmlResolver = null,
			MaxCharactersInDocument = MaxLength,
		};
		try
		{
			using var reader = XmlReader.Create(new StringReader(text), settings);
			return XDocument.Load(reader);
		}
		catch (XmlException)
		{
			return null;
		}
	}

	/// <summary>An absolute HTTPS address, or null.</summary>
	static Uri? Https(string text) =>
		Uri.TryCreate(text, UriKind.Absolute, out var uri) && uri.Scheme == Uri.UriSchemeHttps ? uri : null;
}

/// <summary>What a feed offers.</summary>
public abstract record FeedReading
{
	/// <summary>A bundle at <paramref name="Bundle"/> newer than the version asked about.</summary>
	public sealed record Offer(PackageVersion Version, Uri Bundle) : FeedReading;

	/// <summary>The feed's version is not newer.</summary>
	public sealed record NotNewer : FeedReading;

	/// <summary>The feed is not taken.</summary>
	public sealed record Refused(FeedRefusal Reason) : FeedReading;
}

/// <summary>Why a feed is not taken.</summary>
public enum FeedRefusal
{
	/// <summary>
	/// Not a feed of the channel's shape: not XML, too large, a DTD, not App Installer's schema, no own <c>Uri</c>, not
	/// one <c>MainBundle</c> alone (update settings, other packages), a version (its own or the bundle's) not in four
	/// parts.
	/// </summary>
	Malformed,

	/// <summary>It names another package: another <c>Name</c> or <c>Publisher</c>.</summary>
	OtherPackage,

	/// <summary>Its own address is not the channel's.</summary>
	OtherAddress,

	/// <summary>The bundle's or the feed's own address is not HTTPS.</summary>
	NotHttps,

	/// <summary>
	/// The bundle's own manifest names another package or version than the feed, or is not readable as a bundle's.
	/// </summary>
	OtherBundle,
}
