namespace Driftlings.Field;

/// <summary>What a cell of the island is made of (field's <c>Mat</c>).</summary>
public enum Mat : byte
{
    Air = 0,
    Soil = 1,
    Stone = 2,
    Wood = 3,
    Sand = 4,
    Moss = 5,
    /// <summary>Cracked sandstone: skills and bombs can't break it, but a hurtling boulder can.</summary>
    Crumble = 6,
}

/// <summary>A chunk's raw data, for serialising and handing between threads.</summary>
public sealed class RawChunk
{
    /// <summary>Densities (32768 of them), or null when the chunk is uniform.</summary>
    public sbyte[]? D;

    /// <summary>Materials (32768 of them), or null when the chunk is uniform.</summary>
    public byte[]? M;

    /// <summary>The uniform density when <see cref="D"/> is null.</summary>
    public int Fill = -127;

    /// <summary>The uniform material when <see cref="M"/> is null.</summary>
    public int FillMat;

    /// <summary>Bumped on every change.</summary>
    public int Version;
}

/// <summary>One chunk copied out with a one-cell border for the mesher (see <see cref="DensityField.Extract"/>).</summary>
public sealed record ChunkExtract(sbyte[] D, byte[] M, (int X, int Y, int Z) Origin, int Size);

/// <summary>
/// Chunked Int8 density field (field's field.ts). Positive = solid, negative = air, surface at
/// 0. Cells are 0.25 world units. A parallel byte array stores each cell's material. Chunks that
/// are entirely air or solid store no data.
/// </summary>
public sealed class DensityField
{
    /// <summary>Cell size (world units).</summary>
    public const double CELL = 0.25;
    /// <summary>Cells per world unit.</summary>
    public const int CELLS_PER_UNIT = 4;
    /// <summary>Chunk size (cells).</summary>
    public const int CHUNK = 32;
    /// <summary>Density units per cell of signed distance.</summary>
    public const int DENSITY_PER_CELL = 64;

    /// <summary>Can nothing break it (only stone)?</summary>
    public static bool IsIndestructible(int m) => m == (int)Mat.Stone;

    /// <summary>Too hard for diggers, bashers and bombs.</summary>
    public static bool IsHard(int m) => m == (int)Mat.Stone || m == (int)Mat.Crumble;

    /// <summary>Size in cells.</summary>
    public readonly int Nx, Ny, Nz;
    /// <summary>Size in chunks.</summary>
    public readonly int Cx, Cy, Cz;
    /// <summary>The world cell row of the field's first row (0, or below zero under a deep root).</summary>
    public readonly int Oy;
    private readonly RawChunk[] _chunks;
    private readonly HashSet<int> _dirty = [];

    /// <summary>An all-air field of this size (cells), starting at world cell row <paramref name="oy"/>.</summary>
    public DensityField(int nx, int ny, int nz, int oy = 0)
    {
        Nx = nx;
        Ny = ny;
        Nz = nz;
        Oy = oy;
        Cx = (nx + CHUNK - 1) / CHUNK;
        Cy = (ny + CHUNK - 1) / CHUNK;
        Cz = (nz + CHUNK - 1) / CHUNK;
        _chunks = new RawChunk[Cx * Cy * Cz];
        for (int i = 0; i < _chunks.Length; i++) _chunks[i] = new RawChunk();
    }

    /// <summary>The index of chunk (cx, cy, cz).</summary>
    public int ChunkIndex(int cx, int cy, int cz) => cx + Cx * (cz + Cz * cy);

    /// <summary>Is the cell inside the field?</summary>
    public bool InBounds(int x, int y, int z) => x >= 0 && y >= 0 && z >= 0 && x < Nx && y < Ny && z < Nz;

    private static int Local(int x, int y, int z) => (x & 31) + ((z & 31) << 5) + ((y & 31) << 10);

    /// <summary>Density at a cell; outside the field is air.</summary>
    public int Get(int x, int y, int z)
    {
        if (!InBounds(x, y, z)) return -127;
        var c = _chunks[ChunkIndex(x >> 5, y >> 5, z >> 5)];
        return c.D is null ? c.Fill : c.D[Local(x, y, z)];
    }

    /// <summary>Material at a cell; outside the field is air.</summary>
    public int MatAt(int x, int y, int z)
    {
        if (!InBounds(x, y, z)) return (int)Mat.Air;
        var c = _chunks[ChunkIndex(x >> 5, y >> 5, z >> 5)];
        return c.M is null ? c.FillMat : c.M[Local(x, y, z)];
    }

    private static void Materialize(RawChunk c)
    {
        if (c.D is not null) return;
        const int N = CHUNK * CHUNK * CHUNK;
        c.D = new sbyte[N];
        c.M = new byte[N];
        Array.Fill(c.D, (sbyte)c.Fill);
        Array.Fill(c.M, (byte)c.FillMat);
    }

    /// <summary>Set a cell (clamped to ±127), marking the chunks whose mesh it touches dirty.</summary>
    public void Set(int x, int y, int z, int d, int? m = null)
    {
        if (!InBounds(x, y, z)) return;
        int ci = ChunkIndex(x >> 5, y >> 5, z >> 5);
        var c = _chunks[ci];
        Materialize(c);
        int i = Local(x, y, z);
        c.D![i] = (sbyte)(d < -127 ? -127 : d > 127 ? 127 : d);
        if (m is int mm) c.M![i] = (byte)mm;
        c.Version++;
        MarkDirtyAround(x, y, z);
    }

    /// <summary>Write a cell without marking anything dirty (baking a fresh field).</summary>
    public void Put(int x, int y, int z, int d, int m)
    {
        var c = _chunks[ChunkIndex(x >> 5, y >> 5, z >> 5)];
        Materialize(c);
        int i = Local(x, y, z);
        c.D![i] = unchecked((sbyte)d);
        c.M![i] = unchecked((byte)m);
    }

