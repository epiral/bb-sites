/* @meta
{
  "name": "linuxdo/hot",
  "description": "Get Linux.do hot topics",
  "domain": "linux.do",
  "args": {
    "count": {"required": false, "description": "Number of items to return (default: 30, max: 50)"},
    "period": {"required": false, "description": "Top period: daily, weekly, monthly, quarterly, yearly, all (default: daily)"}
  },
  "capabilities": ["network"],
  "readOnly": true,
  "example": "bb-browser site linuxdo/hot 20 --period daily"
}
*/

async function(args) {
  const count = Math.min(parseInt(args.count, 10) || 30, 50);
  const period = ["daily", "weekly", "monthly", "quarterly", "yearly", "all"].includes(args.period)
    ? args.period
    : "daily";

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
    url.includes('/top.json') ? 'top' : url.includes('/latest.json') ? 'latest' : url;

  const endpoints = [
    `https://linux.do/top.json?period=${period}`,
    "https://linux.do/latest.json"
  ];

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

    return {
      error: 'Request blocked by linux.do',
      hint: `linux.do returned no usable JSON (${summary}). Open https://linux.do in bb-browser, wait for the page to load normally, check your account access if the site restricts it, then retry.`,
      statuses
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
    period,
    source,
    topics
  };
}
