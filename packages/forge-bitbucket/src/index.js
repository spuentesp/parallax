// Parallax for Bitbucket. When a pull request is created or updated, comment what it really
// changes (the stored analysis of its commits), what its description predicts, how the two differ,
// and what to do next. One comment per pull request: later events update it in place.
import api, { route } from '@forge/api';
import { reviewCommits } from '../../forge/src/index.js';
import { FOOTER_MARK, formatComment, HEADER } from './format.js';
import { decideMergeCheck } from './merge-check.js';

async function json(res) {
  if (!res.ok) throw new Error(`Bitbucket answered HTTP ${res.status}`);
  return res.json();
}

/** The Bitbucket and Parallax calls, injectable for tests. */
export const defaultDeps = {
  bitbucket: (path, init) => api.asApp().requestBitbucket(path, init),
  review: reviewCommits,
  jiraBase: () => process.env.JIRA_BASE_URL,
};

export async function handlePullRequest(event, deps = defaultDeps) {
  if (event.selfGenerated) return { skipped: 'self-generated' };
  const ws = event.workspace?.uuid;
  const repoId = event.repository?.uuid;
  const id = event.pullrequest?.id;
  if (!ws || !repoId || id === undefined) return { skipped: 'incomplete event' };

  const pr = await json(
    await deps.bitbucket(route`/2.0/repositories/${ws}/${repoId}/pullrequests/${id}`),
  );
  const slug =
    (pr.destination?.repository?.full_name ?? '').split('/').pop() || event.repository?.slug;
  const info = {
    repo: slug,
    head: pr.source?.commit?.hash,
    base: pr.destination?.commit?.hash,
    branch: pr.source?.branch?.name,
    title: pr.title,
  };
  const review = await deps.review({
    text: `${pr.title ?? ''}\n\n${pr.description ?? ''}`,
    repo: info.repo,
    head: info.head,
    base: info.base,
  });
  const raw = formatComment(review, info, { jiraBase: deps.jiraBase() });

  // Update our earlier comment rather than stacking a new one on every push.
  const comments = await json(
    await deps.bitbucket(
      route`/2.0/repositories/${ws}/${repoId}/pullrequests/${id}/comments?pagelen=100`,
    ),
  );
  const mine = (comments.values ?? []).find(
    (c) => !c.deleted && c.content?.raw?.startsWith(HEADER) && c.content.raw.includes(FOOTER_MARK),
  );
  const body = JSON.stringify({ content: { raw } });
  const headers = { 'content-type': 'application/json' };
  if (mine) {
    await json(
      await deps.bitbucket(
        route`/2.0/repositories/${ws}/${repoId}/pullrequests/${id}/comments/${mine.id}`,
        {
          method: 'PUT',
          headers,
          body,
        },
      ),
    );
    return { updated: mine.id };
  }
  const created = await json(
    await deps.bitbucket(route`/2.0/repositories/${ws}/${repoId}/pullrequests/${id}/comments`, {
      method: 'POST',
      headers,
      body,
    }),
  );
  return { created: created.id };
}

export async function refreshPullRequest(context, deps = defaultDeps) {
  return handlePullRequest(
    {
      workspace: context.workspace,
      repository: context.repository,
      pullrequest: context.pullRequest,
    },
    deps,
  );
}

// Forge trigger entry point.
export async function onPullRequest(event) {
  try {
    const result = await handlePullRequest(event);
    console.log('parallax pull request comment', JSON.stringify(result));
  } catch (e) {
    console.error(
      'parallax pull request comment failed',
      e instanceof Error ? e.message : String(e),
    );
    throw e;
  }
}

export async function onMergeCheck(event) {
  try {
    const result = await runMergeCheck(event);
    console.log(
      'parallax merge check',
      JSON.stringify({ pullRequest: event.pullrequest?.id, ...result }),
    );
    return result;
  } catch (e) {
    console.error('parallax merge check failed', e instanceof Error ? e.message : String(e));
    throw e;
  }
}

export async function runMergeCheck(event, deps = defaultDeps) {
  if (event.selfGenerated) return { success: true, message: 'No pull request change to check.' };
  const ws = event.workspace?.uuid;
  const repoId = event.repository?.uuid;
  const id = event.pullrequest?.id;
  if (!ws || !repoId || id === undefined)
    return {
      success: true,
      message: 'Pull request context is incomplete; no analysis was checked.',
    };
  const pr = await json(
    await deps.bitbucket(route`/2.0/repositories/${ws}/${repoId}/pullrequests/${id}`),
  );
  const repo =
    (pr.destination?.repository?.full_name ?? '').split('/').pop() || event.repository?.slug;
  const review = await deps.review({
    text: `${pr.title ?? ''}\n\n${pr.description ?? ''}`,
    repo,
    head: pr.source?.commit?.hash,
    base: pr.destination?.commit?.hash,
  });
  return decideMergeCheck(review?.pullRequest?.assessment, review?.pullRequest?.note);
}
