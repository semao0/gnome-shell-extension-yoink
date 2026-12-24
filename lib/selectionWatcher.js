// SPDX-License-Identifier: GPL-2.0-or-later
import {AutoCopy} from './autoCopy.js';

const TEXT_MIMETYPES = [
    'text/plain;charset=utf-8',
    'UTF8_STRING',
    'text/plain',
    'STRING',
];

// KeePassXC and KDE apps mark copied passwords with this type
const SECRET_MIMETYPE = 'x-kde-passwordManagerHint';

/**
 * Copies the primary selection (what is selected with the mouse) to the
 * clipboard when the chosen modifiers are held while selecting, and
 * reports text that lands in the clipboard.
 */
export class SelectionWatcher {
    /**
     * @param {Gio.Settings} settings - the extension settings
     * @param {function(string): void} onClipboardText - called with text
     *   copied to the clipboard, except passwords
     */
    constructor(settings, onClipboardText) {
        this._settings = settings;
        this._onClipboardText = onClipboardText;
    }

    enable(shell) {
        this._shell = shell;
        const {clipboard, clipboardType} = shell;
        this._autoCopy = new AutoCopy({
            readPrimary: () => this._getText(clipboardType.PRIMARY),
            // Compare even protected clipboard text so an equal selection
            // cannot replace it with plain text and lose the password hint.
            readClipboard: () => this._getText(clipboardType.CLIPBOARD, {compareOnly: true}),
            writeClipboard: text => clipboard.set_text(clipboardType.CLIPBOARD, text),
        });
        this._settingsIds = ['copy-on-select', 'copy-modifiers'].map(key =>
            this._settings.connect(`changed::${key}`, () => this._autoCopy.cancel()));
        this._ownerChangedId = shell.selection.connect('owner-changed',
            this._onOwnerChanged.bind(this));
    }

    disable() {
        this._autoCopy.cancel();
        this._settingsIds.forEach(id => this._settings.disconnect(id));
        this._shell.selection.disconnect(this._ownerChangedId);
        this._shell = null;
        this._autoCopy = null;
    }

    _getText(type, {compareOnly = false} = {}) {
        // When a selection holds no text, get_text() runs the callback
        // before returning, which crashes GNOME Shell 49 to 51. So only
        // call it when the selection offers one of the text types that
        // St.Clipboard reads (supported_mimetypes in st-clipboard.c).
        const mimetypes = this._shell.clipboard.get_mimetypes(type);
        if ((!compareOnly && mimetypes.includes(SECRET_MIMETYPE)) ||
            !mimetypes.some(m => TEXT_MIMETYPES.includes(m)))
            return Promise.resolve(null);
        return new Promise(resolve => {
            this._shell.clipboard.get_text(type, (clipboard, text) => resolve(text));
        });
    }

    _onOwnerChanged(selection, selectionType, source) {
        if (selectionType === this._shell.selectionType.SELECTION_PRIMARY) {
            this._autoCopy.selectionChanged(Boolean(source) && this._shouldCopy());
        } else if (selectionType === this._shell.selectionType.SELECTION_CLIPBOARD) {
            this._autoCopy.cancel();
            if (source)
                this._onClipboardChanged();
        }
    }

    _shouldCopy() {
        if (!this._settings.get_boolean('copy-on-select'))
            return false;
        // Sample modifiers at the selection event, not when the timer fires.
        return this._shell.modifiersHeld(this._settings.get_strv('copy-modifiers'));
    }

    async _onClipboardChanged() {
        const text = await this._getText(this._shell.clipboardType.CLIPBOARD);
        if (this._shell && text)
            this._onClipboardText(text);
    }
}
