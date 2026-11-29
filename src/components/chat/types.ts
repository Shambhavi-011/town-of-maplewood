export type Language = 'en' | 'fr' | 'es';

export interface Citation {
  title?: string;
  url?: string;
  document_id?: string;
  snippet?: string;
}

export interface Message {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  isStreaming?: boolean;
  notice?: string;
  sourceTitle?: string;
  sourceUrl?: string;
  permitLink?: {
    title: string;
    url: string;
    fee: string;
  };
  citations?: Citation[];

  /** Server-side message id once this bubble is known to the Wayhall backend. */
  serverId?: string;
  /** Text actually sent to the API when it differs from what is displayed (e.g. photo-only message). */
  sentText?: string;
  /** Local user/streamed messages that should be matched to their server copy instead of duplicated. */
  awaitingServerId?: boolean;
  /** Reply buttons offered by Wayhall for this message. */
  quickReplies?: string[];
  /** Photo attached by the resident (local object-URL preview only; never persisted). */
  photo?: {
    url: string;
    status: 'uploading' | 'sent';
  };
}

export interface QuickPrompt {
  label: string;
  query: string;
}
