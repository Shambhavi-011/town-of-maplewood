import type { ServerChatMessage } from '../../services/wayhallApi';
import type { Citation, Message } from './types';

export const formatTime = (date: Date = new Date()): string =>
  date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function formatServerTime(createdAt?: string): string {
  if (createdAt) {
    const parsed = new Date(createdAt);
    if (!Number.isNaN(parsed.getTime())) return formatTime(parsed);
  }
  return formatTime();
}

/** Maps server roles to bubble sides. Internal roles (system/tool) are never shown. */
function senderFor(role: string): Message['sender'] | null {
  const r = role.toLowerCase();
  if (r === 'user' || r === 'resident') return 'user';
  if (r === 'system' || r === 'tool' || r === 'function') return null;
  return 'assistant';
}

/** Best-effort mapping of the server "sources" field onto the widget's citation cards. */
function toCitations(sources: unknown): Citation[] | undefined {
  if (!Array.isArray(sources)) return undefined;
  const citations = sources.flatMap((s): Citation[] => {
    if (!s || typeof s !== 'object') return [];
    const o = s as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
    const c: Citation = {
      title: str(o.title) ?? str(o.name),
      url: str(o.url) ?? str(o.link),
      snippet: str(o.snippet) ?? str(o.excerpt),
      document_id: o.document_id !== undefined ? String(o.document_id) : undefined,
    };
    return c.title || c.url ? [c] : [];
  });
  return citations.length ? citations : undefined;
}

const sameText = (a: string, b: string) => a.trim() === b.trim();

function sortChronologically(list: ServerChatMessage[]): ServerChatMessage[] {
  return [...list].sort((a, b) => {
    const ta = a.created_at ? Date.parse(a.created_at) : NaN;
    const tb = b.created_at ? Date.parse(b.created_at) : NaN;
    if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb;
    const na = Number(a.id);
    const nb = Number(b.id);
    if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
    return 0;
  });
}

export interface ReconcileOptions {
  /**
   * First sync for this conversation in this page: everything on the server is history and is shown.
   * Afterwards, resident messages are only ever matched (never appended): they are always created
   * locally first, so an unmatched one must not create a duplicate bubble.
   */
  initial: boolean;
  /** Streamed reply that just finished, with the server id from the "complete" event if known. */
  streamed?: { localId: string; serverId?: string };
}

/**
 * Merges the server's message list into the local list without duplicating bubbles.
 * Pure: safe to call inside a React state updater (StrictMode may call it twice).
 * Returns the same array instance when nothing changed.
 */
export function reconcileMessages(
  local: Message[],
  server: ServerChatMessage[],
  options: ReconcileOptions
): Message[] {
  const next = [...local];
  let changed = false;

  const update = (index: number, patch: Partial<Message>) => {
    next[index] = { ...next[index], ...patch };
    changed = true;
  };

  const linked = (serverId: string) => next.some((m) => m.serverId === serverId);

  const ordered = sortChronologically(server).filter((m) => senderFor(m.role) !== null);

  // 1. Pin the streamed reply to its server copy so we pick up its quick replies.
  if (options.streamed) {
    const localIndex = next.findIndex((m) => m.id === options.streamed!.localId);
    if (localIndex !== -1 && !next[localIndex].serverId) {
      // Without an id from the "complete" event, the reply is the first assistant message after the
      // resident's question (a greeting or older reply must never be picked up instead).
      const question = next
        .slice(0, localIndex)
        .reverse()
        .find((m) => m.sender === 'user');
      let start = 0;
      if (question) {
        for (let i = ordered.length - 1; i >= 0; i--) {
          if (senderFor(ordered[i].role) === 'user' && sameText(ordered[i].content, question.sentText ?? question.text)) {
            start = i + 1;
            break;
          }
        }
      }
      const target =
        (options.streamed.serverId &&
          ordered.find((m) => String(m.id) === options.streamed!.serverId && !linked(String(m.id)))) ||
        ordered.slice(start).find((m) => senderFor(m.role) === 'assistant' && !linked(String(m.id)));
      if (target) {
        update(localIndex, {
          serverId: String(target.id),
          awaitingServerId: false,
          quickReplies: target.quick_replies?.length ? target.quick_replies : undefined,
        });
      }
    }
  }

  // 2. Walk the server list: refresh known messages, match local ones, append new ones.
  for (const serverMsg of ordered) {
    const serverId = String(serverMsg.id);
    const sender = senderFor(serverMsg.role)!;

    const knownIndex = next.findIndex((m) => m.serverId === serverId);
    if (knownIndex !== -1) {
      const known = next[knownIndex];
      const incoming = serverMsg.quick_replies ?? [];
      // Only fill in replies the bubble doesn't have yet; a click that hid them must stay hidden.
      if (known.quickReplies === undefined && incoming.length) {
        update(knownIndex, { quickReplies: incoming });
      }
      continue;
    }

    const index = next.findIndex(
      (m) =>
        m.awaitingServerId &&
        !m.serverId &&
        !m.isStreaming &&
        m.sender === sender &&
        sameText(m.sentText ?? m.text, serverMsg.content)
    );

    if (index !== -1) {
      update(index, {
        serverId,
        awaitingServerId: false,
        quickReplies:
          next[index].quickReplies ?? (serverMsg.quick_replies?.length ? serverMsg.quick_replies : undefined),
      });
      continue;
    }

    if (sender === 'user' && !options.initial) continue;

    next.push({
      id: `srv-${serverId}`,
      serverId,
      sender,
      text: serverMsg.content,
      timestamp: formatServerTime(serverMsg.created_at),
      citations: sender === 'assistant' ? toCitations(serverMsg.sources) : undefined,
      quickReplies: serverMsg.quick_replies?.length ? serverMsg.quick_replies : undefined,
    });
    changed = true;
  }

  return changed ? next : local;
}
