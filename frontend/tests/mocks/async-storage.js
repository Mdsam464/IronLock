// In-memory mock of @react-native-async-storage/async-storage
// The real module exposes a `default` export (single object). We mimic
// that shape so `import AsyncStorage from ...` compiled to
// `require(...).default` still works.
"use strict";

const _store = new Map();

const AsyncStorage = {
  async getItem(key) {
    if (!_store.has(key)) return null;
    return _store.get(key);
  },
  async setItem(key, value) {
    _store.set(key, String(value));
  },
  async removeItem(key) {
    _store.delete(key);
  },
  async clear() {
    _store.clear();
  },
  async getAllKeys() {
    return Array.from(_store.keys());
  },
  // Test-only helper — not on the real API.
  __reset() {
    _store.clear();
  },
  __dump() {
    return Object.fromEntries(_store);
  },
};

module.exports = AsyncStorage;
module.exports.default = AsyncStorage;
