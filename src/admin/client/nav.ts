// Navigation between screens without reloading (set up by app.ts).
let goImpl: (path: string, replace?: boolean) => void = (p) => { location.href = p; };
export const setGo = (fn: typeof goImpl) => { goImpl = fn; };
export const go = (path: string, replace = false) => goImpl(path, replace);

export interface Boot { user: { id: number; email: string; name: string; role: 'owner' | 'editor' } | null; view: string; password?: boolean }
export const boot = (): Boot => JSON.parse(document.getElementById('boot')!.textContent || '{}');
