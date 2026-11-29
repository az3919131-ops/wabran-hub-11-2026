import * as Dialog from '@radix-ui/react-dialog';
import { cva, type VariantProps } from 'class-variance-authority';
import { clsx, type ClassValue } from 'clsx';
import { Loader2, X } from 'lucide-react';
import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ButtonHTMLAttributes,
  type HTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { twMerge } from 'tailwind-merge';

export const cn = (...i: ClassValue[]) => twMerge(clsx(i));

/* ------------------------------------------------------------ Button */
const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-lg text-sm font-bold transition-colors disabled:pointer-events-none disabled:opacity-50 focus-visible:outline-none',
  {
    variants: {
      variant: {
        primary: 'bg-navy text-white hover:bg-navy-700',
        brand: 'bg-teal text-white hover:bg-teal/90',
        secondary: 'bg-navy-50 text-navy hover:bg-navy-100',
        outline: 'border border-slate-300 bg-white text-navy hover:bg-slate-50',
        ghost: 'text-navy hover:bg-navy-50',
        danger: 'bg-danger text-white hover:bg-danger/90',
        success: 'bg-success text-white hover:bg-success/90',
      },
      size: { sm: 'h-8 px-3 text-xs', md: 'h-9 px-4', lg: 'h-11 px-6 text-base', icon: 'h-9 w-9' },
    },
    defaultVariants: { variant: 'primary', size: 'md' },
  },
);
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  loading?: boolean;
}
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, loading, children, disabled, type = 'button', ...p }, ref) => (
  <button ref={ref} type={type} disabled={disabled || loading} className={cn(buttonVariants({ variant, size }), className)} {...p}>
    {loading && <Loader2 className="h-4 w-4 animate-spin" />}
    {children}
  </button>
));
Button.displayName = 'Button';

