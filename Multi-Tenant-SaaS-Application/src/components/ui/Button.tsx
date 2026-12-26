import type { ButtonHTMLAttributes } from 'react';

export function Button({ className = '', variant = 'primary', size = 'md', type = 'button', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'outline' | 'ghost' | 'danger';
  size?: 'md' | 'sm' | 'icon';
}) {
  return <button type={type} className={`button button-${variant} button-${size} ${className}`} {...props} />;
}
