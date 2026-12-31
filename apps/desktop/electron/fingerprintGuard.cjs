/* eslint-disable @typescript-eslint/no-require-imports */
/* global window, module, process, require */
/* Runs in every frame before the page's own scripts, and is only loaded while the setting is on. */

// Fonts that come with other software and so tell computers apart. Sites can still load their own:
// these stand-ins cover a single unused character, so everything else falls through to the next font.
const FONTS = ['Adobe Caslon Pro', 'Adobe Garamond Pro', 'Agency FB', 'Aldhabi', 'Bahnschrift', 'Bauhaus 93', 'Bell MT', 'Bitstream Vera Sans',
  'Book Antiqua', 'Bookman Old Style', 'Broadway', 'Calibri', 'Calibri Light', 'Californian FB', 'Cambria', 'Cambria Math', 'Candara', 'Cascadia Code',
  'Cascadia Mono', 'Centaur', 'Century', 'Century Gothic', 'Century Schoolbook', 'Clarendon', 'Colonna MT', 'Consolas', 'Constantia',
  'Cooper Black', 'Corbel', 'DejaVu Sans', 'DejaVu Sans Mono', 'DejaVu Serif', 'Droid Sans', 'Fira Code', 'Fira Mono', 'Fira Sans', 'Franklin Gothic',
  'Franklin Gothic Medium', 'Frutiger', 'Futura Bk BT', 'Garamond', 'Gill Sans MT', 'Haettenschweiler', 'Hack', 'Helvetica LT Std', 'IBM Plex Mono',
  'Inconsolata', 'Inter', 'JetBrains Mono', 'Lato', 'Leelawadee', 'Levenim MT', 'Liberation Sans', 'Lucida Bright', 'Lucida Calligraphy', 'Lucida Fax',
  'Lucida Handwriting', 'Lucida Sans', 'Lucida Sans Typewriter', 'MS Outlook', 'MS Reference Sans Serif', 'MS UI Gothic', 'MT Extra', 
  'Meiryo UI', 'Minion Pro', 'Monotype Corsiva', 'Montserrat', 'Myriad Pro', 'Open Sans', 'Perpetua', 'Playbill', 'Pristina', 'Roboto', 'Roboto Mono',
  'Rockwell', 'SF Mono', 'SF Pro', 'SF Pro Display', 'SF Pro Text', 'Segoe Print', 'Segoe Script', 'Segoe UI Light', 'Segoe UI Variable', 'Serifa',
  'Source Code Pro', 'Source Sans Pro', 'Staccato222 BT', 'Trajan Pro', 'Tw Cen MT', 'Ubuntu', 'Ubuntu Mono', 'Univers CE 55 Medium', 'Vrinda', 'ZWAdobeF'];

