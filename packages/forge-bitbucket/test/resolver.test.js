import { describe, expect, it } from 'vitest';
import { actionTarget, handler } from '../src/resolver.js';

describe('pull request action resolver', () => {
  it('builds the Forge resolver', () => {
    expect(typeof handler).toBe('function');
  });

  it('takes the workspace from the top of the context Forge sends', () => {
    // Shape logged from production (bitbucket:repoPullRequestAction, 2026-11-30).
    const context = {
      accountId: 'a',
      workspaceId: '{ws-uuid}',
      extension: {
        pullRequest: { id: 2 },
        repository: { uuid: '{repo-uuid}' },
        type: 'bitbucket:repoPullRequestAction',
      },
    };
    expect(actionTarget(context)).toEqual({
      workspace: { uuid: '{ws-uuid}' },
      repository: { uuid: '{repo-uuid}' },
      pullRequest: { id: 2 },
    });
  });
});
