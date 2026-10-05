using Driftlings.Js;

namespace Driftlings.Field;

/// <summary>
/// A chunk's mesh (field's <c>MeshData</c>): world-unit positions and normals (xyz per vertex),
/// material weights (soil, stone, wood, sand per vertex, summing to 1) and triangle indices.
/// </summary>
public sealed record MeshData(float[] Positions, float[] Normals, float[] Mats, int[] Indices)
{
    /// <summary>How many vertices.</summary>
    public int VertexCount => Positions.Length / 3;

    /// <summary>An empty mesh.</summary>
    public static readonly MeshData Empty = new([], [], [], []);
}

/// <summary>
/// Surface nets over one extracted chunk (field's mesher.ts): one smooth vertex per
/// surface-crossing cube, quads across every sign-changing edge; seams match neighbour chunks.
/// </summary>
public static class Mesher
{
    private static readonly (int A, int B)[] CubeEdges = [(0, 1), (2, 3), (4, 5), (6, 7), (0, 2), (1, 3), (4, 6), (5, 7), (0, 4), (1, 5), (2, 6), (3, 7)];

    /// <summary>Mesh one extracted chunk.</summary>
    public static MeshData MeshChunk(ChunkExtract e) => MeshChunk(e.D, e.M, e.Origin, e.Size);

