// The app as an MSIX package (ERNDL-1387): the bundle `PI_BUNDLE` names, packed with the channel feed `PI_FEED` (a
// directory address; `tools/vm package-test`, test-signed), or without a feed when PI_FEED is unset (`tools/vm
// package-test --no-feed`: a development package). The bundle is one of the app's variants (README, "Variants"), told
// by its own identity (its Name, AppVariant in Pi.Core), so the tests run on either. The bundle holds a package for x64
// and one for ARM64, and Windows installs this PC's. It installs for the person signed in, without admin rights (the
// tests run with the desktop session's limited token), as the variant's display name ("Pi Roam Dev", "Pi Roam") by
// "Earendil Inc"; the package carries its channel's App Installer file, naming the feed and this very bundle, where the
// app reads its feed (ERNDL-1388), and packed without a feed neither architecture's package carries one. Launched as
// Start launches it (its AUMID) on a PC where the variant never ran, it shows its page, its window named by its
// variant, and its data lands in the real %LocalAppData%\<its package's Name> (Earendil.PiRoamDev for the dev
// variant), not in the package's private folder: the manifest's win32App (packagedClassicApp redirects the folders the
// app creates under AppData to the package's LocalCache, which an uninstall deletes; ERNDL-1219, "What MSIX imposes";
// the mutation fails the test, measured). Started through its variant's app execution alias (pi-roam-dev-app.exe,
// pi-roam-app.exe), it gets its command line, so `--dir` chooses its Pi (PiChoice in Pi.Core). Only packages of the
// bundle's family (its name and signer) are touched: any installed before goes first, the bundle's once the tests end;
// a release-signed package of the variant stays. The app's data stays, as after any uninstall; the person's data
// folder, moved aside for the test, is put back, also by the next run after a killed one.
using System.Diagnostics;
using System.IO.Compression;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Xml.Linq;
using Pi.Core;
using Windows.ApplicationModel;
using Windows.Management.Deployment;

namespace Pi.UITests;

[TestClass]
[TestCategory("Package")]
[DoNotParallelize]
public sealed class PackageTests
{
	static readonly PackageManager Packages = new();
	static readonly XNamespace BundleXml = "http://schemas.microsoft.com/appx/2013/bundle";
	static readonly XNamespace InstallerXml = "http://schemas.microsoft.com/appx/appinstaller/2021";

	static string bundle = null!;

	/// <summary>The feed the bundle was packed with; null when it was packed without one.</summary>
	static string? feed;

	static XElement bundleManifest = null!;

	/// <summary>The bundle's variant, by its identity's Name.</summary>
	static AppVariant variant = null!;

	static Package? installed;

	/// <summary>The bundle's identity's Name: the package's, and its data folder's (AppPackage.DataFolder).</summary>
	static string Name => (string)bundleManifest.Element(BundleXml + "Identity")!.Attribute("Name")!;

	static string Local => Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
	static string Data => Path.Combine(Local, Name);

	/// <summary>
	/// Where the person's data folder waits while a test runs: one name, so a run killed meanwhile leaves it where the
	/// next run puts it back from.
	/// </summary>
	static string Aside => Data + ".package-test";

	/// <summary>
	/// Puts back a data folder a killed run left aside, then installs the bundle as the person installs it, for this
	/// user, after removing the bundle's family's packages there were.
	/// </summary>
	[ClassInitialize]
	public static async Task Install(TestContext context)
	{
		// Trust boundaries: the environment `tools/vm package-test` sets, and the bundle it names.
		bundle = Environment.GetEnvironmentVariable("PI_BUNDLE")
			?? throw new InvalidOperationException("PI_BUNDLE names no bundle: run tools/vm package-test");
		feed = Environment.GetEnvironmentVariable("PI_FEED");
		using (var zip = ZipFile.OpenRead(bundle))
		using (var stream = zip.GetEntry("AppxMetadata/AppxBundleManifest.xml")!.Open())
			bundleManifest = XDocument.Load(stream).Root!;
		variant = new[] { AppVariant.Dev, AppVariant.Public }.SingleOrDefault(known => known.Name == Name)
			?? throw new InvalidOperationException($"{bundle} is {Name}, no variant of the app");
		PutBack();
		await Remove();
		var result = await Packages.AddPackageByUriAsync(new Uri(bundle), new AddPackageOptions());
		if (result.ExtendedErrorCode is not null)
			throw new InvalidOperationException($"{bundle} not installed: {result.ErrorText}");
		installed = Family().Single();
	}

