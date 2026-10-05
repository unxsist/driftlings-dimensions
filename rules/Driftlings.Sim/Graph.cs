using Driftlings.Js;

namespace Driftlings.Sim;

/// <summary>A point in world units (floats), for baking edges.</summary>
public readonly record struct V3(double X, double Y, double Z)
{
    /// <summary>The coordinate by index (0 x, 1 y, 2 z).</summary>
    public double this[int i] => i == 0 ? X : i == 1 ? Y : Z;
}

/// <summary>
/// Baking edges for levels (authoring time, float maths, done once): a smooth curve through the
/// control points (Catmull-Rom), resampled about every quarter unit into integer points with a
/// cumulative length table (pathsim's graph.ts). Only correctly rounded maths here.
/// </summary>
public static class Graph
{
    /// <summary>Bake an edge from node a to b of a kind through control points (world units).</summary>
    public static PathEdge BakeEdge(int a, int b, EdgeKind kind, IReadOnlyList<V3> ctrl, bool oneWay = false, JsValue? route = null, bool stone = false, double? drop = null, double step = 0.25)
    {
        var dense = Catmull(ctrl, 12);
        var outPts = new List<V3> { dense[0] };
        double acc = 0;
        for (int k = 1; k < dense.Count; k++)
        {
            V3 p = dense[k - 1], q = dense[k];
            double seg = DetMath.Dhypot(q.X - p.X, q.Y - p.Y, q.Z - p.Z);
            V3 from = p;
            while (acc + seg >= step)
            {
                double t = (step - acc) / seg;
                var r = new V3(from.X + (q.X - from.X) * t, from.Y + (q.Y - from.Y) * t, from.Z + (q.Z - from.Z) * t);
                outPts.Add(r);
                seg -= step - acc;
                acc = 0;
                from = r;
            }
            acc += seg;
        }
        V3 last = dense[^1], tail = outPts[^1];
        if (DetMath.Dhypot(last.X - tail.X, last.Z - tail.Z, last.Y - tail.Y) > 0.02) outPts.Add(last);
        else outPts[^1] = last;
        var pts = outPts.Select(v => new QVec(JsMath.RoundToInt(v.X * 1024), JsMath.RoundToInt(v.Y * 1024), JsMath.RoundToInt(v.Z * 1024))).ToArray();
        var cum = new int[pts.Length];
        for (int k = 1; k < pts.Length; k++)
        {
            QVec p = pts[k - 1], q = pts[k];
            cum[k] = cum[k - 1] + JsMath.RoundToInt(DetMath.Dhypot((double)q.X - p.X, (double)q.Y - p.Y, (double)q.Z - p.Z));
        }
        var e = new PathEdge { A = a, B = b, Kind = kind, Pts = pts, Cum = cum };
        if (oneWay) e.OneWay = true;
        if (JsValue.IsTruthy(route)) e.Route = route;
        if (stone) e.Stone = true;
        if (drop is double d) e.Drop = JsMath.RoundToInt(d * 1024);
        return e;
    }

    /// <summary>Catmull-Rom through the points (uniform, with end padding).</summary>
    private static List<V3> Catmull(IReadOnlyList<V3> p, int per)
    {
        if (p.Count < 2) return p.ToList();
        var pts = new List<V3> { p[0] };
        pts.AddRange(p);
        pts.Add(p[^1]);
        var outPts = new List<V3>();
        for (int k = 1; k < pts.Count - 2; k++)
        {
            V3 p0 = pts[k - 1], p1 = pts[k], p2 = pts[k + 1], p3 = pts[k + 2];
            for (int j = 0; j < per; j++)
            {
                double t = (double)j / per, t2 = t * t, t3 = t2 * t;
                double F(int i) => 0.5 * (2 * p1[i] + (-p0[i] + p2[i]) * t + (2 * p0[i] - 5 * p1[i] + 4 * p2[i] - p3[i]) * t2 + (-p0[i] + 3 * p1[i] - 3 * p2[i] + p3[i]) * t3);
                outPts.Add(new V3(F(0), F(1), F(2)));
            }
        }
        outPts.Add(p[^1]);
        return outPts;
    }
}
