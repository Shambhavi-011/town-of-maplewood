/**
 * Wayhall Public WebChat API Client
 * Connects to the WayHall AI Municipal Backend (Per-Organization Public Endpoint).
 *
 * Current Org Endpoint (Ngrok test):
 *  https://opcentre.wayhallai.com/api/public/orgs/maplewood
 * Production Org Endpoint:
 *  https://opcentre.wayhallai.com/api/public/orgs/maplewood
 *
 * Supports:
 *  - Per-Organization Anonymous Session Initialization with X-Session-Token
 *  - Server-Sent Events (SSE) Streaming AI Responses (delta, metadata, notice, error, complete)
 *  - Auto session re-initialization on 401
 *  - SMS OTP Verification & Identity Linking
 *  - Returning-resident recognition (browser "resident key")
 *  - Phone-code recognition, photo upload and message polling (quick replies)
 *
 * Privacy: never log phone numbers, verification codes, photos, session tokens or resident keys.
 */

import { safeStorage } from '../lib/safeStorage';

export const DEFAULT_WAYHALL_API_BASE =
  import.meta.env.VITE_WAYHALL_API_BASE ||
  'https://opcentre.wayhallai.com/api/public/orgs/maplewood';

/**
 * Normalizes an API base URL so that it points cleanly to the per-organization base:
 * e.g. https://.../api/public/orgs/maplewood
 */
export function normalizeApiBase(base?: string): string {
  let cleaned = (base || DEFAULT_WAYHALL_API_BASE).trim().replace(/\/+$/, '');
  if (!cleaned) {
    cleaned = 'https://opcentre.wayhallai.com/api/public/orgs/maplewood';
  }
  // Auto-complete organization root if user only provided the host or legacy /api root
  if (!cleaned.includes('/public/orgs/')) {
    if (cleaned.endsWith('/api')) {
      cleaned = `${cleaned}/public/orgs/maplewood`;
    } else {
      cleaned = `${cleaned}/api/public/orgs/maplewood`;
    }
  }
  return cleaned;
}

/**
 * Resolves a full endpoint URL relative to the organization base URL.
 * e.g. getApiUrl(base, '/chat/resident/session/')
 * -> https://.../api/public/orgs/maplewood/chat/resident/session/
 */
export function getApiUrl(apiBase: string, endpointPath: string): string {
  const root = normalizeApiBase(apiBase);
  let cleanPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
  // Strip redundant leading /api if passed
  if (cleanPath.startsWith('/api/chat/')) {
    cleanPath = cleanPath.slice(4); // leaves '/chat/...'
  }
  return `${root}${cleanPath}`;
}

/**
 * Extracts the organization slug from the API base, e.g. ".../public/orgs/maplewood" -> "maplewood".
 */