	[ClassCleanup]
	public static async Task Uninstall()
	{
		if (installed is not null) await Remove();
	}

	[TestMethod]
	public void TheBundleInstallsForThePersonWithoutAdminRightsAsItsVariantByEarendil()
	{
		Assert.IsFalse(
			new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator),
			"the bundle was installed with an administrator's token");
		Assert.AreEqual(variant.DisplayName, installed!.DisplayName);
		// App Installer names the publisher by the signer's CN (the package's Publisher, which is the signer's subject:
		// the test certificate's CN is the release's), Start and Settings by the manifest's PublisherDisplayName: one
		// spelling for both.
		Assert.IsTrue(
			installed.Id.Publisher.StartsWith("CN=Earendil Inc, ", StringComparison.Ordinal), installed.Id.Publisher);
		Assert.AreEqual("Earendil Inc", installed.PublisherDisplayName);
	}

	[TestMethod]
	public void TheBundleHoldsX64AndArm64AndThisPcGetsItsOwn()
	{
		var architectures = bundleManifest.Element(BundleXml + "Packages")!.Elements(BundleXml + "Package")
			.Where(package => (string?)package.Attribute("Type") == "application")
			.Select(package => (string)package.Attribute("Architecture")!)
			.Order()
			.ToList();
		CollectionAssert.AreEqual(new[] { "arm64", "x64" }, architectures);
		var own = RuntimeInformation.OSArchitecture == Architecture.Arm64
			? Windows.System.ProcessorArchitecture.Arm64
			: Windows.System.ProcessorArchitecture.X64;
		Assert.AreEqual(own, installed!.Id.Architecture);
	}

	/// <summary>
	/// Packed with a feed, the installed package carries the channel's file naming the feed and this bundle (verify.ps1
	/// checks that both architectures' packages carry the channel's very file). Packed without one, neither architecture's
	/// package carries a Pi.appinstaller, read from the bundle: a development package names no feed and never updates.
	/// </summary>
	[TestMethod]
	public void ThePackageCarriesItsChannelsAppInstallerFileNamingThisBundleOrNoneWithoutAFeed()
	{
		if (feed is null)
		{
			using var zip = ZipFile.OpenRead(bundle);
			foreach (var package in bundleManifest.Element(BundleXml + "Packages")!.Elements(BundleXml + "Package"))
			{
				var name = (string)package.Attribute("FileName")!;
				// A zip entry's stream does not seek, which reading the package's own zip needs.
				using var bytes = new MemoryStream();
				using (var stream = zip.GetEntry(name)!.Open()) stream.CopyTo(bytes);
				using var inner = new ZipArchive(bytes);
				Assert.IsNull(
					inner.GetEntry("Pi.appinstaller"), $"{name}, packed without a feed, carries Pi.appinstaller");
			}
			return;
		}
		var file = XDocument.Load(Path.Combine(installed!.InstalledPath, "Pi.appinstaller")).Root!;
		Assert.AreEqual(feed + "Pi.appinstaller", (string?)file.Attribute("Uri"));
		var main = file.Element(InstallerXml + "MainBundle")!;
		var version = installed.Id.Version;
		var text = $"{version.Major}.{version.Minor}.{version.Build}.{version.Revision}";
		Assert.AreEqual(installed.Id.Name, (string?)main.Attribute("Name"));
		Assert.AreEqual(installed.Id.Publisher, (string?)main.Attribute("Publisher"));
		Assert.AreEqual(text, (string?)main.Attribute("Version"));
		Assert.AreEqual($"{feed}files/{Path.GetFileName(bundle)}", (string?)main.Attribute("Uri"));
	}

	/// <summary>
	/// On a PC where the variant never ran: the person's data folder is moved aside for the test and put back
	/// afterwards (a packaged classic app's writes are redirected only for files and folders it creates; it changes
	/// existing ones in place). The app names its window by its variant.
	/// </summary>
	[TestMethod]
	public void ThePackagedAppsDataLandsInLocalAppDataNotInThePackagesPrivateFolder()
	{
		var redirected = Path.Combine(Local, "Packages", installed!.Id.FamilyName, "LocalCache", "Local", Name);
		if (Directory.Exists(Data)) Directory.Move(Data, Aside);
		try
		{
			using (var app = PiApp.LaunchPackaged(installed.Id.FamilyName + "!Pi"))
			{
				app.WaitForPage();
				Assert.AreEqual(variant.DisplayName, app.Window.Title);
			}
			Assert.IsFalse(Directory.Exists(redirected), $"the app's data went to the package's {redirected}");
			Assert.IsTrue(
				Directory.Exists(Data) && Directory.EnumerateFiles(Data, "*", SearchOption.AllDirectories).Any(),
				$"nothing written to {Data}");
		}
		finally
		{
			// The test's data first, once WebView2 let go of it; then the person's back.
			PiApp.RemoveFolder(Data);
			PutBack();
		}
	}

	/// <summary>
	/// A data directory where no Pi runs, chosen through the variant's alias: the window waits for that Pi (`waiting for
	/// Pi`), never the stand-in's page the app shows without a choice and without the default Pi.
	/// </summary>
	[TestMethod]
	public void ThePackagesAliasPassesItsCommandLineSoAPiCanBeChosen()
	{
		var none = Path.Combine(Path.GetTempPath(), $"pi-roam-windows-no-pi-{Guid.NewGuid():N}");
		var start = new ProcessStartInfo(Path.Combine(Local, "Microsoft", "WindowsApps", variant.Alias + ".exe"))
		{
			ArgumentList = { "--dir", none },
		};
		using var app = PiApp.AttachPackaged(Process.Start(start)!);
		PiApp.Until(
			() => $"waiting for the chosen Pi (the cover says {app.CoverSays})", () => app.CoverSays == "waiting for Pi");
	}

	/// <summary>
	/// Puts the person's data folder back from <see cref="Aside"/>, if it is there. A data folder in its place (the
	/// test's, which WebView2 still held or a killed run left, or one the app made since) is never deleted: it is kept
	/// under a name of its own, said in the test's output.
	/// </summary>
	static void PutBack()
	{
		if (!Directory.Exists(Aside)) return;
		if (Directory.Exists(Data))
		{
			var kept = $"{Data}.package-test-{DateTime.UtcNow:yyyyMMddHHmmss}";
			Directory.Move(Data, kept);
			Console.WriteLine($"{Data} was in the way of the person's data folder: kept as {kept}");
		}
		Directory.Move(Aside, Data);
	}

	/// <summary>The packages of the bundle's family (its name and signer) installed for this user.</summary>
	static IEnumerable<Package> Family()
	{
		var identity = bundleManifest.Element(BundleXml + "Identity")!;
		return Packages.FindPackagesForUser(
			string.Empty, (string)identity.Attribute("Name")!, (string)identity.Attribute("Publisher")!);
	}

	/// <summary>Removes the packages of the bundle's family installed for this user.</summary>
	static async Task Remove()
	{
		foreach (var package in Family().ToList())
		{
			var result = await Packages.RemovePackageAsync(package.Id.FullName);
			if (result.ExtendedErrorCode is not null)
				throw new InvalidOperationException($"{package.Id.FullName} not removed: {result.ErrorText}");
		}
	}
}
