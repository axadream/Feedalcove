import { forwardRef, type ComponentPropsWithoutRef } from 'react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface IconButtonProps extends Omit<ComponentPropsWithoutRef<'button'>, 'children' | 'aria-label'> {
  /** Required: becomes aria-label and title. */
  label: string;
  icon: LucideIcon;
  size?: 'sm' | 'md';
  /** Highlighted state (e.g. active view or sort). */
  active?: boolean;
  /** Toggle state; sets aria-pressed. */
  pressed?: boolean;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon: Icon, size = 'md', active = false, pressed, className, type = 'button', ...rest },
  ref,
) {
  // In px, like the icon: buttons that grow with the text would push each other off a phone screen.
  const box = size === 'sm' ? 'h-[32px] w-[32px]' : 'h-[var(--hit-min)] w-[var(--hit-min)]';
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      className={cn(
        'focus-ring inline-flex shrink-0 items-center justify-center rounded-sm select-none',
        'transition-[background-color,color,transform] duration-[var(--duration-instant)] ease-standard',
        'active:scale-95 disabled:opacity-50 disabled:pointer-events-none aria-disabled:opacity-50',
        active ? 'bg-accent-soft text-accent' : 'text-text-muted hover:bg-card hover:text-text',
        box,
        'pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]',
        className,
      )}
      {...rest}
    >
      <Icon aria-hidden="true" size={size === 'sm' ? 16 : 18} strokeWidth={1.75} />
    </button>
  );
});
