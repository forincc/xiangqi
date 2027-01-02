/// <reference lib="webworker" />
// 在 Web Worker 中运行单线程 Pikafish WASM。
// 协议：
//   → { type: 'init', base }               base 为 engine 资源目录 URL（以 / 结尾）
//   ← { type: 'download', active }
//   ← { type: 'progress', loaded, total }
//   ← { type: 'ready' } | { type: 'error', message }
//   → { type: 'run', id, commands: string[] }
//   ← { type: 'result', id, lines: string[] }

type Mod = {
  FS: { writeFile(path: string, data: Uint8Array): void; unlink(path: string): void };
  _xq_init(): number;
  ccall(name: string, ret: null, types: string[], args: unknown[]): void;
};

const ctx = self as unknown as DedicatedWorkerGlobalScope;
let mod: Mod | null = null;
let out: string[] = [];
const CACHE = 'xq-engine-v1';
const MIN_NNUE_BYTES = 1024 * 1024;
let lastNnueUrl: string | null = null;

function isValidNnueBytes(buf: Uint8Array, contentType?: string | null, expectedTotal = 0): boolean {
  const ct = (contentType ?? '').toLowerCase();
  if (ct.includes('text/html') || ct.includes('application/json')) return false;
  if (buf.byteLength < MIN_NNUE_BYTES) return false;
  if (expectedTotal > 0 && buf.byteLength !== expectedTotal) return false;
  // 排除 HTML / JSON / 纯文本错误页被误缓存
  let i = 0;
  while (i < buf.byteLength && i < 64 && (buf[i] === 0x20 || buf[i] === 0x09 || buf[i] === 0x0a || buf[i] === 0x0d)) {
    i++;
  }
  const first = buf[i];
  if (first === 0x3c /* < */ || first === 0x7b /* { */ || first === 0x5b /* [ */) return false;
  return true;
}

async function clearCachedNnue(url: string | null): Promise<void> {
  if (!url) return;
  try {
    const cache = await caches.open(CACHE);
    await cache.delete(url);
  } catch {
    /* 忽略缓存清理异常 */
  }
}

async function fetchNnue(url: string): Promise<Uint8Array> {
  lastNnueUrl = url;
  let cache: Cache | null = null;
  try {
    // 本地资源（Capacitor / 同源开发服务器）也可以缓存，失败或损坏时重新下载
    cache = await caches.open(CACHE);
    const hit = await cache.match(url);
    if (hit) {
      const cachedBuf = new Uint8Array(await hit.arrayBuffer());
      if (isValidNnueBytes(cachedBuf, hit.headers.get('content-type'))) {
        ctx.postMessage({ type: 'download', active: false });
        return cachedBuf;
      }
      await cache.delete(url);
    }
  } catch {
    cache = null;
  }
  ctx.postMessage({ type: 'download', active: true });
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`下载权重失败：HTTP ${res.status}`);
  const contentType = res.headers.get('content-type');
  if ((contentType ?? '').toLowerCase().includes('text/html')) {
    throw new Error('权重文件无效：返回了 HTML 页面');
  }
  const total = Number(res.headers.get('content-length')) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.length;
    ctx.postMessage({ type: 'progress', loaded, total });
  }
  const buf = new Uint8Array(loaded);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.length;
  }
  if (!isValidNnueBytes(buf, contentType, total)) {
    throw new Error(`权重文件校验失败（${loaded} 字节）`);
  }
  if (cache) {
    try {
      await cache.put(url, new Response(buf, { headers: { 'content-type': 'application/octet-stream' } }));
    } catch {
      /* 空间不足等情况忽略 */
    }
  }
  return buf;
}

async function init(base: string) {
  const { default: create } = await import(/* @vite-ignore */ `${base}pikafish.js`);
  const nnue = await fetchNnue(`${base}pikafish.nnue`);
  const m: Mod = await create({
    locateFile: (f: string) => base + f,
    print: (s: string) => out.push(s),
    printErr: (s: string) => out.push('info string ERR ' + s),
  });
  m.FS.writeFile('/pikafish.nnue', nnue);
  m._xq_init();
  // 网络已加载进 WASM 内存，删除文件释放 JS 堆
  m.FS.unlink('/pikafish.nnue');
  mod = m;
}

function formatError(err: unknown, lines: string[]): string {
  let msg: string;
  if (err instanceof Error) msg = err.message || err.name;
  else if (typeof err === 'string') msg = err;
  else if (err && typeof err === 'object') {
    const rawMsg = (err as { message?: unknown }).message;
    if (typeof rawMsg === 'string' && rawMsg) msg = rawMsg;
    else {
      try {
        const json = JSON.stringify(err);
        msg = json && json !== '{}' ? json : (err as { name?: string }).name || '引擎运行出错';
      } catch {
        msg = (err as { name?: string }).name || '引擎运行出错';
      }
    }
  } else {
    msg = String(err);
  }
  const errLine = [...lines].reverse().find((line) => line.startsWith('info string ERR '));
  return errLine ? `${msg}（${errLine.replace('info string ERR ', '').trim()}）` : msg;
}

ctx.onmessage = async (e: MessageEvent) => {
  const msg = e.data;
  try {
    if (msg.type === 'init') {
      if (!mod) await init(msg.base);
      ctx.postMessage({ type: 'ready' });
    } else if (msg.type === 'run') {
      if (!mod) throw new Error('引擎未初始化');
      out = [];
      for (const c of msg.commands as string[]) mod.ccall('xq_command', null, ['string'], [c]);
      ctx.postMessage({ type: 'result', id: msg.id, lines: out });
      out = [];
    }
  } catch (err) {
    console.error('[xq-engine]', err, out);
    const message = formatError(err, out);
    const isFatal =
      (err && typeof err === 'object' && (err as { name?: string }).name === 'ExitStatus') ||
      message.includes('Aborted(');
    if (isFatal) {
      mod = null;
      await clearCachedNnue(lastNnueUrl);
    }
    out = [];
    ctx.postMessage({ type: 'error', id: msg.id, message });
  }
};
