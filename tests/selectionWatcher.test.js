// SPDX-License-Identifier: GPL-2.0-or-later
import {SelectionWatcher} from '../lib/selectionWatcher.js';
import {ROOT, assertEqual, finish, makeSettings, wait} from './helpers.js';

const settings = makeSettings(`${ROOT}/schemas`, 'org.gnome.shell.extensions.yoink');
const history = [];
const watcher = new SelectionWatcher(settings, text => history.push(text));
const selectionType = {SELECTION_PRIMARY: 1, SELECTION_CLIPBOARD: 2};
const clipboardType = {PRIMARY: 'primary', CLIPBOARD: 'clipboard'};
const data = {primary: 'selection', clipboard: 'original'};
const formats = {primary: ['text/plain'], clipboard: ['text/plain']};
let ownerChanged;
let shift = true;
const reads = [];
let pausePrimary = false;
let resumePrimary;
const shell = {
    selectionType,
    clipboardType,
    selection: {
        connect(signal, handler) {
            if (signal === 'owner-changed')
                ownerChanged = handler;
            return 1;
        },
        disconnect() {
            ownerChanged = null;
        },
    },
    clipboard: {
        get_mimetypes: type => formats[type],
        get_text(type, callback) {
            reads.push(type);
            const text = data[type];
            if (pausePrimary && type === clipboardType.PRIMARY)
                resumePrimary = () => callback(this, text);
            else
                callback(this, text);
        },
        set_text(type, text) {
            data[type] = text;
            formats[type] = ['text/plain'];
            ownerChanged(shell.selection, selectionType.SELECTION_CLIPBOARD, {});
        },
    },
    modifiersHeld: names => names.every(name => name === 'shift' && shift),
};

function select() {
    ownerChanged(shell.selection, selectionType.SELECTION_PRIMARY, {});
}

// Allow the 150 ms settle timer and its pending promise callbacks to run.
const settle = () => wait(200);
watcher.enable(shell);

select();
data.clipboard = 'manual';
ownerChanged(shell.selection, selectionType.SELECTION_CLIPBOARD, {});
await settle();
assertEqual(data.clipboard, 'manual', 'a clipboard owner change supersedes the selection');
assertEqual(history, ['manual'], 'manual copy still reaches history');

const protectedText = ['text/plain', 'x-kde-passwordManagerHint'];
data.clipboard = data.primary;
formats.clipboard = protectedText;
reads.length = 0;
ownerChanged(shell.selection, selectionType.SELECTION_CLIPBOARD, {});
await wait();
assertEqual(reads, [], 'history never reads a protected clipboard');
select();
await settle();
assertEqual(formats.clipboard, protectedText, 'equal text keeps the password manager hint');
assertEqual(history, ['manual'], 'protected text stays out of history');

formats.primary = protectedText;
formats.clipboard = ['text/plain'];
data.clipboard = 'original';
reads.length = 0;
select();
await settle();
assertEqual(reads, [], 'protected selections are not read');
assertEqual(data.clipboard, 'original', 'protected selections are not copied');

formats.primary = ['text/plain'];
pausePrimary = true;
select();
await settle();
data.clipboard = 'newer';
ownerChanged(shell.selection, selectionType.SELECTION_CLIPBOARD, {});
reads.length = 0;
resumePrimary();
await wait();
assertEqual(reads, [], 'cancelled primary read never requests clipboard contents');
assertEqual(data.clipboard, 'newer', 'manual copy wins during primary read');
pausePrimary = false;

select();
ownerChanged(shell.selection, selectionType.SELECTION_PRIMARY, null);
await settle();
assertEqual(data.clipboard, 'newer', 'clearing the selection cancels the pending copy');

select();
settings.set_boolean('copy-on-select', false);
await settle();
assertEqual(data.clipboard, 'newer', 'turning off auto-copy cancels the pending copy');
settings.set_boolean('copy-on-select', true);

select();
settings.set_strv('copy-modifiers', ['ctrl']);
await settle();
assertEqual(data.clipboard, 'newer', 'changing modifiers cancels the pending copy');
settings.reset('copy-modifiers');

select();
shift = false;
await settle();
assertEqual(data.clipboard, 'selection', 'Shift can be released while the timer runs');

shift = true;
data.primary = 'after disable';
select();
watcher.disable();
await settle();
assertEqual(data.clipboard, 'selection', 'disabling the extension cancels the pending copy');
finish();
