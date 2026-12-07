// ==NoisePlugin==
// @name        Reading time
// @description Adds an estimated reading time under long messages.
// @author      Noise
// @version     1.0
// ==/NoisePlugin==

const WORDS_PER_MINUTE = 230;
const MIN_WORDS = 150;

noise.addStyle(`
  .noise-reading-time {
    display: block;
    margin-top: 4px;
    font-size: 11px;
    opacity: 0.7;
  }
`);

noise.observe('.module-message__text', element => {
  const words = element.textContent.trim().split(/\s+/).length;
  if (words < MIN_WORDS) {
    return;
  }
  const label = document.createElement('span');
  label.className = 'noise-reading-time';
  label.textContent = `${Math.ceil(words / WORDS_PER_MINUTE)} min read`;
  element.after(label);
});
