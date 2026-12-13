// Mobile controls bootstrap - works with restored main.js.
import { MobileControls } from './ui/mobileControls.js';

function key(code, key, mods = {}) {
  document.dispatchEvent(new KeyboardEvent('keydown', {
    code, key, bubbles: true, cancelable: true,
    shiftKey: !!mods.shift, ctrlKey: !!mods.ctrl, altKey: !!mods.alt,
  }));
  // also keyup so holds don't stick for one-shot keys
  setTimeout(() => {
    document.dispatchEvent(new KeyboardEvent('keyup', {
      code, key, bubbles: true, cancelable: true,
      shiftKey: !!mods.shift, ctrlKey: !!mods.ctrl, altKey: !!mods.alt,
    }));
  }, 40);
}

function tryHook() {
  const G = window.G;
  if (!G || !G.input) { requestAnimationFrame(tryHook); return; }
  if (G.mobileCtl) return;

  const input = G.input;
  const mobileCtl = new MobileControls(input, {
    onEvent: (act) => {
      // Prefer keyboard paths the stock main already handles reliably
      switch (act) {
        case 'pause': key('Escape', 'Escape'); break;
        case 'help': key('KeyH', 'h'); break;
        case 'ground': key('KeyY', 'y'); break;
        case 'atc': key('KeyT', 't'); break;
        case 'gear': key('KeyG', 'g'); break;
        case 'flapsDn': key('BracketRight', ']'); break;
        case 'flapsUp': key('BracketLeft', '['); break;
        case 'spdbrk': key('Slash', '/'); break;
        case 'armSpl': key('Slash', '/', { shift: true }); break;
        case 'park': key('KeyP', 'p'); break;
        case 'apToggle': key('KeyZ', 'z'); break;
        case 'atToggle': key('KeyZ', 'z', { shift: true }); break;
        case 'apDisc': key('KeyZ', 'z'); break;
        case 'view': key('KeyC', 'c'); break;
        case 'toga': key('Home', 'Home'); break;
        default: break;
      }
    },
    onToggle: (on) => {
      if (G.say && G.started) {
        G.say(on ? 'Mobile controls on. Tap 📱 for desktop mode.' : 'Desktop controls on.', 'pilot');
      }
    },
  });
  G.mobileCtl = mobileCtl;

  // Axes + holds must be applied AFTER stock joy.update (which clears events/held).
  const origUpdate = input.update.bind(input);
  input.update = function (dt) {
    const ax = origUpdate(dt);
    if (mobileCtl.enabled && input.mobile) {
      const M = input.mobile;
      if (Math.abs(M.pitch) > 0.01) ax.pitch = M.pitch;
      if (Math.abs(M.roll) > 0.01) ax.roll = M.roll;
      if (Math.abs(M.yaw) > 0.01) ax.yaw = M.yaw;
      // holds for brakes / reverse / trim / look
      if (input.joy) {
        if (M.brakes) input.joy.held.brakes = true;
        if (M.reverse) input.joy.held.reverse = true;
        if (M.trimUp) input.joy.held.trimUp = true;
        if (M.trimDn) input.joy.held.trimDn = true;
        if (M.lookL) input.joy.held.lookL = true;
        if (M.lookR) input.joy.held.lookR = true;
        if (M.lookU) input.joy.held.lookU = true;
        if (M.lookD) input.joy.held.lookD = true;
      }
    }
    return ax;
  };

  const _raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = function (cb) {
    return _raf(function (t) {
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
