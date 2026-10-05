using Driftlings.Js;

namespace Driftlings.Sim;

/// <summary>
/// A compiled level to and from JSON, with the fields in the order the TypeScript builds them,
/// so <c>JSON.stringify(level)</c> and <see cref="JsonText.Write"/> of <see cref="Write"/> agree
/// to the byte, and the fingerprint walks the same tree.
/// </summary>
public static class LevelJson
{
    /// <summary>The level as a JSON tree.</summary>
    public static JsObject Write(PathLevel lv)
    {
        var o = new JsObject().Set("id", lv.Id).Set("name", lv.Name);
        if (lv.Hint is not null) o.Set("hint", lv.Hint);
        var nodes = new JsArray();
        foreach (var n in lv.Nodes)
        {
            var no = new JsObject().Set("pos", n.Pos.ToJson());
            if (n.Exit) no.Set("exit", true);
            if (n.Pad) no.Set("pad", true);
            if (n.Facet) no.Set("facet", true);
            nodes.Add(no);
        }
        o.Set("nodes", nodes);
        var edges = new JsArray();
        foreach (var e in lv.Edges) edges.Add(WriteEdge(e));
        o.Set("edges", edges);
        var defaults = new JsObject();
        foreach (var (n, m) in lv.Defaults)
        {
            var mo = new JsObject();
            foreach (var (from, to) in m) mo.Set(JsMath.Inv(from), to);
            defaults.Set(JsMath.Inv(n), mo);
        }
        o.Set("defaults", defaults);
        o.Set("entrance", new JsObject().Set("node", lv.EntranceNode).Set("edge", lv.EntranceEdge));
        if (lv.Collectibles is not null)
        {
            var cs = new JsArray();
            foreach (var c in lv.Collectibles) cs.Add(new JsObject().Set("edge", c.Edge).Set("s", c.S));
            o.Set("collectibles", cs);
        }
        o.Set("driftlings", lv.Driftlings).Set("saveQuota", lv.SaveQuota);
        if (lv.Perfect is int p) o.Set("perfect", p);
        o.Set("releaseInterval", lv.ReleaseInterval).Set("skills", lv.Skills.ToJson()).Set("timeLimit", lv.TimeLimit).Set("parTime", lv.ParTime);
        o.Set("stars", JsArray.OfNumbers(lv.Stars));
        if (lv.Light is { } g)
        {
            var lo = new JsObject();
            lo.Set("points", new JsArray(g.Points.Select(q => (JsValue?)q.ToJson())));
            lo.Set("node", JsArray.OfInts(g.Node));
            lo.Set("lanes", new JsArray(g.Lanes.Select(l => (JsValue?)new JsArray().Add(l.A).Add(l.B))));
            lo.Set("sources", JsArray.OfInts(g.Sources));
            lo.Set("through", JsArray.OfInts(g.Through));
            o.Set("light", lo);
        }
        return o;
    }

    /// <summary>An edge as JSON.</summary>
    public static JsObject WriteEdge(PathEdge e)
    {
        var o = new JsObject().Set("a", e.A).Set("b", e.B).Set("kind", Names.Of(e.Kind));
        o.Set("pts", new JsArray(e.Pts.Select(q => (JsValue?)q.ToJson())));
        o.Set("cum", JsArray.OfInts(e.Cum));
        if (e.OneWay) o.Set("oneWay", true);
        if (e.Route is not null) o.Set("route", e.Route);
        if (e.Stone) o.Set("stone", true);
        if (e.Drop is int d) o.Set("drop", d);
        if (e.Crossings is int c) o.Set("crossings", c);
        if (e.Pad is int pad) o.Set("pad", pad);
        if (e.Power is int pw) o.Set("power", pw);
        if (e.Tide is TideCycle t) o.Set("tide", t.ToJson());
        return o;
    }

    private static int I(JsValue? v) => (int)v.Num();

