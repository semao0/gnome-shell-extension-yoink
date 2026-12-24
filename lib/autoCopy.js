// SPDX-License-Identifier: GPL-2.0-or-later
import GLib from 'gi://GLib';

// Apps may update PRIMARY repeatedly during one drag.
const SETTLE_MS = 150;

export class AutoCopy {
    constructor(clipboard) {
        this._clipboard = clipboard;
        this._generation = 0;
        this._settleId = 0;
    }

    selectionChanged(eligible) {
        this.cancel();
        if (!eligible)
            return;

        this._settleId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SETTLE_MS, () => {
            this._settleId = 0;
            this._copy(this._generation);
            return GLib.SOURCE_REMOVE;
        });
    }

    // A new owner or a settings change invalidates both the timer and
    // any reads that already started. St.Clipboard reads cannot be aborted.
    cancel() {
        this._generation++;
        if (this._settleId) {
            GLib.source_remove(this._settleId);
            this._settleId = 0;
        }
    }

    async _copy(generation) {
        const text = await this._clipboard.readPrimary();
        if (generation !== this._generation || !text)
            return;

        // Leave the app's original formats intact if it already copied the text.
        const current = await this._clipboard.readClipboard();
        if (generation === this._generation && current !== text)
            this._clipboard.writeClipboard(text);
    }
}
