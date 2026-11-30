// Each Pi has its own WebView2 profile (PiProfile in Pi.Core; owner, 2026-11-28), so no Pi receives another's cookies.
// Two stand-in Pis on 127.0.0.1, on two ports, each sign their browser in with a cookie of their own (`p3-<id>`) and
// record the p3 cookies every request carries: in one user data folder, as the app has it, each Pi's profile carries
// its own cookie back and never the other's, either way (a browser shares cookies between the ports of one host: one
// profile for both would send both), and in a later run (a new browser process on the same folder) the key's cookie is
// still there. The key is the data directory's real path in upper case (PiDataDirectory): a junction to a directory,
// a trailing separator and another case are the same key; a directory not made yet keeps its key once made, in any
// spelling; a `..` after a junction is taken by its spelling, as Windows takes it; another directory is another key.
// And the app opens the profile named from the stand-in's folder.
using System.Diagnostics;
using System.Net;
using System.Net.Sockets;
using System.Runtime.ExceptionServices;
using System.Text;
using Microsoft.Web.WebView2.Core;
using Pi.Core;

namespace Pi.UITests;

[TestClass]
[DoNotParallelize]
public sealed class ProfileTests
{
	string temporary = null!;

	/// <summary>
	/// A folder of the test's own, by its real path: %TEMP% may be spelled otherwise (a short name, a link).
	/// </summary>
	[TestInitialize]
	public void MakeFolder() =>
		temporary = PiDataDirectory.RealPath(Directory.CreateTempSubdirectory("p3-windows-profiles-").FullName);

	[TestCleanup]
	public void RemoveFolder() => Remove(temporary);

	[TestMethod]
	public void TwoPisOnOneHostNeverGetEachOthersCookiesAndAKeyFindsItsOwnAgainInALaterRun()
	{
		var data = Path.Combine(temporary, "data");
		using var one = new CookiePi("one");
		using var two = new CookiePi("two");
		// WebView2's own variable would put the profiles elsewhere (the test runner's environment may have it).
		var inherited = Environment.GetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER");
		Environment.SetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER", null);
		try
		{
			OnUiThread(async window =>
			{
				var environment = await CoreWebView2Environment.CreateAsync(userDataFolder: data);
				var first = await Open(environment, window, one.Key);
				var second = await Open(environment, window, two.Key);
				try
				{
					// Each Pi's page loads twice: the first answer signs the browser in, the second request carries it.
					foreach (var _ in new[] { 1, 2 })
					{
						await Load(first, one.Address);
						await Load(second, two.Address);
					}
				}
				finally
				{
					await CloseAll(environment, first, second);
				}
				// A later run: a new browser process on the same folder; Pi one's page again.
				var later = await CoreWebView2Environment.CreateAsync(userDataFolder: data);
				var again = await Open(later, window, one.Key);
				try
				{
					await Load(again, one.Address);
				}
				finally
				{
					await CloseAll(later, again);
				}
			});
		}
		finally
		{
			Environment.SetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER", inherited);
		}
		CollectionAssert.AreEqual(
			new[] { "", "p3-one", "p3-one" }, one.Carried, "Pi one's requests: its own sign-in, also in the later run");
		CollectionAssert.AreEqual(new[] { "", "p3-two" }, two.Carried, "Pi two's requests: its own sign-in only");
	}

