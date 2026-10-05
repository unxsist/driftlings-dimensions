using Driftlings.Js;

namespace Driftlings.Sim;

/// <summary>
/// Light beams (Crystal Caverns; pathsim's light.ts). Sources shine along all their lanes. A beam
/// reaching a point without a prism carries straight on (the most straight-on lane within about
/// 60°) or stops; reaching a point with a prism, it splits along every other lane. Beams are
/// lanes with a direction: beam 2·l runs lanes[l].A → lanes[l].B, beam 2·l + 1 the other way.
/// </summary>
public static class Light
{
    /// <summary>cos 60° in the units of <c>Unit()</c> dot products (1024 · 1024 / 2).</summary>
    private const long StraightEnough = 524288;

    /// <summary>A direction scaled to about 1024 long, in whole numbers (zero for a zero vector).</summary>
    private static (long X, long Y, long Z) Unit(QVec from, QVec to)
    {
        long x = (long)to.X - from.X, y = (long)to.Y - from.Y, z = (long)to.Z - from.Z;
        double l = DetMath.Dhypot(x, y, z);
        if (l == 0) return (0, 0, 0);
        return (JsMath.RoundToLong((x * 1024) / l), JsMath.RoundToLong((y * 1024) / l), JsMath.RoundToLong((z * 1024) / l));
    }

    /// <summary>The beam along lane l leaving point p.</summary>
    public static int BeamFrom((int A, int B)[] lanes, int l, int p) => 2 * l + (lanes[l].A == p ? 0 : 1);

    /// <summary>The point beam h runs to.</summary>
    public static int BeamTo((int A, int B)[] lanes, int h)
    {
        var lane = lanes[h >> 1];
        return (h & 1) != 0 ? lane.A : lane.B;
    }

    /// <summary>
    /// Bake a light graph: points (Q), the path node under each (-1 for a beacon), lanes and
    /// sources, plus the <c>Through</c> table of where light carries on at each point.
    /// </summary>
    public static LightGraph BakeLight(QVec[] points, int[] node, (int A, int B)[] lanes, int[] sources)
    {
        var at = LanesAt(points.Length, lanes);
        var through = new int[lanes.Length * 2];
        Array.Fill(through, -1);
        for (int h = 0; h < lanes.Length * 2; h++)
        {
            int l = h >> 1, from = (h & 1) != 0 ? lanes[l].B : lanes[l].A, to = BeamTo(lanes, h);
            if (from == to) continue;
            var din = Unit(points[from], points[to]);
            int best = -1;
            long bestDot = StraightEnough - 1;
            foreach (int l2 in at[to])
            {
                if (l2 == l) continue;
                int outBeam = BeamFrom(lanes, l2, to), next = BeamTo(lanes, outBeam);
                if (next == to) continue;
                var dout = Unit(points[to], points[next]);
                long dot = din.X * dout.X + din.Y * dout.Y + din.Z * dout.Z;
                if (dot > bestDot)
                {
                    bestDot = dot;
                    best = outBeam;
                }
            }
            through[h] = best;
        }
        return new LightGraph { Points = (QVec[])points.Clone(), Node = (int[])node.Clone(), Lanes = ((int, int)[])lanes.Clone(), Sources = (int[])sources.Clone(), Through = through };
    }

    /// <summary>The lanes touching each point, in lane order.</summary>
    public static List<int>[] LanesAt(int points, (int A, int B)[] lanes)
    {
        var at = new List<int>[points];
        for (int k = 0; k < points; k++) at[k] = [];
        for (int l = 0; l < lanes.Length; l++)
        {
            var (a, b) = lanes[l];
            if (a >= 0 && a < points) at[a].Add(l);
            if (b != a && b >= 0 && b < points) at[b].Add(l);
        }
        return at;
    }

    /// <summary>
    /// Where the light reaches with prisms standing at the given points: every lit beam and every
    /// lit point (sources are always lit). A breadth-first walk in lane order, each beam once.
    /// </summary>
    public static (byte[] Beams, byte[] Points) Shine(LightGraph g, List<int>[] at, Func<int, bool> prism)
    {
        var beams = new byte[g.Lanes.Length * 2];
        var pts = new byte[g.Points.Length];
        var queue = new List<int>();
        void Send(int h)
        {
            if (beams[h] != 0) return;
            beams[h] = 1;
            queue.Add(h);
        }
        foreach (int s in g.Sources)
        {
            if (s < 0 || s >= pts.Length) continue;
            pts[s] = 1;
            foreach (int l in at[s]) Send(BeamFrom(g.Lanes, l, s));
        }
        for (int q = 0; q < queue.Count; q++)
        {
            int h = queue[q], l = h >> 1, p = BeamTo(g.Lanes, h);
            bool inRange = p >= 0 && p < pts.Length;
            if (inRange) pts[p] = 1;
            if (inRange && prism(p))
            {
                foreach (int l2 in at[p]) if (l2 != l) Send(BeamFrom(g.Lanes, l2, p));
            }
            else if (g.Through[h] >= 0) Send(g.Through[h]);
        }
        return (beams, pts);
    }
}
