// ==NoisePlugin==
// @name        Hello world
// @description Logs a message and marks the page, to check plugins are working.
// @author      Noise
// @version     1.0
// ==/NoisePlugin==

// `noise` is the plugin API. See PLUGINS.md for everything it offers.
noise.log.info('Hello from a Noise plugin!');
document.body.dataset.noiseHello = 'true';
