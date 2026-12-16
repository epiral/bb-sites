/* @meta
{
  "name": "linuxdo/latest",
  "description": "Get latest topics from Linux.do",
  "domain": "linux.do",
  "args": {
    "count": {"required": false, "description": "Number of items to return (default: 30, max: 50)"}
  },
  "capabilities": ["network"],
  "readOnly": true,
  "example": "bb-browser site linuxdo/latest 20"
}
*/

async function(args) {
  const count = Math.min(parseInt(args.count, 10) || 30, 50);
  const url = 'https://linux.do/latest.json';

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

  let status = null;
  let body;
  try {
    const resp = await fetch(url, {
      credentials: 'include',
      headers: {
        'accept': 'application/json, text/plain, */*',
        'x-requested-with': 'XMLHttpRequest'
      }
    });
    status = resp.status;
    const contentType = resp.headers && typeof resp.headers.get === 'function'
      ? resp.headers.get('content-type')
      : '';
    body = await resp.text();
    if (isChallenge(status, contentType, body)) {
      return cloudflareResult();
    }
    if (!resp.ok) {
      return {
        error: 'Request blocked by linux.do',
        hint: `linux.do returned no usable JSON (latest: HTTP ${status}). Open https://linux.do in bb-browser, wait for the page to load normally, check your account access if the site restricts it, then retry.`,
        statuses: [{ endpoint: 'latest', url, status, error: 'HTTP ' + status }]
      };
    }
    if (looksLikeHtml(contentType, body)) {
      return {
        error: 'Unexpected response from linux.do',
        hint: 'linux.do returned HTML instead of JSON (latest). Open https://linux.do in bb-browser, wait for the page to load normally, then retry.',
        statuses: [{ endpoint: 'latest', url, status, error: 'Unexpected HTML response instead of JSON' }]
      };
    }
  } catch (e) {
    const message = e && e.message ? e.message : String(e);
    return {
      error: 'Network request to linux.do failed',
      hint: `Could not reach linux.do (latest: ${message}). Open https://linux.do in bb-browser, confirm the page loads, then retry.`,
      statuses: [{ endpoint: 'latest', url, status: null, error: 'Network request failed: ' + message }]
    };
  }

  let data;
  try {
    data = JSON.parse(body);
  } catch (e) {
    return {
      error: 'Unexpected response from linux.do',
      hint: 'linux.do returned invalid JSON (latest). Open https://linux.do in bb-browser, wait for the page to load normally, then retry.',
      statuses: [{ endpoint: 'latest', url, status, error: 'Invalid JSON response' }]
    };
  }

  const topics = (data.topic_list?.topics || []).slice(0, count).map((topic, index) => ({
    rank: index + 1,
    id: topic.id,
    title: topic.title,
    slug: topic.slug,
    url: `https://linux.do/t/${topic.slug}/${topic.id}`,
    posts_count: topic.posts_count,
    reply_count: Math.max((topic.posts_count || 1) - 1, 0),
    views: topic.views,
    like_count: topic.like_count,
    created_at: topic.created_at,
    bumped_at: topic.bumped_at,
    last_posted_at: topic.last_posted_at,
    pinned: !!topic.pinned,
    pinned_globally: !!topic.pinned_globally,
    visible: topic.visible !== false,
    excerpt: topic.excerpt || '',
    category_id: topic.category_id,
    tags: topic.tags || []
  }));

  return {
    count: topics.length,
    source: url,
    topics
  };
}
