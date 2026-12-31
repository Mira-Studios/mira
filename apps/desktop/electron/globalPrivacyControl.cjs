/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, Navigator */
// Registered only while the setting is on. Pages read this next to the Sec-GPC header.
const { contextBridge } = require('electron');
contextBridge.executeInMainWorld({
  func: () => {
    Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', {
      get: () => true, configurable: true, enumerable: true,
    });
  },
});
