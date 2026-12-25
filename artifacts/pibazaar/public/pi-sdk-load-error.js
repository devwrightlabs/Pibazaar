/* Records a Pi SDK script load failure without an inline handler, so script-src can omit unsafe-inline. */
(function () {
  window.addEventListener('error', function (event) {
    var target = event.target
    if (!target || target.tagName !== 'SCRIPT') return
    var src = target.src || ''
    if (src.indexOf('sdk.minepi.com/pi-sdk.js') === -1) return
    window.__PI_SDK_LOAD_ERROR__ = 'Failed to load the Pi SDK script from https://sdk.minepi.com/pi-sdk.js'
  }, true)
})()
