/* eslint-disable @typescript-eslint/no-require-imports */
/* global require */
const { contextBridge, ipcRenderer } = require('electron');

if (process.isMainFrame) {
  let manifestTimer;
  window.addEventListener('DOMContentLoaded', () => {
    new MutationObserver((records) => {
      if (!records.some(record => record.target instanceof HTMLLinkElement ||
        [...record.addedNodes, ...record.removedNodes].some(node => node instanceof Element &&
          (node.matches('link[rel~="manifest"]') || node.querySelector('link[rel~="manifest"]'))))) return;
      clearTimeout(manifestTimer);
      manifestTimer = setTimeout(() => ipcRenderer.send('web-app-manifest-changed'), 250);
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['href', 'rel', 'crossorigin'] });
  }, { once: true });
}

if (process.isMainFrame) {
  let blocked = new Set();
  ipcRenderer.on('mira-content-blocked', (_event, url) => {
    if (!blocked.size) requestAnimationFrame(() => {
      const urls = blocked;
      blocked = new Set();
      for (const element of document.querySelectorAll('iframe[src], img[src]')) {
        if (urls.has(element.src) || urls.has(element.currentSrc))
          element.style.setProperty('display', 'none', 'important');
      }
    });
    blocked.add(url);
  });
}

if (process.argv.includes('--mira-web-app')) {
  contextBridge.executeInMainWorld({ func: () => {
    const matchMedia = window.matchMedia.bind(window);
    window.matchMedia = (query) => {
      const result = matchMedia(query);
      const displayMode = String(query).match(/^\(\s*display-mode\s*:\s*(standalone|browser)\s*\)$/i)?.[1]?.toLowerCase();
      if (displayMode) Object.defineProperty(result, 'matches', { value: displayMode === 'standalone' });
      return result;
    };
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
  } });
}

