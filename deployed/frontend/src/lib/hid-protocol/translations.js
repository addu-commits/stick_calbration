'use strict';

// Upstream (dualshock-tools) ships a 20+ language i18n loader here, tightly coupled to
// its own DOM/fetch setup. The controller/protocol code only uses l() to build a handful
// of error-message strings, so this package ships an identity stub — plug in your own
// i18n at the app layer and translate the thrown Error messages there if you need them.
export function l(text) {
  return text;
}
