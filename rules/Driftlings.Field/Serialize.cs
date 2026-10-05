using System.Buffers.Binary;
using System.IO.Compression;

namespace Driftlings.Field;

/// <summary>
/// Baked terrain as bytes (field's serialize.ts): "LRF1", nx, ny, nz (u16 each), then per chunk
/// a tag (0 uniform: fill i8 + mat u8; 1 dense: 32768 densities + 32768 materials). A field
/// starting below y = 0 is "LRF2", with its first cell row (i16) after nz. Files are gzipped.
/// </summary>
public static class FieldBytes
{
    private const int N = DensityField.CHUNK * DensityField.CHUNK * DensityField.CHUNK;

    /// <summary>The field as bytes (gzipped unless <paramref name="compress"/> is false).</summary>
    public static byte[] Serialize(DensityField f, bool compress = true)
    {
        var chunks = f.RawChunks();
        int head = f.Oy != 0 ? 12 : 10;
        int size = head;
        foreach (var c in chunks) size += c.D is not null ? 1 + N * 2 : 3;
        var outBytes = new byte[size];
        outBytes[0] = 76;
        outBytes[1] = 82;
        outBytes[2] = 70;
        outBytes[3] = (byte)(f.Oy != 0 ? 50 : 49);
        BinaryPrimitives.WriteUInt16LittleEndian(outBytes.AsSpan(4), (ushort)f.Nx);
        BinaryPrimitives.WriteUInt16LittleEndian(outBytes.AsSpan(6), (ushort)f.Ny);
        BinaryPrimitives.WriteUInt16LittleEndian(outBytes.AsSpan(8), (ushort)f.Nz);
        if (f.Oy != 0) BinaryPrimitives.WriteInt16LittleEndian(outBytes.AsSpan(10), (short)f.Oy);
        int p = head;
        foreach (var c in chunks)
        {
            if (c.D is null)
            {
                outBytes[p++] = 0;
                outBytes[p++] = unchecked((byte)(sbyte)c.Fill);
                outBytes[p++] = (byte)c.FillMat;
            }
            else
            {
                outBytes[p++] = 1;
                Buffer.BlockCopy(c.D, 0, outBytes, p, N);
                p += N;
                Buffer.BlockCopy(c.M!, 0, outBytes, p, N);
                p += N;
            }
        }
        if (!compress) return outBytes;
        using var ms = new MemoryStream();
        using (var gz = new GZipStream(ms, CompressionLevel.SmallestSize, leaveOpen: true)) gz.Write(outBytes);
        return ms.ToArray();
    }

    /// <summary>A field from its bytes (gzipped or raw).</summary>
    public static DensityField Deserialize(byte[] bytes)
    {
        byte[] raw = bytes;
        if (bytes.Length > 1 && bytes[0] == 0x1f && bytes[1] == 0x8b)
        {
            using var src = new GZipStream(new MemoryStream(bytes), CompressionMode.Decompress);
            using var ms = new MemoryStream();
            src.CopyTo(ms);
            raw = ms.ToArray();
        }
        if (raw.Length < 10 || raw[0] != 76 || raw[1] != 82 || raw[2] != 70 || (raw[3] != 49 && raw[3] != 50)) throw new InvalidDataException("Not a baked field (bad magic)");
        bool v2 = raw[3] == 50;
        var f = new DensityField(BinaryPrimitives.ReadUInt16LittleEndian(raw.AsSpan(4)), BinaryPrimitives.ReadUInt16LittleEndian(raw.AsSpan(6)),
            BinaryPrimitives.ReadUInt16LittleEndian(raw.AsSpan(8)), v2 ? BinaryPrimitives.ReadInt16LittleEndian(raw.AsSpan(10)) : 0);
        int p = v2 ? 12 : 10;
        for (int i = 0; i < f.ChunkCount; i++)
        {
            byte tag = raw[p++];
            if (tag == 0)
            {
                int fill = unchecked((sbyte)raw[p++]);
                int mat = raw[p++];
                f.SetRawChunk(i, null, null, fill, mat);
            }
            else
            {
                var d = new sbyte[N];
                Buffer.BlockCopy(raw, p, d, 0, N);
                p += N;
                var m = new byte[N];
                Buffer.BlockCopy(raw, p, m, 0, N);
                p += N;
                f.SetRawChunk(i, d, m, 0, 0);
            }
        }
        f.TakeDirty();
        return f;
    }
}
