/**
 * Teste de velocidade da internet – Gresk Rewards MAX (só no service worker)
 *
 * Usa os endpoints públicos da Cloudflare (speed.cloudflare.com, o mesmo do site de teste deles).
 * ✅ 2026-12-03: respondem com `Access-Control-Allow-Origin: *` → não precisa de host_permission.
 * Nenhum dado do usuário é enviado: o upload manda só bytes zerados.
 * O resultado fica em chrome.storage.local.speedTest (popup e barra leem de lá).
 */

const BASE = "https://speed.cloudflare.com";
const KEY = "speedTest";
const DOWN_BYTES = 50_000_000;   // no máximo ~50 MB, mas para antes pelo tempo
const DOWN_MAX_MS = 8000;
const UP_CHUNK = 2_000_000;
const UP_MAX_MS = 6000;
const UP_MAX_BYTES = 20_000_000;

let running = null;

const mbps = (bytes, ms) => (ms > 0 ? Math.round((bytes * 8) / (ms / 1000) / 1e5) / 10 : 0);

async function setState(state) {
  await chrome.storage.local.set({ [KEY]: { ...state, at: new Date().toISOString() } });
}

async function measurePing() {
  const times = [];
  for (let i = 0; i < 8; i++) {
    const t0 = performance.now();
    const r = await fetch(`${BASE}/__down?bytes=0&r=${Math.random()}`, { cache: "no-store" });
    await r.arrayBuffer();
    // Tira o tempo que o servidor gastou processando (Server-Timing), como o site da Cloudflare faz
    const server = [...(r.headers.get("server-timing") || "").matchAll(/cfSpeed\w+;dur=([\d.]+)/g)]
      .reduce((sum, m) => sum + Number(m[1]), 0);
    times.push(Math.max(1, performance.now() - t0 - server));
  }
  times.shift(); // a 1ª inclui abrir a conexão
  times.sort((a, b) => a - b);
  return Math.round(times[Math.floor(times.length / 2)]);
}

async function measureDownload() {
  const ctrl = new AbortController();
  const res = await fetch(`${BASE}/__down?bytes=${DOWN_BYTES}&r=${Math.random()}`, { cache: "no-store", signal: ctrl.signal });
  const reader = res.body.getReader();
  let bytes = 0, start = 0, now = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      now = performance.now();
      if (!start) { start = now; continue; } // conta a partir do 1º pedaço (sem o tempo de resposta)
      bytes += value.byteLength;
      if (now - start > DOWN_MAX_MS) { ctrl.abort(); break; }
    }
  } catch (err) {
    if (err.name !== "AbortError") throw err;
  }
  return mbps(bytes, now - start);
}

async function measureUpload() {
  const body = new Blob([new Uint8Array(UP_CHUNK)], { type: "text/plain" });
  let bytes = 0, ms = 0;
  while (ms < UP_MAX_MS && bytes < UP_MAX_BYTES) {
    const t0 = performance.now();
    const r = await fetch(`${BASE}/__up?r=${Math.random()}`, { method: "POST", body, cache: "no-store" });
    await r.arrayBuffer();
    ms += performance.now() - t0;
    bytes += UP_CHUNK;
  }
  return mbps(bytes, ms);
}

/** Roda o teste (um por vez). Retorna { status, down, up, ping } ou { status: "error", error }. */
export function runSpeedTest() {
  if (running) return running;
  running = (async () => {
    try {
      await setState({ status: "running", phase: "ping" });
      const ping = await measurePing();
      await setState({ status: "running", phase: "download", ping });
      const down = await measureDownload();
      await setState({ status: "running", phase: "upload", ping, down });
      const up = await measureUpload();
      const result = { status: "done", ping, down, up };
      await setState(result);
      return result;
    } catch (err) {
      const result = { status: "error", error: "Não consegui testar. Confira se a internet está ligada." };
      console.log("[Gresk Rewards MAX] Teste de velocidade falhou:", err);
      await setState(result);
      return result;
    } finally {
      running = null;
    }
  })();
  return running;
}
