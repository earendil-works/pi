// The update tests' channel host (UpdateTests.cs): dl.earendil.com's part (ERNDL-1608), served over HTTPS on this PC's
// loopback with the update test certificate (`tools/vm update-test` makes it, its key in the user's store, and has the
// machine trust it), so the packages' feed address (`https://localhost:<port>/`) reaches the test. It serves files by
// path as the test says and answers ranges as dl.earendil.com does: one range with 206, several with the whole file
// (200, as RFC 9110 allows), a range past the end with 416. It counts the bytes of each body it sends, so a test reads
// how much an update downloaded (an update that asked for several ranges at once would count the whole bundle).
// HTTP/1.1 with keep-alive, only GET and HEAD: what Windows' downloader and the app's HttpClient use.
using System.Collections.Concurrent;
using System.Globalization;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Authentication;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.RegularExpressions;

namespace Pi.UITests;

/// <summary>An HTTPS file host on this PC's loopback.</summary>
sealed partial class FeedServer : IDisposable
{
	/// <summary>The update test certificate's subject (tools/vm), for <c>localhost</c>.</summary>
	public const string Subject = "CN=localhost, O=Pi update test feed";

	readonly TcpListener listener;
	readonly X509Certificate2 certificate;
	readonly ConcurrentDictionary<string, string> files = new();
	readonly CancellationTokenSource stopping = new();
	/// <summary>The paths whose answers wait, each until its gate opens (<see cref="Hold"/>).</summary>
	readonly ConcurrentDictionary<string, TaskCompletionSource> held = new();
	/// <summary>How many answers wait at their gate now.</summary>
	int waiting;
	long sent;

	/// <summary>Serves on <paramref name="port"/> of the loopback until disposed.</summary>
	public FeedServer(int port)
	{
		using var store = new X509Store(StoreName.My, StoreLocation.CurrentUser);
		store.Open(OpenFlags.ReadOnly);
		certificate = store.Certificates.Find(X509FindType.FindBySubjectDistinguishedName, Subject, false)
			.Where(found => found.HasPrivateKey && found.NotAfter > DateTime.Now)
			.FirstOrDefault()
			?? throw new InvalidOperationException($"no certificate {Subject}: run tools/vm update-test");
		listener = new TcpListener(IPAddress.Loopback, port);
		listener.Start();
		_ = AcceptAsync();
	}

	/// <summary>The body bytes sent since the last <see cref="Count"/>, and the count started anew.</summary>
	public long Count() => Interlocked.Exchange(ref sent, 0);

	/// <summary>Serves <paramref name="file"/> at <paramref name="path"/> (<c>/Pi.appinstaller</c>).</summary>
	public void Serve(string path, string file) => files[path] = file;

	/// <summary>Serves nothing at <paramref name="path"/> any more: a 404.</summary>
	public void Remove(string path) => files.TryRemove(path, out _);

