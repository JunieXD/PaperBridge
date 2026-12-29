/** 正在输出的文字放在 React 状态外面，来新字时只有订阅它的那一块重画。 */
export class StreamChannel {
  private text = '';
  private listeners = new Set<() => void>();

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = () => this.text;

  set(next: string) {
    if (next === this.text) return;
    this.text = next;
    for (const listener of this.listeners) listener();
  }
}
