export interface ToastItem {
  id: number;
  message: string;
  kind: 'info' | 'error';
}

export function ToastStack({ items }: { items: ToastItem[] }) {
  return (
    <div className="toast-wrap">
      {items.map((item) => (
        <div key={item.id} className={`toast ${item.kind === 'error' ? 'is-error' : ''}`}>
          {item.message}
        </div>
      ))}
    </div>
  );
}
