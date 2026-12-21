/** Installed at document start in the host and game frames. Re-running it applies
 * the current preference without navigating or stacking event listeners. */
export function webShortcutScript(blocked: boolean): string {
  return `(function(enabled) {
    if (typeof window.__kcSetWebShortcutsBlocked === 'function') {
      window.__kcSetWebShortcutsBlocked(enabled);
      return;
    }

    function cancel(e) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }

    function key(e) {
      if (e.isComposing || e.keyCode === 229) return;
      var k = (e.key || '').toLowerCase();
      var code = e.code || '';
      var command = e.ctrlKey || e.metaKey;
      if (k === 'f5' || k === 'f11' || code === 'F5' || code === 'F11' ||
          k === 'browserback' || k === 'browserforward' || k === 'browserrefresh' ||
          code === 'BrowserBack' || code === 'BrowserForward' || code === 'BrowserRefresh') {
        return cancel(e);
      }
      if (e.altKey && !command && ['arrowleft','arrowright','home'].includes(k)) return cancel(e);
      if (command && !e.altKey && (['r','w','+','=','-','0'].includes(k) ||
          ['KeyR','KeyW','Equal','Minus','Digit0','NumpadAdd','NumpadSubtract','Numpad0'].includes(code))) {
        return cancel(e);
      }
      if (k === 'backspace' && !command && !e.altKey) {
        var target = e.composedPath ? e.composedPath()[0] : e.target;
        if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
        if (document.designMode !== 'on') cancel(e);
      }
    }

    function button(e) {
      if (e.button === 3 || e.button === 4) cancel(e);
    }

    function wheel(e) {
      if (e.ctrlKey || e.metaKey) cancel(e);
    }

    var active = false;
    function setBlocked(value) {
      if (active === value) return;
      active = value;
      var listen = value ? 'addEventListener' : 'removeEventListener';
      var options = { capture: true, passive: false };
      ['keydown', 'keyup'].forEach(function(type) { window[listen](type, key, options); });
      ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'auxclick', 'click'].forEach(function(type) {
        window[listen](type, button, options);
      });
      window[listen]('wheel', wheel, options);
      // Live updates must reach an already loaded cross-origin game frame.
      for (var i = 0; i < window.frames.length; i++) {
        try { window.frames[i].postMessage({ __kcWebShortcutsBlocked: value }, '*'); } catch (_) {}
      }
    }
    if (window !== window.top) {
      window.addEventListener('message', function(e) {
        if (e.source !== window.parent || !e.data || typeof e.data.__kcWebShortcutsBlocked !== 'boolean') return;
        e.stopImmediatePropagation();
        setBlocked(e.data.__kcWebShortcutsBlocked);
      }, true);
    }
    window.__kcSetWebShortcutsBlocked = setBlocked;
    setBlocked(enabled);
  })(${blocked ? 'true' : 'false'});`;
}
