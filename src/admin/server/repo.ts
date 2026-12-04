// The site's content lives in the Git repository (JSON files and images under src/), and Vercel rebuilds
// the site on every push. Publishing from the panel = one commit to the main branch through the GitHub
// API. Preview = the same files committed to a `preview` branch, which Vercel builds as a preview
// deployment at a fixed address (PREVIEW_URL).
//
// Locally (no GITHUB_TOKEN, not on Vercel) the working copy is used instead: reads come from disk and
// publishing writes the files in place, which the dev server picks up at once.
import { env } from './env';

const API = 'https://api.github.com';
export const repoName = () => env('GITHUB_REPO') ?? 'robertvanliew/hollandtunnelgallery';
export const mainBranch = () => env('GITHUB_BRANCH') ?? 'main';
export const PREVIEW_BRANCH = 'preview';
export const isLocal = () => !env('GITHUB_TOKEN') && !process.env.VERCEL;

async function gh<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const token = env('GITHUB_TOKEN');
  if (!token) throw new Error('Publishing is not set up (GITHUB_TOKEN is missing).');
  const res = await fetch(`${API}/repos/${repoName()}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'htg-admin',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (res.status === 404 && (!init.method || init.method === 'GET')) return null as T;
  if (!res.ok) throw new Error(`GitHub ${init.method ?? 'GET'} ${path}: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return (res.status === 204 ? null : await res.json()) as T;
}

export interface TreeEntry {
  path: string;
  sha: string;
}

/** Files under a folder (one level, or deep), with their blob hashes. */
export async function listFiles(prefix: string, ref = mainBranch()): Promise<TreeEntry[]> {
  if (isLocal()) {
    const fs = await import('node:fs');
    const path = await import('node:path');
    const { createHash } = await import('node:crypto');
    const out: TreeEntry[] = [];
    const walk = (dir: string) => {
      if (!fs.existsSync(dir)) return;
      for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.posix.join(dir, f.name);
        if (f.isDirectory()) walk(p);
        else {
          const buf = fs.readFileSync(p);
          // Same hash Git uses for blobs, so local and GitHub behave alike.
          const sha = createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
          out.push({ path: p, sha });
        }
      }
    };
    walk(prefix.replace(/\/$/, ''));
    return out;
  }
  const tree = await gh<{ tree: { path: string; sha: string; type: string }[] }>(`/git/trees/${ref}?recursive=1`);
  const pre = prefix.replace(/\/$/, '') + '/';
  return (tree?.tree ?? []).filter((t) => t.type === 'blob' && t.path.startsWith(pre)).map(({ path, sha }) => ({ path, sha }));
}

/** One file's bytes, or null if it doesn't exist. */
export async function readFile(path: string, ref = mainBranch()): Promise<Buffer | null> {
  if (isLocal()) {
    const fs = await import('node:fs');
    return fs.existsSync(path) ? fs.readFileSync(path) : null;
  }
  const r = await gh<{ content?: string; encoding?: string; sha: string; size: number }>(
    `/contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`,
  );
  if (!r) return null;
  if (r.content && r.encoding === 'base64') return Buffer.from(r.content, 'base64');
  // Files over 1 MB come without content: fetch the blob.
  const blob = await gh<{ content: string }>(`/git/blobs/${r.sha}`);
  return Buffer.from(blob.content, 'base64');
}

export async function readBlob(sha: string): Promise<Buffer> {
  const blob = await gh<{ content: string }>(`/git/blobs/${sha}`);
  return Buffer.from(blob.content, 'base64');
}

export interface FileChange {
  path: string;
  /** null deletes the file. */
  content: Buffer | null;
}

/** Commits all changes at once. target 'main' publishes; 'preview' force-moves the preview branch to
 *  main + these changes. Returns the new commit hash. */
export async function commit(changes: FileChange[], message: string, target: 'main' | 'preview', author?: string): Promise<string> {
  if (isLocal()) {
    if (target === 'preview') return 'local-preview';
    const fs = await import('node:fs');
    const path = await import('node:path');
    for (const c of changes) {
      if (c.content === null) fs.rmSync(c.path, { force: true });
      else {
        fs.mkdirSync(path.dirname(c.path), { recursive: true });
        fs.writeFileSync(c.path, c.content);
      }
    }
    return `local-${Date.now()}`;
  }
  const main = mainBranch();
  const ref = await gh<{ object: { sha: string } }>(`/git/ref/heads/${main}`);
  const parent = ref.object.sha;
  const base = await gh<{ tree: { sha: string } }>(`/git/commits/${parent}`);
  const tree = [];
  for (const c of changes) {
    if (c.content === null) {
      tree.push({ path: c.path, mode: '100644', type: 'blob', sha: null });
      continue;
    }
    const blob = await gh<{ sha: string }>('/git/blobs', {
      method: 'POST',
      body: JSON.stringify({ content: c.content.toString('base64'), encoding: 'base64' }),
    });
    tree.push({ path: c.path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  const newTree = await gh<{ sha: string }>('/git/trees', {
    method: 'POST',
    body: JSON.stringify({ base_tree: base.tree.sha, tree }),
  });
  const fullMessage = author ? `${message}\n\nPublished from the admin panel by ${author}` : message;
  const c = await gh<{ sha: string }>('/git/commits', {
    method: 'POST',
    body: JSON.stringify({ message: fullMessage, tree: newTree.sha, parents: [parent] }),
  });
  if (target === 'main') {
    await gh(`/git/refs/heads/${main}`, { method: 'PATCH', body: JSON.stringify({ sha: c.sha, force: false }) });
  } else {
    const exists = await gh(`/git/ref/heads/${PREVIEW_BRANCH}`);
    if (exists) await gh(`/git/refs/heads/${PREVIEW_BRANCH}`, { method: 'PATCH', body: JSON.stringify({ sha: c.sha, force: true }) });
    else await gh('/git/refs', { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${PREVIEW_BRANCH}`, sha: c.sha }) });
  }
  return c.sha;
}

/** Which commit a deployed site was built from (src/pages/build.json.ts), or null if unreachable. */
export async function deployedCommit(baseUrl: string): Promise<string | null> {
  try {
    const r = await fetch(`${baseUrl.replace(/\/$/, '')}/build.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) return null;
    const j = (await r.json()) as { commit?: string };
    return j.commit ?? null;
  } catch {
    return null;
  }
}

/** True when `sha` is the deployed commit or an ancestor of it (a later publish also counts as live). */
export async function isDeployed(sha: string, deployed: string | null): Promise<boolean> {
  if (!deployed) return false;
  if (deployed === sha) return true;
  if (isLocal()) return true;
  const cmp = await gh<{ status: string }>(`/compare/${sha}...${deployed}`).catch(() => null);
  return cmp?.status === 'ahead' || cmp?.status === 'identical';
}
