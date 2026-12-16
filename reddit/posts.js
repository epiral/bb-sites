/* @meta
{
  "name": "reddit/posts",
  "description": "获取用户发帖列表（自动翻页）",
  "domain": "www.reddit.com",
  "args": {
    "username": {"required": false, "description": "Reddit username (defaults to current user)"}
  },
  "capabilities": ["network"],
  "readOnly": true,
  "example": "bb-browser site reddit/posts MorroHsu"
}
*/

async function(args) {
  let username = args.username;
  if (!username) {
    // 登录态取用户名：/api/me.json 可直接拿 data.name（旧版靠 document.cookie 的 t2_ 前缀，
    // 该 cookie 是 HttpOnly，页内读不到，见 #119）。
    try {
      const meResp = await fetch('/api/me.json', {credentials: 'include'});
      if (meResp.ok) {
        const me = await meResp.json();
        username = me?.data?.name || null;
      }
    } catch (e) {
      // 忽略，继续走下面的兜底
    }
    if (!username) {
      // 兜底：/user/me/submitted.json 直接用登录态，帖子作者即当前用户名
      try {
        const mineResp = await fetch('/user/me/submitted.json?limit=1&raw_json=1', {credentials: 'include'});
        if (mineResp.ok) {
          const mine = await mineResp.json();
          username = mine?.data?.children?.[0]?.data?.author || null;
        }
      } catch (e) {
        // 忽略，落到下面的明确报错
      }
    }
    if (!username) {
      return {
        error: 'Cannot determine username',
        hint: '请在 reddit.com 登录后重试，或显式传入用户名：bb-browser site reddit/posts <username>'
      };
    }
  }

  let after = null, allPosts = [], page = 0;
  do {
    const url = '/user/' + username + '/submitted/.json?limit=100&raw_json=1' + (after ? '&after=' + after : '');
    const resp = await fetch(url, {credentials: 'include'});
    if (!resp.ok) return {error: 'HTTP ' + resp.status, hint: resp.status === 404 ? 'User not found: ' + username : 'API error'};
    const d = await resp.json();
    if (!d.data?.children) return {error: 'Unexpected response', hint: 'Reddit may be rate-limiting or returning a login page'};
    const posts = d.data.children.map(c => ({
      id: c.data.name, title: c.data.title, subreddit: c.data.subreddit_name_prefixed,
      score: c.data.score, num_comments: c.data.num_comments, created_utc: c.data.created_utc,
      permalink: 'https://www.reddit.com' + c.data.permalink,
      selftext_preview: (c.data.selftext || '').substring(0, 200)
    }));
    allPosts = allPosts.concat(posts);
    after = d.data.after;
    page++;
    if (after) await new Promise(r => setTimeout(r, 500));
  } while (after && page < 20);

  return {total: allPosts.length, posts: allPosts};
}
