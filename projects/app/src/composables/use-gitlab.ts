import type { Source } from '~/base/default';

import { useLoader } from '~/composables/use-loader';

export function useGitlab(source: Source) {
  const config = useRuntimeConfig();
  // Only GitLab sources reach here, and they always have a URL (only SSH sources have none).
  const url = source.url ?? '';
  const apiUrl = url.includes('/api/') ? url : url + '/api/v4';
  const { start, stop } = useLoader();

  async function getGroups() {
    start();
    const params: URLSearchParams = new URLSearchParams({
      page: '1',
      per_page: '100',
    });

    const result = useFetch(`${apiUrl}/groups?${params}`, {
      headers: {
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Origin': '*',
        Authorization: `Bearer ${source.token}`,
      },
    });

    result.finally(() => {
      stop();
    });

    return result;
  }

  async function getProjects() {
    start();
    const params: URLSearchParams = new URLSearchParams({
      membership: 'true',
      page: '1',
      per_page: '100',
    });

    const result = useFetch(`${apiUrl}/projects?${params}`, {
      headers: {
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Origin': '*',
        Authorization: `Bearer ${source.token}`,
      },
    });

    result.finally(() => {
      stop();
    });

    return result;
  }

  async function getProjectById(id: string) {
    return useFetch(`${apiUrl}/project/${id}`, {
      headers: {
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Origin': '*',
        Authorization: `Bearer ${source.token}`,
      },
    });
  }

  async function getBranches(id: string) {
    start();
    const params: URLSearchParams = new URLSearchParams({
      page: '1',
      per_page: '100',
    });

    const result = useFetch(`${apiUrl}/projects/${id}/repository/branches?${params}`, {
      headers: {
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Origin': '*',
        Authorization: `Bearer ${source.token}`,
      },
    });

    result.finally(() => {
      stop();
    });

    return result;
  }

  async function getReleases(id: string) {
    start();
    const params: URLSearchParams = new URLSearchParams({
      page: '1',
      per_page: '100',
    });

    const result = useFetch(`${apiUrl}/projects/${id}/releases?${params}`, {
      headers: {
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Origin': '*',
        Authorization: `Bearer ${source.token}`,
      },
    });

    result.finally(() => {
      stop();
    });

    return result;
  }

  async function checkWebhookExist(id: string) {
    if (config.public.env === 'dev') {
      return true;
    }
    let webhook = null;

    const result = await useFetch(`${apiUrl}/projects/${id}/hooks`, {
      headers: {
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Origin': '*',
        Authorization: `Bearer ${source.token}`,
      },
      method: 'GET',
    });

    if (Array.isArray(result.data.value)) {
      webhook = result.data.value.find((value) => value.url === config.public.host + '/webhook');
    }

    // eslint-disable-next-line no-console
    console.log('checkWebhookExist', webhook);

    return webhook;
  }

  async function addProjectWebhook(id: string) {
    if (config.public.env === 'dev') {
      return { data: { id: 'dev' } };
    }
    const webhookExist = await checkWebhookExist(id);
    if (webhookExist) {
      // DEV-4068: a hook created before webhook secrets existed gets the secret of this source now.
      // GitLab never returns the token of a hook, so it is set again; the call is idempotent.
      if (source.webhookSecret) {
        await useFetch(`${apiUrl}/projects/${id}/hooks/${webhookExist.id}`, {
          body: { token: source.webhookSecret, url: webhookExist.url },
          headers: {
            'Access-Control-Allow-Headers': '*',
            'Access-Control-Allow-Origin': '*',
            Authorization: `Bearer ${source.token}`,
          },
          method: 'PUT',
        });
      }
      return { data: { id: webhookExist.id } };
    }

    const body: Record<string, unknown> = {
      merge_requests_events: true,
      push_events: true,
      releases_events: true,
      url: config.public.host + '/webhook',
    };
    // DEV-4068: GitLab sends the secret as X-Gitlab-Token; the API checks it per source.
    if (source.webhookSecret) {
      body.token = source.webhookSecret;
    }

    return useFetch(`${apiUrl}/projects/${id}/hooks`, {
      body: body,
      headers: {
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Origin': '*',
        Authorization: `Bearer ${source.token}`,
      },
      method: 'POST',
    });
  }

  async function removeProjectWebhook(id: string, hookId: string) {
    if (config.public.env === 'dev') {
      return { data: true };
    }

    return useFetch(`${apiUrl}/projects/${id}/hooks/${hookId}`, {
      headers: {
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Allow-Origin': '*',
        Authorization: `Bearer ${source.token}`,
      },
      method: 'DELETE',
    });
  }

  return {
    addProjectWebhook,
    getBranches,
    getGroups,
    getProjectById,
    getProjects,
    getReleases,
    removeProjectWebhook,
  };
}
