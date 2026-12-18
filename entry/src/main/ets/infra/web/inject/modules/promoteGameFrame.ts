export const promoteGameFrameSnippet: string = `
(function(){
  var __safe = (typeof window.__safeInject === 'function')
    ? window.__safeInject
    : function(_tag, fn){ try { fn(); } catch (e) {} };

  function absUrl(u){
    if (!u) return '';
    try {
      if (/^https?:\\/\\//i.test(u)) return u;
      if (/^\\/\\//.test(u)) return (location.protocol || 'https:') + u;
      return u;
    } catch (e) { return u; }
  }
  function inShell(){ try { return /^https?:\\/\\/play\\.games\\.dmm\\.com\\/game\\/kancolle/i.test(String(location.href||'')); } catch(e){ return false; } }
  function isGadget(url){
    return /^https?:\\/\\/osapi\\.(?:games\\.)?dmm\\.com\\/gadgets\\/ifr(?:[?#]|$)/i.test(url);
  }
  function inKcs2Top(){ return window === window.top && /^\\/kcs2\\//i.test(location.pathname); }
  function hasManualReloadMarker(){
    try {
      return /(?:^|[#&?])hmFullReload=/.test(String(location.hash||'')) ||
        /(?:^|[?&])hmFullReload=/.test(String(location.search||''));
    } catch(e) { return false; }
  }

  __safe('promoteGameFrame', function(){
    try {
      if (inKcs2Top()) return;

      var KEY='__hm_promote_last_v2';
      var manualReload=hasManualReloadMarker();
      var last=''; try {
        if (manualReload) {
          sessionStorage.removeItem(KEY);
        } else {
          last = sessionStorage.getItem(KEY)||'';
        }
      } catch(e){}

      function withManualReloadMarker(u){
        if (!u || !manualReload) return u;
        try {
          var marker='hmFullReload=' + Date.now();
          var hashIdx=u.indexOf('#');
          if (hashIdx >= 0) {
            var before=u.slice(0, hashIdx);
            var hash=u.slice(hashIdx + 1);
            if (/(?:^|&)hmFullReload=/.test(hash)) return u;
            return before + '#' + (hash ? hash + '&' + marker : marker);
          }
          return u + '#' + marker;
        } catch(e) { return u; }
      }

      function pickTarget(){
        // Both DMM gadget hosts embed the game alongside a separate news frame.
        var gadget = isGadget(location.href);
        var frames = document.getElementsByTagName('iframe');
        for (var i=0;i<frames.length;i++){
          var u = absUrl(frames[i].getAttribute('src') || frames[i].src || '');
          if (gadget) {
            if (/^https?:\\/\\/[a-z0-9-]+\\.kancolle-server\\.com\\/kcs2\\//i.test(u)) {
              return { target: withManualReloadMarker(u), reason: 'kcs2@gadgets' };
            }
          } else if (isGadget(u)) {
            return { target: withManualReloadMarker(u), reason: inShell() ? 'gadgets@play' : 'gadgets@fallback' };
          }
        }
        return null;
      }

      var decided=false;
      function navigate(t){
        if (!t || decided) return;
        if (!manualReload && last === t.target) return;
        decided=true;
        try { sessionStorage.setItem(KEY, t.target); } catch(e){}
        try { console.log('[promote] navigating to ' + t.reason); } catch(_) {}
        location.href = t.target;
      }
      function maybe(){ if (!decided){ var t = pickTarget(); if (t) navigate(t); } }

      setTimeout(maybe, 0);
      try { document.addEventListener('DOMContentLoaded', maybe, { once: true }); } catch(_) {}
      try { window.addEventListener('load', maybe, { once: true }); } catch(_) {}

      try {
        var obs = new MutationObserver(function(muts){
          if (decided) return;
          for (var i=0;i<muts.length;i++){
            var m = muts[i];
            if (m.type==='childList' || (m.type==='attributes' && m.attributeName==='src')) { maybe(); break; }
          }
        });
        obs.observe(document.documentElement || document.body, { childList:true, subtree:true, attributes:true, attributeFilter:['src'] });
      } catch (e) {}

      var tries=0;
      var tm = setInterval(function(){
        if (decided) { clearInterval(tm); return; }
        tries++; if (tries>40) { clearInterval(tm); try { console.log('[promote] give up (timeout)'); } catch(_) {} return; }
        maybe();
      }, 500);

      try { console.log('[promote] armed'); } catch(e){}
    } catch (e) {
      try { console.warn('[promote] failed', e); } catch(_) {}
    }
  });

  try { console.log('[promote] boot'); } catch(e){}
})();
`;
