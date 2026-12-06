type Turnstile = {
  render: (element: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
  reset: (id: string) => void;
};

export function getQrTurnstile() {
  return (window as Window & { turnstile?: Turnstile }).turnstile;
}
