import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { ApiError, createApi, OfflineError, type KeyValueStorage } from "@lr/net";
import { runBody, solvedReplay, startTestServer, type TestServer } from "./helpers";

let s: TestServer;
beforeAll(async () => {
  s = await startTestServer();
});
afterAll(async () => {
  await s.close();
});

function memStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

describe("@lr/net client", () => {
  it("auto-creates an anon account, queues offline runs and flushes them", async () => {
    let online = true;
    const storage = memStorage();
    const api = createApi({
      baseUrl: "http://test",
      storage,
      autoFlush: false,
      fetch: async (input, init) => {
        if (!online) throw new TypeError("Failed to fetch");
        return s.app.request(input.replace("http://test", ""), init);
      },
    });

    const me = await api.me();
    expect(me.player.name.length).toBeGreaterThan(3);
    expect(storage.data.get("lr.token")).toBeTruthy();

    const { level, inputs, ticks } = solvedReplay("meadow-2");
    const body = runBody(level, inputs, ticks);

    online = false;
    await expect(api.daily()).rejects.toBeInstanceOf(OfflineError);
    const q = await api.submitRunQueued(body);
    expect(q).toEqual({ queued: true, queueLength: 1 });
    // A tampered run also queues while offline; it is dropped on flush.
    await api.submitRunQueued({ ...body, claimedScore: body.claimedScore + 1 });
    expect(api.queueLength()).toBe(2);

    online = true;
    const flushed = await api.flushQueue();
    expect(flushed.sent).toHaveLength(1);
    expect(flushed.sent[0]!.score).toBe(body.claimedScore);
    expect(flushed.dropped).toHaveLength(1);
    expect(flushed.dropped[0]!.error.status).toBe(409);
    expect(flushed.remaining).toBe(0);

    await expect(api.submitRun({ ...body, levelId: "nope" })).rejects.toBeInstanceOf(ApiError);
    const board = await api.leaderboard(level.id);
    expect(board.me?.score).toBe(body.claimedScore);
  });

  it("survives storage that throws", async () => {
    const api = createApi({
      baseUrl: "http://test",
      autoFlush: false,
      storage: {
        getItem: () => {
          throw new Error("SecurityError");
        },
        setItem: () => {
          throw new Error("QuotaExceeded");
        },
        removeItem: () => {
          throw new Error("nope");
        },
      },
      fetch: async (input, init) => s.app.request(input.replace("http://test", ""), init),
    });
    const me = await api.me();
    expect(me.player.id).toBeTruthy();
    expect(api.queueLength()).toBe(0);
  });
});
