'use client';
import { useEffect, useState } from 'react';

/** Reads ?filter= from the address bar once the page is in the browser. */
export function useFilter(fallback = 'all'): [string, (f: string) => void] {
  const [filter, setFilter] = useState(fallback);
  useEffect(() => {
    const f = new URLSearchParams(window.location.search).get('filter');
    if (f) setFilter(f);
  }, []);
  const change = (f: string) => {
    setFilter(f);
    const url = new URL(window.location.href);
    if (f === fallback) url.searchParams.delete('filter');
    else url.searchParams.set('filter', f);
    window.history.replaceState(null, '', url);
  };
  return [filter, change];
}
