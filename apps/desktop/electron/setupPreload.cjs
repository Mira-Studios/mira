/* eslint-disable @typescript-eslint/no-require-imports */
/* global require, window, document */
const { ipcRenderer } = require('electron');

window.addEventListener('DOMContentLoaded', () => {
  const byId = id => document.getElementById(id);
  for (const action of ['close', 'change', 'install']) {
    byId(action).onclick = () => ipcRenderer.send('setup-action', action);
  }
  ipcRenderer.on('setup-state', (_, state) => {
    byId('version').textContent = state.version;
    byId('close').hidden = state.busy;
    byId('options').hidden = !state.location;
    byId('working').hidden = !!state.location;
    byId('install').textContent = state.replace ? 'Update Mira' : 'Install Mira';
    byId('location').textContent = byId('location').title = state.location || '';
    byId('status').textContent = state.message || '';
    byId('hint').textContent = state.hint || '';
    const progress = document.querySelector('progress');
    progress.hidden = !state.busy;
    if (state.percent == null) progress.removeAttribute('value');
    else progress.value = state.percent;
  });
});
