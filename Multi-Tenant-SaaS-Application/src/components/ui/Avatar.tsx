import { getInitials } from '@/lib/utils';

export function Avatar({ name, color = '#315dc4', size = 'md' }: { name: string; color?: string; size?: 'md' | 'lg' }) {
  return <span className={`avatar avatar-${size}`} style={{ backgroundColor: color }} aria-hidden>{getInitials(name)}</span>;
}