// Only these narrowly scoped operations are available to untrusted site scripts.
contextBridge.exposeInMainWorld('__miraInteractionBridge', {
  dialog: (data) => ipcRenderer.sendSync('webview-site-dialog-sync', data),
  passkey: (data) => ipcRenderer.invoke('webview-passkey-request', data),
  cancelPasskey: (id) => ipcRenderer.send('webview-passkey-cancel', id),
});
contextBridge.executeInMainWorld({ func: () => {
  const bridge = window.__miraInteractionBridge;
  let suspensionProbe = false;
  const text = (value) => value == null ? '' : String(value);
  window.alert = (message = '') => { if (!suspensionProbe) bridge.dialog({ type: 'alert', message: text(message) }); };
  window.confirm = (message = '') => !suspensionProbe && bridge.dialog({ type: 'confirm', message: text(message) }) === true;
  window.prompt = (message = '', value = '') => suspensionProbe ? null : bridge.dialog({ type: 'prompt', message: text(message), defaultValue: text(value) });

  const add = EventTarget.prototype.addEventListener;
  const remove = EventTarget.prototype.removeEventListener;
  const prevent = Event.prototype.preventDefault;
  const nativeReturnValue = Object.getOwnPropertyDescriptor(BeforeUnloadEvent.prototype, 'returnValue');
  const onUnload = Object.getOwnPropertyDescriptor(window, 'onbeforeunload');
  const states = new WeakMap();
  let allowNext = false;
  let propertyHandler = null;
  const unloadListeners = new Map();
  const usesCapture = (options) => typeof options === 'boolean' ? options : options?.capture === true;
  const initialize = (event) => {
    if (event.isTrusted && allowNext) {
      allowNext = false;
      event.stopImmediatePropagation();
      return;
    }
    const state = { requested: false, accepted: true, finished: false, value: '', probe: suspensionProbe };
    states.set(event, state);
    Object.defineProperties(event, {
      preventDefault: { value: () => { state.requested = true; } },
      returnValue: { get: () => state.value, set: (value) => { state.value = text(value); } },
    });
  };
  const finish = (event) => {
    const state = states.get(event);
    if (!state) return;
    state.finished = true;
    if (event.defaultPrevented) state.requested = true;
    if (!state.requested && !state.value) return;
    if (state.probe) return;
    state.accepted = bridge.dialog({ type: 'beforeunload', trusted: event.isTrusted }) === true;
    if (!state.accepted) {
      prevent.call(event);
      if (event.isTrusted) nativeReturnValue?.set?.call(event, '');
    }
  };
  const moveFinishLast = () => {
    remove.call(window, 'beforeunload', finish);
    add.call(window, 'beforeunload', finish);
  };
  add.call(window, 'beforeunload', initialize, true);
  moveFinishLast();
  EventTarget.prototype.addEventListener = function (type, listener, options) {
    const result = add.call(this, type, listener, options);
    if (this === window && type === 'beforeunload') {
      if (listener) {
        const captures = unloadListeners.get(listener) ?? new Set();
        captures.add(usesCapture(options));
        unloadListeners.set(listener, captures);
      }
      moveFinishLast();
    }
    return result;
  };
  EventTarget.prototype.removeEventListener = function (type, listener, options) {
    const result = remove.call(this, type, listener, options);
    if (this === window && type === 'beforeunload') {
      const captures = unloadListeners.get(listener);
      captures?.delete(usesCapture(options));
      if (captures?.size === 0) unloadListeners.delete(listener);
    }
    return result;
  };
  if (onUnload?.set) {
    Object.defineProperty(window, 'onbeforeunload', {
      configurable: true, enumerable: true,
      get: () => propertyHandler,
      set: (handler) => {
        propertyHandler = typeof handler === 'function' ? handler : null;
        onUnload.set.call(window, propertyHandler ? function (event) {
          const value = propertyHandler?.call(window, event);
          // A handler return cancels even for '', unlike assigning an empty returnValue.
          if (value != null) {
            event.preventDefault();
            event.returnValue = value;
          }
        } : null);
        moveFinishLast();
      },
    });
  }
  Object.defineProperty(window, '__miraSiteInteractions', { value: Object.freeze({
    hasBeforeUnloadHandlers: () => !!propertyHandler || unloadListeners.size > 0,
    wouldPreventUnload: () => {
      if (!propertyHandler && unloadListeners.size === 0) return false;
      suspensionProbe = true;
      try {
        const event = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(event);
        const state = states.get(event);
        return state ? state.requested || !!state.value || event.defaultPrevented : true;
      } finally { suspensionProbe = false; }
    },
    checkBeforeUnload: () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      const state = states.get(event);
      if (state && !state.finished) finish(event);
      return state ? state.accepted : !event.defaultPrevented;
    },
    allowNextUnload: () => { allowNext = true; },
  }) });

  // Only send the fields used by the phone transport. USB and other requests
  // stay on the original Chromium API, with their full set of options.
  // Copy the exact BufferSource slice before it crosses the isolated-world
  // bridge. Nested typed arrays can otherwise lose their byte representation.
  const bytes = value => {
    if (value == null) throw new TypeError('Expected a BufferSource');
    const view = ArrayBuffer.isView(value)
      ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : new Uint8Array(value);
    return view.toBase64({alphabet:'base64url', omitPadding:true});
  };
  const phoneOptions = (method, options) => {
    if (options.mediation === 'silent') return;
    const pk = options.publicKey;
    const create = method === 'create';
    // A legacy AppID hint is only relevant to U2F. Phone assertions always
    // use the validated WebAuthn RP ID. Leave operations requiring additional
    // authenticator outputs or writes with Chromium.
    const ext = pk.extensions ?? {};
    if (ext.payment?.isPayment || ext.largeBlob?.write || ext.largeBlob?.support === 'required' ||
        ext.enforceCredentialProtectionPolicy || ext.credBlob || ext.getCredBlob) return;
    // A site can request optional PRF output during sign-in. Our hybrid
    // transport doesn't implement PRF, so omit its inputs and results. Never
    // synthesize extension output. USB still receives the complete options.
    if (create && (ext.prf?.eval || ext.prf?.evalByCredential || ext.hmacGetSecret)) return;
    if (create && pk.authenticatorSelection?.authenticatorAttachment === 'platform') return;
    if (create && pk.pubKeyCredParams?.length &&
        !pk.pubKeyCredParams.some(p => p.type === 'public-key' && p.alg === -7)) return;
    const list = (create ? pk.excludeCredentials : pk.allowCredentials) ?? [];
    if (list.some(c => c.type !== 'public-key')) return;
    return {
      challenge: bytes(pk.challenge), rpId: create ? pk.rp?.id : pk.rpId,
      ids: list.map(c => bytes(c.id)), rpName: pk.rp?.name,
      name: pk.user?.name, displayName: pk.user?.displayName,
      userId: create ? bytes(pk.user?.id) : undefined,
    };
  };
  const phoneCredential = (result, options) => {
    const decode = value => Uint8Array.fromBase64(value, {alphabet:'base64url'}).buffer;
    const data = result.response;
    const create = !!data.attestationObject;
    const response = Object.create(create ? AuthenticatorAttestationResponse.prototype : AuthenticatorAssertionResponse.prototype);
    const define = (obj, fields) => {
      for (const [key, value] of Object.entries(fields)) Object.defineProperty(obj, key, {value, enumerable:true});
    };
    define(response, {clientDataJSON: decode(data.clientDataJSON)});
    define(response, create ? {
      attestationObject: decode(data.attestationObject), getTransports: () => ['hybrid'],
      getAuthenticatorData: () => decode(data.authenticatorData),
      getPublicKey: () => decode(data.publicKey), getPublicKeyAlgorithm: () => data.publicKeyAlgorithm,
    } : {
      authenticatorData: decode(data.authenticatorData), signature: decode(data.signature),
      userHandle: data.userHandle ? decode(data.userHandle) : null,
    });
    const extensions = () => {
      const inputs = options.publicKey.extensions;
      if (!create && inputs?.appid) return {appid:false};
      return create && inputs?.credProps ? {credProps:{rk:true}} : {};
    };
    const credential = Object.create(PublicKeyCredential.prototype);
    const fields = {id:result.id, type:'public-key', authenticatorAttachment:'cross-platform'};
    define(credential, {...fields, rawId:decode(result.id), response, getClientExtensionResults:extensions,
      toJSON: () => ({...fields, rawId:result.id, response:data, clientExtensionResults:extensions()})});
    return credential;
  };
  const credentials = navigator.credentials;
  if (!credentials) return;
  for (const method of ['get', 'create']) {
    const original = credentials[method].bind(credentials);
    credentials[method] = async (options) => {
      if (!options?.publicKey) return original(options);
      const signal = options.signal;
      if (signal?.aborted) throw new DOMException('The request was aborted.', 'AbortError');
      const clientId = crypto.randomUUID();
      let aborted = false;
      const abort = () => { aborted = true; bridge.cancelPasskey(clientId); };
      signal?.addEventListener('abort', abort, { once: true });
      let approved;
      let phone;
      try { phone = phoneOptions(method, options); } catch { /* Leave unsupported options to Chromium. */ }
      try { approved = await bridge.passkey({ clientId, intent: method, phone }); }
      finally { signal?.removeEventListener('abort', abort); }
      if (aborted || signal?.aborted) throw new DOMException('The request was aborted.', 'AbortError');
      if (!approved) throw new DOMException('The passkey request was dismissed.', 'NotAllowedError');
      if (typeof approved === 'object') return phoneCredential(approved, options);
      return original(method === 'get' && options.mediation === 'conditional'
        ? { ...options, mediation: 'optional' } : options);
    };
  }
} });

