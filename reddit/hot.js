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
    // 403 与登录态无关（#114 已证伪「请先登录」）：Reddit 对浏览器会话的列表请求登录与否都可能被挡
    if (resp.status === 403) return {error: 'HTTP 403', hint: 'Reddit 拦截了列表请求（登录与否都可能被挡），请稍后重试或改用 reddit/thread'};
    if (resp.status === 404) return {error: 'HTTP 404', hint: 'Subreddit not found' + (sub ? ': r/' + sub : '')};
    return {error: 'HTTP ' + resp.status, hint: 'Reddit 列表页请求失败（HTTP ' + resp.status + '），请稍后重试'};
  }

  const html = await resp.text();
  const doc = new DOMParser().parseFromString(html, 'text/html');
  // www.reddit.com 的新版页面没有 #siteTable：adapter 的 domain 是 old.reddit.com，
  // 若调用方把 --tab 指到 www 标签页，这里要给出换 tab 的可执行提示。
  if (!doc.querySelector('#siteTable')) {
    return {
      error: 'Not an old.reddit listing page',
      hint: 'hot 需要 old.reddit.com 标签页（adapter domain=old.reddit.com），请直接运行 bb-browser site reddit/hot 让 runner 选择/创建 old.reddit 标签页'
    };
  }
  // 只取 link 类帖子（t3_*）：板块不存在时 old.reddit 会返回“板块搜索结果”页，
  // 里面是 t5_* 的 .thing.subreddit，不能当成帖子。
  const allRows = Array.from(doc.querySelectorAll('#siteTable .thing.link:not(.promotedlink)'))
    .filter((el) => (el.getAttribute('data-fullname') || '').startsWith('t3_'));
  const rows = allRows.slice(0, count);

  const posts = rows.map((el, i) => {
    const domain = el.getAttribute('data-domain') || '';
    const permalink = el.getAttribute('data-permalink') || '';
    const rawUrl = el.getAttribute('data-url') || null;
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
      // self 帖的 data-url 是站内相对路径（/r/...），旧 JSON 端点给的是绝对 URL，这里补齐保持一致
      url: rawUrl ? (rawUrl.startsWith('/') ? 'https://www.reddit.com' + rawUrl : rawUrl) : null,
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

  // 翻页沿用 old.reddit 的 count/after，但 after 必须取「实际返回的最后一条」：
  // HTML 的“下一页”链接指向整页第 25 条，count 截断后直接用它会让第 count+1..25 条被永久跳过。
  const nextEl = doc.querySelector('.next-button a') || doc.querySelector('a[rel~="next"]');
  const hasMore = allRows.length > rows.length || Boolean(nextEl);
  const after = hasMore && posts.length ? posts[posts.length - 1].id : null;

  return {
    subreddit: sub || 'front page',
    count: posts.length,
    after,
    posts
  };
}
