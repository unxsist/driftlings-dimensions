using Driftlings.Sim;

namespace Driftlings.Levels;

/// <summary>
/// Control points for an edge from a to b (levels3's shape.ts). Walks bend through <c>via</c>
/// (heights blended along the way unless given); links take the shape of what happens on them.
/// Deterministic maths only: these points become the sim's integers.
/// </summary>
public static class Shape
{
    private static double Lerp(double a, double b, double t) => a + (b - a) * t;

    private static double Smooth(double t) => t * t * (3 - 2 * t);

    /// <summary>The control points (world units, y including BASE_Y).</summary>
    public static List<V3> Of(EdgeKind kind, V3 a, V3 b, IReadOnlyList<(double X, double Z, double? H)> via)
    {
        V3 At(double t, double y) => new(Lerp(a.X, b.X, t), y, Lerp(a.Z, b.Z, t));
        switch (kind)
        {
            case EdgeKind.Drop:
                {
                    var o = new List<V3>();
                    for (int k = 0; k <= 8; k++)
                    {
                        double t = k / 8.0;
                        o.Add(At(Math.Min(1, t * 1.15), a.Y + (b.Y - a.Y) * t * t));
                    }
                    o[8] = b;
                    return o;
                }
            case EdgeKind.Climb:
                return [a, At(0.4, a.Y), At(0.46, Lerp(a.Y, b.Y, 0.5)), At(0.52, b.Y), b];
            case EdgeKind.Lift:
                return [a, At(0.25, Lerp(a.Y, b.Y, 0.2)), At(0.5, Lerp(a.Y, b.Y, 0.6)), At(0.75, Lerp(a.Y, b.Y, 0.92)), b];
            case EdgeKind.Dig:
                return [a, At(0.5, Lerp(a.Y, b.Y, 0.5)), b];
            case EdgeKind.Rune:
                return [a, b];
            case EdgeKind.Updraft:
                {
                    var o = new List<V3>();
                    for (int k = 0; k <= 8; k++)
                    {
                        double t = (k / 8.0) * (Math.PI / 2);
                        o.Add(At(1 - DetMath.Dcos(t), Lerp(a.Y, b.Y, DetMath.Dsin(t))));
                    }
                    o[0] = a;
                    o[8] = b;
                    return o;
                }
            case EdgeKind.Bounce:
                {
                    var o = new List<V3>();
                    double peak = Math.Max(a.Y, b.Y) + 2.2;
                    for (int k = 0; k <= 10; k++)
                    {
                        double t = k / 10.0;
                        double y = (1 - t) * (1 - t) * a.Y + 2 * t * (1 - t) * (peak * 1.25 - 0.125 * (a.Y + b.Y)) + t * t * b.Y;
                        o.Add(At(t, y));
                    }
                    o[10] = b;
                    return o;
                }
            case EdgeKind.Gust:
                {
                    var o = new List<V3>();
                    for (int k = 0; k <= 10; k++)
                    {
                        double t = k / 10.0;
                        o.Add(At(t, Lerp(a.Y, b.Y, t) + DetMath.Dsin(t * Math.PI) * 1.6));
                    }
                    o[10] = b;
                    return o;
                }
            default:
                {
                    var xz = new List<(double X, double Z, double? Y)> { (a.X, a.Z, a.Y) };
                    foreach (var v in via) xz.Add((v.X, v.Z, v.H is double h ? h + LevelSpec.BASE_Y : null));
                    xz.Add((b.X, b.Z, b.Y));
                    var d = new List<double> { 0 };
                    for (int k = 1; k < xz.Count; k++) d.Add(d[k - 1] + DetMath.Dhypot(xz[k].X - xz[k - 1].X, xz[k].Z - xz[k - 1].Z));
                    double total = d[^1];
                    if (total == 0 || double.IsNaN(total)) total = 1;
                    return xz.Select((p, k) => new V3(p.X, p.Y ?? Lerp(a.Y, b.Y, Smooth(d[k] / total)), p.Z)).ToList();
                }
        }
    }
}
