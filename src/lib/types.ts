export type Mode = "auto" | "chat" | "web" | "research" | "code" | "agent" | "image";
export type Provider = "local" | "openrouter" | "custom";

export interface ModelRef {
  provider: Provider;
  id: string; // GGUF download URL for local, model name otherwise
  label: string;
}

export interface Attachment {
  name: string;
  kind: "image" | "text" | "video" | "audio";
  text?: string;
  images?: string[]; // data URLs
  audio?: string; // base64 wav
}

export interface Message {
  id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  images?: string[];
  attachments?: Attachment[];
  meta?: string;
  /** Which assistant wrote this (group chats show the name above the bubble). */
  assistantId?: string;
  assistantName?: string;
}

export interface Chat {
  id: string;
  title: string;
  assistantId: string;
  /** Set when this is a group chat: the assistants that talk here. */
  members?: string[];
  messages: Message[];
  updated: number;
}

export interface Params {
  temperature: number;
  topP: number;
  topK: number;
  minP: number;
  repeatPenalty: number;
  maxTokens: number;
  context: number;
  threads: number; // 0 = automatic
  gpu: boolean;
  thinking: boolean;
}

export interface Assistant {
  id: string;
  name: string;
  emoji: string;
  role: string;
  personality: string;
  model: ModelRef | null; // null = app default
  unrestricted: boolean;
}

export interface Knowledge {
  id: string;
  title: string;
  source: string;
  text: string;
  /** Short bullet list of key points, produced when the item was learned. */
  summary?: string[];
  /** Who this is taught to: "all", or one assistant's id. */
  audience?: string;
  created: number;
  enabled: boolean;
}

export interface Skill {
  id: string;
  name: string;
  description: string;
  content: string;
  enabled: boolean;
}

export interface McpServer {
  id: string;
  name: string;
  url: string;
  token: string;
  enabled: boolean;
  tools: { name: string; description?: string; inputSchema?: unknown }[];
}

export interface Settings {
  theme: string;
  style: string;
  accent: string;
  fontSize: number;
  defaultModel: ModelRef | null;
  params: Params;
  openrouterKey: string;
  customUrl: string;
  customKey: string;
  customModel: string;
  imageProvider: "openrouter" | "custom";
  imageModel: string;
  bridgeUrl: string;
  bridgeToken: string;
  terminalEnabled: boolean;
  phoneEnabled: boolean;
  confirmActions: boolean;
  maxSteps: number;
  speakReplies: boolean;
  voiceLang: string;
  /** Server that serves /api for the offline Android bundle. Empty = same origin. */
  apiBase: string;
  syncCode: string;
}

export interface LocalModel {
  url: string;
  label: string;
  size: number;
}

export interface AppState {
  chats: Chat[];
  activeChat: string | null;
  assistants: Assistant[];
  knowledge: Knowledge[];
  skills: Skill[];
  mcp: McpServer[];
  files: Record<string, string>;
  localModels: LocalModel[];
  settings: Settings;
}
