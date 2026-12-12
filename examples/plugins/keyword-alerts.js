// ==NoisePlugin==
// @name        Keyword alerts
// @description Shows a notification when an incoming message mentions one of your keywords, even in muted chats.
// @author      Noise
// @version     1.1
// @grant       messages
// ==/NoisePlugin==

// Edit this list, then restart Noise
const KEYWORDS = ['urgent', 'deploy', 'lunch'];

const pattern = new RegExp(`\\b(${KEYWORDS.join('|')})\\b`, 'i');

noise.onMessage(message => {
  if (message.type !== 'incoming' || !message.isConversationMuted) {
    // Unmuted chats already notify normally
    return;
  }
  const match = message.body.match(pattern);
  if (match) {
    noise.notify(
      `“${match[1]}” in ${message.conversationTitle}`,
      message.body.slice(0, 140)
    );
  }
});
