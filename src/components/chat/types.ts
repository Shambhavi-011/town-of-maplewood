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
