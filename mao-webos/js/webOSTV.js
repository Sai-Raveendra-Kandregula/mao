/**
 * webOSTV.js - Lightweight WebOS TV platform integration helper
 */
(function (window) {
  'use strict';

  var webOS = window.webOS = window.webOS || {};

  webOS.platformBack = function () {
    if (window.PalmSystem && typeof window.PalmSystem.platformBack === 'function') {
      window.PalmSystem.platformBack();
    } else {
      window.close();
    }
  };

  webOS.deviceInfo = function (callback) {
    if (window.PalmSystem && window.PalmSystem.deviceInfo) {
      try {
        var info = JSON.parse(window.PalmSystem.deviceInfo);
        if (typeof callback === 'function') callback(info);
      } catch (e) {
        if (typeof callback === 'function') callback({});
      }
    } else {
      if (typeof callback === 'function') callback({});
    }
  };

  // webOS remote control keycodes
  webOS.keys = {
    ENTER: 13,
    LEFT: 37,
    UP: 38,
    RIGHT: 39,
    DOWN: 40,
    BACK: 461,
    RED: 403,
    GREEN: 404,
    YELLOW: 405,
    BLUE: 406,
    PLAY: 415,
    PAUSE: 19,
    STOP: 413,
    FAST_FORWARD: 417,
    REWIND: 412
  };
})(window);