function installFingerprintGuard(seed, target = window) {
  const realms = new WeakSet();
  const bit = (index) => Math.imul(index ^ seed, 0x9e3779b1) >>> 28;

  const install = (win) => {
    if (realms.has(win.Function)) return;
    realms.add(win.Function);
    /** Replaces a method or getter. A proxy still reads as built-in code. */
    const patch = (owner, name, apply) => {
      const proto = win[owner]?.prototype ?? (owner === 'window' ? win : null);
      const descriptor = proto && Object.getOwnPropertyDescriptor(proto, name);
      const kind = descriptor?.get ? 'get' : 'value';
      if (typeof descriptor?.[kind] !== 'function') return;
      const original = descriptor[kind];
      descriptor[kind] = new Proxy(original, { apply: (_, self, args) => apply(original, self, args) });
      Object.defineProperty(proto, name, descriptor);
    };
    const call = (original, self, args) => Reflect.apply(original, self, args);

    // Setting the lowest bit, instead of flipping it, keeps repeated reads and copies identical.
    const addNoise = (data) => {
      for (let i = 0; i < data.length; i += 4) {
        const noise = bit(i);
        if (noise < 2 && data[i + 3] === 255) data[i + (noise ? 1 : 2)] = (data[i + (noise ? 1 : 2)] & 254) | (bit(i + 1) & 1);
      }
    };
    const getContext = win.OffscreenCanvas?.prototype.getContext;
    const readImage = win.OffscreenCanvasRenderingContext2D?.prototype.getImageData;
    const drawImage = win.OffscreenCanvasRenderingContext2D?.prototype.drawImage;
    const writeImage = win.OffscreenCanvasRenderingContext2D?.prototype.putImageData;
    const createElement = win.document.createElement;
    /** A copy of a canvas with noise, or the canvas itself if it cannot be read. */
    const noisyCopy = (canvas, offscreen) => {
      try {
        const { width, height } = canvas;
        const buffer = new win.OffscreenCanvas(width, height);
        const context = getContext.call(buffer, '2d', { willReadFrequently: true });
        drawImage.call(context, canvas, 0, 0);
        const image = readImage.call(context, 0, 0, width, height);
        addNoise(image.data);
        writeImage.call(context, image, 0, 0);
        if (offscreen) return buffer;
        const copy = createElement.call(win.document, 'canvas');
        copy.width = width;
        copy.height = height;
        copy.getContext('2d').drawImage(buffer, 0, 0);
        return copy;
      } catch {
        return canvas;
      }
    };
    for (const name of ['toDataURL', 'toBlob']) patch('HTMLCanvasElement', name, (original, self, args) => call(original, noisyCopy(self), args));
    patch('OffscreenCanvas', 'convertToBlob', (original, self, args) => call(original, noisyCopy(self, true), args));
    for (const owner of ['CanvasRenderingContext2D', 'OffscreenCanvasRenderingContext2D']) patch(owner, 'getImageData', (original, self, args) => {
      const image = call(original, self, args);
      addNoise(image.data);
      return image;
    });

    for (const owner of ['WebGLRenderingContext', 'WebGL2RenderingContext']) {
      patch(owner, 'getParameter', (original, self, args) => {
        const value = call(original, self, args);
        if (value === null) return value;
        return args[0] === 0x9245 ? 'Google Inc.' : args[0] === 0x9246 ? 'ANGLE' : value;
      });
      patch(owner, 'readPixels', (original, self, args) => {
        call(original, self, args);
        if (args[6] instanceof win.Uint8Array) addNoise(args[6]);
      });
    }
    for (const name of ['vendor', 'architecture', 'device', 'description']) patch('GPUAdapterInfo', name, (original, self, args) => {
      call(original, self, args);
      return '';
    });

    const heard = new WeakSet();
    const quiet = 1 + (bit(1) + 1) * 1e-6;
    const alter = (buffer) => {
      if (!buffer || heard.has(buffer)) return buffer;
      heard.add(buffer);
      for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        const data = buffer.getChannelData(channel);
        for (let i = 0; i < data.length; i++) data[i] *= quiet;
      }
      return buffer;
    };
    patch('OfflineAudioContext', 'startRendering', (original, self, args) => call(original, self, args).then(alter));
    patch('OfflineAudioCompletionEvent', 'renderedBuffer', (original, self, args) => alter(call(original, self, args)));
    patch('AnalyserNode', 'getFloatFrequencyData', (original, self, args) => {
      call(original, self, args);
      for (let i = 0; i < args[0].length; i++) args[0][i] *= quiet;
    });

    // Only two sizes of computer, close enough for sites that pick a quality level.
    for (const name of ['hardwareConcurrency', 'deviceMemory']) {
      patch('Navigator', name, (original, self, args) => call(original, self, args) >= 8 ? 8 : 4);
    }
    patch('window', 'queryLocalFonts', () => win.Promise.resolve([]));

    // An empty frame has its own untouched copy of all this until its first page loads.
    for (const owner of ['HTMLIFrameElement', 'HTMLFrameElement', 'HTMLObjectElement']) for (const name of ['contentWindow', 'contentDocument']) {
      patch(owner, name, (original, self, args) => {
        const value = call(original, self, args);
        try {
          const inner = name === 'contentWindow' ? value : value?.defaultView;
          if (inner?.document) install(inner);
        } catch { /* Another site's frame, which has its own guard. */ }
        return value;
      });
    }
  };
  install(target);
}

if (typeof module !== 'undefined') module.exports = { installFingerprintGuard };
if (typeof process !== 'undefined' && process.type === 'renderer') {
  const { contextBridge, ipcRenderer, webFrame } = require('electron');
  const seed = ipcRenderer.sendSync('fingerprint-seed');
  if (seed) {
    contextBridge.executeInMainWorld({ func: installFingerprintGuard, args: [seed] });
    // The source must exist, or the real font is used after all.
    const source = ['Arial', 'Helvetica', 'Liberation Sans', 'DejaVu Sans', 'Noto Sans'].map((font) => `local("${font}")`).join();
    webFrame.insertCSS(FONTS.map((font) => `@font-face{font-family:"${font}";src:${source};unicode-range:U+10FFFF}`).join(''), { cssOrigin: 'user' });
  }
}
