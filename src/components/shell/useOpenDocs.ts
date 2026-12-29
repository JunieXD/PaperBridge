import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useMemo } from 'react';
import { db, type DocRecord } from '../../db/db';
import { authorsShort } from '../../library/format';
import { useReader } from '../../store/reader';
import { useTabs } from '../../store/tabs';

export interface OpenDoc {
  id: string;
  title: string;
  /** 作者、年份，放在提示里 */
  note: string;
  active: boolean;
  job?: 'running' | 'paused';
}

/** 已打开的论文，标题跟着文库里的走。 */
export function useOpenDocs(): OpenDoc[] {
  const tabs = useTabs((s) => s.tabs);
  const active = useTabs((s) => s.active);
  const jobs = useReader((s) => s.fullTextJobs);
  const ids = useMemo(() => tabs.map((t) => t.docId).sort().join('\0'), [tabs]);
  const docs = useLiveQuery(async () => (ids ? await db.docs.bulkGet(ids.split('\0')) : []), [ids]);
  return useMemo(() => {
    const byId = new Map((docs ?? []).filter((d): d is DocRecord => !!d).map((d) => [d.id, d]));
    return tabs.map((t) => {
      const d = byId.get(t.docId);
      return {
        id: t.docId,
        title: d?.title || t.title,
        note: d ? [authorsShort(d.meta.authors), d.meta.year].filter(Boolean).join('，') : '',
        active: active.kind === 'doc' && active.docId === t.docId,
        job: jobs[t.docId],
      };
    });
  }, [tabs, active, jobs, docs]);
}

/** 论文在本机或别的设备上删掉以后，把它的标签页也关掉。 */
export function useCloseDeletedDocs() {
  const tabs = useTabs((s) => s.tabs);
  const lastDocId = useTabs((s) => s.lastDocId);
  const ids = useMemo(() => [...new Set([...tabs.map((t) => t.docId), ...(lastDocId ? [lastDocId] : [])])].sort().join('\0'), [tabs, lastDocId]);
  const found = useLiveQuery(async () => {
    const docs = ids ? await db.docs.bulkGet(ids.split('\0')) : [];
    return { ids, alive: docs.filter((d) => d && !d.deletedAt).map((d) => d!.id) };
  }, [ids]);
  useEffect(() => {
    if (found?.ids && found.ids === ids) useTabs.getState().pruneMissing(new Set(found.alive));
  }, [found, ids]);
}
