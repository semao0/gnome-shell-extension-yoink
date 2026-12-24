// SPDX-License-Identifier: GPL-2.0-or-later
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import St from 'gi://St';

import {AutoCopy} from './autoCopy.js';

const TEXT_MIMETYPES = [
    'text/plain;charset=utf-8',
    'UTF8_STRING',
    'text/plain',
    'STRING',
];

// KeePassXC and KDE apps mark copied passwords with this type
const SECRET_MIMETYPE = 'x-kde-passwordManagerHint';

const MODIFIER_MASKS = {
    shift: Clutter.ModifierType.SHIFT_MASK,
    ctrl: Clutter.ModifierType.CONTROL_MASK,
    alt: Clutter.ModifierType.MOD1_MASK,
    super: Clutter.ModifierType.SUPER_MASK | Clutter.ModifierType.MOD4_MASK,
};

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

    enable() {
        this._clipboard = St.Clipboard.get_default();
        this._autoCopy = new AutoCopy({
            readPrimary: () => this._getText(St.ClipboardType.PRIMARY),
            readClipboard: () => this._getText(St.ClipboardType.CLIPBOARD),
            writeClipboard: text => this._clipboard.set_text(St.ClipboardType.CLIPBOARD, text),
        });
        this._settingsIds = ['copy-on-select', 'copy-modifiers'].map(key =>
            this._settings.connect(`changed::${key}`, () => this._autoCopy.cancel()));
        this._selection = global.display.get_selection();
        this._ownerChangedId = this._selection.connect('owner-changed',
            this._onOwnerChanged.bind(this));
    }

    disable() {
        this._autoCopy.cancel();
        this._settingsIds.forEach(id => this._settings.disconnect(id));
        this._selection.disconnect(this._ownerChangedId);
        this._selection = null;
        this._clipboard = null;
    }

    _getText(type) {
        // When a selection holds no text, get_text() runs the callback
        // before returning, which crashes GNOME Shell 49 to 51. So only
        // call it when the selection offers one of the text types that
        // St.Clipboard reads (supported_mimetypes in st-clipboard.c).
        const mimetypes = this._clipboard.get_mimetypes(type);
        if (mimetypes.includes(SECRET_MIMETYPE) ||
            !mimetypes.some(m => TEXT_MIMETYPES.includes(m)))
            return Promise.resolve(null);
        return new Promise(resolve => {
            this._clipboard.get_text(type, (clipboard, text) => resolve(text));
        });
    }

    _onOwnerChanged(selection, selectionType, source) {
        if (selectionType === Meta.SelectionType.SELECTION_PRIMARY) {
            this._autoCopy.selectionChanged(Boolean(source) && this._shouldCopy());
        } else if (selectionType === Meta.SelectionType.SELECTION_CLIPBOARD) {
            this._autoCopy.cancel();
            if (source)
                this._onClipboardChanged();
        }
    }

    _shouldCopy() {
        if (!this._settings.get_boolean('copy-on-select'))
            return false;
        // Sample modifiers at the selection event, not when the timer fires.
        const [, , mods] = global.get_pointer();
        return this._settings.get_strv('copy-modifiers')
            .every(m => mods & (MODIFIER_MASKS[m] ?? 0));
    }

    async _onClipboardChanged() {
        const text = await this._getText(St.ClipboardType.CLIPBOARD);
        if (this._clipboard && text)
            this._onClipboardText(text);
    }
}
