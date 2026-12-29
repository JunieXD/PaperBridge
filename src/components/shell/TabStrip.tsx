import { useEffect, useRef, useState } from 'react';
import { useTabs } from '../../store/tabs';
import { Icon } from '../../ui/Icon';
import { DocJob } from './DocsMenu';
import { useOpenDocs } from './useOpenDocs';

/** 论文标签页：拖动排序，滚轮横向滚动，中键关闭。 */
export function TabStrip() {
  const docs = useOpenDocs();
  const { activateDoc, closeTab, moveTab } = useTabs.getState();
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const activeId = docs.find((d) => d.active)?.id;

  useEffect(() => {
    ref.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);

  return (
    <div
      ref={ref}
      className="tabstrip"
      role="tablist"
      aria-label="已打开的论文"
      onWheel={(e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY;
      }}
    >
      {docs.map((d, i) => (
        <div
          key={d.id}
          className="doctab"
          role="tab"
          tabIndex={0}
          aria-selected={d.active}
          data-drop={drag && drag.over === i && drag.from !== i ? (drag.from < i ? 'after' : 'before') : undefined}
          title={[d.title, d.note].filter(Boolean).join('\n')}
          draggable
          onClick={() => activateDoc(d.id)}
          onAuxClick={(e) => {
            if (e.button !== 1) return;
            e.preventDefault();
            closeTab(d.id);
          }}
          onKeyDown={(e) => {
            if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
            e.preventDefault();
            activateDoc(d.id);
          }}
          onDragStart={(e) => {
            setDrag({ from: i, over: i });
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', d.id);
          }}
          onDragOver={(e) => {
            if (!drag) return;
            e.preventDefault();
            if (drag.over !== i) setDrag({ ...drag, over: i });
          }}
          onDrop={(e) => e.preventDefault()}
          onDragEnd={() => {
            if (drag && drag.from !== drag.over) moveTab(drag.from, drag.over);
            setDrag(null);
          }}
        >
          <DocJob doc={d} />
          <span className="clip">{d.title}</span>
          <button
            type="button"
            aria-label={`关闭 ${d.title}`}
            onClick={(e) => {
              e.stopPropagation();
              closeTab(d.id);
            }}
          >
            <Icon name="close" size="sm" />
          </button>
        </div>
      ))}
    </div>
  );
}
