// The app's updater (ERNDL-1388; the design is ERNDL-1219, "Update"): runs the effects of its state machine
// (UpdateState in Pi.Core) with Windows' package manager, on the window's dispatcher, one event at a time. Only a
// packaged app updates (AppPackage): a development build runs unpackaged and has none, as does a package made without
// a feed. The channel's feed is the address in the `Pi.appinstaller` the package carries: each channel's build carries
// its own channel file (Package/pack.ps1, ERNDL-1387).
//
// - Check: the app reads the feed itself, at most UpdateFeed.MaxLength bytes of it, all within 30 s: Windows'
//   `Package.CheckUpdateAvailabilityAsync` answers only for a package installed from an `.appinstaller` (measured), and
//   the person installs the downloaded bundle. A newer version offered is confirmed by the bundle's own manifest, read
//   with byte ranges (BundleManifest; owner, 2026-12-07): Windows would install another signer's bundle as a second
//   app (measured), so only a bundle that names this package at the feed's version is downloaded. The app names
//   itself to the host (`User-Agent: Pi/<version>`), so the host's logs and the update tests tell its reads from
//   Windows' download.
// - Download: `PackageManager.AddPackageByUriAsync` with `AddPackageOptions.DeferRegistrationWhenPackagesAreInUse`
//   ("registration of the main package or dependency packages will be delayed until the next time the application is
//   activated if the packages are currently in use", Microsoft's reference): Windows fetches the changed blocks, checks
//   the signature and the hashes and stages the package, and registers it when the app next starts, so it installs on
//   quit. Without the option, an update while the app runs fails 0x80073D02 (measured).
// - Restart to Update: `RegisterApplicationRestart("--updated")`, with the Pi the app shows named again (`--pi` or
//   `--dir`, PiChoice in Pi.Core), so the new version shows the same Pi (the reference: "if the application is being
//   updated and requires a restart, the application is restarted automatically"; its "only ... if it has been running
//   for a minimum of 60 seconds" does not hold for an update: measured, an app 12 s old was started again), then
//   `PackageManager.AddPackageByAppInstallerFileAsync` with `AddPackageByAppInstallerOptions.ForceTargetAppShutdown`
//   ("the processes associated with the package are shut down forcibly so that registration can continue"): Windows
//   ends the app, registers the new version and starts it again with that argument (measured). The capability the
//   reference names for it, `packageManagement`, binds only apps in an app container: this one runs at medium
//   integrity (`mediumIL`, measured working without it). An update that returns instead failed: the restart is
//   unregistered and the app goes on. App Installer reads the feed again from its own `Uri` (measured), which
//   UpdateFeed requires to be the channel's.
// - One deployment at a time (UpdateState): a restart never overtakes a download under way. A deployment's failure,
//   also one thrown before its operation began, keeps the running version; nothing here ends the app.
// - The operations are kept in a field while they run, as Microsoft's example asks ("Failing to hold a reference to the
//   operation can cause it to be garbage-collected and never complete").
// - The last check's time is kept in the app's data folder (`last-update-check`), read at launch as untrusted text.
//
// References (learn.microsoft.com, read 2026-12-08): PackageManager.AddPackageByUriAsync(Uri, AddPackageOptions);
// AddPackageOptions.DeferRegistrationWhenPackagesAreInUse; PackageManager.AddPackageByAppInstallerFileAsync;
// AddPackageByAppInstallerOptions; RegisterApplicationRestart (winbase.h); GetCurrentPackageFullName (appmodel.h).
using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.UI.Dispatching;
using Pi.Core;
using Windows.Foundation;
using Windows.Management.Deployment;
using Package = Windows.ApplicationModel.Package;

namespace Pi;

/// <summary>The app's updater, while the app runs as a package with a feed.</summary>
sealed partial class Updater
{
	readonly DispatcherQueue queue;
	readonly Action<UpdateMachine> changed;
	readonly ChannelFeed channel;
	readonly string lastCheckFile;
	/// <summary>The command line Restart to Update starts the new version with: <c>--updated</c>, the Pi.</summary>
	readonly string restartLine;
	readonly HttpClient http = new();
	readonly PackageManager packages = new();
	/// <summary>Cancelled when the window closes: a check under way stops.</summary>
	readonly CancellationTokenSource stopping = new();
	UpdateMachine machine;
	ITimer? timer;
	/// <summary>The package manager's operations under way, held until they end (see the file's header).</summary>
	readonly HashSet<IAsyncInfo> operations = [];

