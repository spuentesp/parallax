import { invoke } from '@forge/bridge';

const status = document.querySelector('#status');
try {
  const result = await invoke('refreshPullRequest');
  status.textContent = result.created
    ? 'Parallax review refreshed.'
    : result.updated
      ? 'Parallax review updated.'
      : `Parallax review was not refreshed: ${result.skipped ?? 'unknown result'}.`;
} catch (error) {
  status.textContent = `Parallax could not refresh the review: ${error.message}`;
}
