/* @meta
{
  "name": "reddit/hot",
  "description": "获取 subreddit 热门帖子（或 Reddit 首页），解析 old.reddit.com 列表页",
  "domain": "old.reddit.com",
  "args": {
    "subreddit": {"required": false, "description": "Subreddit name without r/ prefix (omit for front page)"},
    "count": {"required": false, "description": "Number of posts (default 25, max 100)"},
    "after": {"required": false, "description": "Fullname of the last item for pagination (e.g. t3_abc123)"}
  },
  "capabilities": ["network"],
  "readOnly": true,
  "example": "bb-browser site reddit/hot selfhosted"
}
*/

async function(args) {
  const count = Math.min(parseInt(args.count) || 25, 100);
  const sub = args.subreddit ? String(args.subreddit).replace(/^\/?(r\/)?/i, '').replace(/\/+$/, '') : '';

  // Reddit 的列表 .json 端点（/hot.json、/search.json）对浏览器会话一律 403（#114），
  // 这里改走 old.reddit.com 的 HTML 列表页，字段从 .thing 的 data-* 属性上读。
  let url = sub ? '/r/' + sub + '/hot' : '/hot';
  // after 传 fullname 时，count 是 old.reddit 的偏移量参数
  if (args.after) url += '?count=' + count + '&after=' + encodeURIComponent(args.after);

  const resp = await fetch(url, {credentials: 'include'});
  if (!resp.ok) {
    if (resp.status === 403) return {error: 'HTTP 403', hint: 'Reddit 拦截了列表请求，请确认已在 old.reddit.com 登录后重试'};
    if (resp.status === 404) return {error: 'HTTP 404', hint: 'Subreddit not found' + (sub ? ': r/' + sub : '')};
    return {error: 'HTTP ' + resp.status, hint: 'Reddit 列表页请求失败（HTTP ' + resp.status + '），请稍后重试'};
  }

  const html = await resp.text();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // 只取 link 类帖子（t3_*）：板块不存在时 old.reddit 会返回“板块搜索结果”页，
  // 里面是 t5_* 的 .thing.subreddit，不能当成帖子。
  const rows = Array.from(doc.querySelectorAll('#siteTable .thing.link:not(.promotedlink)'))
    .filter((el) => (el.getAttribute('data-fullname') || '').startsWith('t3_'))
    .slice(0, count);

  const posts = rows.map((el, i) => {
    const domain = el.getAttribute('data-domain') || '';
    const permalink = el.getAttribute('data-permalink') || '';
    const titleEl = el.querySelector('a.title');
    const flairEl = el.querySelector('.linkflairlabel');
    const score = parseInt(el.getAttribute('data-score'), 10);
    const comments = parseInt(el.getAttribute('data-comments-count'), 10);
    const ts = parseInt(el.getAttribute('data-timestamp'), 10);
    return {
      rank: i + 1,
      id: el.getAttribute('data-fullname'),
      title: titleEl ? titleEl.textContent.trim() : '',
      author: el.getAttribute('data-author'),
      subreddit: el.getAttribute('data-subreddit-prefixed'),
      score: Number.isFinite(score) ? score : null,
      num_comments: Number.isFinite(comments) ? comments : 0,
      created_utc: Number.isFinite(ts) ? Math.floor(ts / 1000) : null,
      url: el.getAttribute('data-url'),
      permalink: permalink ? 'https://www.reddit.com' + permalink : null,
      // 列表页不内联 self post 正文，预览留空（正文请走 reddit/thread）
      selftext_preview: '',
      is_self: domain.startsWith('self.'),
      link_flair_text: flairEl ? flairEl.textContent.trim() : null
    };
  });

  if (!posts.length) {
    // 板块不存在时 old.reddit 返回 200 的“板块搜索”页（.thing.subreddit），这里映射成 404 语义
    if (doc.querySelector('#siteTable .thing.subreddit')) {
      return {error: 'Subreddit not found', hint: 'Subreddit not found' + (sub ? ': r/' + sub : '')};
    }
    return {error: 'No posts parsed', hint: '该板块可能为空或不可见，或 old.reddit.com 列表页结构已变化'};
  }

  // 翻页沿用 old.reddit 的 count/after：after 取“下一页”链接里的 fullname
  const nextEl = doc.querySelector('.next-button a') || doc.querySelector('a[rel~="next"]');
  let after = null;
  if (nextEl) {
    const href = nextEl.getAttribute('href') || '';
    const m = href.match(/[?&]after=([^&]+)/);
    after = m ? decodeURIComponent(m[1]) : posts[posts.length - 1].id;
  }

  return {
    subreddit: sub || 'front page',
    count: posts.length,
    after,
    posts
  };
}
