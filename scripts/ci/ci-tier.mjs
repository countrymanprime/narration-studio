// Which tier this run of CI is (ci.yml): full, or the light tier of a draft pull request. The event carries the draft state as it was when it was made, and
// `cancel-in-progress` keeps the run created last, so a pull request marked ready in the same moment as a push could be left with a run that still says draft, and
// no full run after it (#4568). A run whose event says draft therefore asks what the pull request is now. An answer that cannot be had means the full tier:
// a full run of a draft costs runner time, a light run of a ready pull request leaves it waiting for a check that never comes.
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export async function fullTier({ eventDraft, number, repo, token, apiUrl, fetchImpl = fetch, log = console.log }) {
  if (eventDraft !== 'true') return true;
  try {
    const response = await fetchImpl(`${apiUrl}/repos/${repo}/pulls/${number}`, {
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { draft } = await response.json();
    if (draft !== true) {
      log(`The event says draft, but pull request ${number} is ready now: full tier.`);
      return true;
    }
    return false;
  } catch (error) {
    log(`::warning::could not read pull request ${number} (${error.message}); running the full tier`);
    return true;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { EVENT_DRAFT, PR_NUMBER, GITHUB_REPOSITORY, GITHUB_TOKEN, GITHUB_API_URL, GITHUB_OUTPUT } = process.env;
  const full = await fullTier({ eventDraft: EVENT_DRAFT, number: PR_NUMBER, repo: GITHUB_REPOSITORY, token: GITHUB_TOKEN, apiUrl: GITHUB_API_URL });
  appendFileSync(GITHUB_OUTPUT, `full=${full}\n`);
}