	[TestMethod]
	public void TheKeyIsTheRealPathOfTheDataDirectoryInUpperCase()
	{
		var pi = Directory.CreateDirectory(Path.Combine(temporary, "pi")).FullName;
		var sub = Directory.CreateDirectory(Path.Combine(pi, "sub")).FullName;
		var junction = Junction(Path.Combine(temporary, "junction"), pi);
		Assert.AreEqual(PiKey(pi), PiKey(junction), "a junction to it");
		Assert.AreEqual(PiKey(pi), PiKey(pi + @"\"), "with a trailing separator");
		Assert.AreEqual(PiKey(pi), PiKey(pi.ToLowerInvariant()), "in another case");
		Assert.AreNotEqual(PiKey(pi), PiKey(sub), "another directory");
		// Not made yet: the same key in every spelling, and once made.
		var later = Path.Combine(temporary, "Later");
		var before = PiKey(later);
		Assert.AreEqual(before, PiKey(later.ToLowerInvariant() + @"\"), "not made yet, another case and a separator");
		Directory.CreateDirectory(later);
		Assert.AreEqual(before, PiKey(later), "once made");
		// A `..` after a junction is taken by its spelling, as Windows takes it: deep leads to pi\sub, and deep\..\beside
		// is temporary\beside (made), not pi\beside.
		var deep = Junction(Path.Combine(temporary, "deep"), sub);
		var throughDeep = Path.Combine(deep, "..", "beside");
		var notYet = PiKey(throughDeep);
		var beside = Directory.CreateDirectory(Path.Combine(temporary, "beside")).FullName;
		Assert.AreEqual(notYet, PiKey(throughDeep), "a .. after a junction, before and once made");
		Assert.AreEqual(PiKey(beside), PiKey(throughDeep), "a .. after a junction");
		Assert.AreNotEqual(PiKey(Path.Combine(pi, "beside")), PiKey(throughDeep));
		// An extended path, as the final path is spelled, before and once made.
		var extended = @"\\?\" + Path.Combine(temporary, "extended");
		var unmade = PiKey(extended);
		Directory.CreateDirectory(extended);
		Assert.AreEqual(unmade, PiKey(extended), "an extended path, before and once made");
	}

	[TestMethod]
	public void TheAppOpensTheProfileNamedFromTheStandInsFolder()
	{
		// In a user data folder of the test's own: the person's stays as it is.
		var data = Path.Combine(temporary, "app");
		var standIn = Path.Combine(Path.GetDirectoryName(PiApp.Executable)!, "StandIn");
		var expected = PiProfile.Name(PiKey(standIn));
		using (var app = PiApp.LaunchWithWebViewData(data))
			app.WaitForPage();
		// WebView2 keeps a named profile in EBWebView\WV2Profile_<name>.
		var profiles = Path.Combine(data, "EBWebView");
		Assert.IsTrue(Directory.Exists(Path.Combine(profiles, $"WV2Profile_{expected}")),
			$"no profile {expected} in {profiles}: " +
				$"{string.Join(", ", Directory.GetDirectories(profiles).Select(Path.GetFileName))}");
	}

	/// <summary>
	/// A controller in <paramref name="environment"/> on the profile of the Pi with <paramref name="key"/>.
	/// </summary>
	static async Task<CoreWebView2Controller> Open(CoreWebView2Environment environment, nint window, string key)
	{
		var options = environment.CreateCoreWebView2ControllerOptions();
		options.ProfileName = PiProfile.Name(key);
		return await environment.CreateCoreWebView2ControllerAsync(window, options);
	}

	/// <summary>The profile key of the Pi in <paramref name="directory"/>, as the app makes it.</summary>
	static string PiKey(string directory) => PiDataDirectory.Key(PiDataDirectory.RealPath(directory));

	/// <summary>Loads <paramref name="address"/> in <paramref name="controller"/> and waits until it finished.</summary>
	static async Task Load(CoreWebView2Controller controller, string address)
	{
		var done = new TaskCompletionSource<bool>();
		void Completed(object? sender, CoreWebView2NavigationCompletedEventArgs args) =>
			done.TrySetResult(args.IsSuccess);
		controller.CoreWebView2.NavigationCompleted += Completed;
		controller.CoreWebView2.Navigate(address);
		Assert.IsTrue(await done.Task.WaitAsync(PiApp.Patience), $"{address} loaded");
		controller.CoreWebView2.NavigationCompleted -= Completed;
	}

	/// <summary>
	/// Closes <paramref name="controllers"/> and waits until <paramref name="environment"/>'s browser process ended.
	/// </summary>
	static async Task CloseAll(CoreWebView2Environment environment, params CoreWebView2Controller[] controllers)
	{
		var exited = new TaskCompletionSource();
		environment.BrowserProcessExited += (_, _) => exited.TrySetResult();
		foreach (var controller in controllers) controller.Close();
		await exited.Task.WaitAsync(PiApp.Patience);
	}

	/// <summary>
	/// A junction at <paramref name="link"/> to <paramref name="target"/> (no administrator needed, as for a link).
	/// </summary>
	static string Junction(string link, string target)
	{
		using var mklink = Process.Start(new ProcessStartInfo("cmd.exe", $"/c mklink /J \"{link}\" \"{target}\"")
		{
			UseShellExecute = false,
			CreateNoWindow = true,
		})!;
		mklink.WaitForExit();
		Assert.AreEqual(0, mklink.ExitCode, $"mklink /J {link}");
		return link;
	}

	/// <summary>
	/// A stand-in Pi for the cookie test: an HTTP server on 127.0.0.1 that answers every request with its sign-in cookie
	/// (<c>p3-&lt;id&gt;</c>, a day long) and records the p3 cookies each request for its page carried.
	/// </summary>
	sealed class CookiePi : IDisposable
	{
		readonly TcpListener listener = new(IPAddress.Loopback, 0);
		readonly string id;
		readonly List<string> carried = [];

		public CookiePi(string id)
		{
			this.id = id;
			listener.Start();
			_ = Task.Run(Serve);
		}

		/// <summary>The Pi's page.</summary>
		public string Address => $"http://127.0.0.1:{((IPEndPoint)listener.LocalEndpoint).Port}/";

		/// <summary>The Pi's key, as a data directory's would be.</summary>
		public string Key => $@"C:\STAND-INS\{id.ToUpperInvariant()}";

		/// <summary>The p3 cookies each request for the page carried, by name, in order ("" for none).</summary>
		public string[] Carried
		{
			get
			{
				lock (carried) return [.. carried];
			}
		}

		/// <summary>Accepts connections, each answered on its own: Chromium opens some it sends nothing on.</summary>
		async Task Serve()
		{
			while (true)
			{
				TcpClient client;
				try
				{
					client = await listener.AcceptTcpClientAsync();
				}
				catch (Exception error) when (error is SocketException or ObjectDisposedException)
				{
					// Stopped.
					return;
				}
				_ = Task.Run(() => Answer(client));
			}
		}

		async Task Answer(TcpClient client)
		{
			using var _ = client;
			try
			{
				using var stream = client.GetStream();
				using var reader = new StreamReader(stream, leaveOpen: true);
				var request = await reader.ReadLineAsync() ?? "";
				var cookies = "";
				for (
					var line = await reader.ReadLineAsync();
					!string.IsNullOrEmpty(line);
					line = await reader.ReadLineAsync())
				{
					if (!line.StartsWith("Cookie:", StringComparison.OrdinalIgnoreCase)) continue;
					cookies = string.Join(",", line["Cookie:".Length..].Split(';')
						.Select(cookie => cookie.Split('=')[0].Trim())
						.Where(name => name.StartsWith("p3-", StringComparison.Ordinal))
						.Order());
				}
				// The page's requests only (Chromium asks for a favicon too).
				if (request.StartsWith("GET / ", StringComparison.Ordinal))
					lock (carried) carried.Add(cookies);
				var answer = Encoding.ASCII.GetBytes(
					$"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nSet-Cookie: p3-{id}={id}; Max-Age=86400; Path=/\r\n" +
					"Content-Length: 0\r\nConnection: close\r\n\r\n");
				await stream.WriteAsync(answer);
			}
			catch (IOException)
			{
				// A connection Chromium closed without a request.
			}
		}

		public void Dispose() => listener.Stop();
	}

	/// <summary>
	/// Removes <paramref name="folder"/> once WebView2's processes let go of it (a moment after they ended).
	/// </summary>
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

	/// <summary>
	/// Runs <paramref name="body"/> on a thread of its own with a message loop and a window, as WebView2 needs.
	/// </summary>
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
