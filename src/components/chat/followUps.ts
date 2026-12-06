import type { ServerChatMessage } from '../../services/wayhallApi';

/** How often, and for how long, to check for messages the server sends after a reply. */
export const FOLLOW_UP_POLL_MS = 3000;
export const FOLLOW_UP_WINDOW_MS = 30000;

const roleOf = (m: ServerChatMessage) => {
  const r = m.role.toLowerCase();
  if (r === 'user' || r === 'resident') return 'user';
  if (r === 'assistant' || r === 'bot' || r === 'agent') return 'assistant';
  return 'internal'; // system / tool / anything else is never shown
};

function chronological(list: ServerChatMessage[]): ServerChatMessage[] {
  return list
    .map((m, index) => ({ m, index, t: m.created_at ? Date.parse(m.created_at) : NaN }))
    .sort((a, b) => (!Number.isNaN(a.t) && !Number.isNaN(b.t) && a.t !== b.t ? a.t - b.t : a.index - b.index))
    .map(({ m }) => m);
}

export interface FollowUpTurn {
  /** Exact text the resident's message was sent with. */
  question: string;
  /** Server id of the streamed reply, when the "complete" event provided one. */
  replyServerId?: string;
}

/**
 * Returns assistant messages the server added after the streamed reply of this turn
 * (e.g. the reference number of a filed report), in order.
 *
 * Only messages between this turn's reply and the resident's next message count, so a later
 * turn's reply is never mistaken for a follow-up. Returns [] until the turn can be located.
 * Pure, so it can be unit-tested.
 */
export function findFollowUps(server: ServerChatMessage[], turn: FollowUpTurn): ServerChatMessage[] {
  const list = chronological(server).filter((m) => roleOf(m) !== 'internal');

  let replyIndex = turn.replyServerId ? list.findIndex((m) => m.id === turn.replyServerId) : -1;

  if (replyIndex === -1) {
    // Locate the resident's message (latest match), then its reply: the first assistant message after it.
    const question = turn.question.trim();
    let questionIndex = -1;
    for (let i = list.length - 1; i >= 0; i--) {
      if (roleOf(list[i]) === 'user' && list[i].content.trim() === question) {
        questionIndex = i;
        break;
      }
    }
    if (questionIndex === -1) return [];
    replyIndex = list.findIndex((m, i) => i > questionIndex && roleOf(m) === 'assistant');
    if (replyIndex === -1) return [];
  }

  const followUps: ServerChatMessage[] = [];
  for (const m of list.slice(replyIndex + 1)) {
    if (roleOf(m) === 'user') break;
    if (m.content.trim()) followUps.push(m);
  }
  return followUps;
}
