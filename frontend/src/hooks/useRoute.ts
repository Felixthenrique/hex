import type { Route } from '../types';
import { useEffect, useState } from 'react';

function route(): Route {
  const p = location.hash.replace(/^#\/?/, '').split('/');
  if (p[0] === 'status') return { page: 'status' };
  if (p[0] === 'incidentes') return { page: 'incidents' };
  if (p[0] === 'novo') return { page: 'new' };
  if (p[0] === 'monitores' && p[1])
    return { page: p[2] === 'editar' ? 'edit' : 'detail', id: p[1] };
  if (p[0] === 'monitores') return { page: 'monitors' };
  return { page: 'overview' };
}

export function useRoute() {
  const [value, setValue] = useState(route);
  useEffect(() => {
    const update = () => {
      setValue(route());
      window.scrollTo({ top: 0, behavior: 'instant' });
    };
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);
  return value;
}
