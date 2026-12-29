import { useRef, useState } from 'react';
import { db } from '../../db/db';
import { download } from '../../services/export';
import { normalizeChatSystem, useSettings } from '../../store/settings';
import { confirmAction, toast } from '../../ui/feedback';

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function FileButton({ label, accept, disabled, onFile }: { label: string; accept: string; disabled?: boolean; onFile: (f: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="btn" disabled={disabled} onClick={() => ref.current?.click()}>
        {label}
      </button>
      <input
        ref={ref}
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onFile(f);
        }}
      />
    </>
  );
}

function exportSettings() {
  const s = useSettings.getState();
  const { providers, translateProviderId, chatProviderId, sourceLang, targetLang, proxyUrl, selectionAction, theme, pdfTheme, look, concurrency, batchSize, prompts, chatMode, readerFontSize } = s;
  const data = { providers, translateProviderId, chatProviderId, sourceLang, targetLang, proxyUrl, selectionAction, theme, pdfTheme, look, concurrency, batchSize, prompts, chatMode, readerFontSize };
  download('paperbridge-settings.json', JSON.stringify(data, null, 2), 'application/json');
}

async function importSettings(f: File) {
  try {
    const data = JSON.parse(await f.text());
    if (!Array.isArray(data.providers)) throw new Error('这不是 PaperBridge 的设置文件');
    if (data.prompts?.chatSystem) data.prompts = { ...data.prompts, chatSystem: normalizeChatSystem(String(data.prompts.chatSystem)) };
    useSettings.getState().set(data);
    toast('设置已导入');
  } catch (e) {
    toast(`没导入成：${errorText(e)}`, 'err');
  }
}

export function DataSection() {
  const [progress, setProgress] = useState('');
  const busy = progress !== '';

  const backup = async () => {
    setProgress('正在打包');
    try {
      const { exportLibrary } = await import('../../library/backup');
      const blob = await exportLibrary(setProgress);
      download(`paperbridge-backup-${new Date().toLocaleDateString('sv-SE')}.zip`, blob, 'application/zip');
      toast(`备份好了，${(blob.size / 1048576).toFixed(1)} MB`);
    } catch (e) {
      toast(`没备份成：${errorText(e)}`, 'err');
    } finally {
      setProgress('');
    }
  };
  const restore = async (f: File) => {
    setProgress('正在恢复');
    try {
      const { importLibrary } = await import('../../library/backup');
      const r = await importLibrary(f, setProgress);
      toast(`恢复好了：${r.docs} 篇论文，${r.notes} 条笔记${r.skippedDocs ? `，${r.skippedDocs} 篇本来就有` : ''}`);
    } catch (e) {
      toast(`没恢复成：${errorText(e)}`, 'err');
    } finally {
      setProgress('');
    }
  };
  const clearTranslations = async () => {
    const n = await db.translations.count();
    if (!(await confirmAction({ title: '清除全部翻译缓存？', body: `有 ${n} 条。清除以后，再看译文要重新翻译。`, confirm: '清除', danger: true }))) return;
    await db.translations.clear();
    toast('翻译缓存已清除');
  };

  return (
    <>
      <section className="form">
        <h3>整个文库</h3>
        <p className="hint">论文、分类、标签、笔记、术语、对话和翻译缓存都在备份里，API Key 不在。恢复是合并进来，不会盖掉已有的。</p>
        <div className="line wrap">
          <button type="button" className="btn primary" disabled={busy} onClick={() => void backup()}>
            备份
          </button>
          <FileButton label="从备份恢复" accept=".zip,application/zip" disabled={busy} onFile={(f) => void restore(f)} />
          {busy && (
            <span className="line hint">
              <span className="spin" />
              {progress}
            </span>
          )}
        </div>
      </section>
      <section className="form">
        <h3>设置</h3>
        <p className="hint">导出的文件里有 API Key，别随便发给别人。</p>
        <div className="line wrap">
          <button type="button" className="btn" onClick={exportSettings}>
            导出设置
          </button>
          <FileButton label="导入设置" accept="application/json" onFile={(f) => void importSettings(f)} />
        </div>
      </section>
      <section className="form">
        <h3>缓存</h3>
        <div className="line wrap">
          <button type="button" className="btn" onClick={() => void clearTranslations()}>
            清除翻译缓存
          </button>
          <button
            type="button"
            className="btn"
            title="段落切得不对时用。重新打开论文后生效。"
            onClick={() => void db.paragraphs.clear().then(() => toast('重新打开论文后，会再切一次段落'))}
          >
            重新切分段落
          </button>
        </div>
      </section>
    </>
  );
}
