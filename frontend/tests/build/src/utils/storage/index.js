"use strict";
// Native storage (Metro picks index.web.ts on web).
// Helpers never throw: reads return `fallback`, writes return `false`.
// Values supported: string | number | boolean | null (JSON-serialized on disk).
// Usage: import { storage } from "@/src/utils/storage"; await storage.getItem(key, fallback);
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.storage = exports.Storage = void 0;
const async_storage_1 = __importDefault(require("@react-native-async-storage/async-storage"));
const SecureStore = __importStar(require("expo-secure-store"));
const storage_base_1 = require("./storage-base");
class Storage extends storage_base_1.StorageBase {
    // General KV — backed by AsyncStorage.
    async getItem(key, fallback) {
        try {
            const raw = await async_storage_1.default.getItem(key);
            return this.retrieve(raw, fallback);
        }
        catch (e) {
            this.warn("getItem", key, e);
            return fallback;
        }
    }
    async setItem(key, value) {
        try {
            await async_storage_1.default.setItem(key, JSON.stringify(value));
            return true;
        }
        catch (e) {
            this.warn("setItem", key, e);
            return false;
        }
    }
    async removeItem(key) {
        try {
            await async_storage_1.default.removeItem(key);
            return true;
        }
        catch (e) {
            this.warn("removeItem", key, e);
            return false;
        }
    }
    // Sensitive values — Keychain (iOS) / EncryptedSharedPreferences (Android).
    async secureGet(key, fallback) {
        try {
            const raw = await SecureStore.getItemAsync(key);
            return this.retrieve(raw, fallback);
        }
        catch (e) {
            this.warn("secureGet", key, e);
            return fallback;
        }
    }
    async secureSet(key, value) {
        try {
            await SecureStore.setItemAsync(key, JSON.stringify(value));
            return true;
        }
        catch (e) {
            this.warn("secureSet", key, e);
            return false;
        }
    }
    async secureRemove(key) {
        try {
            await SecureStore.deleteItemAsync(key);
            return true;
        }
        catch (e) {
            this.warn("secureRemove", key, e);
            return false;
        }
    }
}
exports.Storage = Storage;
exports.storage = new Storage();
