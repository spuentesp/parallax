import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({
  default: { asApp: () => ({ requestBitbucket: async () => ({}) }) },
  route: (strings, ...values) =>
    strings.reduce((out, part, i) => out + part + (values[i] ?? ''), ''),
}));

const { decideMergeCheck } = await import('../src/merge-check.js');
const { runMergeCheck } = await import('../src/index.js');

describe('decideMergeCheck', () => {
  const finding = (overrides = {}) => ({
    class: 'Verified',
    compat: 'Breaking',
    affectedDistinct: 1,
    endpoint: 'http:GET /items',
    ...overrides,
  });

  it('fails only for a Verified Breaking finding with at least one proven consumer', () => {
    expect(decideMergeCheck({ findings: [finding()] }).success).toBe(false);
    expect(decideMergeCheck({ findings: [finding({ class: 'NeedsInvestigation' })] }).success).toBe(
      true,
    );
    expect(decideMergeCheck({ findings: [finding({ compat: 'NonBreaking' })] }).success).toBe(true);
    expect(decideMergeCheck({ findings: [finding({ affectedDistinct: 0 })] }).success).toBe(true);
  });

  it('passes and says when analysis is missing', () => {
    expect(decideMergeCheck(undefined)).toEqual({
      success: true,
      message: 'These commits have not been analysed by Parallax; allowing the merge.',
    });
  });
});

describe('runMergeCheck', () => {
  it('loads pull request commits through Bitbucket and evaluates the review result', async () => {
    const requests = [];
    const response = {
      ok: true,
      json: async () => ({
        title: 'Remove items',
        description: '',
        source: { commit: { hash: 'head' } },
        destination: { commit: { hash: 'base' }, repository: { full_name: 'team/repo' } },
      }),
    };
    const result = await runMergeCheck(
      {
        workspace: { uuid: 'workspace' },
        repository: { uuid: 'repo' },
        pullrequest: { id: 12 },
      },
      {
        bitbucket: async (path) => {
          requests.push(String(path));
          return response;
        },
        review: async (input) => {
          expect(input).toMatchObject({ repo: 'repo', head: 'head', base: 'base' });
          return {
            pullRequest: {
              assessment: {
                findings: [
                  {
                    class: 'Verified',
                    compat: 'Breaking',
                    affectedDistinct: 2,
                    endpoint: 'rpc:items',
                  },
                ],
              },
            },
          };
        },
      },
    );
    expect(result.success).toBe(false);
    expect(result.message).toContain('rpc:items');
    expect(requests[0]).toContain('/pullrequests/12');
  });
});