export function getOrgSlug(apiBase?: string): string {
  const match = normalizeApiBase(apiBase).match(/\/public\/orgs\/([^/?#]+)/);
  return match ? decodeURIComponent(match[1]) : 'maplewood';
}

/**
 * Browser "resident key" lets Wayhall recognise a returning resident on this browser.
 * It is deliberately separate from the session token: it must survive "new chat", reloads and
 * closing the widget, so nothing in the widget ever removes it.
 */
export function residentKeyStorageKey(apiBase?: string): string {
  return `wayhall_resident:${getOrgSlug(apiBase)}`;
}

/**
 * Error thrown by the newer endpoint helpers. `serverMessage` is the human-readable "error"
 * text from the response body (safe to show to the resident), when the server provided one.
 */
export class WayhallApiError extends Error {
  readonly status: number;
  readonly serverMessage?: string;

  constructor(status: number, message: string, serverMessage?: string) {
    super(message);
    this.name = 'WayhallApiError';
    this.status = status;
    this.serverMessage = serverMessage;
  }
}

async function toApiError(response: Response, action: string): Promise<WayhallApiError> {
  let serverMessage: string | undefined;
  try {
    const body: unknown = await response.json();
    if (body && typeof body === 'object') {
      const obj = body as Record<string, unknown>;
      const candidate = obj.error ?? obj.detail;
      if (typeof candidate === 'string' && candidate.trim()) {
        serverMessage = candidate.trim();
      }
    }
  } catch {
    /* non-JSON body */
  }
  return new WayhallApiError(
    response.status,
    `${action} failed: HTTP ${response.status}${serverMessage ? ` - ${serverMessage}` : ''}`,
    serverMessage
  );
}

/** Headers for the newer endpoints. No Content-Type here: callers add it only for JSON bodies. */
function authHeaders(apiBase: string, sessionToken: string | null | undefined): Record<string, string> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (apiBase.includes('ngrok')) headers['ngrok-skip-browser-warning'] = '1';
  if (sessionToken) headers['X-Session-Token'] = sessionToken;
  return headers;
}

export interface ResidentSessionResponse {
  is_anonymous: boolean;
  created: boolean;
  session_token?: string;
  resident_key?: string;
  conversation: {
    id: number;
    resident_name: string;
    channel: string;
    messages?: Array<{
      id: number | string;
      text?: string;
      content?: string;
      sender?: string;
      role?: string;
      created_at?: string;
    }>;
  };
}

export interface CitationItem {
  title?: string;
  url?: string;
  document_id?: string;
  snippet?: string;
}

export interface StreamMetadataEvent {
  citations?: CitationItem[];
  sourceTitle?: string;
  sourceUrl?: string;
  permitLink?: {
    title: string;
    url: string;
    fee: string;
  };
  [key: string]: unknown;
}

export interface StreamDeltaEvent {
  delta?: string;
  text?: string;
  content?: string;
  [key: string]: unknown;
}

export interface StreamNoticeEvent {
  notice?: string;
  text?: string;
  disclosure?: string;
  [key: string]: unknown;
}

export interface StreamCompleteEvent {
  message_id?: number | string;
  status?: string;
  [key: string]: unknown;
}

export interface StreamQueryCallbacks {
  onMetadata?: (metadata: StreamMetadataEvent) => void;
  onDelta?: (delta: string) => void;
  onNotice?: (notice: string) => void;
  onComplete?: (complete: StreamCompleteEvent) => void;
  onError?: (error: Error) => void;
}

/**
 * Builds HTTP headers according to requirements:
 * 1. ngrok-skip-browser-warning: 1 (Ngrok endpoints only; omitted in production)
 * 2. X-Session-Token: sessionToken (sent on every message / authenticated call)
 */
export const getHeaders = (apiBase?: string, sessionToken?: string | null): Record<string, string> => {
  const isNgrok = apiBase ? apiBase.includes('ngrok') : true;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Accept': 'text/event-stream, application/json, */*',
  };

  if (isNgrok) {
    headers['ngrok-skip-browser-warning'] = '1';
  }

  if (sessionToken) {
    headers['X-Session-Token'] = sessionToken;
  }

  return headers;
};

/**
 * Step A: Initialize or resume a resident session
 * Method: POST /api/public/orgs/<org>/chat/resident/session/
 *
 * To resume after a page reload, sends {"session_token": "..."} instead of conversation_id.
 * Returns session_token and conversation details.
 */
export async function initResidentSession(
  apiBase: string = DEFAULT_WAYHALL_API_BASE,
  existingSessionToken?: string | null
): Promise<ResidentSessionResponse> {
  const url = getApiUrl(apiBase, '/chat/resident/session/');
  const body: Record<string, unknown> = {
    share_contact: false,
  };

  if (existingSessionToken) {
    body.session_token = existingSessionToken;
  }

  const keyStorageKey = residentKeyStorageKey(apiBase);
  const residentKey = safeStorage.get(keyStorageKey);
  if (residentKey) {
    body.resident_key = residentKey;
  }

  console.log('[WayHall API] Initializing resident session:', {
    url,
    resuming: Boolean(existingSessionToken),
    hasResidentKey: Boolean(residentKey),
  });

  const response = await fetch(url, {
    method: 'POST',
    headers: getHeaders(apiBase, existingSessionToken),
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    const err = new Error(`Failed to initialize session: HTTP ${response.status} ${response.statusText} ${errorText}`);
    (err as unknown as { status: number }).status = response.status;
    throw err;
  }

  const data: ResidentSessionResponse = await response.json();
  // The server may rotate the key, so always persist whatever it returns.
  if (typeof data?.resident_key === 'string' && data.resident_key) {
    safeStorage.set(keyStorageKey, data.resident_key);
  }
  console.log('[WayHall API] Resident session initialized successfully:', {
    conversationId: data?.conversation?.id,
    created: data?.created,
    isAnonymous: data?.is_anonymous,
  });
  return data;
}

/**
 * Step B: Stream questions and receive Server-Sent Events (SSE) AI responses
 * Method: POST /api/public/orgs/<org>/chat/conversations/{conversation_id}/stream/
 *
 * Sends X-Session-Token header.
 * Dispatches SSE events: metadata, delta, notice, error, complete.
 */
export async function streamConversationQuery(
  options: {
    apiBase?: string;
    conversationId: number;
    sessionToken?: string | null;
    query: string;
    callbacks: StreamQueryCallbacks;
    signal?: AbortSignal;
  }
): Promise<string> {
  const apiBase = options.apiBase || DEFAULT_WAYHALL_API_BASE;
  const url = getApiUrl(apiBase, `/chat/conversations/${options.conversationId}/stream/`);
  const body = { query: options.query };

  console.log('[WayHall API] Streaming query to conversation:', {
    url,
    conversationId: options.conversationId,
    hasSessionToken: Boolean(options.sessionToken),
    queryLength: options.query.length,
  });

  const response = await fetch(url, {
    method: 'POST',
    headers: getHeaders(apiBase, options.sessionToken),
    body: JSON.stringify(body),
    signal: options.signal,
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    const err = new Error(`Streaming query failed: HTTP ${response.status} ${response.statusText} ${errorText}`);
    (err as unknown as { status: number }).status = response.status;
    throw err;
  }

  if (!response.body) {
    throw new Error('Streaming response body is null or not supported by browser.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let fullAccumulatedText = '';
  let currentEventType = 'message';
  let receivedAnyDelta = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) {
          currentEventType = 'message';
          continue;
        }

        if (line.startsWith('event:')) {
          currentEventType = line.replace(/^event:\s*/, '').trim();
          continue;
        }

        if (line.startsWith('data:')) {
          const rawData = line.replace(/^data:\s*/, '');
          let parsed: unknown = rawData;
          try {
            parsed = JSON.parse(rawData);
          } catch {
            parsed = rawData;
          }

          if (currentEventType === 'metadata') {
            const meta = typeof parsed === 'object' && parsed !== null ? (parsed as StreamMetadataEvent) : {};
            options.callbacks.onMetadata?.(meta);
          } else if (currentEventType === 'delta') {
            let deltaText = '';
            if (typeof parsed === 'object' && parsed !== null) {
              const obj = parsed as Record<string, unknown>;
              deltaText = String(obj.delta ?? obj.text ?? obj.content ?? '');
            } else {
              deltaText = String(parsed);
            }
            if (deltaText) {
              receivedAnyDelta = true;
              fullAccumulatedText += deltaText;
              options.callbacks.onDelta?.(deltaText);
            }
          } else if (currentEventType === 'notice') {
            let noticeText = '';
            if (typeof parsed === 'object' && parsed !== null) {
              const obj = parsed as Record<string, unknown>;
              noticeText = String(obj.notice ?? obj.text ?? obj.disclosure ?? obj.message ?? '');
            } else {
              noticeText = String(parsed);
            }
            if (noticeText) {
              options.callbacks.onNotice?.(noticeText);
            }
          } else if (currentEventType === 'error') {
            let errorText = '';
            if (typeof parsed === 'object' && parsed !== null) {
              const obj = parsed as Record<string, unknown>;
              errorText = String(obj.error ?? obj.message ?? obj.detail ?? JSON.stringify(obj));
            } else {
              errorText = String(parsed);
            }
            if (errorText) {
              const err = new Error(errorText);
              options.callbacks.onError?.(err);
            }
          } else if (currentEventType === 'complete') {
            const completeData = typeof parsed === 'object' && parsed !== null ? (parsed as StreamCompleteEvent) : {};
            options.callbacks.onComplete?.(completeData);
          } else {
            // General or unspecified SSE event
            if (typeof parsed === 'object' && parsed !== null) {
              const obj = parsed as Record<string, unknown>;
              if (obj.delta || obj.text || obj.content) {
                const text = String(obj.delta ?? obj.text ?? obj.content ?? '');
                receivedAnyDelta = true;
                fullAccumulatedText += text;
                options.callbacks.onDelta?.(text);
              }
              if (obj.citations || obj.sourceTitle || obj.permitLink) {
                options.callbacks.onMetadata?.(obj as StreamMetadataEvent);
              }
              if (obj.error) {
                options.callbacks.onError?.(new Error(String(obj.error)));
              }
              if (obj.notice || obj.disclosure) {
                options.callbacks.onNotice?.(String(obj.notice ?? obj.disclosure));
              }
            } else if (parsed) {
              receivedAnyDelta = true;
              fullAccumulatedText += String(parsed);
              options.callbacks.onDelta?.(String(parsed));
            }
          }
        }
      }
    }

    // Flush any leftover buffer if it was data
    if (buffer.trim().startsWith('data:')) {
      const raw = buffer.trim().replace(/^data:\s*/, '');
      try {
        const parsed = JSON.parse(raw);
        const text = String(parsed.delta ?? parsed.text ?? parsed);
        if (text) {
          receivedAnyDelta = true;
          fullAccumulatedText += text;
          options.callbacks.onDelta?.(text);
        }
      } catch {
        receivedAnyDelta = true;
        fullAccumulatedText += raw;
        options.callbacks.onDelta?.(raw);
      }
    }

    if (!receivedAnyDelta && !fullAccumulatedText) {
      console.warn('[WayHall API] Stream ended with no tokens returned.');
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return fullAccumulatedText;
    }
    options.callbacks.onError?.(err instanceof Error ? err : new Error(String(err)));
    throw err;
  }

  options.callbacks.onComplete?.({ status: 'completed' });
  return fullAccumulatedText;
}

/**
 * Step C (Part 1): Request SMS OTP verification code
 * Method: POST /api/public/orgs/<org>/chat/sms/request-code/
 */
export async function requestSmsCode(
  phoneNumber: string,
  apiBase: string = DEFAULT_WAYHALL_API_BASE,
  sessionToken?: string | null
): Promise<{ success: boolean; message?: string }> {
  const url = getApiUrl(apiBase, '/chat/sms/request-code/');
  console.log('[WayHall API] Requesting SMS OTP code:', { url });

  const response = await fetch(url, {
    method: 'POST',
    headers: getHeaders(apiBase, sessionToken),
    body: JSON.stringify({ phone_number: phoneNumber }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Failed to send SMS code: HTTP ${response.status} - ${errorText}`);
  }

  return await response.json();
}

/**
 * Step C (Part 2): Verify SMS OTP verification code
 * Method: POST /api/public/orgs/<org>/chat/sms/verify-code/
 */
export async function verifySmsCode(
  phoneNumber: string,
  code: string,
  apiBase: string = DEFAULT_WAYHALL_API_BASE,
  sessionToken?: string | null
): Promise<{ verified: boolean; message?: string }> {
  const url = getApiUrl(apiBase, '/chat/sms/verify-code/');
  console.log('[WayHall API] Verifying SMS OTP code:', { url });

  const response = await fetch(url, {
    method: 'POST',
    headers: getHeaders(apiBase, sessionToken),
    body: JSON.stringify({ phone_number: phoneNumber, code: code.trim() }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Code verification failed: HTTP ${response.status} - ${errorText}`);
  }

  return await response.json();
}

/**
 * Step C (Part 3): Link session to resident identity and phone
 * Method: POST /api/public/orgs/<org>/chat/resident/session/
 */
export async function linkResidentSession(
  params: {
    conversationId: number;
    phoneNumber: string;
    residentName: string;
    sessionToken?: string | null;
  },
  apiBase: string = DEFAULT_WAYHALL_API_BASE
): Promise<ResidentSessionResponse> {
  const url = getApiUrl(apiBase, '/chat/resident/session/');
  const body = {
    conversation_id: params.conversationId,
    session_token: params.sessionToken || undefined,
    share_contact: true,
    phone_number: params.phoneNumber,
    resident_name: params.residentName,
  };

  console.log('[WayHall API] Linking resident session identity:', {
    url,
    conversationId: params.conversationId,
  });

  const response = await fetch(url, {
    method: 'POST',
    headers: getHeaders(apiBase, params.sessionToken),
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    throw new Error(`Failed to link resident session: HTTP ${response.status} - ${errorText}`);
  }

  return await response.json();
}

// ─────────────────────────────────────────────────────────────────────────────
// Conversation messages (polling for messages Wayhall sends on its own)
// ─────────────────────────────────────────────────────────────────────────────

export interface ServerChatMessage {
  id: number | string;
  role: string;
  content: string;
  created_at?: string;
  sources?: unknown;
  quick_replies?: string[];
}

interface ConversationRequest {
  apiBase: string;
  conversationId: number;
  sessionToken: string | null;
  signal?: AbortSignal;
}

/**
 * GET /chat/conversations/{conversation_id}/messages/
 * Returns the conversation's messages, normalised to a safe shape (bad entries are dropped).
 */
export async function fetchConversationMessages(req: ConversationRequest): Promise<ServerChatMessage[]> {
  const url = getApiUrl(req.apiBase, `/chat/conversations/${req.conversationId}/messages/`);
  const response = await fetch(url, {
    method: 'GET',
    headers: authHeaders(req.apiBase, req.sessionToken),
    signal: req.signal,
  });
  if (!response.ok) throw await toApiError(response, 'Fetching messages');

  const data: unknown = await response.json();
  const list = (data as { messages?: unknown })?.messages;
  if (!Array.isArray(list)) return [];

  return list.flatMap((raw): ServerChatMessage[] => {
    if (!raw || typeof raw !== 'object') return [];
    const m = raw as Record<string, unknown>;
    if (m.id === undefined || m.id === null || typeof m.role !== 'string') return [];
    return [
      {
        id: m.id as number | string,
        role: m.role,
        content: typeof m.content === 'string' ? m.content : '',
        created_at: typeof m.created_at === 'string' ? m.created_at : undefined,
        sources: m.sources,
        quick_replies: Array.isArray(m.quick_replies)
          ? m.quick_replies.filter((q): q is string => typeof q === 'string' && q.trim() !== '')
          : undefined,
      },
    ];
  });
}

// ─────────────────────────────────────────────────────────────────────────────
// Phone-code recognition ("Reported before? Use your phone number")
// ─────────────────────────────────────────────────────────────────────────────

export interface PhoneCodeSentResponse {
  sent: boolean;
  expires_in?: number;
}

export interface PhoneCodeCheckResponse {
  verified: boolean;
  recognized: boolean;
  details?: string;
}

/** POST /chat/conversations/{conversation_id}/phone-code/  body: { phone } */
export async function requestPhoneCode(req: ConversationRequest & { phone: string }): Promise<PhoneCodeSentResponse> {
  const url = getApiUrl(req.apiBase, `/chat/conversations/${req.conversationId}/phone-code/`);
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...authHeaders(req.apiBase, req.sessionToken), 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: req.phone }),
    signal: req.signal,
  });
  if (!response.ok) throw await toApiError(response, 'Sending phone code');
  return await response.json();
}

/** POST /chat/conversations/{conversation_id}/phone-code/check/  body: { phone, code } */
export async function checkPhoneCode(
  req: ConversationRequest & { phone: string; code: string }
): Promise<PhoneCodeCheckResponse> {
  const url = getApiUrl(req.apiBase, `/chat/conversations/${req.conversationId}/phone-code/check/`);
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...authHeaders(req.apiBase, req.sessionToken), 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: req.phone, code: req.code }),
    signal: req.signal,
  });
  if (!response.ok) throw await toApiError(response, 'Checking phone code');
  return await response.json();
}

// ─────────────────────────────────────────────────────────────────────────────
// Photo upload
// ─────────────────────────────────────────────────────────────────────────────

export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp,image/gif';
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024;

export interface PhotoUploadResponse {
  photo: { id: number | string; status: 'analyzed' | 'received' | 'failed' | string };
}

/**
 * POST /chat/conversations/{conversation_id}/photos/  (multipart/form-data: photo, caption)
 * Content-Type is intentionally NOT set so the browser adds the multipart boundary.
 */
export async function uploadConversationPhoto(
  req: ConversationRequest & { photo: File; caption: string }
): Promise<PhotoUploadResponse> {
  const url = getApiUrl(req.apiBase, `/chat/conversations/${req.conversationId}/photos/`);
  const form = new FormData();
  form.append('photo', req.photo, req.photo.name || 'photo');
  form.append('caption', req.caption);

  const response = await fetch(url, {
    method: 'POST',
    headers: authHeaders(req.apiBase, req.sessionToken),
    body: form,
    signal: req.signal,
  });
  if (!response.ok) throw await toApiError(response, 'Uploading photo');
  return await response.json();
}
