export type ChatSettings = { model: string; speed: 'standard' | 'fast' };
export const chatModels: { id: string; label: string; shortLabel: string; provider: 'hosted' | 'local' }[];
export const localChatModel: string;
export function isLocalChatModel(model: string | undefined | null): boolean;
export const chatSpeeds: { id: ChatSettings['speed']; label: string }[];
export const defaultChatSettings: ChatSettings;
export function parseChatSettings(value: unknown): ChatSettings;
export function restoreChatPreference(value: unknown): ChatSettings;
export function chatSettingsLabel(settings: ChatSettings): string;
