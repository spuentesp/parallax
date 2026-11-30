import * as resolverModule from '@forge/resolver';
import { pickClass } from '../../forge/src/interop.js';
import { refreshPullRequest } from './index.js';

// @forge/resolver is CommonJS; a plain default import reaches Forge's bundle as a namespace object
// ("out_namespaceObject is not a constructor"). See packages/forge/src/interop.js.
const Resolver = pickClass(resolverModule);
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
