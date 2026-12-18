export interface WebLoadFailure {
  url: string;
  mainFrame: boolean;
  method: string;
  kind: 'network' | 'http';
  code: number;
}

export interface LoadRecoveryState {
  phase: 'idle' | 'waiting' | 'failed';
  message: string;
  detail: string;
}

export interface RecoveryScheduler {
  schedule: (callback: () => void, delayMs: number) => number;
  cancel: (id: number) => void;
}

const RETRY_DELAYS: number[] = [2000, 5000, 10000];
const TRANSIENT_NETWORK_ERRORS: number[] = [-7, -21, -100, -101, -102, -103, -104, -105, -106, -111, -118, -120, -130, -803];
const TRANSIENT_HTTP_ERRORS: number[] = [408, 429, 500, 502, 503, 504];

function isGameEntry(url: string): boolean {
  return /^https?:\/\/play\.games\.dmm\.com\/game\/kancolle(?:[?#]|$)/i.test(url) ||
    /^https?:\/\/osapi\.(?:games\.)?dmm\.com\/gadgets\/ifr(?:[?#]|$)/i.test(url) ||
    /^https?:\/\/[a-z0-9-]+\.kancolle-server\.com\/kcs2\/index\.php(?:[?#]|$)/i.test(url);
}

export function isWebErrorPage(url: string): boolean {
  return /^(arkweb-error|chrome-error):\/\//i.test(url);
}

function failureDetail(failure: WebLoadFailure): string {
  // Never display/log signed gadget URLs, tokens, query parameters or server error text.
  const match = /^https?:\/\/([a-z0-9.-]+)(?::\d+)?(?:[/?#]|$)/i.exec(failure.url);
  const host = match ? match[1] : '当前页面';
  return `${host} · ${failure.kind === 'http' ? 'HTTP ' : '错误码 '}${failure.code}`;
}

/** One retry budget covers the entire DMM -> gadget -> game navigation chain. */
export class WebLoadRecovery {
  private timer: number = -1;
  private generation: number = 0;
  private attempts: number = 0;
  private failed: boolean = false;
  private active: boolean = true;
  private state: LoadRecoveryState = { phase: 'idle', message: '', detail: '' };

  constructor(
    private scheduler: RecoveryScheduler,
    private reloadEntry: () => void,
    private changed: (state: LoadRecoveryState) => void
  ) {}

  private publish(phase: 'idle' | 'waiting' | 'failed', message: string = '', detail: string = ''): void {
    this.state = { phase, message, detail };
    this.changed(this.state);
  }

  private clearTimer(): void {
    this.generation++;
    if (this.timer >= 0) this.scheduler.cancel(this.timer);
    this.timer = -1;
  }

  reset(): void {
    this.clearTimer();
    this.attempts = 0;
    this.failed = false;
    this.active = true;
    this.publish('idle');
  }

  begin(url: string): void {
    // ArkWeb may deliver page lifecycle callbacks for its empty internal error page.
    if (!this.active || isWebErrorPage(url)) return;
    this.clearTimer();
    this.failed = false;
    this.publish('idle');
  }

  canFinish(url: string): boolean {
    return this.active && !this.failed && !isWebErrorPage(url);
  }

  receive(failure: WebLoadFailure): void {
    if (!this.active || !failure.mainFrame || this.failed ||
      (failure.kind === 'network' && failure.code === -3)) return;
    this.failed = true;
    const detail = failureDetail(failure);
    const transient = failure.kind === 'network'
      ? TRANSIENT_NETWORK_ERRORS.indexOf(failure.code) >= 0
      : TRANSIENT_HTTP_ERRORS.indexOf(failure.code) >= 0;
    if (!transient || failure.method.toUpperCase() !== 'GET' || !isGameEntry(failure.url)) {
      this.publish('failed', '页面加载失败，请重试。若持续失败，请检查网络或稍后再试。', detail);
      return;
    }
    if (this.attempts >= RETRY_DELAYS.length) {
      this.publish('failed', '自动重试 3 次后仍未加载成功，可检查网络后手动重试。', detail);
      return;
    }
    const delay = RETRY_DELAYS[this.attempts];
    this.publish('waiting', `连接暂时失败，${delay / 1000} 秒后重试（${this.attempts + 1}/3）。`, detail);
    const generation = this.generation;
    this.timer = this.scheduler.schedule(() => {
      if (!this.active || generation !== this.generation) return;
      this.timer = -1;
      this.attempts++;
      this.failed = false;
      this.publish('idle');
      try {
        this.reloadEntry();
      } catch (_) {
        this.failed = true;
        this.publish('failed', '重新加载失败，请手动重试。', detail);
      }
    }, delay);
  }

  cancelRetry(): void {
    if (this.state.phase !== 'waiting') return;
    this.clearTimer();
    this.publish('failed', '已停止自动重试，可手动重新加载。', this.state.detail);
  }

  dispose(): void {
    this.clearTimer();
    this.active = false;
  }
}
