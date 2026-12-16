/* @meta
{
  "name": "linuxdo/topic",
  "description": "Get a Linux.do topic by id",
  "domain": "linux.do",
  "args": {
    "id": {"required": true, "description": "Linux.do topic id"},
    "posts": {"required": false, "description": "Number of posts to return (default: 20, max: 100)"}
  },
  "capabilities": ["network"],
  "readOnly": true,
  "example": "bb-browser site linuxdo/topic 1812710 --posts 10"
}
*/

async function(args) {
  const id = String(args.id || '').trim();
  if (!id) {
    return { error: 'missing required argument "id"' };
  }

  const postLimit = Math.min(parseInt(args.posts, 10) || 20, 100);
  const endpoints = [
    `https://linux.do/t/${id}.json`,
    `https://linux.do/t/topic/${id}.json`
  ];

  const CHALLENGE_RE = /Just a moment|请稍候|__cf_chl|cf-chl|challenge-platform|cf_chl_opt|Checking your browser|Verify you are human|Attention Required! \| Cloudflare/i;

  const cloudflareResult = () => ({
    error: 'Cloudflare verification required',
    hint: 'Open https://linux.do in bb-browser and wait for the Cloudflare check to finish (page title returns to normal), then retry',
    action: 'bb-browser open https://linux.do'
  });

  const looksLikeHtml = (contentType, body) =>
    /text\/html/i.test(contentType || '') || /^\s*</.test(body || '');

  const isChallenge = (status, contentType, body) =>
    (status < 200 || status >= 300 || looksLikeHtml(contentType, body)) &&
    CHALLENGE_RE.test(body || '');

  const fetchEndpoint = async (url) => {
    try {
      const resp = await fetch(url, {
        credentials: 'include',
        headers: {
          'accept': 'application/json, text/plain, */*',
          'x-requested-with': 'XMLHttpRequest'
        }
      });
      const status = resp.status;
      const contentType = resp.headers && typeof resp.headers.get === 'function'
        ? resp.headers.get('content-type')
        : '';
      let body = '';
      try {
        body = await resp.text();
      } catch (e) {
        return { ok: false, url, status, error: 'Failed to read response body: ' + (e && e.message ? e.message : String(e)) };
      }
      if (isChallenge(status, contentType, body)) {
        return { ok: false, url, status, challenge: true, error: 'Cloudflare challenge response' };
      }
      if (!resp.ok) {
        return { ok: false, url, status, error: 'HTTP ' + status };
      }
      let data;
      try {
        data = JSON.parse(body);
      } catch (e) {
        return {
          ok: false,
          url,
          status,
          error: looksLikeHtml(contentType, body) ? 'Unexpected HTML response instead of JSON' : 'Invalid JSON response'
        };
      }
      if (!data || typeof data !== 'object') {
        return { ok: false, url, status, error: 'Unexpected JSON payload' };
      }
      return { ok: true, url, status, data };
    } catch (e) {
      return { ok: false, url, status: null, error: 'Network request failed: ' + (e && e.message ? e.message : String(e)) };
    }
  };

  const endpointLabel = (url) =>
    url.includes('/t/topic/') ? 'topic-alias' : 'topic';

  let data = null;
  let source = null;
  const failures = [];

  for (const url of endpoints) {
    const res = await fetchEndpoint(url);

    if (res.challenge) {
      return cloudflareResult();
    }

    if (res.ok) {
      data = res.data;
      source = url;
      break;
    }

    failures.push({ url, status: res.status, error: res.error });
  }

  if (!data) {
    const statuses = failures.map((f) => ({
      endpoint: endpointLabel(f.url),
      url: f.url,
      status: f.status,
      error: f.error
    }));
    const summary = failures
      .map((f) => `${endpointLabel(f.url)}: ${f.error}`)
      .join('; ');
    const onlyNetworkErrors = failures.every((f) => f.status == null);

    if (onlyNetworkErrors) {
      return {
        error: 'Network request to linux.do failed',
        hint: `Could not reach linux.do (${summary}). Open https://linux.do in bb-browser, confirm the page loads, then retry.`,
        statuses
      };
    }

    const notFound = failures.some((f) => f.status === 404);
    if (notFound) {
      return {
        error: 'Topic not found on linux.do',
        hint: `linux.do returned no topic for id ${id} (${summary}). Verify the topic id, or open https://linux.do in bb-browser, wait for the page to load normally, then retry.`,
        statuses
      };
    }

    return {
      error: 'Request blocked by linux.do',
      hint: `linux.do returned no usable JSON (${summary}). Open https://linux.do in bb-browser, wait for the page to load normally, check your account access if the site restricts it, then retry.`,
      statuses
    };
  }

  const toText = (html) => {
    if (!html) return '';
    const div = document.createElement('div');
    div.innerHTML = html;
    return (div.textContent || '').replace(/\s+/g, ' ').trim();
  };

  const posts = (data.post_stream?.posts || []).slice(0, postLimit).map((post) => ({
    id: post.id,
    post_number: post.post_number,
    username: post.username,
    name: post.name || post.display_username || '',
    created_at: post.created_at,
    updated_at: post.updated_at,
    reply_count: post.reply_count,
    reads: post.reads,
    score: post.score,
    can_edit: !!post.can_edit,
    can_delete: !!post.can_delete,
    url: post.post_url ? `https://linux.do${post.post_url}` : `https://linux.do/t/${data.slug || 'topic'}/${data.id}/${post.post_number}`,
    cooked: post.cooked || '',
    text: toText(post.cooked || '')
  }));

  return {
    source,
    topic: {
      id: data.id,
      title: data.title,
      slug: data.slug,
      fancy_title: data.fancy_title,
      url: `https://linux.do/t/${data.slug || 'topic'}/${data.id}`,
      posts_count: data.posts_count,
      reply_count: data.reply_count,
      views: data.views,
      like_count: data.like_count,
      created_at: data.created_at,
      last_posted_at: data.last_posted_at,
      bumped_at: data.bumped_at,
      archetype: data.archetype,
      pinned: !!data.pinned,
      pinned_globally: !!data.pinned_globally,
      visible: data.visible !== false,
      category_id: data.category_id,
      tags: data.tags || []
    },
    post_count: posts.length,
    posts
  };
}
