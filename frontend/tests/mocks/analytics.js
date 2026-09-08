// Mock of @/src/lib/analytics — records every call so tests can assert.
"use strict";

const events = [];
const userProps = [];

const analytics = {
  logEvent(name, params) {
    events.push({ name, params: params ? { ...params } : undefined });
  },
  setUserProperty(key, value) {
    userProps.push({ key, value });
  },
  logScreenView(_a, _b, _c) {},
  async initFromConsent() {},
  async setConsent(_e) {},
  async hasConsent() { return true; },
  setEnabled(_e) {},
  isAvailable() { return false; },
};

function __reset() {
  events.length = 0;
  userProps.length = 0;
}

module.exports = {
  analytics,
  __reset,
  __events: events,
  __userProps: userProps,
};
