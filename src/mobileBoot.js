// Mobile controls bootstrap - works alongside stock main.js
import { MobileControls } from './ui/mobileControls.js';

function tryHook() {
  const G = window.G;
  if (!G || !G.input) { requestAnimationFrame(tryHook); return; }
  if (G.mobileCtl) return;
  const input = G.input;
  const mobileCtl = new MobileControls(input, {
    onEvent: (act) => {
      if (act === 'pause') document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
      if (act === 'help') document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyH', key: 'h', bubbles: true }));
      if (act === 'ground') document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyY', key: 'y', bubbles: true }));
      if (act === 'atc') document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyT', key: 't', bubbles: true }));
    },
    onToggle: (on) => {
      if (G.say && G.started) G.say(on ? 'Mobile controls on. Tap 📱 for desktop mode.' : 'Desktop controls on.', 'pilot');
    },
  });
  G.mobileCtl = mobileCtl;

  const _raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = function(cb) {
    return _raf(function(t) {
      if (G.mobileCtl && G.input && G.input.joy) G.mobileCtl.drainEvents(G.input.joy);
      const P = G.player;
      if (P && G.mobileCtl?.enabled && G.input.mobile) {
        const M = G.input.mobile;
        if (M.throttle !== undefined && P.lever) {
          if (P._mobThr === undefined || Math.abs(M.throttle - P._mobThr) > 0.005) {
            P.lever.value = M.throttle;
            P.lever.moved = true;
            P._mobThr = M.throttle;
          }
        }
      }
      if (G.started) G.mobileCtl?.showDuringFlight(true);
      else G.mobileCtl?.showDuringFlight(false);
      return cb(t);
    });
  };
  console.log('[Skyreach] Mobile controls ready');
}
tryHook();