/* ------------------------------------------------------------ Card / Badge */
export const Card = ({ className, ...p }: HTMLAttributes<HTMLDivElement>) => <div className={cn('card', className)} {...p} />;
export const CardHeader = ({ title, subtitle, actions, className }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; className?: string }) => (
  <div className={cn('flex flex-wrap items-start justify-between gap-2 border-b border-slate-100 px-4 py-3', className)}>
    <div className="min-w-0">
      <h3 className="text-sm font-extrabold text-navy">{title}</h3>
      {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

export type Tone = 'green' | 'yellow' | 'orange' | 'red' | 'darkred' | 'gray' | 'blue' | 'teal' | 'navy';
const toneClass: Record<Tone, string> = {
  green: 'bg-success/10 text-success ring-success/30',
  yellow: 'bg-yellow-100 text-yellow-800 ring-yellow-300',
  orange: 'bg-warning/15 text-orange-700 ring-warning/40',
  red: 'bg-danger/10 text-danger ring-danger/30',
  darkred: 'bg-red-900 text-white ring-red-900',
  gray: 'bg-slate-100 text-slate-600 ring-slate-300',
  blue: 'bg-brand/10 text-brand ring-brand/30',
  teal: 'bg-teal/10 text-teal ring-teal/30',
  navy: 'bg-navy text-white ring-navy',
};
export const Badge = ({ tone = 'gray', className, children, title }: { tone?: Tone; className?: string; children: ReactNode; title?: string }) => (
  <span title={title} className={cn('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-inset', toneClass[tone], className)}>
    {children}
  </span>
);

/* ------------------------------------------------------------ form controls */
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => <input ref={ref} className={cn('field', className)} {...p} />);
Input.displayName = 'Input';
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(({ className, ...p }, ref) => <textarea ref={ref} className={cn('field', className)} rows={3} {...p} />);
Textarea.displayName = 'Textarea';
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(({ className, children, ...p }, ref) => (
  <select ref={ref} className={cn('field pe-8', className)} {...p}>
    {children}
  </select>
));
Select.displayName = 'Select';
export const Field = ({ label, hint, children, className, required }: { label: ReactNode; hint?: ReactNode; children: ReactNode; className?: string; required?: boolean }) => (
  <label className={cn('block space-y-1', className)}>
    <span className="text-xs font-bold text-slate-600">
      {label}
      {required && <span className="text-danger"> *</span>}
    </span>
    {children}
    {hint && <span className="block text-[11px] text-slate-500">{hint}</span>}
  </label>
);

/* ------------------------------------------------------------ Modal */
export function Modal({ open, onClose, title, children, footer, wide }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-navy/50 backdrop-blur-[1px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className={cn('fixed start-1/2 top-1/2 z-50 flex max-h-[92vh] w-[calc(100vw-1rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl bg-white shadow-2xl rtl:translate-x-1/2', wide ? 'max-w-3xl' : 'max-w-lg')}
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <Dialog.Title className="text-base font-extrabold">{title}</Dialog.Title>
            <Dialog.Close className="rounded-md p-1 text-slate-500 hover:bg-slate-100" aria-label="close">
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
          {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 px-4 py-3">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/* ------------------------------------------------------------ Tabs */
export function Tabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: Array<{ id: T; label: ReactNode; count?: number }> }) {
  return (
    <div role="tablist" className="no-scrollbar flex gap-1 overflow-x-auto border-b border-slate-200">
      {items.map((it) => (
        <button
          key={it.id}
          role="tab"
          aria-selected={value === it.id}
          onClick={() => onChange(it.id)}
          className={cn('shrink-0 border-b-2 px-3 py-2 text-sm font-bold transition-colors', value === it.id ? 'border-teal text-teal' : 'border-transparent text-slate-500 hover:text-navy')}
        >
          {it.label}
          {it.count !== undefined && <span className="ms-1.5 rounded-full bg-slate-100 px-1.5 text-[10px]">{it.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ misc */
export const Spinner = ({ className }: { className?: string }) => <Loader2 className={cn('h-5 w-5 animate-spin text-teal', className)} />;
export const Empty = ({ icon, title, hint, action }: { icon?: ReactNode; title: ReactNode; hint?: ReactNode; action?: ReactNode }) => (
  <div className="flex flex-col items-center gap-2 px-4 py-10 text-center text-slate-500">
    {icon}
    <div className="text-sm font-bold text-slate-600">{title}</div>
    {hint && <div className="max-w-md text-xs">{hint}</div>}
    {action}
  </div>
);
export const Notice = ({ tone = 'blue', title, children, className }: { tone?: 'blue' | 'yellow' | 'red' | 'green'; title?: ReactNode; children?: ReactNode; className?: string }) => {
  const c = { blue: 'border-brand/30 bg-brand/5 text-brand', yellow: 'border-warning/40 bg-warning/10 text-orange-800', red: 'border-danger/30 bg-danger/5 text-danger', green: 'border-success/30 bg-success/5 text-success' }[tone];
  return (
    <div className={cn('rounded-lg border px-3 py-2 text-xs leading-relaxed', c, className)} role={tone === 'red' ? 'alert' : 'note'}>
      {title && <div className="font-extrabold">{title}</div>}
      {children}
    </div>
  );
};
export const PageTitle = ({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) => (
  <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
    <div className="min-w-0">
      <h1 className="text-xl font-extrabold text-navy sm:text-2xl">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
    </div>
    {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

/* ------------------------------------------------------------ toasts */
interface Toast {
  id: number;
  tone: 'success' | 'error' | 'info';
  text: string;
}
const ToastCtx = createContext<{ toast: (text: string, tone?: Toast['tone']) => void }>({ toast: () => undefined });
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const toast = useCallback((text: string, tone: Toast['tone'] = 'success') => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, tone, text }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), tone === 'error' ? 7000 : 3500);
  }, []);
  const v = useMemo(() => ({ toast }), [toast]);
  return (
    <ToastCtx.Provider value={v}>
      {children}
      <div className="no-print pointer-events-none fixed bottom-4 start-1/2 z-[60] flex w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 flex-col gap-2 rtl:translate-x-1/2" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={cn('pointer-events-auto rounded-lg px-4 py-2.5 text-sm font-bold text-white shadow-lg', t.tone === 'success' ? 'bg-success' : t.tone === 'error' ? 'bg-danger' : 'bg-navy')}>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export const Checkbox = ({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: ReactNode }) => (
  <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
    <input type="checkbox" className="h-4 w-4 rounded border-slate-300 accent-teal" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    {label}
  </label>
);
