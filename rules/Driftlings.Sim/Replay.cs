using System.Text;
using Driftlings.Js;

namespace Driftlings.Sim;

/// <summary>
/// A recorded run: the sim version it was played on, the seed, the tick it ended on, and every
/// input in tick order (pathsim's <c>Replay</c>).
/// </summary>
public sealed record Replay(int V, long Seed, long Ticks, List<Input> Inputs);

/// <summary>Why a replay was refused; <see cref="Code"/> is stable, for servers and logs.</summary>
public sealed class ReplayError(string code, string message) : Exception(message)
{
    /// <summary>"format", "version", "too-long", "too-many", "kind", "range" or "unsorted".</summary>
    public string Code { get; } = code;
}

/// <summary>Limits a decoded replay must keep to (pathsim's <c>ReplayLimits</c>); null fields take the defaults.</summary>
public sealed record ReplayLimits(int? MaxInputs = null, int? Driftlings = null, int? Nodes = null, int? Edges = null, long? MaxTicks = null)
{
    /// <summary>The limits that fit one level: its Driftlings, nodes and edges, and its time limit.</summary>
    public static ReplayLimits For(PathLevel level, int maxInputs = 3000) => new(maxInputs, level.Driftlings, level.Nodes.Length, level.Edges.Length, level.TimeLimit);
}

/// <summary>The result of playing a replay (pathsim's <c>Verified</c>).</summary>
public sealed record Verified(int Saved, int Dead, int Ticks, bool Complete, long Score, int Stars, bool Passed, uint Hash, Stats Stats);

/// <summary>
/// The replay text codec and the verifier (pathsim's replay.ts): "&lt;v&gt;;&lt;seed&gt;;&lt;ticks&gt;;"
/// then comma-separated tokens, each the ticks since the previous input in base 36, a capital
/// letter for the kind, and its numbers in base 36 separated by dots.
/// </summary>
public static class ReplayCodec
{
    private const int DefMaxInputs = 3000, DefDriftlings = 100, DefNodes = 150, DefEdges = 250;
    private const long DefMaxTicks = 60 * 60 * 60;
    private const long MAX_SEED = 0xffffffffL;
    /// <summary>36^7: the most a seven-digit base-36 number can hold.</summary>
    private const long MAX_NUM = 78364164096L;

    private static char Letter(InputKind k) => k switch
    {
        InputKind.Assign => 'A',
        InputKind.Point => 'P',
        InputKind.Release => 'R',
        InputKind.Post => 'S',
        InputKind.Unpost => 'U',
        InputKind.Rate => 'T',
        _ => 'N',
    };

    private static string KindName(InputKind k) => k switch
    {
        InputKind.Assign => "assign",
        InputKind.Point => "point",
        InputKind.Release => "release",
        InputKind.Post => "post",
        InputKind.Unpost => "unpost",
        InputKind.Rate => "rate",
        _ => "nuke",
    };

    private static int Arity(char letter) => letter switch
    {
        'A' => 2, 'P' => 2, 'R' => 1, 'S' => 2, 'U' => 1, 'T' => 1, 'N' => 0,
        _ => -1,
    };

    private static string N(long v) => JsMath.Inv(v);

    /// <summary>Write a replay as compact text. Throws a <see cref="ReplayError"/> if it isn't well-formed.</summary>
    public static string Encode(Replay r)
    {
        CheckHeader(r.V, r.Seed, r.Ticks, MAX_NUM - 1);
        var outs = new List<string>();
        long last = 0;
        foreach (var inp in r.Inputs)
        {
            if (inp.Tick < 0) throw new ReplayError("range", $"input tick {N(inp.Tick)} isn't a whole number");
            if (inp.Tick < last) throw new ReplayError("unsorted", $"inputs aren't in tick order ({N(inp.Tick)} after {N(last)})");
            if (inp.Tick >= r.Ticks) throw new ReplayError("range", $"an input at tick {N(inp.Tick)}, after the run ended ({N(r.Ticks)})");
            var args = ArgsOf(inp);
            foreach (long a in args) if (a < 0 || a >= MAX_NUM) throw new ReplayError("range", $"input {KindName(inp.Kind)} has a bad number ({N(a)})");
            outs.Add(JsMath.ToBase36(inp.Tick - last) + Letter(inp.Kind) + string.Join(".", args.Select(JsMath.ToBase36)));
            last = inp.Tick;
        }
        return $"{N(r.V)};{N(r.Seed)};{N(r.Ticks)};{string.Join(",", outs)}";
    }

