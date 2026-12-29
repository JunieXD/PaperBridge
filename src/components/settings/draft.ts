import { create } from 'zustand';
import type { ProviderConfig } from '../../providers/types';
import { useSync } from '../../store/sync';

// In-memory draft store so switching settings tabs or closing & reopening Settings never wipes half-filled inputs.
interface SettingsDraftStore {
  editingProvider: { cfg: ProviderConfig; isPreset: boolean; makeDefault: boolean } | null;
  snippet: string;
  syncDraft: {
    serverInput: string;
    mode: 'login' | 'register';
    username: string;
    password: string;
    inviteCode: string;
    /** 要不要把本机的论文带进账号，登录和注册各选各的 */
    merge: { login: boolean; register: boolean };
  } | null;
  setEditingProvider: (v: SettingsDraftStore['editingProvider']) => void;
  patchEditingCfg: (p: Partial<ProviderConfig>) => void;
  setEditingMakeDefault: (b: boolean) => void;
  setSnippet: (s: string) => void;
  setSyncDraft: (patch: Partial<NonNullable<SettingsDraftStore['syncDraft']>>) => void;
  clearSyncDraft: () => void;
}

/** 登录时默认不合并，免得把上一个账号留在本机的论文带进来；注册新账号时默认把本机的都带上 */
export const DEFAULT_MERGE = { login: false, register: true };

export const useSettingsDraft = create<SettingsDraftStore>()((set) => ({
  editingProvider: null,
  snippet: '',
  syncDraft: null,
  setEditingProvider: (editingProvider) => set({ editingProvider }),
  patchEditingCfg: (p) =>
    set((s) => (s.editingProvider ? { editingProvider: { ...s.editingProvider, cfg: { ...s.editingProvider.cfg, ...p } } } : s)),
  setEditingMakeDefault: (makeDefault) =>
    set((s) => (s.editingProvider ? { editingProvider: { ...s.editingProvider, makeDefault } } : s)),
  setSnippet: (snippet) => set({ snippet }),
  setSyncDraft: (patch) =>
    set((s) => ({
      syncDraft: {
        serverInput: s.syncDraft?.serverInput ?? useSync.getState().serverUrl,
        mode: s.syncDraft?.mode ?? 'login',
        username: s.syncDraft?.username ?? '',
        password: s.syncDraft?.password ?? '',
        inviteCode: s.syncDraft?.inviteCode ?? '',
        merge: s.syncDraft?.merge ?? DEFAULT_MERGE,
        ...patch,
      },
    })),
  clearSyncDraft: () => set({ syncDraft: null }),
}));
