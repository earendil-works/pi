// The app's updates end to end (ERNDL-1388), on the packages `tools/vm update-test` makes in `PI_UPDATE` (test-signed,
// this PC's architecture, a variant's, the dev one unless it is told another, their feed
// `https://localhost:8765/Pi.appinstaller`), whose Name the tests read from the channel's file: `old.msixbundle` (N-1),
// `new.msixbundle` (N, whose only changed file is Pi.exe), `Pi.appinstaller` (the channel's file naming N) and
// `other.msixbundle` (signed with another certificate). FeedServer plays dl.earendil.com (ERNDL-1608). The suite runs
// on a PC where Pi has no data (the data folder moved aside and put back at its end); each test installs N-1 as the
// person does, with no last check kept (so the app checks at launch), and launches it from Start's AUMID:
// - the app finds N and downloads it, under 3 MB, while its page stays shown and answers UI Automation (the download
//   held open meanwhile); Restart to Update, clicked with real input, ends on N, started again by Windows with
//   `--updated`; quitting and launching once no process of the package runs ends on N too (a launch right after
//   quitting usually runs N-1, which then offers Restart to Update again); the data folder (a line of `crash.log`, a
//   file in the WebView2 profile the app used) is the same after the update;
// - a Restart to Update that fails (the feed gone) says so and leaves N-1 running, Restart to Update offered again;
// - no network, a 404 and a bundle of another signer each leave N-1, the only package of its family, nothing of the
//   other signer installed, and no Restart to Update once the check ended;
// - removing the package leaves the data folder.
// The 3 MB test measures the first download of N on this PC: tools/vm removes every staged package of its test
// certificates before the suite, and MSTest runs it first (declaration order); a test before it that staged N would
// make it fail, not pass. The packages of the test certificates' families installed before go first, and once the
// tests end (a release-signed package of the same Name stays).
using System.Diagnostics;
using System.IO.Compression;
using System.Management;
using System.Runtime.InteropServices;
using System.Xml.Linq;
using Pi.Core;
using Windows.Management.Deployment;
using Package = Windows.ApplicationModel.Package;

namespace Pi.UITests;

[TestClass]
[TestCategory("Update")]
[DoNotParallelize]
public sealed class UpdateTests
{
	/// <summary>The port of the packages' feed address (tools/vm update-test).</summary>
	const int Port = 8765;
	/// <summary>How long a check, a download and Windows' part of an update may take in a VM.</summary>
	static readonly TimeSpan Patience = TimeSpan.FromMinutes(3);

