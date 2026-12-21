// The channel to a Pi on this PC: Pi Roam's command channel on Windows (`apps/roam/src/local-pipe.ts`), the named pipe
// of its server, as the macOS app's CommandChannel is the socket file. A pipe's name is the whole machine's, so any
// local user may hold it: the app trusts nothing a holder says before it proved it holds the key the server wrote into
// its data directory (`server.key`, private through the profile's access list). One question per connection, four
// lines: the app's nonce, the holder's proof (HMAC-SHA256 under the key of a label and the nonce), the request, the
// answer. The request goes only to a holder that proved itself, and the app connects with the identification level, so
// a holder that is not Pi Roam can learn who asks but never act as them. Two questions, each one step of the window's
// sign-in: the Pi's origin (`status`: its port), and a fresh owner link (the sign-in plugin's `owner-link`), whose page
// must be on that origin.
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Security.Principal;
using System.Text;
using System.Text.Json;

namespace Pi.Core;

/// <summary>Why the channel to a Pi on this PC gave no answer the app can use.</summary>
public enum LocalPiFailure
{
	/// <summary>Nobody holds the server's pipe: no Pi runs on this data directory.</summary>
	NoPi,

	/// <summary>The Pi is starting: no port yet, or its plugins (the owner link's among them) are not loaded yet.</summary>
	Starting,

	/// <summary>The holder did not answer in time.</summary>
	Silent,

	/// <summary>
	/// The pipe's holder could not prove it is this Pi's server: most likely another process holds its name, but this
	/// Pi's own server whose key can't be read fails the proof too.
	/// </summary>
	Unproven,

	/// <summary>An answer the app cannot use: one Pi Roam does not give, or a refusal.</summary>
	Unexpected,
}

/// <summary>The channel to a Pi on this PC gave no answer the app can use, and why.</summary>
public sealed class LocalPiException(LocalPiFailure failure, string message) : Exception(message)
{
	/// <summary>Why.</summary>
	public LocalPiFailure Failure { get; } = failure;
}

/// <summary>
/// The channel to the Pi whose data directory's real path is <paramref name="dataDirectory"/> (as Pi Roam resolves it),
/// with the profile key <paramref name="key"/>.
/// </summary>
public sealed class LocalPiChannel(string dataDirectory, string key) : IPiChannel
{
	/// <summary>How long one question may take, connecting included: as long as <c>pi-roam</c> gives its server.</summary>
	public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(5);

	/// <inheritdoc/>
	public string Key => key;

