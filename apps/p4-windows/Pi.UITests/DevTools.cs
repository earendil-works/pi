// A DevTools session with the app's page (the Chrome DevTools Protocol, on the port a test launch gave WebView2:
// PiApp.LaunchWithDevTools), for what a person cannot do but a test must: run a script in the page (post a message as
// the page would), and put a script in place for every document that starts while the session is open (hold back the
// page's own answers). Only the top-level page of the stand-in Pi is a target.
using System.Diagnostics;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json.Nodes;

namespace Pi.UITests;

/// <summary>A DevTools session with the stand-in Pi's page.</summary>
sealed class DevTools : IDisposable
{
	readonly ClientWebSocket socket = new();
	int lastId;

	DevTools()
	{
	}

	/// <summary>
	/// A session with the stand-in's page in the app whose WebView2 listens on <paramref name="port"/>.
	/// </summary>
	public static DevTools Connect(int port)
	{
		var devTools = new DevTools();
		try
		{
			Wait(() => devTools.ConnectAsync(port));
			return devTools;
		}
		catch
		{
			devTools.Dispose();
			throw;
		}
	}

	async Task ConnectAsync(int port)
	{
		using var http = new HttpClient();
		var clock = Stopwatch.StartNew();
		while (true)
		{
			try
			{
				var targets = JsonNode.Parse(await http.GetStringAsync($"http://127.0.0.1:{port}/json/list"))!.AsArray();
				var page = targets.FirstOrDefault(target =>
					(string?)target!["type"] == "page" &&
					((string?)target["url"])?.StartsWith("https://pi-stand-in.example/", StringComparison.Ordinal) == true);
				if (page is not null)
				{
					await socket.ConnectAsync(new Uri((string)page["webSocketDebuggerUrl"]!), CancellationToken.None);
					return;
				}
			}
			catch (HttpRequestException)
			{
				// WebView2 does not listen yet.
			}
			if (clock.Elapsed > PiApp.Patience) throw new AssertFailedException($"no DevTools page on port {port}");
			await Task.Delay(200);
		}
	}

	/// <summary>The value <paramref name="expression"/> comes to in the page (a promise awaited), as JSON.</summary>
	public string Evaluate(string expression)
	{
		var result = Send("Runtime.evaluate", new JsonObject
		{
			["expression"] = expression,
			["returnByValue"] = true,
			["awaitPromise"] = true,
		});
		if (result["exceptionDetails"] is { } failed) throw new AssertFailedException($"{expression}: {failed}");
		return result["result"]?["value"]?.ToJsonString() ?? "null";
	}

	/// <summary>
	/// Runs <paramref name="source"/> at the start of every document from now on, before its own scripts.
	/// </summary>
	public void OnEveryDocument(string source)
	{
		// Without the page domain on, WebView2 takes the script but never runs it (measured).
		Send("Page.enable", []);
		Send("Page.addScriptToEvaluateOnNewDocument", new JsonObject { ["source"] = source });
	}

	/// <summary>Sends the command <paramref name="method"/> and waits for its result.</summary>
	JsonNode Send(string method, JsonObject parameters) => Wait(() => SendAsync(method, parameters));

	async Task<JsonNode> SendAsync(string method, JsonObject parameters)
	{
		int id = ++lastId;
		var command = new JsonObject { ["id"] = id, ["method"] = method, ["params"] = parameters };
		await socket.SendAsync(
			Encoding.UTF8.GetBytes(command.ToJsonString()), WebSocketMessageType.Text, true, CancellationToken.None);
		var buffer = new byte[64 * 1024];
		while (true)
		{
			using var message = new MemoryStream();
			WebSocketReceiveResult received;
			do
			{
				received = await socket.ReceiveAsync(buffer, CancellationToken.None);
				message.Write(buffer, 0, received.Count);
			}
			while (!received.EndOfMessage);
			// Events and other commands' results are not this one's.
			var answer = JsonNode.Parse(message.ToArray())!;
			if ((int?)answer["id"] != id) continue;
			if (answer["error"] is { } error) throw new AssertFailedException($"{method}: {error}");
			return answer["result"]!;
		}
	}

	/// <summary>
	/// Runs <paramref name="work"/> on the thread pool and waits for it (a test thread may have a context that runs
	/// nothing while it waits), at most <see cref="PiApp.Patience"/>.
	/// </summary>
	static T Wait<T>(Func<Task<T>> work) => Task.Run(work).WaitAsync(PiApp.Patience).GetAwaiter().GetResult();

	/// <inheritdoc cref="Wait{T}"/>
	static void Wait(Func<Task> work) => Task.Run(work).WaitAsync(PiApp.Patience).GetAwaiter().GetResult();

	/// <summary>Ends the session (the scripts put in place with it go with it).</summary>
	public void Dispose() => socket.Dispose();
}
