/* @meta
{
  "name": "reddit/context",
  "description": "获取评论的 ancestor chain（从根帖到目标评论的完整路径）",
  "domain": "www.reddit.com",
  "args": {
    "url": {"required": true, "description": "Reddit comment URL；也可直接传评论 fullname（t1_xxx），此时需同时传 post"},
    "post": {"required": false, "description": "帖子 URL 或 fullname（t3_xxx），用于 url 传 t1_xxx 时定位帖子"}
  },
  "capabilities": ["network"],
  "readOnly": true,
  "example": "bb-browser site reddit/context https://www.reddit.com/r/LocalLLaMA/comments/1rso48p/comment/oa8domi/"
}
*/

async function(args) {
  if (!args.url) return {error: 'Missing argument: url', hint: 'Provide a Reddit comment URL'};

  const input = String(args.url).trim();
  let comment_id = null;
  let post_path = null;

  const commentFullname = input.match(/^t1_([a-z0-9]+)$/i);
  if (commentFullname) {
    // 入参是 reddit/thread 输出里的评论 fullname：仅凭评论 ID 无法反查帖子
    // （/api/info.json、/by_id、/comments/_/<id>.json 全部 403/404），必须配合 post。
    comment_id = commentFullname[1];
    const postArg = args.post ? String(args.post).trim() : '';
    if (!postArg) {
      return {
        error: 'Missing argument: post',
        hint: '仅凭评论 ID 无法定位帖子，请同时传 post（帖子 URL/ID）或评论 URL'
      };
    }
    const postFullname = postArg.match(/^t3_([a-z0-9]+)$/i);
    if (postFullname) {
      // 没有板块信息时 Reddit 也接受 /comments/<post>/_/<comment>/ 形式
      post_path = '/comments/' + postFullname[1] + '/';
    } else {
      const postUrlPath = postArg.replace(/https?:\/\/[^/]*/, '').replace(/\?.*/, '');
      const pm = postUrlPath.match(/(\/r\/[^/]+\/comments\/[^/]+\/)/);
      if (!pm) {
        return {
          error: 'Cannot extract post path from post argument',
          hint: 'post 需要是帖子 URL（.../r/sub/comments/POST_ID/...）或 t3_xxx fullname'
        };
      }
      post_path = pm[1];
    }
  } else {
    const path = input.replace(/https?:\/\/[^/]*/, '').replace(/\?.*/, '').replace(/\/*$/, '/');

    // 支持的 URL 形态：
    //   /r/sub/comments/POST_ID/comment/COMMENT_ID/    (新 shreddit 样式)
    //   /r/sub/comments/POST_ID/slug/COMMENT_ID/       (旧样式)
    comment_id = (path.match(/\/comment\/([^/]+)/) || [])[1];
    if (!comment_id) {
      const parts = path.match(/\/comments\/[^/]*\/[^/]*\/([^/]*)/);
      comment_id = parts ? parts[1] : null;
    }
    if (!comment_id || !/^[a-z0-9]+$/i.test(comment_id)) {
      return {error: 'Cannot extract comment_id from URL', hint: 'Expected: .../comment/<id>/ or .../comments/POST/slug/<id>/'};
    }

    const postMatch = path.match(/(\/r\/[^/]+\/comments\/[^/]+\/)/);
    if (!postMatch) return {error: 'Cannot extract post path from URL', hint: 'Expected: /r/sub/comments/POST_ID/...'};
    post_path = postMatch[1];
  }

  // 聚焦路径必须保留 `_` 占位段：/r/sub/comments/POST/_/COMMENT/.json。
  // 去掉 `_`（/r/sub/comments/POST/COMMENT/.json）会被当成 slug，返回整帖首屏而不含目标评论（#119）。
  const apiPath = post_path + '_/' + comment_id + '/';
  const resp = await fetch(apiPath + '.json?context=10&raw_json=1', {credentials: 'include'});
  if (!resp.ok) {
    if (resp.status === 403) return {error: 'HTTP 403', hint: 'Reddit 拦截了请求，请确认已在 reddit.com 登录后重试'};
    return {error: 'HTTP ' + resp.status, hint: resp.status === 404 ? '帖子不存在，或 post 参数与评论不匹配' : 'Reddit 请求失败，请稍后重试'};
  }
  const d = await resp.json();
  if (!d[0]?.data?.children?.[0]?.data) return {error: 'Unexpected response', hint: 'Post may be deleted or URL is incorrect'};
  const post = d[0].data.children[0].data;

  function flatten(children, depth) {
    let result = [];
    for (const child of children) {
      if (child.kind !== 't1') continue;
      const c = child.data;
      result.push({id: c.name, parent_id: c.parent_id, author: c.author, score: c.score, body: c.body, depth});
      if (c.replies?.data?.children)
        result = result.concat(flatten(c.replies.data.children, depth + 1));
    }
    return result;
  }

  const comments = flatten(d[1]?.data?.children || [], 0);
  const target = comments.find(c => c.id === 't1_' + comment_id);
  if (!target) {
    return {
      error: 'Comment t1_' + comment_id + ' not found',
      hint: '评论可能已删除、属于其它帖子，或不在该帖的 ancestor chain 中'
    };
  }

  let chain = [], cur = target;
  while (cur) { chain.unshift(cur); cur = comments.find(c => c.id === cur.parent_id); }

  return {
    post: {id: post.name, title: post.title, author: post.author, url: 'https://www.reddit.com' + (post.permalink || '')},
    target_comment: target,
    ancestor_chain: chain
  };
}
