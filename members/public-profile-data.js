(() => {
  const match = location.pathname.match(/^\/([a-z0-9][a-z0-9_-]{2,23})\/?$/);
  const username = match?.[1] === 'dimension' ? null : match?.[1];
  const config = window.dimensionMembersConfig;
  const draft = location.hash.startsWith('#draft=');
  const token = draft ? location.hash.slice(7) : '';
  const previewUrl = '/api/profile-preview?' + new URLSearchParams({ profile: username || '' });

  function previewMedia(kind, asset) {
    return previewUrl + '&' + new URLSearchParams({ kind, asset, token });
  }

  function request(path, { timeout = 12000, ...options } = {}) {
    return fetch(config.url + path, {
      ...options,
      signal: AbortSignal.timeout(timeout),
      headers: { apikey: config.publishableKey, ...options.headers }
    }).then(response => {
      if (!response.ok) {
        const error = new Error('Profile request failed');
        error.status = response.status;
        throw error;
      }
      return response;
    });
  }

  async function readProfile() {
    if (draft) {
      const response = await fetch(previewUrl, { headers: { 'X-Preview-Token': token }, signal: AbortSignal.timeout(9000) });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error('Preview request failed');
      return response.json();
    }
    const path = '/rest/v1/rpc/dimension_public_profile?' + new URLSearchParams({ profile_username: username });
    for (const timeout of [5000, 7000]) {
      try {
        const response = await request(path, { cache: 'no-store', timeout });
        return await response.json();
      } catch (error) {
        if (error.status && error.status < 500) return;
      }
    }
  }

  const profile = username && config ? readProfile() : null;
  window.dimensionPublicProfileData = { username, config, request, profile, draft, previewMedia };
})();
