import { chooseBotAction, seededRandom } from './engine.js';

self.onmessage = ({ data }) => {
  try {
    // Only the public observation and an independent random seed cross here.
    const action = chooseBotAction(data.view, data.difficulty, seededRandom(data.seed));
    self.postMessage({ action });
  } catch {
    self.postMessage({ error: true });
  }
};
