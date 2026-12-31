// Import first. Keeps test windows invisible and away from the user's desktop, focus and Dock.
// Set MIRA_TEST_FOREGROUND=1 to watch a run.
import { app, BrowserWindow, Menu } from 'electron';

if (process.env.MIRA_TEST_FOREGROUND !== '1') {
  if (process.platform === 'darwin') app.setActivationPolicy('accessory');
  // Covered or transparent windows must keep rendering and running timers.
  app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');

  // Only one app can own real focus, so track which test window would have it.
  let focused: BrowserWindow | null = null;
  const proto = BrowserWindow.prototype;
  const { showInactive, show } = proto;
  // Transparent windows would otherwise still show an outline and appear in Mission Control.
  const conceal = (win: BrowserWindow) => {
    win.setOpacity(0);
    win.setHasShadow(false);
    win.setIgnoreMouseEvents(true);
    if (process.platform === 'darwin') win.setHiddenInMissionControl(true);
  };
  // Let pages use :focus and focus events without real system focus. This also makes
  // pages count as visible, so only suites that test focus ask for it.
  const emulateFocus = (win: BrowserWindow) => {
    if (process.env.MIRA_TEST_PAGE_FOCUS !== '1') return;
    const { debugger: client } = win.webContents;
    try {
      if (!client.isAttached()) client.attach();
      void client.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => undefined);
    } catch { /* Another client may own the debugger. */ }
  };
  const focus = (win: BrowserWindow) => {
    if (win.isDestroyed()) return;
    emulateFocus(win);
    if (focused === win) return;
    const previous = focused;
    focused = win;
    if (previous && !previous.isDestroyed()) previous.emit('blur', { preventDefault() {} });
    win.emit('focus', { preventDefault() {} });
  };
  proto.showInactive = function () {
    conceal(this);
    showInactive.call(this);
  };
  proto.show = function () {
    if (process.platform === 'darwin' || process.platform === 'win32') this.showInactive();
    else show.call(this);
    focus(this);
  };
  proto.focus = function () { focus(this); };
  proto.isFocused = function () { return focused === this; };
  BrowserWindow.getFocusedWindow = () => focused && !focused.isDestroyed() ? focused : null;
  app.focus = () => {};
  // On macOS, focusing web contents and restoring from the Dock both activate the app.
  const minimized = new WeakSet<BrowserWindow>();
  proto.isMinimized = function () { return minimized.has(this); };
  proto.minimize = function () {
    if (minimized.has(this)) return;
    minimized.add(this);
    if (focused === this) { focused = null; this.emit('blur', { preventDefault() {} }); }
    this.emit('minimize', { preventDefault() {} });
  };
  proto.restore = function () {
    if (!minimized.delete(this)) return;
    this.emit('restore', { preventDefault() {} });
    focus(this);
  };
  app.on('web-contents-created', (_event, contents) => {
    contents.focus = () => {
      const win = BrowserWindow.fromWebContents(contents);
      if (win) focus(win);
    };
  });
  app.on('browser-window-created', (_event, win) => {
    conceal(win);
    win.on('closed', () => { if (focused === win) focused = null; });
  });

  // Native menus grab the pointer and keyboard of the whole system.
  const callbacks = new WeakMap<Menu, (() => void) | undefined>();
  Menu.prototype.popup = function (options = {}) { callbacks.set(this, options.callback); };
  Menu.prototype.closePopup = function () {
    const callback = callbacks.get(this);
    callbacks.delete(this);
    callback?.();
  };
}
