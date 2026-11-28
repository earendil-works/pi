// Each Pi has its own WebView2 profile (PiProfile in Pi.Core; owner, 2026-11-28), so no Pi receives another's cookies.
// In one user data folder, as the app has it, the profiles of two keys are two cookie stores: a cookie one Pi on
// 127.0.0.1 set reaches another port of the same host in its own profile (a browser shares cookies between the ports of
// one host: why one profile would not do) and never the other Pi's, either way; in a later run (a new browser process on
// the same folder) the key finds its cookie again. The key is the data directory's real path (PiDataDirectory): a
// directory and a junction to it are one key, a directory not made yet keeps its key with or without a trailing
// separator and once made, another directory is another key. And the app opens the profile named from the stand-in's
// folder.
using System.Diagnostics;
using System.Runtime.ExceptionServices;
using Microsoft.Web.WebView2.Core;
using Pi.Core;

namespace Pi.UITests;

[TestClass]
[DoNotParallelize]
public sealed class ProfileTests
{
	string temporary = null!;

	/// <summary>A folder of the test's own, by its real path: %TEMP% may be spelled otherwise (a short name, a link).</summary>
	[TestInitialize]
	public void MakeFolder() =>
		temporary = PiDataDirectory.RealPath(Directory.CreateTempSubdirectory("p3-windows-profiles-").FullName);

	[TestCleanup]
	public void RemoveFolder() => Remove(temporary);

	[TestMethod]
	public void TwoPisHaveTwoCookieStoresAndAKeyFindsItsOwnAgainInALaterRun()
	{
		var data = Path.Combine(temporary, "data");
		// WebView2's own variable would put the profiles elsewhere (the test runner's environment may have it).
		var inherited = Environment.GetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER");
		Environment.SetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER", null);
		try
		{
			ReadAndWriteCookies(data);
		}
		finally
		{
			Environment.SetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER", inherited);
		}
	}

