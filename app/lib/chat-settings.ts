import { parseChatSettings, type ChatSettings } from '../../shared/chat-settings.mjs';
import type { ChatTurn } from '../types/chat';
import { parseAttachments, savedAttachments, type ChatAttachment } from '../../shared/chat-attachments.mjs';

export type PendingMessage = { id: string; prompt: string; conversation?: string; settings?: ChatSettings; attachments?: ChatAttachment[] };

export function turnSettings(turn: Pick<ChatTurn, 'settings_json'>): ChatSettings | undefined {
  try { return turn.settings_json ? parseChatSettings(JSON.parse(turn.settings_json)) : undefined; }
  catch { return undefined; }
}

export function parsePendingMessage(value: unknown): PendingMessage | null {
  if (!value || typeof value !== 'object' || !('id' in value) || !('prompt' in value)
    || typeof value.id !== 'string' || typeof value.prompt !== 'string'
    || ('conversation' in value && (typeof value.conversation !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(value.conversation)))) return null;
  // Keep legacy pending messages without settings; don't silently add new defaults.
  return { id: value.id, prompt: value.prompt,
    ...('conversation' in value ? { conversation: value.conversation as string } : {}),
    ...('attachments' in value ? { attachments: parseAttachments(value.attachments) } : {}),
    ...('settings' in value && value.settings ? { settings: parseChatSettings(value.settings) } : {}) };
}

export function messageForSend(prompt: string, settings: ChatSettings, pending: PendingMessage | null, retryTurn?: ChatTurn, attachments?: ChatAttachment[], conversation = 'main'): PendingMessage {
  if ((pending && (pending.conversation || 'main') !== conversation) || (retryTurn?.conversation_id && retryTurn.conversation_id !== conversation)) throw new Error('This message belongs to another chat.');
  if (retryTurn) return { id: retryTurn.id, prompt: retryTurn.prompt, conversation, settings: turnSettings(retryTurn), ...(retryTurn.attachments_json ? { attachments: savedAttachments(retryTurn.attachments_json) } : {}) };
  return pending || { id: crypto.randomUUID(), prompt, conversation, settings: { ...settings }, ...(attachments?.length ? { attachments: parseAttachments(attachments) } : {}) };
}
