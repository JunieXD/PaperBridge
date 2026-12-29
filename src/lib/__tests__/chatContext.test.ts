import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '../../providers/types';
import {
  buildCompactedChatHistory,
  buildCompactionMessages,
  formatPriorImageStub,
  normalizeMemorySummary,
  prunePriorMessage,
  shouldTriggerCompaction,
} from '../chatContext';

describe('chatContext engineering & compaction helpers', () => {
  it('replaces prior screenshots with compact stubs without mutating source messages', () => {
    const img1 = { mimeType: 'image/jpeg' as const, data: 'AAA', pageIndex: 0 };
    const img2 = { mimeType: 'image/jpeg' as const, data: 'BBB', pageIndex: 2 };
    expect(formatPriorImageStub([img1])).toBe('[此前已发送 p.1 截图]');
    expect(formatPriorImageStub([img1, img2])).toBe('[此前已发送 p.1、p.3 共 2 张截图]');
    expect(formatPriorImageStub([{ mimeType: 'image/jpeg', data: 'CCC' }])).toBe('[此前已发送 1 张截图]');

    const src: ChatMessage = { role: 'user', content: '解释图中模块', images: [img1] };
    const pruned = prunePriorMessage(src);
    expect(pruned.images).toBeUndefined();
    expect(pruned.content).toBe('[此前已发送 p.1 截图]\n解释图中模块');
    expect(src.images).toHaveLength(1);
  });

  it('prunes overly long prior assistant replies preserving head and conclusion tail', () => {
    const longAns = `开头定义：${'A'.repeat(900)}中间冗长推导${'B'.repeat(900)}最终结论：收敛阶为二阶。`;
    const pruned = prunePriorMessage({ role: 'assistant', content: longAns });
    expect(pruned.content.length).toBeLessThan(longAns.length);
    expect(pruned.content).toContain('开头定义：');
    expect(pruned.content).toContain('[较早回答的中间细节已折叠]');
    expect(pruned.content).toContain('最终结论：收敛阶为二阶。');
  });

  it('keeps only latest 1 prior turn, strips old images, preserves current images, and attaches memory + BM25 recall', () => {
    const oldImg = { mimeType: 'image/jpeg' as const, data: 'OLD', pageIndex: 0 };
    const newImg = { mimeType: 'image/jpeg' as const, data: 'NEW', pageIndex: 4 };
    const history: ChatMessage[] = [
      { role: 'user', content: '超参数 alpha 和学习率怎么设置？', images: [oldImg] },
      { role: 'assistant', content: '论文 (p.3) 将 alpha 设为 3e-4。' },
      { role: 'user', content: '损失函数有哪些项？' },
      { role: 'assistant', content: '包含交叉熵与正则项。' },
      { role: 'user', content: '对比图 2 的曲线', images: [oldImg] },
      { role: 'assistant', content: '图 2 显示收敛速度提升明显。' },
      { role: 'user', content: '刚才说的学习率 alpha 在这个实验里还一样吗？', images: [newImg] },
    ];

    const res = buildCompactedChatHistory(history, {
      memorySummary: '- C_1 表示闭集 (p.1)\n- 主方法为 PPO-Refinery',
      memoryCoveredCount: 0,
    });

    // Keeps only 1 prior turn (2 messages) + current user turn
    expect(res.apiMessages).toHaveLength(3);
    expect(res.apiMessages[0].role).toBe('user');
    expect(res.apiMessages[0].images).toBeUndefined();
    expect(res.apiMessages[0].content).toContain('[此前已发送 p.1 截图]');
    expect(res.apiMessages[1].role).toBe('assistant');
    // Current turn images remain untouched
    expect(res.apiMessages[2].images).toEqual([newImg]);
    // Memory block includes both summary and BM25-recalled uncovered turn
    expect(res.memoryBlock).toContain('<conversation_memory>');
    expect(res.memoryBlock).toContain('PPO-Refinery');
    expect(res.memoryBlock).toContain('3e-4');
    expect(res.uncoveredCount).toBe(4);
  });

  it('evaluates auto and manual compaction thresholds accurately', () => {
    expect(shouldTriggerCompaction(4, 0, 4)).toEqual({ shouldCompact: false, targetCoveredCount: 2, pendingCount: 2 });
    expect(shouldTriggerCompaction(4, 0, 2)).toEqual({ shouldCompact: true, targetCoveredCount: 2, pendingCount: 2 });
    expect(shouldTriggerCompaction(6, 0, 4)).toEqual({ shouldCompact: true, targetCoveredCount: 4, pendingCount: 4 });
    expect(shouldTriggerCompaction(6, 4, 4)).toEqual({ shouldCompact: false, targetCoveredCount: 4, pendingCount: 0 });
  });

  it('builds compact pure-text compaction messages and normalizes fenced summaries', () => {
    const msgs = buildCompactionMessages({
      title: 'Attention',
      to: '简体中文',
      prevSummary: '- 已知 Q/K/V 定义',
      slice: [
        { role: 'user', content: '解释缩放因子', images: [{ mimeType: 'image/jpeg', data: 'X', pageIndex: 3 }] },
        { role: 'assistant', content: '防止点积过大导致梯度消失 (p.4)。' },
      ],
    });
    expect(msgs).toHaveLength(2);
    expect(msgs[0].role).toBe('system');
    expect(msgs[1].content).toContain('已知 Q/K/V 定义');
    expect(msgs[1].content).toContain('[此前已发送 p.4 截图]');
    expect(msgs[1].images).toBeUndefined();

    expect(normalizeMemorySummary('```markdown\n- 要点 1\n- 要点 2\n```')).toBe('- 要点 1\n- 要点 2');
    expect(normalizeMemorySummary('A'.repeat(1500)).length).toBeLessThanOrEqual(1001);
  });
});