    /// <summary>True when a chunk can't hold any surface (it and its neighbours are uniform, all one side).</summary>
    public bool Quiet(int ci)
    {
        var (cx, cy, cz) = ChunkCoords(ci);
        int sign = 0;
        for (int dy = -1; dy <= 1; dy++)
            for (int dz = -1; dz <= 1; dz++)
                for (int dx = -1; dx <= 1; dx++)
                {
                    int x = cx + dx, y = cy + dy, z = cz + dz;
                    bool outside = x < 0 || y < 0 || z < 0 || x >= Cx || y >= Cy || z >= Cz;
                    var c = outside ? null : _chunks[ChunkIndex(x, y, z)];
                    if (c?.D is not null) return false;
                    int s = c is null || c.Fill <= 0 ? -1 : 1;
                    if (sign != 0 && s != sign) return false;
                    sign = s;
                }
        return true;
    }

    private void MarkDirtyAround(int x, int y, int z)
    {
        for (int dy = -1; dy <= 1; dy += 2)
            for (int dz = -1; dz <= 1; dz += 2)
                for (int dx = -1; dx <= 1; dx += 2)
                {
                    int X = x + dx, Y = y + dy, Z = z + dz;
                    if (X < 0 || Y < 0 || Z < 0) continue;
                    int cx = X >> 5, cy = Y >> 5, cz = Z >> 5;
                    if (cx < Cx && cy < Cy && cz < Cz) _dirty.Add(ChunkIndex(cx, cy, cz));
                }
        _dirty.Add(ChunkIndex(x >> 5, y >> 5, z >> 5));
    }

    /// <summary>The chunks changed since last asked (ascending), and forget them.</summary>
    public List<int> TakeDirty()
    {
        var d = _dirty.Order().ToList();
        _dirty.Clear();
        return d;
    }

    /// <summary>Every chunk index.</summary>
    public IEnumerable<int> AllChunks() => Enumerable.Range(0, _chunks.Length);

    /// <summary>How many chunks.</summary>
    public int ChunkCount => _chunks.Length;

    /// <summary>A chunk's coordinates.</summary>
    public (int Cx, int Cy, int Cz) ChunkCoords(int i) => (i % Cx, i / (Cx * Cz), i / Cx % Cz);

    /// <summary>Collapse chunks that ended up uniform (after baking) to save memory.</summary>
    public void Compact()
    {
        foreach (var c in _chunks) CompactChunk(c);
    }

    internal static void CompactChunk(RawChunk c)
    {
        if (c.D is null) return;
        int v = c.D[0], m = c.M![0];
        bool uniform = v == 127 || v == -127;
        for (int i = 1; uniform && i < c.D.Length; i++) if (c.D[i] != v || c.M[i] != m) uniform = false;
        if (!uniform) return;
        c.Fill = v;
        c.FillMat = m;
        c.D = null;
        c.M = null;
    }

    /// <summary>
    /// Copy a chunk's region plus a one-cell border (low side) and two (high side) into flat arrays
    /// for the mesher. The origin is in world cells (the field's <see cref="Oy"/> added), so the
    /// mesh comes out in world units.
    /// </summary>
    public ChunkExtract Extract(int ci)
    {
        var (cx, cy, cz) = ChunkCoords(ci);
        const int S = CHUNK + 3;
        int ox = cx * CHUNK - 1, oy = cy * CHUNK - 1, oz = cz * CHUNK - 1;
        var d = new sbyte[S * S * S];
        var m = new byte[S * S * S];
        for (int y = 0; y < S; y++)
            for (int z = 0; z < S; z++)
                for (int x = 0; x < S; x++)
                {
                    int i = x + S * (z + S * y);
                    d[i] = (sbyte)Get(ox + x, oy + y, oz + z);
                    m[i] = (byte)MatAt(ox + x, oy + y, oz + z);
                }
        return new ChunkExtract(d, m, (ox, oy + Oy, oz), S);
    }

    /// <summary>Raw chunk access for serialisation (not for gameplay code).</summary>
    public IReadOnlyList<RawChunk> RawChunks() => _chunks;

    /// <summary>Replace a chunk's raw data.</summary>
    public void SetRawChunk(int i, sbyte[]? d, byte[]? m, int fill, int fillMat)
    {
        var c = _chunks[i];
        c.D = d;
        c.M = m;
        c.Fill = fill;
        c.FillMat = fillMat;
        c.Version++;
    }

    /// <summary>A deep copy.</summary>
    public DensityField Clone()
    {
        var f = new DensityField(Nx, Ny, Nz, Oy);
        for (int i = 0; i < _chunks.Length; i++)
        {
            var c = _chunks[i];
            f.SetRawChunk(i, (sbyte[]?)c.D?.Clone(), (byte[]?)c.M?.Clone(), c.Fill, c.FillMat);
        }
        return f;
    }

    /// <summary>Stable hash of all density and material data (for determinism tests and server checks).</summary>
    public uint Hash()
    {
        int h = unchecked((int)0x811c9dc5);
        foreach (var c in _chunks)
        {
            if (c.D is null)
            {
                h = unchecked((h ^ (c.Fill & 0xff)) * 0x01000193);
                h = unchecked((h ^ c.FillMat) * 0x01000193);
                continue;
            }
            var d = c.D;
            var m = c.M!;
            for (int i = 0; i < d.Length; i++) h = unchecked((h ^ ((d[i] & 0xff) | (m[i] << 8))) * 0x01000193);
        }
        return unchecked((uint)h);
    }
}
