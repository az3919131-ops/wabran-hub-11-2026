import type { HubUser } from '../data/hubSync';
import type { Role } from '../data/types';

/** App identity of a signed-in hub account. The hub server repeats the same role rule on every read and write. */
export function hubAppUser(hu: HubUser): { id: string; email: string; name: string; role: Role; driver_id: null } {
  const level = hu.access?.equipment ?? 'none';
  const role: Role = hu.role === 'admin' ? 'admin' : level === 'edit' ? 'fleet_supervisor' : 'viewer';
  return { id: 'hub-' + hu.email, email: hu.email, name: hu.name || hu.email, role, driver_id: null };
}

/**
 * Earlier versions let anyone in with /?login=<role> and remembered that user in localStorage.
 * Neither is read any more; both are removed so old links and old browsers fall through to the sign-in screen.
 */
export function clearLegacyEntry(): void {
  try {
    localStorage.removeItem('fleet-local-user');
  } catch {
    /* storage blocked */
  }
  const q = new URLSearchParams(location.search);
  if (!q.has('login')) return;
  q.delete('login');
  q.delete('name');
  const rest = q.toString();
  history.replaceState(null, '', location.pathname + (rest ? `?${rest}` : '') + location.hash);
}