    private static long[] ArgsOf(Input inp) => inp.Kind switch
    {
        InputKind.Assign => [inp.Driftling, (long)inp.Skill],
        InputKind.Point => [inp.Driftling, inp.Edge],
        InputKind.Release => [inp.Driftling],
        InputKind.Post => [inp.Node, inp.Edge],
        InputKind.Unpost => [inp.Node],
        InputKind.Rate => inp.Rate >= 1 && inp.Rate <= 99 ? [inp.Rate] : throw new ReplayError("range", $"release rate {N(inp.Rate)} is out of range"),
        _ => [],
    };

    private static void CheckHeader(long v, long seed, long ticks, long maxTicks)
    {
        if (v != Version.SIM_VERSION) throw new ReplayError("version", $"replay is for sim version {N(v)}, this is {Version.SIM_VERSION}");
        if (seed < 0 || seed > MAX_SEED) throw new ReplayError("range", $"bad seed {N(seed)}");
        if (ticks < 0 || ticks > maxTicks) throw new ReplayError("range", $"bad tick count {N(ticks)}");
    }

    /// <summary><c>^(?:0|[1-9a-z][0-9a-z]{0,6})$</c></summary>
    private static bool IsNum(string s)
    {
        if (s.Length == 0 || s.Length > 7) return false;
        if (s == "0") return true;
        if (s[0] == '0') return false;
        foreach (char c in s) if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'z'))) return false;
        return true;
    }

    /// <summary><c>^(?:0|[1-9][0-9]{0,9})$</c></summary>
    private static bool IsDec(string s)
    {
        if (s.Length == 0 || s.Length > 10) return false;
        if (s == "0") return true;
        if (s[0] == '0') return false;
        foreach (char c in s) if (c < '0' || c > '9') return false;
        return true;
    }

    private static string Slice(string s, int n) => s.Length <= n ? s : s[..n];

    private static bool IsLineTerminator(char c) => c == '\n' || c == '\r' || c == '\u2028' || c == '\u2029';

    /// <summary>
    /// Read a replay back, strictly: anything malformed, an unknown kind or skill, an index out of
    /// range, an input at or after the final tick, or too many inputs throws a <see cref="ReplayError"/>.
    /// </summary>
    public static Replay Decode(string s, ReplayLimits? limits = null)
    {
        int maxInputs = limits?.MaxInputs ?? DefMaxInputs, driftlings = limits?.Driftlings ?? DefDriftlings, nodes = limits?.Nodes ?? DefNodes, edges = limits?.Edges ?? DefEdges;
        long maxTicks = limits?.MaxTicks ?? DefMaxTicks;
        if (s.Length > 40 + (long)maxInputs * 32) throw new ReplayError("too-long", "replay text is too long");
        var parts = s.Split(';');
        if (parts.Length != 4) throw new ReplayError("format", "a replay has a header of three numbers, then the inputs");
        string vs = parts[0], seeds = parts[1], tickss = parts[2], body = parts[3];
        foreach (var p in new[] { vs, seeds, tickss }) if (!IsDec(p)) throw new ReplayError("format", $"\"{Slice(p, 12)}\" isn't a number");
        long v = long.Parse(vs, System.Globalization.CultureInfo.InvariantCulture), seed = long.Parse(seeds, System.Globalization.CultureInfo.InvariantCulture), ticks = long.Parse(tickss, System.Globalization.CultureInfo.InvariantCulture);
        CheckHeader(v, seed, ticks, maxTicks);
        var inputs = new List<Input>();
        if (body == "") return new Replay((int)v, seed, ticks, inputs);
        var tokens = body.Split(',');
        if (tokens.Length > maxInputs) throw new ReplayError("too-many", $"more than {N(maxInputs)} inputs");
        long tick = 0;
        foreach (var tok in tokens)
        {
            int k = 0;
            while (k < tok.Length && ((tok[k] >= '0' && tok[k] <= '9') || (tok[k] >= 'a' && tok[k] <= 'z'))) k++;
            bool ok = k > 0 && k < tok.Length && tok[k] >= 'A' && tok[k] <= 'Z';
            if (ok) for (int j = k + 1; j < tok.Length; j++) if (IsLineTerminator(tok[j])) ok = false;
            if (!ok) throw new ReplayError("format", $"can't read input \"{Slice(tok, 24)}\"");
            string dts = tok[..k], rest = tok[(k + 1)..];
            char letter = tok[k];
            int arity = Arity(letter);
            if (arity < 0) throw new ReplayError("kind", $"unknown input kind \"{letter}\"");
            var nums = rest == "" ? [] : rest.Split('.');
            if (nums.Length != arity) throw new ReplayError("format", $"input \"{Slice(tok, 24)}\" needs {N(arity)} numbers");
            foreach (var n in nums.Prepend(dts)) if (!IsNum(n)) throw new ReplayError("format", $"\"{Slice(n, 12)}\" isn't a number");
            tick += JsMath.ParseBase36(dts);
            if (tick >= ticks) throw new ReplayError("range", $"an input at tick {N(tick)}, after the run ended ({N(ticks)})");
            var a = nums.Select(JsMath.ParseBase36).ToArray();
            int Below(long x, long cap, string what) => x >= cap ? throw new ReplayError("range", $"{what} {N(x)} is out of range") : (int)x;
            int t = (int)tick;
            switch (letter)
            {
                case 'A':
                    {
                        if (a[1] >= Names.Skills.Length) throw new ReplayError("kind", $"unknown skill {N(a[1])}");
                        inputs.Add(Input.Assign(t, Below(a[0], driftlings, "driftling"), (Skill)a[1]));
                        break;
                    }
                case 'P':
                    {
                        int d = Below(a[0], driftlings, "driftling");
                        inputs.Add(Input.Point(t, d, Below(a[1], edges, "edge")));
                        break;
                    }
                case 'R': inputs.Add(Input.Release(t, Below(a[0], driftlings, "driftling"))); break;
                case 'S':
                    {
                        int n = Below(a[0], nodes, "node");
                        inputs.Add(Input.Post(t, n, Below(a[1], edges, "edge")));
                        break;
                    }
                case 'U': inputs.Add(Input.Unpost(t, Below(a[0], nodes, "node"))); break;
                case 'T':
                    if (a[0] < 1 || a[0] > 99) throw new ReplayError("range", $"release rate {N(a[0])} is out of range");
                    inputs.Add(Input.SetRate(t, (int)a[0]));
                    break;
                case 'N': inputs.Add(Input.Nuke(t)); break;
            }
        }
        return new Replay((int)v, seed, ticks, inputs);
    }

    /// <summary>
    /// Play a replay on a fresh sim of <paramref name="level"/> and score it: the same result the
    /// player saw, if the level (fingerprint) and SIM_VERSION match. Pure.
    /// </summary>
    public static Verified Verify(PathLevel level, Replay r, long? maxTicks = null)
    {
        if (r.V != Version.SIM_VERSION) throw new ReplayError("version", $"replay is for sim version {N(r.V)}, this is {Version.SIM_VERSION}");
        var sim = new PathSim(level, r.Seed);
        long end = Math.Min(r.Ticks, maxTicks ?? long.MaxValue);
        var inputs = r.Inputs;
        for (int j = 1; j < inputs.Count; j++) if (inputs[j].Tick < inputs[j - 1].Tick) throw new ReplayError("unsorted", "inputs aren't in tick order");
        int k = 0;
        while (!sim.Finished && sim.Tick < end)
        {
            while (k < inputs.Count && inputs[k].Tick <= sim.Tick) sim.Push(inputs[k++]);
            sim.Step();
        }
        var sc = Scoring.Score(level, sim.Stats, sim.Tick, sim.Skills);
        bool complete = sim.Finished && sim.Tick == r.Ticks;
        return new Verified(sim.Stats.Saved, sim.Stats.Dead, sim.Tick, complete, sc.Total, sc.Stars, sim.Stats.Saved >= level.SaveQuota, sim.Hash(), sim.Stats);
    }

    /// <summary>A replay's inputs as JSON (the TypeScript's objects), for tests and tools.</summary>
    public static JsArray InputsJson(IEnumerable<Input> inputs) => new(inputs.Select(i => (JsValue?)i.ToJson()));

    /// <summary>A short description for logs.</summary>
    public static string Describe(Replay r)
    {
        var sb = new StringBuilder();
        sb.Append("v").Append(r.V).Append(" seed ").Append(r.Seed).Append(' ').Append(r.Ticks).Append(" ticks, ").Append(r.Inputs.Count).Append(" inputs");
        return sb.ToString();
    }
}