	Updater(DispatcherQueue queue, Action<UpdateMachine> changed, PiChoice choice, Package package, Uri feed)
	{
		this.queue = queue;
		this.changed = changed;
		restartLine = $"--updated {choice.Arguments()}".TrimEnd();
		var id = package.Id;
		channel = new ChannelFeed(feed, id.Name, id.Publisher);
		lastCheckFile = Path.Combine(AppPackage.DataFolder, "last-update-check");
		var version = id.Version;
		var current = new PackageVersion(version.Major, version.Minor, version.Build, version.Revision);
		http.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("Pi", current.ToString()));
		// Automatic download is on until its setting exists (ERNDL-1233).
		machine = UpdateMachine.Start(current, true);
	}

	/// <summary>
	/// Starts the updater of the running package on <paramref name="queue"/>, telling <paramref name="changed"/> each
	/// new state, a restart showing <paramref name="choice"/> again; null when the app runs unpackaged or its package
	/// carries no feed (or one it cannot read).
	/// </summary>
	public static Updater? Start(DispatcherQueue queue, Action<UpdateMachine> changed, PiChoice choice)
	{
		if (AppPackage.Current is not { } package ||
			Bounded(Path.Combine(package.InstalledPath, "Pi.appinstaller"), UpdateFeed.MaxLength) is not { } text ||
			UpdateFeed.Address(text) is not { } feed)
			return null;
		var updater = new Updater(queue, changed, choice, package, feed);
		updater.Take(new UpdateEvent.Launched(DateTimeOffset.UtcNow, updater.LastCheck()));
		return updater;
	}

	/// <summary>The person clicked Restart to Update.</summary>
	public void Restart() => Take(new UpdateEvent.RestartAsked());

	/// <summary>The window closed: no check is scheduled any more, and nothing under way is taken or shown.</summary>
	public void Stop()
	{
		stopping.Cancel();
		timer?.Dispose();
	}

	/// <summary>Takes <paramref name="event"/> and runs its effects; the window hears of a changed updater.</summary>
	void Take(UpdateEvent @event)
	{
		if (stopping.IsCancellationRequested) return;
		var (next, effects) = machine.Take(@event);
		bool different = next != machine;
		machine = next;
		foreach (var effect in effects) Run(effect);
		if (different) changed(machine);
	}

	/// <summary>Takes <paramref name="event"/> on the dispatcher's next turn (from a timer).</summary>
	void Post(UpdateEvent @event) => Queued.Run(queue, () => Take(@event));

	void Run(UpdateEffect effect)
	{
		switch (effect)
		{
			case UpdateEffect.Check check:
				Unawaited.Run(CheckAsync(check.NewerThan), App.End);
				break;
			case UpdateEffect.Remember remember:
				Remember(remember.At);
				break;
			case UpdateEffect.Forget:
				Forget();
				break;
			case UpdateEffect.Schedule schedule:
				timer?.Dispose();
				var wait = schedule.At - DateTimeOffset.UtcNow;
				timer = TimeProvider.System.CreateTimer(
					_ => Post(new UpdateEvent.Due(DateTimeOffset.UtcNow)), null,
					wait > TimeSpan.Zero ? wait : TimeSpan.Zero, Timeout.InfiniteTimeSpan);
				break;
			case UpdateEffect.Download download:
				Unawaited.Run(DownloadAsync(download.Offer), App.End);
				break;
			case UpdateEffect.Restart:
				Unawaited.Run(RestartAsync(), App.End);
				break;
		}
	}

	/// <summary>How long a check may take, the answer's body included.</summary>
	static readonly TimeSpan CheckTimeout = TimeSpan.FromSeconds(30);

	/// <summary>
	/// Reads the feed, at most <see cref="UpdateFeed.MaxLength"/> bytes of it and within <see cref="CheckTimeout"/>:
	/// <c>Checked</c> with what it offers, or <c>CheckFailed</c>. Started and ended on the dispatcher (its awaits
	/// come back to it), so its result is taken at once.
	/// </summary>
	async Task CheckAsync(PackageVersion newerThan)
	{
		UpdateEvent result;
		using var deadline = CancellationTokenSource.CreateLinkedTokenSource(stopping.Token);
		deadline.CancelAfter(CheckTimeout);
		try
		{
			using var request = new HttpRequestMessage(HttpMethod.Get, channel.Address);
			// The feed changes with every build; a cache on the way may keep it for minutes.
			request.Headers.CacheControl = new() { NoCache = true };
			using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, deadline.Token);
			if (response.StatusCode != HttpStatusCode.OK)
				throw new HttpRequestException("feed", null, response.StatusCode);
			var reading = await ReadCapped(response, deadline.Token) is { } text
				? UpdateFeed.Read(text, channel, newerThan)
				: new FeedReading.Refused(FeedRefusal.Malformed);
			if (reading is FeedReading.Offer offer)
			{
				var identity = await BundleManifest.ReadAsync(
					(range, cancellation) => RangeAsync(offer.Bundle, range, cancellation), deadline.Token);
				reading = UpdateFeed.Confirm(offer, identity, channel);
			}
			result = new UpdateEvent.Checked(DateTimeOffset.UtcNow, reading);
		}
		// No network, no answer in time (the deadline cancels), a broken connection, an HTTP answer not taken (the
		// feed's, or a range of its bundle's).
		catch (Exception error) when (error is HttpRequestException or OperationCanceledException or IOException)
		{
			int? status = error is HttpRequestException { StatusCode: { } code } ? (int)code : null;
			result = new UpdateEvent.CheckFailed(DateTimeOffset.UtcNow, new(status));
		}
		Take(result);
	}

	/// <summary>
	/// The response's body as text; null when it is longer than a feed may be (<see cref="UpdateFeed.MaxLength"/>
	/// bytes), read no further.
	/// </summary>
	static async Task<string?> ReadCapped(HttpResponseMessage response, CancellationToken cancellation)
	{
		using var body = await response.Content.ReadAsStreamAsync(cancellation);
		var buffer = new byte[UpdateFeed.MaxLength + 1];
		int read = 0, count;
		while (read < buffer.Length && (count = await body.ReadAsync(buffer.AsMemory(read), cancellation)) > 0)
			read += count;
		return read > UpdateFeed.MaxLength ? null : UpdateFeed.Decode(buffer.AsSpan(0, read));
	}

	/// <summary>
	/// The bytes <paramref name="range"/> of the bundle at <paramref name="uri"/> and the file's whole length, from a
	/// 206 answer whose <c>Content-Range</c> is exactly the range asked for; at most those bytes are read. Throws
	/// HttpRequestException for any other answer: a host that sends the whole file, or other bytes, is not read.
	/// </summary>
	async Task<RangeAnswer> RangeAsync(Uri uri, BundleRange range, CancellationToken cancellation)
	{
		using var request = new HttpRequestMessage(HttpMethod.Get, uri);
		request.Headers.Range = range switch
		{
			BundleRange.Last last => new RangeHeaderValue(null, last.Length),
			BundleRange.Span span => new RangeHeaderValue(span.Offset, span.Offset + span.Length - 1),
			_ => throw new ArgumentOutOfRangeException(nameof(range)),
		};
		using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellation);
		if (response.StatusCode != HttpStatusCode.PartialContent ||
			response.Content.Headers.ContentRange is not { From: { } from, To: { } to, Length: { } length } answer ||
			!BundleManifest.Answers(range, answer.Unit, from, to, length))
			throw new HttpRequestException("bundle range", null, response.StatusCode);
		using var body = await response.Content.ReadAsStreamAsync(cancellation);
		var bytes = new byte[to - from + 1];
		int read = 0, count;
		while (read < bytes.Length && (count = await body.ReadAsync(bytes.AsMemory(read), cancellation)) > 0)
			read += count;
		if (read < bytes.Length) throw new IOException("the range ended early");
		return new RangeAnswer(bytes, length);
	}

	/// <summary>Has Windows stage <paramref name="offer"/>: <c>Downloaded</c>, or <c>DownloadFailed</c>.</summary>
	async Task DownloadAsync(UpdateOffer offer)
	{
		int failure = await DeployAsync(() => packages.AddPackageByUriAsync(
			offer.Bundle, new AddPackageOptions { DeferRegistrationWhenPackagesAreInUse = true }));
		Take(failure == 0
			? new UpdateEvent.Downloaded()
			: new UpdateEvent.DownloadFailed(DateTimeOffset.UtcNow, failure));
	}

	/// <summary>
	/// Restart to Update: Windows ends the app and starts the new version; <c>RestartFailed</c> when the app goes on.
	/// </summary>
	async Task RestartAsync()
	{
		int registered = RegisterApplicationRestart(restartLine, RestartOnlyForUpdates);
		if (registered != 0)
		{
			Take(new UpdateEvent.RestartFailed(registered));
			return;
		}
		int failure;
		try
		{
			// Windows ends the app before it registers the new version: a result here is a failure, or an update that
			// did not need the app ended (the feed named this version), after which the app goes on all the same.
			failure = await DeployAsync(() => packages.AddPackageByAppInstallerFileAsync(
				channel.Address, AddPackageByAppInstallerOptions.ForceTargetAppShutdown,
				packages.GetDefaultPackageVolume()));
		}
		finally
		{
			UnregisterApplicationRestart();
		}
		Take(new UpdateEvent.RestartFailed(failure));
	}

	/// <summary>
	/// RESTART_NO_CRASH | RESTART_NO_HANG | RESTART_NO_REBOOT: restarted only when an update ends it, never with
	/// <c>--updated</c> after a crash, a hang or a reboot.
	/// </summary>
	const int RestartOnlyForUpdates = 1 | 2 | 8;

	[LibraryImport("kernel32.dll", StringMarshalling = StringMarshalling.Utf16)]
	private static partial int RegisterApplicationRestart(string commandLine, int flags);

	[LibraryImport("kernel32.dll")]
	private static partial int UnregisterApplicationRestart();

	/// <summary>
	/// Starts the deployment <paramref name="start"/> makes and runs it, held until it ends: 0 when it succeeded, else
	/// Windows' error, also one thrown before the operation began.
	/// </summary>
	async Task<int> DeployAsync(Func<IAsyncOperationWithProgress<DeploymentResult, DeploymentProgress>> start)
	{
		IAsyncOperationWithProgress<DeploymentResult, DeploymentProgress>? deployment = null;
		try
		{
			deployment = start();
			operations.Add(deployment);
			var result = await deployment;
			return result.ExtendedErrorCode?.HResult ?? 0;
		}
		// Windows' failure, mapped by C#/WinRT to an exception type by its HRESULT (COMException,
		// UnauthorizedAccessException, ArgumentException, ...): whichever it is, the app stays on its version.
		catch (Exception error)
		{
			return error.HResult;
		}
		finally
		{
			if (deployment is not null) operations.Remove(deployment);
		}
	}

	/// <summary>The last check's time, kept across launches; none when it was never kept or cannot be read.</summary>
	DateTimeOffset? LastCheck() =>
		Bounded(lastCheckFile, 64) is { } text &&
		DateTimeOffset.TryParseExact(text.Trim(), "O", CultureInfo.InvariantCulture, DateTimeStyles.None, out var at)
			? at
			: null;

	/// <summary>
	/// The text of <paramref name="file"/> when it is there, readable and at most <paramref name="limit"/> bytes;
	/// null otherwise (a file of the package's or the app's own, still read as untrusted).
	/// </summary>
	static string? Bounded(string file, int limit)
	{
		try
		{
			using var stream = File.OpenRead(file);
			if (stream.Length > limit) return null;
			using var reader = new StreamReader(stream, Encoding.UTF8);
			return reader.ReadToEnd();
		}
		catch (Exception error) when (error is IOException or UnauthorizedAccessException)
		{
			return null;
		}
	}

	/// <summary>Forgets the last check; a failure to remove it only means no check at the next launch.</summary>
	void Forget()
	{
		try
		{
			File.Delete(lastCheckFile);
		}
		catch (Exception error) when (error is IOException or UnauthorizedAccessException)
		{
		}
	}

	/// <summary>
	/// Keeps <paramref name="at"/> as the last check; a failure to write only means a check at the next launch.
	/// </summary>
	void Remember(DateTimeOffset at)
	{
		try
		{
			Directory.CreateDirectory(AppPackage.DataFolder);
			File.WriteAllText(lastCheckFile, at.ToString("O", CultureInfo.InvariantCulture));
		}
		catch (Exception error) when (error is IOException or UnauthorizedAccessException)
		{
		}
	}
}