// Observe page-owned device connections without opening or granting a device ourselves.
contextBridge.exposeInMainWorld('__miraDeviceBridge', {
  update: (data) => ipcRenderer.send('device-connection-update', data),
});
contextBridge.executeInMainWorld({ func: () => {
  const bridge = window.__miraDeviceBridge;
  const ids = new WeakMap();
  const connected = new Map();
  const nameFor = (device, kind) => {
    if (device.productName || device.name || device.device?.name) return device.productName || device.name || device.device.name;
    if (kind === 'serial') {
      const info = device.getInfo?.() ?? {};
      const vendor = info.usbVendorId?.toString(16).padStart(4, '0');
      const product = info.usbProductId?.toString(16).padStart(4, '0');
      return vendor ? `Serial device (${vendor}:${product ?? '0000'})` : 'Serial device';
    }
    return kind === 'bluetooth' ? 'Bluetooth device' : kind === 'hid' ? 'HID device' : 'USB device';
  };
  const report = (device, kind, active) => {
    let id = ids.get(device);
    if (!id) { if (!active) return; id = crypto.randomUUID(); ids.set(device, id); }
    if (active) connected.set(id, { device, kind });
    else connected.delete(id);
    bridge.update({ id, kind, name: nameFor(device, kind), connected: active });
  };
  const wrap = (prototype, method, kind, active, sync = false) => {
    const original = prototype?.[method];
    if (typeof original !== 'function') return;
    prototype[method] = sync ? function (...args) {
      const result = original.apply(this, args);
      report(this, kind, active);
      return result;
    } : async function (...args) {
      const result = await original.apply(this, args);
      report(this, kind, active);
      if (kind === 'bluetooth' && active) {
        this.device?.addEventListener('gattserverdisconnected', () => report(this, kind, false), { once: true });
      }
      return result;
    };
  };
  for (const [type, kind] of [['USBDevice', 'usb'], ['HIDDevice', 'hid'], ['SerialPort', 'serial']]) {
    const prototype = window[type]?.prototype;
    wrap(prototype, 'open', kind, true);
    wrap(prototype, 'close', kind, false);
    wrap(prototype, 'forget', kind, false);
  }
  wrap(window.BluetoothRemoteGATTServer?.prototype, 'connect', 'bluetooth', true);
  wrap(window.BluetoothRemoteGATTServer?.prototype, 'disconnect', 'bluetooth', false, true);
  for (const kind of ['usb', 'hid', 'serial']) {
    navigator[kind]?.addEventListener('disconnect', (event) => report(event.device ?? event.port ?? event.target, kind, false));
  }
  Object.defineProperty(window, '__miraDevices', { value: Object.freeze({
    disconnect: async (id) => {
      const entry = connected.get(id);
      if (!entry) return false;
      try {
        if (entry.kind === 'bluetooth') entry.device.disconnect();
        else await entry.device.close();
        return true;
      } catch { return false; }
    },
  }) });
} });

// Consume Ctrl+wheel before Chromium's default page/UI zoom handling.
let zoomWheelDelta = 0;
let lastZoomWheelAt = 0;
window.addEventListener('wheel', (event) => {
  if (!event.ctrlKey || !event.isTrusted || !event.deltaY) return;
  event.preventDefault();
  const now = performance.now();
  const delta = event.deltaY * (event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 120 : 1);
  if (now - lastZoomWheelAt > 200 || Math.sign(zoomWheelDelta) !== Math.sign(delta)) zoomWheelDelta = 0;
  lastZoomWheelAt = now;
  zoomWheelDelta += delta;
  if (Math.abs(zoomWheelDelta) < 40) return;
  ipcRenderer.send('page-zoom-wheel', zoomWheelDelta < 0 ? 'in' : 'out');
  zoomWheelDelta = 0;
}, { capture: true, passive: false });
window.addEventListener('pointerdown', (event) => {
  if (event.isTrusted) ipcRenderer.send('page-zoom-dismiss');
}, { capture: true });
