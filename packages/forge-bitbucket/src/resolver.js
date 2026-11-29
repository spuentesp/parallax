import Resolver from '@forge/resolver';
import { refreshPullRequest } from './index.js';

const resolver = new Resolver();
resolver.define('refreshPullRequest', async ({ context }) => {
  const extension = context.extension ?? {};
  return refreshPullRequest({
    workspace: {
      uuid:
        extension.workspace?.uuid ?? extension.workspaceId ?? extension.repository?.workspace?.uuid,
    },
    repository: extension.repository,
    pullRequest: extension.pullRequest,
  });
});

export const handler = resolver.getDefinitions();