    /// <summary>A compiled level from JSON.</summary>
    public static PathLevel Read(JsValue json)
    {
        var o = (JsObject)json;
        var lv = new PathLevel
        {
            Id = o["id"]?.AsString ?? "",
            Name = o["name"]?.AsString ?? "",
            Hint = o["hint"]?.AsString,
        };
        lv.Nodes = ((JsArray)o["nodes"]!).Items.Select(v =>
        {
            var n = (JsObject)v!;
            return new PathNode { Pos = QVec.FromJson(n["pos"]), Exit = JsValue.IsTruthy(n["exit"]), Pad = JsValue.IsTruthy(n["pad"]), Facet = JsValue.IsTruthy(n["facet"]) };
        }).ToArray();
        lv.Edges = ((JsArray)o["edges"]!).Items.Select(v => ReadEdge((JsObject)v!)).ToArray();
        if (o["defaults"] is JsObject d)
        {
            foreach (var (k, m) in d.Entries)
            {
                if (m is not JsObject mo) continue;
                var inner = new SortedDictionary<int, int>();
                foreach (var (fk, tv) in mo.Entries) inner[int.Parse(fk, System.Globalization.CultureInfo.InvariantCulture)] = I(tv);
                lv.Defaults[int.Parse(k, System.Globalization.CultureInfo.InvariantCulture)] = inner;
            }
        }
        var ent = (JsObject)o["entrance"]!;
        lv.EntranceNode = I(ent["node"]);
        lv.EntranceEdge = I(ent["edge"]);
        if (o["collectibles"] is JsArray cs) lv.Collectibles = cs.Items.Select(c => new Collectible(I(((JsObject)c!)["edge"]), I(((JsObject)c!)["s"]))).ToArray();
        lv.Driftlings = I(o["driftlings"]);
        lv.SaveQuota = I(o["saveQuota"]);
        if (o["perfect"] is JsNumber p) lv.Perfect = (int)p.Value;
        lv.ReleaseInterval = I(o["releaseInterval"]);
        if (o["skills"] is JsObject sk)
        {
            foreach (var (k, v) in sk.Entries)
                if (v is JsNumber n && Names.TryParseSkill(k, out var s)) lv.Skills[s] = (int)n.Value;
        }
        lv.TimeLimit = I(o["timeLimit"]);
        lv.ParTime = I(o["parTime"]);
        lv.Stars = ((JsArray)o["stars"]!).Items.Select(v => v.Num()).ToArray();
        if (o["light"] is JsObject lo)
        {
            lv.Light = new LightGraph
            {
                Points = ((JsArray)lo["points"]!).Items.Select(QVec.FromJson).ToArray(),
                Node = ((JsArray)lo["node"]!).Items.Select(I).ToArray(),
                Lanes = ((JsArray)lo["lanes"]!).Items.Select(l => (I(((JsArray)l!)[0]), I(((JsArray)l!)[1]))).ToArray(),
                Sources = ((JsArray)lo["sources"]!).Items.Select(I).ToArray(),
                Through = ((JsArray)lo["through"]!).Items.Select(I).ToArray(),
            };
        }
        return lv;
    }

    /// <summary>An edge from JSON.</summary>
    public static PathEdge ReadEdge(JsObject e)
    {
        Names.TryParseKind(e["kind"]?.AsString ?? "walk", out var kind);
        var pe = new PathEdge
        {
            A = I(e["a"]),
            B = I(e["b"]),
            Kind = kind,
            Pts = ((JsArray)e["pts"]!).Items.Select(QVec.FromJson).ToArray(),
            Cum = ((JsArray)e["cum"]!).Items.Select(I).ToArray(),
            OneWay = JsValue.IsTruthy(e["oneWay"]),
            Route = e["route"],
            Stone = JsValue.IsTruthy(e["stone"]),
        };
        if (e["drop"] is JsNumber d) pe.Drop = (int)d.Value;
        if (e["crossings"] is JsNumber c) pe.Crossings = (int)c.Value;
        if (e["pad"] is JsNumber pad) pe.Pad = (int)pad.Value;
        if (e["power"] is JsNumber pw) pe.Power = (int)pw.Value;
        if (e["tide"] is JsObject t) pe.Tide = new TideCycle(I(t["period"]), I(t["dry"]), I(t["phase"]));
        return pe;
    }
}
