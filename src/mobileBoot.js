// Mobile controls bootstrap - works with restored main.js (loaded from last good commit).
import { MobileControls } from './ui/mobileControls.js';

function tryHook() {
  const G = window.G;
  if (!G || !G.input) { requestAnimationFrame(tryHook); return; }
  if (G.mobileCtl) return;

  const input = G.input;
  const mobileCtl = new MobileControls(input, {
    onEvent: (act) => {
      // Synthesize keyboard events for actions the stock main already handles
      const map = {
        pause: { code: 'Escape', key: 'Escape' },
        help: { code: 'KeyH', key: 'h' },
        ground: { code: 'KeyY', key: 'y' },
        atc: { code: 'KeyT', key: 't' },
      };
      const k = map[act];
      if (k) document.dispatchEvent(new KeyboardEvent('keydown', { ...k, bubbles: true }));
    },
    onToggle: (on) => {
      if (G.say && G.started) {
        G.say(on ? 'Mobile controls on. Tap 📱 for desktop mode.' : 'Desktop controls on.', 'pilot');
      }
    },
  });
  G.mobileCtl = mobileCtl;

  // Stock input.js does not know about mobile sticks; wrap update so axes still drive the aircraft.
  const origUpdate = input.update.bind(input);
  input.update = function (dt) {
    const ax = origUpdate(dt);
    if (mobileCtl.enabled && input.mobile) {
      const M = input.mobile;
      if (Math.abs(M.pitch) > 0.01) ax.pitch = M.pitch;
      if (Math.abs(M.roll) > 0.01) ax.roll = M.roll;
      if (Math.abs(M.yaw) > 0.01) ax.yaw = M.yaw;
    }
    return ax;
  };

  const _raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = function (cb) {
    return _raf(function (t) {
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
