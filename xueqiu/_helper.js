// Shared Xueqiu adapter helpers.
// Auto-loaded by bb-browser site runtime before each xueqiu/* adapter.
//
// Root cause of the old "TypeError: Failed to fetch": adapters requested
// https://xueqiu.com/... while the active xueqiu tab lives on
// https://www.xueqiu.com/. The apex host 301-redirects to www.xueqiu.com, and
// the browser blocks that cross-origin redirect (fetch and XHR both fail with
// status 0). Same-origin relative paths on www.xueqiu.com return 200.
// This helper resolves relative URLs against the current page and requests
// them with XMLHttpRequest + credentials, so it is independent of any wrapper
// the site may install on window.fetch.

// GET a JSON endpoint via XMLHttpRequest. Relative URLs are resolved against
// the current page (which is on xueqiu.com / www.xueqiu.com).
// Always resolves to {ok, status, url, data?, error?}; never rejects.
function xueqiuJson(url, options) {
  options = options || {};
  var timeout = options.timeout || 15000;
  var fullUrl;
  try {
    fullUrl = new URL(url, location.href).href;
  } catch (e) {
    return Promise.resolve({ok: false, status: 0, url: url, error: 'Invalid URL: ' + url});
  }

  return new Promise(function(resolve) {
    var settled = false;
    var xhr = new XMLHttpRequest();

    function finish(result) {
      if (settled) return;
      settled = true;
      resolve(result);
    }

    try {
      xhr.open('GET', fullUrl, true);
      xhr.withCredentials = true;
      xhr.timeout = timeout;
      xhr.setRequestHeader('Accept', 'application/json, text/plain, */*');
    } catch (e) {
      return finish({ok: false, status: 0, url: fullUrl, error: 'XHR setup failed for ' + fullUrl + ': ' + (e && e.message ? e.message : e)});
    }

    xhr.onload = function() {
      var status = xhr.status;
      if (status < 200 || status >= 300) {
        var detail = '';
        try {
          var errBody = JSON.parse(xhr.responseText);
          if (errBody && (errBody.error_description || errBody.error_code)) {
            detail = ': ' + (errBody.error_description || '') + (errBody.error_code ? ' (' + errBody.error_code + ')' : '');
          }
        } catch (e) {}
        return finish({ok: false, status: status, url: fullUrl, body: xhr.responseText, error: 'HTTP ' + status + ' for ' + fullUrl + detail});
      }
      var data;
      try {
        data = JSON.parse(xhr.responseText);
      } catch (e) {
        return finish({ok: false, status: status, url: fullUrl, error: 'Invalid JSON for ' + fullUrl + ': ' + (e && e.message ? e.message : e)});
      }
      finish({ok: true, status: status, url: fullUrl, data: data});
    };

    xhr.onerror = function() {
      finish({ok: false, status: xhr.status || 0, url: fullUrl, error: 'Network error (XHR) for ' + fullUrl + (xhr.status ? ' (HTTP ' + xhr.status + ')' : '')});
    };

    xhr.ontimeout = function() {
      finish({ok: false, status: xhr.status || 0, url: fullUrl, error: 'Timeout after ' + timeout + 'ms for ' + fullUrl});
    };

    xhr.onabort = function() {
      finish({ok: false, status: 0, url: fullUrl, error: 'Request aborted for ' + fullUrl});
    };

    try {
      xhr.send();
    } catch (e) {
      finish({ok: false, status: 0, url: fullUrl, error: 'XHR send failed for ' + fullUrl + ': ' + (e && e.message ? e.message : e)});
    }
  });
}
