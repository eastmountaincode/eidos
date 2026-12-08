export const localChatModel: 'local:qwen3.5:9b-q4_K_M';
export function isLocalChatModel(model: string | undefined | null): boolean;
export function parseLocalChatSettings(value: unknown): { model: typeof localChatModel; speed: 'standard' };
