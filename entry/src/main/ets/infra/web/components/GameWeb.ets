import { webview } from "@kit.ArkWeb";
import { HOME_URL } from "../config";
import { gameAssetInterceptor } from "../../../features/resourceCache";
import { createEmptyResp, shouldBlock } from "../interceptors/Interceptor";
import { shipModInterceptor } from '../../../features/shipMods/interceptor';
import { WebLoadFailure } from '../loadRecovery';

interface messages {
  message?: string;
}

@ComponentV2
export default struct GameWeb {
  @Param src: string = HOME_URL;
  @Param controller: webview.WebviewController = new webview.WebviewController();
  @Event onWebAttached?: () => void;
  @Event onWebPageBegin?: (url: string) => void;
  @Event onWebProgress?: (p: number) => void;
  @Event onWebPageEnd?: (url: string) => void;
  @Event onWebLoadFailure?: (failure: WebLoadFailure) => void;
  @Param resourceCacheEnabled: boolean = false;
  @Param shipModsEnabled: boolean = false;
  @Param resourceCacheAudioEnabled: boolean = false;

  build() {
    Web({ src: this.src, controller: this.controller })
      .javaScriptAccess(true)
      .domStorageAccess(true)
      .fileAccess(true)
      .zoomAccess(false)
      .enableWebAVSession(false)
      .onControllerAttached(() => { this.onWebAttached?.(); })
      .onLoadIntercept(() => false)
      .onInterceptRequest((ev) => {
        if (!ev?.request) return undefined;
        const reqUrl: string = ev.request.getRequestUrl() || '';
        if (!reqUrl) return undefined;
        if (shouldBlock(reqUrl)) return createEmptyResp();
        if (this.shipModsEnabled) {
          const replacement = shipModInterceptor(ev);
          if (replacement) return replacement;
        }
        if (this.resourceCacheEnabled) {
          const cached = gameAssetInterceptor(ev, { enableAudio: this.resourceCacheAudioEnabled });
          if (cached) return cached;
        }
        return undefined;
      })
      .onErrorReceive((ev) => {
        if (!ev?.request || !ev.error) return;
        this.onWebLoadFailure?.({
          url: ev.request.getRequestUrl(), mainFrame: ev.request.isMainFrame(),
          method: ev.request.getRequestMethod(), kind: 'network', code: ev.error.getErrorCode()
        });
      })
      .onHttpErrorReceive((ev) => {
        if (!ev?.request || !ev.response) return;
        this.onWebLoadFailure?.({
          url: ev.request.getRequestUrl(), mainFrame: ev.request.isMainFrame(),
          method: ev.request.getRequestMethod(), kind: 'http', code: ev.response.getResponseCode()
        });
      })
      .onPageBegin((ev) => { this.onWebPageBegin?.(ev?.url ?? ''); })
      .onProgressChange(e => { this.onWebProgress?.(e?.newProgress ?? 0); })
      .onPageEnd((ev) => { this.onWebPageEnd?.(ev?.url ?? ''); })
      .width('100%').height('100%')
      .clip(true)
      .backgroundColor('#000');
  }
}
