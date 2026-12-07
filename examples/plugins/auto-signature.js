// ==NoisePlugin==
// @name        Sign-off
// @description Appends a sign-off to messages that start with "!sig ".
// @author      Noise
// @version     1.0
// ==/NoisePlugin==

const SIGN_OFF = '\n— sent from my desk';

noise.onBeforeSend(({ text }) => {
  if (text.startsWith('!sig ')) {
    return text.slice('!sig '.length) + SIGN_OFF;
  }
  return undefined;
});