	/// <summary>
	/// Holds the answers at <paramref name="path"/> to anyone but the app's updater (which names itself
	/// <c>Pi/&lt;version&gt;</c>: Windows' download) until <see cref="Release"/>.
	/// </summary>
	public void Hold(string path) =>
		held[path] = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);

	/// <summary>Lets the answers held at <paramref name="path"/> go on.</summary>
	public void Release(string path)
	{
		if (held.TryRemove(path, out var gate)) gate.SetResult();
	}

	/// <summary>Whether an answer held by <see cref="Hold"/> waits now: Windows' download is under way.</summary>
	public bool Holds => Volatile.Read(ref waiting) > 0;

	/// <summary>
	/// Stops taking connections and requests; answers held or under way go on (a download Windows began ends rather
	/// than being cut off, which keeps its deployment waiting long after a failed test).
	/// </summary>
	public void Dispose()
	{
		foreach (var path in held.Keys) Release(path);
		stopping.Cancel();
		listener.Stop();
	}

	async Task AcceptAsync()
	{
		while (!stopping.IsCancellationRequested)
		{
			TcpClient client;
			try
			{
				client = await listener.AcceptTcpClientAsync(stopping.Token);
			}
			catch (Exception error)
				when (error is OperationCanceledException or ObjectDisposedException or SocketException)
			{
				return;
			}
			_ = ServeAsync(client);
		}
	}

	/// <summary>One connection: its requests in turn until it closes (or the server stops).</summary>
	async Task ServeAsync(TcpClient client)
	{
		using (client)
		{
			try
			{
				using var tls = new SslStream(client.GetStream());
				await tls.AuthenticateAsServerAsync(
					new SslServerAuthenticationOptions { ServerCertificate = certificate }, stopping.Token);
				// A connection kept alive takes no request once the server stopped: the next test's server answers.
				while (!stopping.IsCancellationRequested && await ReadHeadAsync(tls, stopping.Token) is { } head)
					await AnswerAsync(tls, head);
			}
			// A client that went away, or a handshake it refused: the connection ends.
			catch (Exception error) when (error is IOException or AuthenticationException or SocketException
				or ObjectDisposedException or OperationCanceledException)
			{
			}
		}
	}

	/// <summary>A request's line and headers, or null when the connection ended before one.</summary>
	static async Task<string?> ReadHeadAsync(Stream stream, CancellationToken cancellation)
	{
		var head = new StringBuilder();
		var one = new byte[1];
		while (!head.ToString().EndsWith("\r\n\r\n", StringComparison.Ordinal))
		{
			if (await stream.ReadAsync(one, cancellation) == 0) return null;
			head.Append((char)one[0]);
			if (head.Length > 16 * 1024) throw new IOException("request head too long");
		}
		return head.ToString();
	}

	async Task AnswerAsync(Stream stream, string head)
	{
		var lines = head.Split("\r\n");
		var request = lines[0].Split(' ');
		bool body = request[0] == "GET";
		string path = request[1].Split('?')[0];
		string? range = Header(lines, "Range");
		if (held.TryGetValue(path, out var gate) &&
			Header(lines, "User-Agent")?.StartsWith("Pi/", StringComparison.Ordinal) != true)
		{
			Interlocked.Increment(ref waiting);
			await gate.Task;
			Interlocked.Decrement(ref waiting);
		}
		if ((request[0] != "GET" && request[0] != "HEAD") || !files.TryGetValue(path, out var file) || !File.Exists(file))
		{
			await WriteAsync(stream, "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\n\r\n", null, 0, 0);
			return;
		}
		// Only the bytes asked for are read: a range of a 26 MB bundle reads its 64 KB.
		using var content = File.OpenRead(file);
		long length = content.Length;
		string type = path.EndsWith(".appinstaller", StringComparison.Ordinal) ? "application/appinstaller"
			: "application/octet-stream";
		var parts = range is null ? [] : Ranges(range, length);
		if (parts is [var (start, end)])
		{
			if (start >= length)
			{
				await WriteAsync(
					stream, $"HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{length}\r\n" +
					"Content-Length: 0\r\n\r\n", null, 0, 0);
				return;
			}
			await WriteAsync(
				stream,
				$"HTTP/1.1 206 Partial Content\r\nContent-Type: {type}\r\n" +
				$"Content-Range: bytes {start}-{end}/{length}\r\nContent-Length: {end - start + 1}\r\n" +
				"Accept-Ranges: bytes\r\n\r\n",
				content, start, body ? end - start + 1 : 0);
			return;
		}
		await WriteAsync(
			stream,
			$"HTTP/1.1 200 OK\r\nContent-Type: {type}\r\nContent-Length: {length}\r\nAccept-Ranges: bytes\r\n\r\n",
			content, 0, body ? length : 0);
	}

	/// <summary>The value of the request's header <paramref name="name"/>, if it has one.</summary>
	static string? Header(string[] lines, string name) =>
		lines.Skip(1).Select(line => line.Split(':', 2))
			.Where(field => field.Length == 2 && field[0].Trim().Equals(name, StringComparison.OrdinalIgnoreCase))
			.Select(field => field[1].Trim()).FirstOrDefault();

	/// <summary>
	/// The byte ranges a <c>Range</c> header asks of <paramref name="length"/> bytes, each ending within them (one may
	/// start past them).
	/// </summary>
	static List<(long Start, long End)> Ranges(string header, long length)
	{
		var parts = new List<(long, long)>();
		if (!header.StartsWith("bytes=", StringComparison.Ordinal)) return parts;
		foreach (Match match in RangePattern().Matches(header[6..]))
		{
			string from = match.Groups[1].Value, to = match.Groups[2].Value;
			long start, end;
			if (from.Length == 0)
			{
				start = Math.Max(0, length - long.Parse(to, CultureInfo.InvariantCulture));
				end = length - 1;
			}
			else
			{
				start = long.Parse(from, CultureInfo.InvariantCulture);
				end = to.Length == 0 ? length - 1 : Math.Min(long.Parse(to, CultureInfo.InvariantCulture), length - 1);
			}
			if (start <= end || start >= length) parts.Add((start, Math.Min(end, length - 1)));
		}
		return parts;
	}

	[GeneratedRegex(@"(\d*)-(\d*)")]
	private static partial Regex RangePattern();

	/// <summary>
	/// Writes <paramref name="head"/>, then <paramref name="count"/> bytes of <paramref name="content"/> from
	/// <paramref name="start"/>, counting each piece once it was written.
	/// </summary>
	async Task WriteAsync(Stream stream, string head, Stream? content, long start, long count)
	{
		await stream.WriteAsync(Encoding.ASCII.GetBytes(head));
		if (content is not null && count > 0)
		{
			content.Seek(start, SeekOrigin.Begin);
			var buffer = new byte[64 * 1024];
			for (long left = count; left > 0;)
			{
				int read = await content.ReadAsync(buffer.AsMemory(0, (int)Math.Min(buffer.Length, left)));
				if (read == 0) throw new IOException($"{start + count - left} of {start + count} bytes there");
				await stream.WriteAsync(buffer.AsMemory(0, read));
				Interlocked.Add(ref sent, read);
				left -= read;
			}
		}
		await stream.FlushAsync();
	}
}