	static readonly PackageManager Packages = new();
	/// <summary>The packages' Name, the channel's file's: their app's data folder's name too.</summary>
	static string name = null!;
	static string Data => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), name);
	static string folder = null!;
	static PackageVersion oldVersion;
	static PackageVersion newVersion;
	static string newBundlePath = null!;
	/// <summary>The test packages' signer (tools/vm's test certificate), and the other bundle's.</summary>
	static string publisher = null!, otherPublisher = null!;
	static FeedServer? server;

	/// <summary>Where the person's own data folder waits while the suite runs.</summary>
	static string Aside => $"{Data}.update-test-{Run:n}";

	/// <summary>This run's own, so the person's data folder never meets a folder of another run's.</summary>
	static readonly Guid Run = Guid.NewGuid();

	/// <summary>
	/// Whether the suite owns the data folder: the person's was moved aside (or there was none). Only then does the
	/// suite remove it at its end.
	/// </summary>
	static bool ownsData;

	[ClassInitialize]
	public static void Start(TestContext context)
	{
		// A trust boundary: the environment `tools/vm update-test` sets.
		folder = Environment.GetEnvironmentVariable("PI_UPDATE")
			?? throw new InvalidOperationException("PI_UPDATE names no folder: run tools/vm update-test");
		var bundle = XDocument.Load(Path.Combine(folder, "Pi.appinstaller")).Root!.Elements()
			.Single(element => element.Name.LocalName == "MainBundle");
		name = (string)bundle.Attribute("Name")!;
		newVersion = PackageVersion.Parse((string)bundle.Attribute("Version")!)!.Value;
		newBundlePath = new Uri((string)bundle.Attribute("Uri")!).AbsolutePath;
		publisher = (string)bundle.Attribute("Publisher")!;
		otherPublisher = BundlePublisher(Path.Combine(folder, "other.msixbundle"));
		// The channel's layout on dl.earendil.com (ERNDL-1608), as tools/vm packs it: a bundle under files/.
		StringAssert.StartsWith(newBundlePath, "/files/", StringComparison.Ordinal);
		if (Directory.Exists(Data)) Directory.Move(Data, Aside);
		ownsData = true;
	}

	[TestInitialize]
	public async Task InstallTheOldVersion()
	{
		await Remove();
		await Install(Path.Combine(folder, "old.msixbundle"));
		oldVersion = Installed().Single();
		// The suite starts without the data folder; the app makes it at its first launch.
		if (Directory.Exists(Data)) File.Delete(LastCheck);
		server = new FeedServer(Port);
		server.Serve("/Pi.appinstaller", Path.Combine(folder, "Pi.appinstaller"));
		server.Serve(newBundlePath, Path.Combine(folder, "new.msixbundle"));
	}

	[TestCleanup]
	public void StopTheFeed() => server?.Dispose();

	[ClassCleanup]
	public static async Task Uninstall()
	{
		// Setup that failed before it took the data folder touched nothing: neither it nor the packages are the suite's.
		if (!ownsData) return;
		try
		{
			await Remove();
		}
		finally
		{
			PiApp.RemoveFolder(Data);
			if (Directory.Exists(Aside)) Directory.Move(Aside, Data);
		}
	}

	[TestMethod]
	public void RestartToUpdateEndsOnTheNewVersionWithTheDataKept()
	{
		server!.Count();
		server.Hold(newBundlePath);
		using var old = Launch();
		old.WaitForPage();
		var kept = KeepSomething();
		// Windows' download is under way and held open (the app's own reads of the bundle's manifest are not): the page
		// is shown and the app answers.
		PiApp.Until(() => "Windows' download of the bundle", () => server.Holds, Patience);
		Assert.IsTrue(old.Shown, "the page is not shown while the update downloads");
		Assert.IsFalse(old.OffersRestartToUpdate, "Restart to Update offered before the download ended");
		server.Release(newBundlePath);
		PiApp.Until(() => "Restart to Update", () => old.OffersRestartToUpdate, Patience);
		long staged = server.Count();
		// Under 100 KB, Windows had N staged before (see the header).
		Assert.IsTrue(staged > 100_000, $"staging N downloaded only {staged} bytes");
		var oldProcess = PiProcess(oldVersion)!;
		old.RestartToUpdate();
		Process? next = null;
		PiApp.Until(
			() => "the new version started by Windows", () => (next = PiProcess(newVersion)) is not null, Patience);
		Assert.IsTrue(oldProcess.WaitForExit(0), "the old version still runs");
		StringAssert.Contains(CommandLine(next!), "--updated");
		using var updated = PiApp.AttachPackaged(next!);
		updated.WaitForPage();
		Assert.AreEqual(newVersion, Installed().Single());
		// Staging and Restart to Update together: the restart reads the feed again and finds N staged.
		long downloaded = staged + server.Count();
		Assert.IsTrue(downloaded < 3_000_000, $"an update of Pi.exe alone downloaded {downloaded} bytes");
		AssertKept(kept);
	}

	[TestMethod]
	public void QuittingAndLaunchingEndsOnTheNewVersion()
	{
		using (var app = Launch()) WaitForUpdate(app);
		PiApp.Until(() => "the old version ended", () => PiProcess(oldVersion) is null);
		// Windows registers the staged version at a launch once no process of the package runs: the app's WebView2
		// processes carry its identity and end a moment after it (measured: 0.2 to 0.3 s). A launch before that runs the
		// old version (the next test).
		string family = Mine().Single().Id.FamilyName;
		PiApp.Until(() => "no process of the package", () => OfPackage(family).Count == 0);
		using var updated = Launch();
		Assert.IsNotNull(PiProcess(newVersion), "the new version is not the one that started");
		Assert.AreEqual(newVersion, Installed().Single());
	}

	[TestMethod]
	public void ALaunchRightAfterQuittingOffersTheUpdateAgain()
	{
		using (var app = Launch()) WaitForUpdate(app);
		PiApp.Until(() => "the old version ended", () => PiProcess(oldVersion) is null);
		using var next = Launch();
		if (PiProcess(newVersion) is not null)
			Assert.Inconclusive("the package's processes ended before the launch: N started, as the test before shows");
		// The old version, its last check forgotten when N was staged: it checks at once and offers the update again.
		WaitForUpdate(next);
	}

	[TestMethod]
	public void AFailedRestartToUpdateSaysSoAndTheAppGoesOn()
	{
		using var app = Launch();
		WaitForUpdate(app);
		// App Installer reads the feed again at Restart to Update: gone, the update fails and the app is not ended.
		server!.Remove("/Pi.appinstaller");
		app.RestartToUpdate();
		PiApp.Until(() => "the failure said", () => app.SaysUpdateFailed, Patience);
		Assert.IsNotNull(PiProcess(oldVersion), "the old version no longer runs");
		Assert.AreEqual(oldVersion, Installed().Single());
		Assert.IsTrue(app.OffersRestartToUpdate, "Restart to Update not offered again");
	}

	[TestMethod]
	public void NoNetworkLeavesTheOldVersion()
	{
		server!.Dispose();
		AssertStaysOld();
	}

	[TestMethod]
	public void AMissingFeedLeavesTheOldVersion()
	{
		server!.Remove("/Pi.appinstaller");
		AssertStaysOld();
	}

	[TestMethod]
	public void ABundleOfAnotherSignerLeavesTheOldVersion()
	{
		server!.Serve(newBundlePath, Path.Combine(folder, "other.msixbundle"));
		AssertStaysOld();
	}

	[TestMethod]
	public async Task RemovingThePackageKeepsTheData()
	{
		using (var app = Launch()) app.WaitForPage();
		var kept = KeepSomething();
		await Remove();
		AssertKept(kept);
	}

	static string LastCheck => Path.Combine(Data, "last-update-check");

	/// <summary>
	/// The app checks at launch and the check ends (remembered: nothing newer taken, or a failure, its download's
	/// included), and the app stays N-1, the only package of its family, none of the other signer's installed, with no
	/// Restart to Update.
	/// </summary>
	static void AssertStaysOld()
	{
		using var app = Launch();
		PiApp.Until(() => "the check at launch ended", () => File.Exists(LastCheck), Patience);
		Assert.IsFalse(app.OffersRestartToUpdate, "Restart to Update offered");
		Assert.AreEqual(oldVersion, Installed().Single());
		Assert.IsFalse(Of(otherPublisher).Any(), "the other signer's bundle installed");
		Assert.IsNotNull(PiProcess(oldVersion), "the old version no longer runs");
	}

	/// <summary>Waits until the app offers Restart to Update: it found N and Windows staged it.</summary>
	static void WaitForUpdate(PiApp app)
	{
		app.WaitForPage();
		PiApp.Until(() => "Restart to Update", () => app.OffersRestartToUpdate, Patience);
	}

	/// <summary>The installed package launched as Start launches it.</summary>
	static PiApp Launch() => PiApp.LaunchPackaged(Mine().Single().Id.FamilyName + "!Pi");

	/// <summary>The versions of the test packages' family installed for this user.</summary>
	static List<PackageVersion> Installed() =>
	[
		.. Mine().Select(package => package.Id.Version)
			.Select(version => new PackageVersion(version.Major, version.Minor, version.Build, version.Revision)),
	];

	/// <summary>The Pi process running from the package of <paramref name="version"/>, if any.</summary>
	static Process? PiProcess(PackageVersion version) =>
		Process.GetProcessesByName("Pi").FirstOrDefault(process =>
		{
			try
			{
				return process.MainModule?.FileName.Contains($"{name}_{version}_", StringComparison.Ordinal) == true;
			}
			catch (Exception error) when (error is InvalidOperationException or System.ComponentModel.Win32Exception)
			{
				// Ended meanwhile.
				return false;
			}
		});

	/// <summary>The processes running with the identity of the package family <paramref name="family"/>.</summary>
	static List<string> OfPackage(string family)
	{
		var found = new List<string>();
		foreach (var process in Process.GetProcesses())
		{
			using (process)
			{
				nint handle = OpenProcess(ProcessQueryLimitedInformation, false, process.Id);
				if (handle == 0) continue;
				try
				{
					uint length = 256;
					var name = new char[length];
					if (GetPackageFamilyName(handle, ref length, name) == 0 &&
						new string(name, 0, (int)length - 1) == family)
						found.Add($"{process.ProcessName}:{process.Id}");
				}
				finally
				{
					CloseHandle(handle);
				}
			}
		}
		return found;
	}

	const int ProcessQueryLimitedInformation = 0x1000;

	[DllImport("kernel32.dll")]
	static extern nint OpenProcess(int access, bool inherit, int id);

	[DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
	static extern int GetPackageFamilyName(nint process, ref uint length, char[] name);

	[DllImport("kernel32.dll")]
	static extern bool CloseHandle(nint handle);

	/// <summary>The command line <paramref name="process"/> was started with.</summary>
	static string CommandLine(Process process)
	{
		using var search = new ManagementObjectSearcher(
			$"SELECT CommandLine FROM Win32_Process WHERE ProcessId = {process.Id}");
		return search.Get().Cast<ManagementObject>().Select(found => (string?)found["CommandLine"]).Single() ?? "";
	}

	/// <summary>
	/// A line of this test's own in the data folder's <c>crash.log</c>, and a file in each WebView2 profile the app has
	/// made (at least one, once its page was shown): what an update or an uninstall must keep.
	/// </summary>
	static (string Line, string[] Files) KeepSomething()
	{
		string line = $"update test {Guid.NewGuid():n}";
		File.AppendAllText(Path.Combine(Data, "crash.log"), line + Environment.NewLine);
		string user = Path.Combine(Data, "WebView2", "EBWebView");
		// WebView2 names a profile's folder WV2Profile_<name>; the user data folder's others are its caches.
		string[] profiles = Directory.Exists(user) ? Directory.GetDirectories(user, "WV2Profile_*") : [];
		Assert.AreNotEqual(0, profiles.Length, $"no WebView2 profile in {user}");
		string[] files = [.. profiles.Select(profile => Path.Combine(profile, "pi-update-test"))];
		foreach (var file in files) File.WriteAllText(file, line);
		return (line, files);
	}

	static void AssertKept((string Line, string[] Files) kept)
	{
		StringAssert.Contains(File.ReadAllText(Path.Combine(Data, "crash.log")), kept.Line, "crash.log lost");
		foreach (var file in kept.Files)
			Assert.AreEqual(kept.Line, File.Exists(file) ? File.ReadAllText(file) : null, $"{file} lost");
	}

	/// <summary>The test packages' family (their name and signer) installed for this user.</summary>
	static IEnumerable<Package> Mine() => Of(publisher);

	/// <summary>The packages of the tests' Name and of <paramref name="signer"/> installed for this user.</summary>
	static IEnumerable<Package> Of(string signer) => Packages.FindPackagesForUser(string.Empty, name, signer);

	/// <summary>The publisher the bundle at <paramref name="path"/> names in its manifest.</summary>
	static string BundlePublisher(string path)
	{
		using var zip = ZipFile.OpenRead(path);
		using var manifest = zip.GetEntry("AppxMetadata/AppxBundleManifest.xml")!.Open();
		var root = XDocument.Load(manifest).Root!;
		return (string)root.Element(root.Name.Namespace + "Identity")!.Attribute("Publisher")!;
	}

	static async Task Install(string bundle)
	{
		var result = await Packages.AddPackageByUriAsync(new Uri(bundle), new AddPackageOptions());
		if (result.ExtendedErrorCode is not null)
			throw new InvalidOperationException($"{bundle} not installed: {result.ErrorText}");
	}

	/// <summary>
	/// Removes the test packages' family and the other signer's installed for this user: a release-signed package of
	/// the same Name stays.
	/// </summary>
	static async Task Remove()
	{
		foreach (var package in Mine().Concat(Of(otherPublisher)).ToList())
		{
			var result = await Packages.RemovePackageAsync(package.Id.FullName);
			if (result.ExtendedErrorCode is not null)
				throw new InvalidOperationException($"{package.Id.FullName} not removed: {result.ErrorText}");
		}
	}
}
