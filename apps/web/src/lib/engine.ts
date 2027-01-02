import { EngineClient as PikafishClient, type AnalyzeResult, type Level } from '@xq/engine';
import { EngineClient as WenFishClient } from '@xq/engine/wenfish';

interface EngineBackend {
  init(): Promise<void>;
  analyze(fen: string, moves: string[], opts: { depth?: number; movetime?: number; multipv?: number }): Promise<AnalyzeResult>;
  bestMove(fen: string, moves: string[], level: Level): Promise<string | null>;
  newGame(): Promise<string[]>;
  dispose(): void;
}

function isFatalPikafishError(err: unknown): boolean {
  const name = err && typeof err === 'object' ? String((err as { name?: unknown }).name ?? '') : '';
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    name === 'ExitStatus' ||
    msg.includes('terminated with exit') ||
    msg.includes('Aborted(') ||
    msg.includes('引擎未初始化') ||
    msg.includes('下载权重失败') ||
    msg.includes('权重文件')
  );
}

/**
 * 双引擎客户端：
 * - 首屏先启动轻量级 WenFish（零权重下载，毫秒级就绪）；
 * - 后台静默下载并初始化 Pikafish（不透传进度，不阻塞界面）；
 * - Pikafish 就绪后立即接管后续搜索；若 Pikafish 运行崩溃则自动回退 WenFish。
 */
class HybridEngineClient implements EngineBackend {
  private wenfish: WenFishClient;
  private pikafish: PikafishClient | null = null;
  private pikafishReady = false;
  private pikafishBoot: Promise<void> | null = null;
  private initPromise: Promise<void> | null = null;
  private disposed = false;
  onProgress?: (loaded: number, total: number) => void;
  onDownload?: (active: boolean) => void;

  constructor(private readonly base: string) {
    this.wenfish = this.createWenFish();
  }

  private createWenFish(): WenFishClient {
    return new WenFishClient({
      createWorker: () => new Worker(new URL('../../../../packages/engine/wenfish/wenfish.ts', import.meta.url), { type: 'module' }),
    });
  }

  private isWenFishForced(): boolean {
    try {
      return new URLSearchParams(window.location.search).get('engine') === 'wenfish';
    } catch {
      return false;
    }
  }

  private startPikafishInBackground(): void {
    if (this.isWenFishForced()) {
      console.info('[xq-engine] 已按参数 ?engine=wenfish 强制使用 WenFish（不加载 Pikafish）');
      return;
    }
    if (this.pikafishBoot || this.pikafishReady || this.disposed) return;
    const candidate = new PikafishClient(this.base);
    this.pikafish = candidate;
    const boot = candidate.init().then(
      () => {
        if (this.disposed || this.pikafish !== candidate) {
          candidate.dispose();
          return;
        }
        this.pikafishReady = true;
        console.info('[xq-engine] Pikafish 后台就绪，已立即接管');
      },
      (err: unknown) => {
        if (this.pikafish === candidate) {
          candidate.dispose();
          this.pikafish = null;
          this.pikafishReady = false;
          this.pikafishBoot = null;
        }
        console.warn('[xq-engine] Pikafish 后台加载失败，继续使用 WenFish：', err);
      },
    );
    this.pikafishBoot = boot;
  }

  init(): Promise<void> {
    if (this.initPromise) return this.initPromise;
    this.disposed = false;
    this.onDownload?.(false);
    this.initPromise = this.wenfish.init().then(() => {
      this.startPikafishInBackground();
    });
    this.initPromise.catch(() => {
      this.initPromise = null;
    });
    return this.initPromise;
  }

  private async runWithFallback<T>(fn: (engine: EngineBackend) => Promise<T>): Promise<T> {
    await this.init();
    if (this.pikafishReady && this.pikafish) {
      const current = this.pikafish;
      try {
        return await fn(current);
      } catch (err) {
        if (!isFatalPikafishError(err)) throw err;
        console.warn('[xq-engine] Pikafish 运行异常，已自动回退 WenFish：', err);
        if (this.pikafish === current) {
          current.dispose();
          this.pikafish = null;
          this.pikafishReady = false;
          this.pikafishBoot = null;
        }
        return fn(this.wenfish);
      }
    }
    return fn(this.wenfish);
  }

  analyze(fen: string, moves: string[], opts: { depth?: number; movetime?: number; multipv?: number }): Promise<AnalyzeResult> {
    return this.runWithFallback((engine) => engine.analyze(fen, moves, opts));
  }

  bestMove(fen: string, moves: string[], level: Level): Promise<string | null> {
    return this.runWithFallback((engine) => engine.bestMove(fen, moves, level));
  }

  newGame(): Promise<string[]> {
    return this.runWithFallback((engine) => engine.newGame());
  }

  dispose(): void {
    this.disposed = true;
    this.wenfish.dispose();
    this.pikafish?.dispose();
    this.pikafish = null;
    this.pikafishReady = false;
    this.pikafishBoot = null;
    this.initPromise = null;
  }
}

let client: HybridEngineClient | null = null;

/** 全局唯一的引擎实例；先由 WenFish 秒开，Pikafish 在后台静默下载（public/engine/）后立即接管 */
export function getEngine(): HybridEngineClient {
  if (!client) client = new HybridEngineClient(new URL('engine/', document.baseURI).href);
  return client;
}