	/// <summary>
	/// The name of the pipe of the server on <paramref name="dataDirectory"/> (without <c>\\.\pipe\</c>), as Pi Roam
	/// names it (<c>pipeOf</c>): <c>pi-roam-</c> and 32 hex digits of the SHA-256 of its socket path in lower case, since
	/// Windows names a file whatever its letters' case.
	/// </summary>
	public static string PipeName(string dataDirectory)
	{
		string socket = Path.Join(dataDirectory, "server.sock").ToLowerInvariant();
		return "pi-roam-" + Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(socket)))[..32];
	}

	/// <summary>The holder's proof for <paramref name="nonce"/> under <paramref name="key"/>, as Pi Roam makes it.</summary>
	public static string ProofOf(string key, string nonce) =>
		Convert.ToHexStringLower(HMACSHA256.HashData(Encoding.UTF8.GetBytes(key), Encoding.UTF8.GetBytes(
			"pi-roam-channel-v1\0" + nonce)));

	/// <inheritdoc/>
	public async Task<Uri> ConnectAsync(CancellationToken cancellation)
	{
		using var status = await AskAsync("""{"kind":"status"}""", cancellation);
		var root = status.RootElement;
		string? kind = KindOf(root);
		if (kind == "starting") throw new LocalPiException(LocalPiFailure.Starting, "the Pi is starting");
		if (kind != "running" || !root.TryGetProperty("port", out var port) || port.ValueKind != JsonValueKind.Number ||
			!port.TryGetInt32(out int number) || number is < 1 or > 65535)
			throw new LocalPiException(LocalPiFailure.Unexpected, $"status {kind ?? "without kind"}");
		return new Uri($"http://127.0.0.1:{number}");
	}

	/// <inheritdoc/>
	public async Task<Uri> OwnerLinkAsync(CancellationToken cancellation)
	{
		var origin = await ConnectAsync(cancellation);
		using var answer = await AskAsync("""{"kind":"command","name":"owner-link"}""", cancellation);
		var root = answer.RootElement;
		string? kind = KindOf(root);
		// A command asked while the Pi's plugins load is answered with its status again (Pi Roam's `server.ts`).
		if (kind == "starting") throw new LocalPiException(LocalPiFailure.Starting, "the Pi is starting");
		if (kind != "answer" || !root.TryGetProperty("value", out var value) || value.ValueKind != JsonValueKind.String ||
			!Uri.TryCreate(value.GetString(), UriKind.Absolute, out var link))
			throw new LocalPiException(LocalPiFailure.Unexpected, $"owner-link answered {kind ?? "nothing"}");
		// The owner link's page on the Pi's own origin, with its token: the window redeems it there and nowhere else.
		if (link.Scheme != "http" || link.Host != "127.0.0.1" || link.Port != origin.Port ||
			!PageSignIn.IsOwnerPath(link.AbsolutePath) || link.Fragment.Length <= 1)
			throw new LocalPiException(LocalPiFailure.Unexpected, "an owner link that is not the Pi's");
		return link;
	}

	/// <summary>The <c>kind</c> of an answer, if it is an object with a text one.</summary>
	static string? KindOf(JsonElement answer) =>
		answer.ValueKind == JsonValueKind.Object && answer.TryGetProperty("kind", out var kind) &&
		kind.ValueKind == JsonValueKind.String
			? kind.GetString()
			: null;

	/// <summary>
	/// Asks the server <paramref name="request"/> (one JSON object) within <see cref="Timeout"/>: its answer. A key read
	/// just before a restart wrote a new one, or before the server wrote its first, is read again once.
	/// </summary>
	async Task<JsonDocument> AskAsync(string request, CancellationToken cancellation)
	{
		using var deadline = CancellationTokenSource.CreateLinkedTokenSource(cancellation);
		deadline.CancelAfter(Timeout);
		try
		{
			try
			{
				return await AskOnceAsync(request, deadline.Token);
			}
			catch (LocalPiException unproven) when (unproven.Failure == LocalPiFailure.Unproven)
			{
				return await AskOnceAsync(request, deadline.Token);
			}
		}
		catch (OperationCanceledException) when (!cancellation.IsCancellationRequested)
		{
			throw new LocalPiException(LocalPiFailure.Silent, "the Pi's server did not answer in time");
		}
	}

	/// <summary>One connection: the key as the data directory holds it now, then <see cref="ExchangeAsync"/>.</summary>
	async Task<JsonDocument> AskOnceAsync(string request, CancellationToken cancellation)
	{
		string name = PipeName(dataDirectory);
		// Listed, never opened: a connect waits for a pipe that is not there yet, and the window should hear at once
		// that no Pi runs. A pipe is listed exactly while its holder listens.
		if (!Directory.EnumerateFiles(@"\\.\pipe\", name).Any())
			throw new LocalPiException(LocalPiFailure.NoPi, "no Pi runs on this data directory");
		string? written = ReadKey(dataDirectory);
		using var pipe = new NamedPipeClientStream(
			".", name, PipeDirection.InOut, PipeOptions.Asynchronous, TokenImpersonationLevel.Identification);
		// One whose instances are all taken, or that went away meanwhile, is waited for within the deadline.
		await pipe.ConnectAsync(cancellation);
		return await ExchangeAsync(pipe, written, request, cancellation);
	}

	/// <summary>
	/// The key the server on <paramref name="dataDirectory"/> wrote, or none while there is none or it is being replaced
	/// (the proof then fails, and the one retry reads the new key). Read sharing write and delete, so a new server can
	/// rename its key over this one while it is read: a share mode without delete would fail that server's start.
	/// </summary>
	static string? ReadKey(string dataDirectory)
	{
		try
		{
			using var file = new FileStream(
				Path.Join(dataDirectory, "server.key"), FileMode.Open, FileAccess.Read,
				FileShare.ReadWrite | FileShare.Delete);
			using var reader = new StreamReader(file, Encoding.UTF8);
			return reader.ReadToEnd();
		}
		catch (Exception error) when (error is IOException or UnauthorizedAccessException)
		{
			// None there (file or folder not found are IOExceptions), or replaced meanwhile (a file deleted while still open
			// is refused as access denied).
			return null;
		}
	}

	/// <summary>
	/// The four lines on <paramref name="stream"/> (connected to the pipe's holder): a new nonce, the holder's proof
	/// for it under <paramref name="key"/> (none: no proof can be right), <paramref name="request"/> only once it
	/// proved itself, and its answer. A holder gone before it answered is no Pi.
	/// </summary>
	public static async Task<JsonDocument> ExchangeAsync(
		Stream stream, string? key, string request, CancellationToken cancellation)
	{
		string nonce = Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(16));
		var lines = new LineReader(stream);
		await WriteLineAsync(stream, nonce, cancellation);
		string proof = await lines.ReadAsync(cancellation) ??
			throw new LocalPiException(LocalPiFailure.NoPi, "the pipe's holder went away");
		if (key is null || !CryptographicOperations.FixedTimeEquals(
			Encoding.UTF8.GetBytes(proof), Encoding.UTF8.GetBytes(ProofOf(key, nonce))))
			throw new LocalPiException(LocalPiFailure.Unproven, "the pipe's holder could not prove it is this Pi's server");
		await WriteLineAsync(stream, request, cancellation);
		string answer = await lines.ReadAsync(cancellation) ??
			throw new LocalPiException(LocalPiFailure.NoPi, "the Pi's server went away before it answered");
		try
		{
			// A trust boundary: the answer of the holder that proved itself.
			return JsonDocument.Parse(answer);
		}
		catch (JsonException)
		{
			throw new LocalPiException(LocalPiFailure.Unexpected, "no JSON");
		}
	}

	/// <summary>Writes <paramref name="line"/> and its line end, and flushes.</summary>
	static async Task WriteLineAsync(Stream stream, string line, CancellationToken cancellation)
	{
		await stream.WriteAsync(Encoding.UTF8.GetBytes(line + "\n"), cancellation);
		await stream.FlushAsync(cancellation);
	}

	/// <summary>
	/// The lines a stream gives, each decoded as UTF-8 once whole (a character split between two reads stays whole); at
	/// most 1 MiB to a line, as Pi Roam's answers are small.
	/// </summary>
	sealed class LineReader(Stream stream)
	{
		const int MaxLine = 1 << 20;
		readonly List<byte> pending = [];
		readonly byte[] buffer = new byte[4096];

		/// <summary>The next line, without its end; none once the stream ended first.</summary>
		public async Task<string?> ReadAsync(CancellationToken cancellation)
		{
			for (; ; )
			{
				int end = pending.IndexOf((byte)'\n');
				if (end >= 0)
				{
					string line = Encoding.UTF8.GetString(CollectionsMarshal.AsSpan(pending)[..end]);
					pending.RemoveRange(0, end + 1);
					return line;
				}
				if (pending.Count > MaxLine)
					throw new LocalPiException(LocalPiFailure.Unexpected, "a line longer than Pi Roam writes");
				int read = await stream.ReadAsync(buffer, cancellation);
				if (read == 0) return null;
				pending.AddRange(buffer.AsSpan(0, read));
			}
		}
	}
}
