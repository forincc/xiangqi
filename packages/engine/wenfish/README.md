# WenFish 单文件版

零外部依赖、零权重下载、**可直接修改**的中国象棋引擎（参考 Pikafish / Stockfish 架构原创实现）。

## 目录内容

- `wenfish.ts`：完整单文件 TypeScript 源码（含类型定义、中文注释、搜索引擎、UCI 协议、`EngineClient` 与 Self-Worker 自动入口）
- `wenfish.js`：由 `wenfish.ts` 转译出的可读、不压缩单文件 ESM JavaScript（可直接给纯 JS 项目使用和修改）
- `build.mjs`：修改 `wenfish.ts` 后重新生成 `wenfish.js` 的零依赖脚本（基于 Node 22.6+/24 内置 `stripTypeScriptTypes`，旧版 Node 自动回退 `esbuild`）

> 整个 `wenFish/` 目录完全独立，可以直接复制到任何其他项目中使用。

---

## 使用方式

### 1. 浏览器原生 / 纯 JS 项目（`wenfish.js`）

同一份 `wenfish.js` 既是主线程客户端，也可以自动作为 Web Worker 加载（**只改这一份文件，主线程与 Worker 同步生效**）：

```js
import { EngineClient, LEVELS } from './wenfish.js';

const engine = new EngineClient(); // 默认将 wenfish.js 自身作为 ES Module Worker 启动
await engine.init();

const res = await engine.analyze(
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1',
  ['h2e2'],
  { depth: 10, multipv: 3 }, // 也支持 { movetime: 1000 }
);
console.log(res.bestmove, res.lines);

// 按难度选棋（1..6 档）
const mv = await engine.bestMove(startFen, moves, LEVELS[3]);

engine.dispose();
```

### 2. Vite / Webpack / TypeScript 项目（`wenfish.ts`）

在打包器中，推荐显式传入 `createWorker`，确保 Worker 单独分包且不混入 DOM/UI 代码：

```ts
import { EngineClient, LEVELS } from './wenfish';

const engine = new EngineClient({
  createWorker: () => new Worker(new URL('./wenfish.ts', import.meta.url), { type: 'module' }),
});

await engine.init();
const mv = await engine.bestMove(startFen, moves, LEVELS[4]);
```

> 若目标项目 `tsconfig.json` 未包含 `WebWorker` lib，在 `lib` 中加入 `"ES2022"`, `"DOM"`, `"WebWorker"` 即可（文件顶部已附带 `/// <reference lib="webworker" />`）。

### 3. Node.js / 服务端 / 脚本（同步 UCI 调用）

`wenfish.ts`（Node 24 / tsx）和 `wenfish.js` 均支持直接同步调用：

```js
import { UCIEngine } from './wenfish.js'; // 或 './wenfish.ts'

const lines = [];
const uci = new UCIEngine((line) => lines.push(line));

uci.execute('uci');
uci.execute('setoption name Hash value 32');    // 可选：1~256 MB，默认 16 MB
uci.execute('setoption name MultiPV value 3');  // 可选：1~20，默认 1
uci.execute('position startpos moves h2e2 h9g7');
uci.execute('go depth 10');                     // 或 go movetime 1000 / go nodes 50000
console.log(lines.join('\n'));
```

支持的调试扩展命令：
- `eval`：打印当前局面静态评估（厘兵，走子方视角）
- `perft <depth>`：校验当前局面的着法生成节点数（`0~6`）

> 提醒：单线程模式下每次搜索必须有界，**不要发送 `go infinite`**。

---

## 如何修改

推荐只改一份文件，避免两份代码分叉：

- **TS 项目**：修改 `wenfish.ts`，如需同步更新 `wenfish.js`，执行：
  ```bash
  node wenFish/build.mjs
  ```
- **纯 JS 项目**：直接修改 `wenfish.js` 即可立即生效。

### 常见修改位置（在文件内直接搜索对应分区标题）

| 想调整什么 | 分区位置 |
| --- | --- |
| 引擎名称 / 作者 / 默认 Hash 大小 | `12. UCI 协议适配器`（`ENGINE_NAME` / `ENGINE_AUTHOR` / `new Searcher(16)`） |
| 难度档位（深度、耗时、MultiPV、容错分差） | `13. 客户端封装与难度档位`（`LEVELS`） |
| 子力价值、PSQT 位置分、王安全、受攻威胁 | `7. 双阶段静态评估`（`MG_PIECE_VAL` / `EG_PIECE_VAL` / `PSQT_*` / `evaluate`） |
| 静态交换评估子力估值 | `6. 静态交换评估`（`SEE_VALUES`） |
| 剪枝参数（RFP / NMP / LMP / Futility / LMR） | `11. 主搜索引擎`（`LMR_TABLE` / `negamax` / `qsearch`） |

## 开源协议

与原仓库保持一致：`GPL-3.0-or-later`。
