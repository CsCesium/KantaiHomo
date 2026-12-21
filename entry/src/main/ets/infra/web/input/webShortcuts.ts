import { KeyCode } from '@ohos.multimodalInput.keyCode';

export const BLOCK_WEB_SHORTCUTS = 'web.blockShortcuts';
export const BLOCK_WEB_SHORTCUTS_DEFAULT = true;

// ArkWeb handles several accelerators before the page can cancel a DOM event.
export function isWebShortcut(code: number, ctrl: boolean, alt: boolean, keyboard: boolean): boolean {
  switch (code) {
    case KeyCode.KEYCODE_F5:
    case KeyCode.KEYCODE_REFRESH:
    case KeyCode.KEYCODE_F11:
    case KeyCode.KEYCODE_FORWARD:
    case KeyCode.KEYCODE_ZOOMIN:
    case KeyCode.KEYCODE_ZOOMOUT:
    case KeyCode.KEYCODE_ZOOMRESET:
      return true;
    case KeyCode.KEYCODE_BACK:
      return keyboard;
    case KeyCode.KEYCODE_DPAD_LEFT:
    case KeyCode.KEYCODE_DPAD_RIGHT:
    case KeyCode.KEYCODE_MOVE_HOME:
      return alt && !ctrl;
    case KeyCode.KEYCODE_R:
    case KeyCode.KEYCODE_W:
    case KeyCode.KEYCODE_PLUS:
    case KeyCode.KEYCODE_EQUALS:
    case KeyCode.KEYCODE_MINUS:
    case KeyCode.KEYCODE_0:
    case KeyCode.KEYCODE_NUMPAD_ADD:
    case KeyCode.KEYCODE_NUMPAD_SUBTRACT:
    case KeyCode.KEYCODE_NUMPAD_0:
      return ctrl && !alt;
    default:
      return false;
  }
}

// Some mouse drivers also send an app back event for the same button click.
// Only consume its immediate echo, never a general back gesture or a later press.
let mouseBackAt = -1;

export function noteWebMouseBack(): void {
  mouseBackAt = Date.now();
}

export function consumeWebMouseBack(): boolean {
  const elapsed = Date.now() - mouseBackAt;
  const matched = mouseBackAt >= 0 && elapsed >= 0 && elapsed < 250;
  mouseBackAt = -1;
  return matched;
}
