'use strict';

/**
 * Public entry point for @stick-calibration/hid-protocol.
 *
 * The controller/calibration logic in ./controllers, ./controller-manager.js,
 * ./storage.js and ./utils.js is ported from dualshock-tools/dualshock-tools.github.io
 * (MIT licensed — see LICENSE-DUALSHOCK-TOOLS.txt) with minimal changes:
 *   - `la` (their analytics hook) defaults to a no-op instead of posting to their
 *     telemetry endpoint (see utils.js).
 *   - `translations.js` is replaced with an identity stub; this package doesn't own i18n.
 * The byte-level HID report handling itself — the actual reverse-engineered protocol
 * that makes calibration possible — is untouched.
 *
 * This file is the thin, from-scratch layer: a promise-based connect() that performs
 * the WebHID handshake and returns a ready-to-use ControllerManager.
 */

import ControllerFactory from './controllers/controller-factory.js';
import { initControllerManager } from './controller-manager.js';
import { setAnalyticsHandler } from './utils.js';

export { setAnalyticsHandler };

export class HidProtocolError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = 'HidProtocolError';
    this.code = code;
  }
}

export function isWebHidSupported() {
  return typeof navigator !== 'undefined' && !!navigator.hid;
}

export function getSupportedModels() {
  return ControllerFactory.getSupportedModels();
}

/**
 * Runs the full connect handshake: request/pick a HID device, open it, confirm it's
 * talking over USB (calibration writes aren't reliable over Bluetooth), instantiate the
 * right controller class, and wire up live input.
 *
 * @param {Object} opts
 * @param {(state: {sticks: {left:{x:number,y:number}, right:{x:number,y:number}}, battery: object, changes: object}) => void} [opts.onInput]
 * @returns {Promise<{manager: import('./controller-manager.js').default, model: string, deviceName: string}>}
 */
export async function connectController({ onInput } = {}) {
  if (!isWebHidSupported()) {
    throw new HidProtocolError('unsupported', 'WebHID is not available in this browser. Use Chrome, Edge, or Firefox with the WebHID extension, on desktop.');
  }

  const manager = initControllerManager({});
  if (onInput) manager.setInputHandler(onInput);

  const supportedModels = getSupportedModels();
  let devices = await navigator.hid.getDevices();
  devices = devices.filter(d => supportedModels.some(m => m.vendorId === d.vendorId && m.productId === d.productId));
  if (devices.length === 0) {
    devices = await navigator.hid.requestDevice({ filters: supportedModels });
  }
  if (devices.length === 0) {
    throw new HidProtocolError('no-device-selected', 'No controller was selected.');
  }
  if (devices.length > 1) {
    throw new HidProtocolError('multiple-devices', 'Please connect only one controller at a time.');
  }

  const [device] = devices;
  if (device.opened) {
    await device.close();
    await new Promise(r => setTimeout(r, 300));
  }
  await device.open();

  const handshake = await new Promise((resolve, reject) => {
    device.oninputreport = ({ data, device: d }) => {
      device.oninputreport = null; // only needed once
      if (data.byteLength !== 63) {
        reject(new HidProtocolError('bluetooth-not-supported', 'This controller is connected over Bluetooth. Disconnect and reconnect using a USB cable.'));
        return;
      }
      resolve(d);
    };
  });

  let controllerInstance;
  let info;
  try {
    controllerInstance = ControllerFactory.createControllerInstance(handshake);
    manager.setControllerInstance(controllerInstance);
    info = await controllerInstance.getInfo();
    if (controllerInstance.initializeCurrentOutputState) {
      await controllerInstance.initializeCurrentOutputState();
    }
  } catch (cause) {
    throw new HidProtocolError('invalid-device', 'Could not talk to this device using the known calibration protocol.', { cause });
  }

  if (!info?.ok) {
    throw new HidProtocolError('handshake-failed', 'The controller did not respond as expected.', { cause: info?.error });
  }

  device.oninputreport = manager.getInputHandler();

  return {
    manager,
    model: controllerInstance.getModel(),
    deviceName: ControllerFactory.getDeviceName(device.productId),
    numberOfSticks: controllerInstance.getNumberOfSticks(),
    info,
  };
}

/**
 * Runs the full stick-center calibration sequence (begin -> 5 samples -> end) and
 * reports 0-100 progress as it goes. This is `manager.calibrateSticks` — kept as a
 * named export so callers don't need to know the ControllerManager's internal method name.
 */
export async function calibrateCenter(manager, onProgress) {
  return manager.calibrateSticks(onProgress || (() => {}));
}

export async function calibrateRangeBegin(manager) {
  return manager.calibrateRangeBegin();
}

export async function calibrateRangeEnd(manager) {
  return manager.calibrateRangeOnClose();
}

export async function disconnectController(manager) {
  return manager.disconnect();
}