    /// <summary>Mesh one extracted chunk (densities, materials, world-cell origin, side).</summary>
    public static MeshData MeshChunk(sbyte[] d, byte[] m, (int X, int Y, int Z) origin, int S)
    {
        const int CHUNK = DensityField.CHUNK;
        const double CELL = DensityField.CELL;
        int Idx(int x, int y, int z) => x + S * (z + S * y);
        var vertAt = new int[S * S * S];
        Array.Fill(vertAt, -1);
        var pos = new List<float>();
        var nor = new List<float>();
        var mat = new List<float>();
        var ind = new List<int>();
        int C = S - 1;
        Span<int> v = stackalloc int[8];
        Span<double> w = stackalloc double[4];
        int lim = Math.Min(CHUNK + 2, C);
        for (int y = 0; y < lim; y++)
            for (int z = 0; z < lim; z++)
                for (int x = 0; x < lim; x++)
                {
                    int mask = 0;
                    for (int k = 0; k < 8; k++)
                    {
                        int dx = k & 1, dy = (k >> 2) & 1, dz = (k >> 1) & 1;
                        int val = d[Idx(x + dx, y + dy, z + dz)];
                        v[k] = val;
                        if (val > 0) mask |= 1 << k;
                    }
                    if (mask == 0 || mask == 255) continue;
                    double sx = 0, sy = 0, sz = 0;
                    int n = 0;
                    foreach (var (a, b) in CubeEdges)
                    {
                        int va = v[a], vb = v[b];
                        if ((va > 0) == (vb > 0)) continue;
                        double t = (double)va / (va - vb);
                        int ax = a & 1, ay = (a >> 2) & 1, az = (a >> 1) & 1;
                        int bx = b & 1, by = (b >> 2) & 1, bz = (b >> 1) & 1;
                        sx += ax + (bx - ax) * t;
                        sy += ay + (by - ay) * t;
                        sz += az + (bz - az) * t;
                        n++;
                    }
                    double px = x + sx / n, py = y + sy / n, pz = z + sz / n;
                    int gx = v[1] - v[0] + v[3] - v[2] + v[5] - v[4] + v[7] - v[6];
                    int gy = v[4] - v[0] + v[5] - v[1] + v[6] - v[2] + v[7] - v[3];
                    int gz = v[2] - v[0] + v[3] - v[1] + v[6] - v[4] + v[7] - v[5];
                    double gl = JsMath.Hypot(gx, gy, gz);
                    if (gl == 0 || double.IsNaN(gl)) gl = 1;
                    w.Clear();
                    for (int k = 0; k < 8; k++)
                    {
                        if (v[k] <= 0) continue;
                        int dx = k & 1, dy = (k >> 2) & 1, dz = (k >> 1) & 1;
                        int mm = m[Idx(x + dx, y + dy, z + dz)];
                        if (mm == (int)Mat.Crumble)
                        {
                            w[1] += 0.5;
                            w[3] += 0.5;
                            continue;
                        }
                        int ch = mm == (int)Mat.Stone ? 1 : mm == (int)Mat.Wood ? 2 : mm == (int)Mat.Sand ? 3 : 0;
                        w[ch] += 1;
                    }
                    double ws = w[0] + w[1] + w[2] + w[3];
                    if (ws == 0) ws = 1;
                    vertAt[Idx(x, y, z)] = pos.Count / 3;
                    pos.Add((float)((origin.X + px + 0.5) * CELL));
                    pos.Add((float)((origin.Y + py + 0.5) * CELL));
                    pos.Add((float)((origin.Z + pz + 0.5) * CELL));
                    // Negated as doubles: in JavaScript -0 / gl is -0, and its float32 bits differ from +0.
                    nor.Add((float)(-(double)gx / gl));
                    nor.Add((float)(-(double)gy / gl));
                    nor.Add((float)(-(double)gz / gl));
                    mat.Add((float)(w[0] / ws));
                    mat.Add((float)(w[1] / ws));
                    mat.Add((float)(w[2] / ws));
                    mat.Add((float)(w[3] / ws));
                }

        void Quad(int a, int b, int c, int e, bool flip)
        {
            if (a < 0 || b < 0 || c < 0 || e < 0) return;
            if (flip)
            {
                ind.Add(a); ind.Add(c); ind.Add(b);
                ind.Add(b); ind.Add(c); ind.Add(e);
            }
            else
            {
                ind.Add(a); ind.Add(b); ind.Add(c);
                ind.Add(b); ind.Add(e); ind.Add(c);
            }
        }
        for (int y = 1; y <= CHUNK; y++)
            for (int z = 1; z <= CHUNK; z++)
                for (int x = 1; x <= CHUNK; x++)
                {
                    bool p = d[Idx(x, y, z)] > 0;
                    if (x + 1 < S && p != d[Idx(x + 1, y, z)] > 0)
                        Quad(vertAt[Idx(x, y - 1, z - 1)], vertAt[Idx(x, y, z - 1)], vertAt[Idx(x, y - 1, z)], vertAt[Idx(x, y, z)], !p);
                    if (y + 1 < S && p != d[Idx(x, y + 1, z)] > 0)
                        Quad(vertAt[Idx(x - 1, y, z - 1)], vertAt[Idx(x - 1, y, z)], vertAt[Idx(x, y, z - 1)], vertAt[Idx(x, y, z)], !p);
                    if (z + 1 < S && p != d[Idx(x, y, z + 1)] > 0)
                        Quad(vertAt[Idx(x - 1, y - 1, z)], vertAt[Idx(x, y - 1, z)], vertAt[Idx(x - 1, y, z)], vertAt[Idx(x, y, z)], !p);
                }
        return new MeshData([.. pos], [.. nor], [.. mat], [.. ind]);
    }

    /// <summary>
    /// Mesh every chunk of a field that can hold a surface (in parallel unless told not to): the
    /// chunk index and its mesh, for chunks with any triangles, in chunk order.
    /// </summary>
    public static List<(int Chunk, MeshData Mesh)> MeshField(DensityField f, bool parallel = true)
    {
        var all = new MeshData?[f.ChunkCount];
        void One(int ci)
        {
            if (f.Quiet(ci)) return;
            var m = MeshChunk(f.Extract(ci));
            if (m.Positions.Length > 0) all[ci] = m;
        }
        if (parallel) Parallel.For(0, f.ChunkCount, One);
        else for (int ci = 0; ci < f.ChunkCount; ci++) One(ci);
        var outList = new List<(int, MeshData)>();
        for (int ci = 0; ci < all.Length; ci++) if (all[ci] is { } m) outList.Add((ci, m));
        return outList;
    }
}
