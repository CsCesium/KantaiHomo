import { webview } from "@kit.ArkWeb";
import { HOME_URL } from "../config";
import { gameAssetInterceptor } from "../../../features/resourceCache";
import { createEmptyResp, shouldBlock } from "../interceptors/Interceptor";
import { shipModInterceptor } from '../../../features/shipMods/interceptor';
import { WebLoadFailure } from '../loadRecovery';
import { BLOCK_WEB_SHORTCUTS_DEFAULT, isWebShortcut, noteWebMouseBack, consumeWebMouseBack } from '../input/webShortcuts';
import { webShortcutScript } from '../inject/modules/webShortcuts';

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
  @Param blockWebShortcuts: boolean = BLOCK_WEB_SHORTCUTS_DEFAULT;

  @Monitor('blockWebShortcuts')
  syncWebShortcuts(): void {
    if (!this.blockWebShortcuts) consumeWebMouseBack();
    try {
      void this.controller.runJavaScript(webShortcutScript(this.blockWebShortcuts)).catch(() => {});
    } catch (_) {
      // The controller may still be attaching. The next document also applies the preference.
    }
  }

  build() {
    Web({ src: this.src, controller: this.controller })
      .javaScriptAccess(true)
      .javaScriptOnDocumentStart([{ script: webShortcutScript(this.blockWebShortcuts), scriptRules: ['*'] }])
      .onInterceptKeyEvent((event: KeyEvent): boolean => {
        if (!this.blockWebShortcuts) return false;
        return isWebShortcut(event.keyCode, event.getModifierKeyState?.(['ctrl']) ?? false,
          event.getModifierKeyState?.(['alt']) ?? false, event.keySource === KeySource.Keyboard);
      })
      .onMouse((event: MouseEvent) => {
        if (!this.blockWebShortcuts || (event.button !== MouseButton.Back && event.button !== MouseButton.Forward)) return;
        if (event.button === MouseButton.Back && (event.action === MouseAction.Press || event.action === MouseAction.Release)) {
          noteWebMouseBack();
        }
        event.stopPropagation();
      })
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
      .onPageEnd((ev) => {
        this.syncWebShortcuts();
        this.onWebPageEnd?.(ev?.url ?? '');
      })
      .width('100%').height('100%')
      .clip(true)
      .backgroundColor('#000');
  }
}
