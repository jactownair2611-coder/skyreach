// Mobile controls bootstrap - works with restored main.js.
import { MobileControls } from './ui/mobileControls.js';

function key(code, keyName, mods = {}) {
  document.dispatchEvent(new KeyboardEvent('keydown', {
    code, key: keyName, bubbles: true, cancelable: true,
    shiftKey: !!mods.shift, ctrlKey: !!mods.ctrl, altKey: !!mods.alt,
  }));
  setTimeout(() => {
    document.dispatchEvent(new KeyboardEvent('keyup', {
      code, key: keyName, bubbles: true, cancelable: true,
      shiftKey: !!mods.shift, ctrlKey: !!mods.ctrl, altKey: !!mods.alt,
    }));
  }, 40);
}

function ensurePanelClose(panelId, closeFn) {
  const panel = document.getElementById(panelId);
  if (!panel || panel.querySelector('.mctl-panel-close')) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'mctl-panel-close';
  btn.setAttribute('aria-label', 'Close');
  btn.textContent = '✕ Close';
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    closeFn();
  });
  const title = panel.querySelector('.ptitle');
  if (title) {
    title.style.display = 'flex';
    title.style.alignItems = 'center';
    title.style.justifyContent = 'space-between';
    title.style.gap = '8px';
    title.appendChild(btn);
  } else {
    panel.insertBefore(btn, panel.firstChild);
  }
}

function installPanelCloses() {
  const G = window.G;
  ensurePanelClose('atcPanel', () => {
    if (G.atc?.closePanel) G.atc.closePanel();
    else document.getElementById('atcPanel')?.classList.add('hidden');
  });
  ensurePanelClose('groundPanel', () => {
    if (G.ground?.closePanel) G.ground.closePanel();
    else document.getElementById('groundPanel')?.classList.add('hidden');
  });
  ensurePanelClose('helpPanel', () => {
    document.getElementById('helpPanel')?.classList.add('hidden');
  });
}

function tryHook() {
  const G = window.G;
  if (!G || !G.input) { requestAnimationFrame(tryHook); return; }
  if (G.mobileCtl) return;

  // Keep trying until panels exist in the DOM (they are in index.html already)
  installPanelCloses();

  const input = G.input;
  const mobileCtl = new MobileControls(input, {
    onEvent: (act) => {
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
        case 'aiNext': key('KeyB', 'b'); break;
        case 'aiBack': key('KeyB', 'b', { shift: true }); break;
        default: break;
      }
    },
    onToggle: (on) => {
      if (G.say && G.started) {
        G.say(on ? 'Mobile controls on. Drag center of screen to look around.' : 'Desktop controls on.', 'pilot');
      }
    },
  });
  G.mobileCtl = mobileCtl;

  const origUpdate = input.update.bind(input);
  input.update = function (dt) {
    const ax = origUpdate(dt);
    if (mobileCtl.enabled && input.mobile) {
      const M = input.mobile;
      if (Math.abs(M.pitch) > 0.01) ax.pitch = M.pitch;
      if (Math.abs(M.roll) > 0.01) ax.roll = M.roll;
      if (Math.abs(M.yaw) > 0.01) ax.yaw = M.yaw;
      if (input.joy) {
        const H = input.joy.held;
        if (M.brakes) H.brakes = true;
        if (M.reverse) H.reverse = true;
        if (M.trimUp) H.trimUp = true;
        if (M.trimDn) H.trimDn = true;
        if (M.lookL) H.lookL = true;
        if (M.lookR) H.lookR = true;
        if (M.lookU) H.lookU = true;
        if (M.lookD) H.lookD = true;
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
