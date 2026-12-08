// Independent of the hosted catalog, which may have unreleased local changes.
export const localChatModel = 'local:qwen3.5:9b-q4_K_M';
export function isLocalChatModel(model) { return model === localChatModel; }
export function parseLocalChatSettings(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).some(key => !['model', 'speed'].includes(key))
    || !isLocalChatModel(value.model) || value.speed !== 'standard') {
    throw new Error('Choose Qwen9 with standard local processing.');
  }
  return { model: localChatModel, speed: 'standard' };
}