	/// <summary>The cookie test's body, on the profiles in <paramref name="data"/>.</summary>
	static void ReadAndWriteCookies(string data)
	{
		OnUiThread(async window =>
		{
			var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: data);
			var one = await Open(environment, window, @"C:\stand-ins\one");
			var two = await Open(environment, window, @"C:\stand-ins\two");
			try
			{
				// Pi one, on 127.0.0.1:8001, signed its browser in (a cookie that outlives the run, as a sign-in's does).
				var cookies = one.CoreWebView2.CookieManager;
				var signIn = cookies.CreateCookie("p3-sign-in", "one", "127.0.0.1", "/");
				signIn.Expires = DateTime.Now.AddDays(1);
				cookies.AddOrUpdateCookie(signIn);
				CollectionAssert.AreEqual(new[] { "one" }, await Values(one, "http://127.0.0.1:8002/"), "one host, another port");
				CollectionAssert.AreEqual(Array.Empty<string>(), await Values(two, "http://127.0.0.1:8002/"), "the other Pi");
				// Pi two's sign-in, for this run only.
				var twos = two.CoreWebView2.CookieManager;
				twos.AddOrUpdateCookie(twos.CreateCookie("p3-sign-in", "two", "127.0.0.1", "/"));
				CollectionAssert.AreEqual(new[] { "one" }, await Values(one, "http://127.0.0.1:8001/"), "the other Pi's sign-in");
			}
			finally
			{
				var exited = new TaskCompletionSource();
				environment.BrowserProcessExited += (_, _) => exited.TrySetResult();
				one.Close();
				two.Close();
				await exited.Task.WaitAsync(PiApp.Patience);
			}
			// A later run: a new browser process on the same folder.
			var later = await CoreWebView2Environment.CreateAsync(userDataFolder: data);
			var again = await Open(later, window, @"C:\stand-ins\one");
			var twoAgain = await Open(later, window, @"C:\stand-ins\two");
			try
			{
				CollectionAssert.AreEqual(new[] { "one" }, await Values(again, "http://127.0.0.1:8001/"), "the same key, later");
				CollectionAssert.AreEqual(Array.Empty<string>(), await Values(twoAgain, "http://127.0.0.1:8001/"), "a run's cookie gone");
			}
			finally
			{
				again.Close();
				twoAgain.Close();
			}
		});
	}

	[TestMethod]
	public void TheKeyIsTheRealPathOfTheDataDirectory()
	{
		var pi = Directory.CreateDirectory(Path.Combine(temporary, "pi")).FullName;
		var junction = Path.Combine(temporary, "junction");
		using (var mklink = Process.Start(new ProcessStartInfo("cmd.exe", $"/c mklink /J \"{junction}\" \"{pi}\"") { UseShellExecute = false, CreateNoWindow = true })!)
		{
			mklink.WaitForExit();
			Assert.AreEqual(0, mklink.ExitCode, "mklink /J");
		}
		Assert.AreEqual(PiDataDirectory.RealPath(pi), PiDataDirectory.RealPath(junction), "a junction to it");
		Assert.AreEqual(PiDataDirectory.RealPath(pi), PiDataDirectory.RealPath(pi + @"\"), "with a trailing separator");
		Assert.AreEqual(PiDataDirectory.RealPath(pi), PiDataDirectory.RealPath(pi.ToUpperInvariant()), "in another case");
		var later = Path.Combine(temporary, "later");
		var before = PiDataDirectory.RealPath(later);
		Assert.AreEqual(before, PiDataDirectory.RealPath(later + @"\"), "not made yet, with a trailing separator");
		Directory.CreateDirectory(later);
		Assert.AreEqual(before, PiDataDirectory.RealPath(later), "once made");
		Assert.AreNotEqual(PiDataDirectory.RealPath(pi), PiDataDirectory.RealPath(later), "another directory");
	}

	[TestMethod]
	public void TheAppOpensTheProfileNamedFromTheStandInsFolder()
	{
		// In a user data folder of the test's own: the person's stays as it is.
		var data = Path.Combine(temporary, "app");
		var standIn = Path.Combine(Path.GetDirectoryName(PiApp.Executable)!, "StandIn");
		var expected = PiProfile.Name(PiDataDirectory.RealPath(standIn));
		using (var app = PiApp.LaunchWithWebViewData(data))
			app.WaitForPage();
		// WebView2 keeps a named profile in EBWebView\WV2Profile_<name>.
		var profiles = Path.Combine(data, "EBWebView");
		Assert.IsTrue(Directory.Exists(Path.Combine(profiles, $"WV2Profile_{expected}")),
			$"no profile {expected} in {profiles}: {string.Join(", ", Directory.GetDirectories(profiles).Select(Path.GetFileName))}");
	}

	/// <summary>A controller in <paramref name="environment"/> on the profile of the Pi with <paramref name="key"/>.</summary>
	static async Task<CoreWebView2Controller> Open(CoreWebView2Environment environment, nint window, string key)
	{
		var options = environment.CreateCoreWebView2ControllerOptions();
		options.ProfileName = PiProfile.Name(key);
		return await environment.CreateCoreWebView2ControllerAsync(window, options);
	}

	/// <summary>The values of the cookies <paramref name="controller"/>'s profile sends to <paramref name="uri"/>.</summary>
	static async Task<string[]> Values(CoreWebView2Controller controller, string uri) =>
		[.. (await controller.CoreWebView2.CookieManager.GetCookiesAsync(uri)).Select(cookie => cookie.Value)];

	/// <summary>Removes <paramref name="folder"/> once WebView2's processes let go of it (a moment after they ended).</summary>
	static void Remove(string folder)
	{
		var clock = Stopwatch.StartNew();
		while (Directory.Exists(folder))
		{
			try
			{
				Directory.Delete(folder, true);
			}
			catch (Exception error) when (error is IOException or UnauthorizedAccessException)
			{
				// Left in the temporary folder rather than hiding the test's own result.
				if (clock.Elapsed > PiApp.Patience) return;
				Thread.Sleep(200);
			}
		}
	}

	/// <summary>Runs <paramref name="body"/> on a thread of its own with a message loop and a window, as WebView2 needs.</summary>
	static void OnUiThread(Func<nint, Task> body)
	{
		ExceptionDispatchInfo? failure = null;
		var thread = new Thread(() =>
		{
			using var form = new System.Windows.Forms.Form { ShowInTaskbar = false, Opacity = 0 };
			form.Shown += async (_, _) =>
			{
				try
				{
					await body(form.Handle);
				}
				catch (Exception error)
				{
					failure = ExceptionDispatchInfo.Capture(error);
				}
				finally
				{
					form.Close();
				}
			};
			System.Windows.Forms.Application.Run(form);
		});
		thread.SetApartmentState(ApartmentState.STA);
		thread.Start();
		thread.Join();
		failure?.Throw();
	}
}
