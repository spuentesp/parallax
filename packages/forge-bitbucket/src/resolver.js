import * as resolverModule from '@forge/resolver';
import { pickClass } from '../../forge/src/interop.js';
import { refreshPullRequest } from './index.js';

/**
 * The pull request action's Forge context, as refreshPullRequest expects it. Forge gives the
 * workspace at the top of the context (`workspaceId`), and the repository and pull request in
 * `extension`, e.g. { workspaceId, extension: { pullRequest: { id }, repository: { uuid } } }.
 */
export function actionTarget(context = {}) {
  const extension = context.extension ?? {};
  return {
    workspace: {
      uuid:
        extension.workspace?.uuid ??
        context.workspaceId ??
        extension.workspaceId ??
        extension.repository?.workspace?.uuid,
    },
    repository: extension.repository,
    pullRequest: extension.pullRequest,
  };
}

// @forge/resolver is CommonJS; a plain default import reaches Forge's bundle as a namespace object
// ("out_namespaceObject is not a constructor"). See packages/forge/src/interop.js.
const Resolver = pickClass(resolverModule);
const resolver = new Resolver();
resolver.define('refreshPullRequest', async ({ context }) =>
  refreshPullRequest(actionTarget(context)),
);

export const handler = resolver.getDefinitions();
