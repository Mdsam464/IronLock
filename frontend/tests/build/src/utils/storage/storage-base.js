"use strict";
// Abstract base for the storage wrapper — shared types + helpers.
// Concrete implementations live in index.ts (native) and index.web.ts (web).
Object.defineProperty(exports, "__esModule", { value: true });
exports.StorageBase = void 0;
class StorageBase {
    warn(op, key, e) {
        console.warn(`[storage] ${op}(${key}) failed`, e);
    }
    // raw is whatever AsyncStorage / SecureStore returned: a JSON-encoded string
    // (because setItem always JSON.stringifies) or null if the key was missing.
    // We always JSON.parse so values round-trip correctly across types.
    retrieve(raw, fallback) {
        if (raw === null)
            return fallback;
        try {
            return JSON.parse(raw);
        }
        catch (e) {
            this.warn("retrieve", "parse error", e);
            return fallback;
        }
    }
}
exports.StorageBase = StorageBase;
