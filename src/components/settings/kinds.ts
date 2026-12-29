import { LLM_KINDS, type ProviderKind } from '../../providers/types';

export const KIND_LABEL: Record<ProviderKind, string> = {
  openai: '兼容 OpenAI',
  anthropic: 'Anthropic Claude',
  gemini: 'Google Gemini',
  deepl: 'DeepL',
  'google-translate': 'Google 翻译',
  baidu: '百度翻译',
  youdao: '有道智云',
};

export const isLLM = (k: ProviderKind) => LLM_KINDS.includes(k);
