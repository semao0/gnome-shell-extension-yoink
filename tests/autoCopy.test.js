// SPDX-License-Identifier: GPL-2.0-or-later
import {AutoCopy} from '../lib/autoCopy.js';
import {assertEqual, finish, wait} from './helpers.js';

// Run after the 150 ms selection timer, including its promise callbacks.
function waitForSelectionToSettle() {
    return wait(200);
}

const writes = [];
const clipboard = {
    readPrimary: async () => 'selection',
    readClipboard: async () => 'original',
    writeClipboard: text => writes.push(text),
};
const copy = new AutoCopy(clipboard);

copy.selectionChanged(true);
copy.cancel();
await waitForSelectionToSettle();
assertEqual(writes, [], 'manual copy wins while the selection settles');

copy.selectionChanged(true);
copy.selectionChanged(false);
await waitForSelectionToSettle();
assertEqual(writes, [], 'the next selection does not inherit Shift');

let finishRead;
clipboard.readClipboard = () => new Promise(resolve => finishRead = resolve);
copy.selectionChanged(true);
await waitForSelectionToSettle();
copy.cancel();
finishRead('original');
await wait();
assertEqual(writes, [], 'manual copy wins during the clipboard read');

clipboard.readClipboard = async () => 'selection';
copy.selectionChanged(true);
await waitForSelectionToSettle();
assertEqual(writes, [], 'matching clipboard content keeps its original formats');

clipboard.readClipboard = async () => 'original';
const readPrimary = clipboard.readPrimary;
clipboard.readPrimary = () => new Promise(resolve => finishRead = resolve);
copy.selectionChanged(true);
await waitForSelectionToSettle();
clipboard.readPrimary = readPrimary;
copy.selectionChanged(true);
finishRead('stale');
await waitForSelectionToSettle();
assertEqual(writes, ['selection'], 'only the latest Shift selection is copied');

finish();
