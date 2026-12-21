export const inr = (n: number) => `₹${Number(n).toLocaleString('en-IN')}`;
export const cap = (s?: string | null) => (s ? s.charAt(0).toUpperCase() + s.slice(1).replaceAll('_', ' ') : '');
export const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
