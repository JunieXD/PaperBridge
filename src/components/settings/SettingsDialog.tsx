import { useEffect, useState } from 'react';
import { desktop } from '../../lib/desktop';
import type { SettingsSection } from '../../lib/nav';
import { useSettings } from '../../store/settings';
import { Dialog } from '../../ui/Dialog';
import { Icon, type IconName } from '../../ui/Icon';
import { AboutSection } from './AboutSection';
import { DataSection } from './DataSection';
import { useSettingsDraft } from './draft';
import { LookSection } from './LookSection';
import { PromptsSection } from './PromptsSection';
import { ProvidersSection } from './ProvidersSection';
import { detectAvailableProxy } from './proxy';
import { ProxySection } from './ProxySection';
import { SyncSection } from './SyncSection';
import { TranslateSection } from './TranslateSection';

const SECTIONS: { id: SettingsSection; label: string; icon: IconName }[] = [
  { id: 'look', label: '外观', icon: 'palette' },
  { id: 'providers', label: 'API 服务', icon: 'key' },
  { id: 'translate', label: '翻译与问答', icon: 'translate' },
  { id: 'prompts', label: '提示词', icon: 'prompt' },
  { id: 'sync', label: '云同步', icon: 'cloud' },
  { id: 'proxy', label: '跨域代理', icon: 'globe' },
  { id: 'data', label: '数据', icon: 'data' },
  { id: 'about', label: '版本', icon: 'info' },
];

export function SettingsDialog({ open, section: wanted, onClose }: { open: boolean; section: SettingsSection; onClose: () => void }) {
  const [section, setSection] = useState(wanted);
  const [asked, setAsked] = useState({ open, wanted });
  if (asked.open !== open || asked.wanted !== wanted) {
    setAsked({ open, wanted });
    if (open) setSection(wanted);
  }
  const [detectedProxy, setDetectedProxy] = useState<string | null>(null);
  const unsaved = {
    providers: useSettingsDraft((s) => !!s.editingProvider || !!s.snippet.trim()),
    sync: useSettingsDraft((s) => !!s.syncDraft && (!!s.syncDraft.username.trim() || !!s.syncDraft.password)),
  } as Partial<Record<SettingsSection, boolean>>;

  useEffect(() => {
    if (!open || desktop()) return;
    let alive = true;
    void detectAvailableProxy(useSettings.getState().proxyUrl).then((found) => {
      if (!alive || !found) return;
      setDetectedProxy(found);
      if (!useSettings.getState().proxyUrl.trim()) useSettings.getState().set({ proxyUrl: found });
    });
    return () => {
      alive = false;
    };
  }, [open]);

  return (
    <Dialog open={open} onClose={onClose} title="设置" size="lg" className="settings">
      <nav className="settings-nav" aria-label="设置分类">
        {SECTIONS.map((s) => (
          <button key={s.id} type="button" className="row" aria-current={section === s.id || undefined} onClick={() => setSection(s.id)}>
            <Icon name={s.icon} on={section === s.id} />
            <span className="row-t">{s.label}</span>
            {unsaved[s.id] && <i className="dot" title="有填了一半的内容" />}
          </button>
        ))}
      </nav>
      <div className="settings-body scroll" key={section}>
        {section === 'look' && <LookSection />}
        {section === 'providers' && <ProvidersSection detectedProxy={detectedProxy} onOpenSection={setSection} />}
        {section === 'translate' && <TranslateSection />}
        {section === 'prompts' && <PromptsSection />}
        {section === 'sync' && <SyncSection onOpenSection={setSection} />}
        {section === 'proxy' && <ProxySection onOpenSection={setSection} />}
        {section === 'data' && <DataSection />}
        {section === 'about' && <AboutSection />}
      </div>
    </Dialog>
  );
}
