export const humanize = (s: string | null | undefined) =>
  s ? s.charAt(0).toUpperCase() + s.slice(1).replaceAll('_', ' ') : '–';

export const day = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '–';

export const errorText = (e: unknown) =>
  e && typeof e === 'object' && 'message' in e ? String((e as { message: unknown }).message) : 'Something went wrong';
