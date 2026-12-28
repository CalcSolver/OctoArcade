// =================================================================
// 👇 CHANGE THIS VARIABLE TO THE WEBSITE YOU WANT TO PROXY
// =================================================================
const TARGET_URL = "https://web.cloudmoonapp.com";
// =================================================================

const BLOCKED_PATTERNS = [
  // Ads & trackers
  "googlesyndication.com",
  "doubleclick.net",
  "googleadservices.com",
  "google-analytics.com",
  "googletagmanager.com",
  "googletagservices.com",
  "adservice.google.com",
  "pagead2.googlesyndication.com",
  "tpc.googlesyndication.com",
  "ads.google.com",
  "ads-twitter.com",
  "ads.facebook.com",
  "an.facebook.com",
  "adnxs.com",
  "advertising.com",
  "outbrain.com",
  "taboola.com",
  "criteo.com",
  "pubmatic.com",
  "rubiconproject.com",
  "openx.net",
  "adsafeprotected.com",
  "moatads.com",
  "scorecardresearch.com",
  "/ads/",
  "/ad/",
  "/advert/",
  "/advertisement/",
  "/adsense/",
  "/adserver/",
  "/analytics/",
  "prebid",
  "advertis",
  "banner",
  "popup"
];

function isBlockedUrl(url) {
  const lower = String(url).toLowerCase();
  return BLOCKED_PATTERNS.some((p) => lower.includes(p));
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const targetOrigin = new URL(TARGET_URL);

    if (url.pathname === "/" || url.pathname === "") {
      return new Response(getShellHTML(TARGET_URL), {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Permissions-Policy":
            "accelerometer=*, gyroscope=*, camera=*, microphone=*, geolocation=*, hid=*, midi=*, clipboard-read=*, clipboard-write=*, xr-spatial-tracking=*, gamepad=*"
        }
      });
    }

    // Resolve proxied URL
    let upstreamUrl;
    if (url.pathname.startsWith("/proxy/")) {
      const encoded = url.pathname.slice("/proxy/".length);
      try {
        upstreamUrl = decodeURIComponent(encoded) + url.search;
      } catch {
        return new Response("Invalid proxy URL", { status: 400 });
      }
    } else {
      upstreamUrl = targetOrigin.origin + url.pathname + url.search;
    }

    if (isBlockedUrl(upstreamUrl)) {
      return new Response("", { status: 204 });
    }

    const reqHeaders = new Headers(request.headers);
    reqHeaders.set("Host", new URL(upstreamUrl).host);
    reqHeaders.delete("cf-connecting-ip");
    reqHeaders.delete("cf-ray");
    reqHeaders.delete("x-forwarded-proto");
    reqHeaders.delete("x-real-ip");

    if (!reqHeaders.has("User-Agent")) {
      reqHeaders.set(
        "User-Agent",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
      );
    }

    let upstreamRes;
    try {
      upstreamRes = await fetch(
        new Request(upstreamUrl, {
          method: request.method,
          headers: reqHeaders,
          body: ["GET", "HEAD"].includes(request.method) ? null : request.body,
          redirect: "follow"
        })
      );
    } catch (err) {
      return new Response("Failed to fetch upstream: " + err.message, { status: 502 });
    }

    const contentType = upstreamRes.headers.get("Content-Type") || "";
    const resHeaders = new Headers(upstreamRes.headers);
    resHeaders.set("Access-Control-Allow-Origin", "*");
    resHeaders.delete("Content-Security-Policy");
    resHeaders.delete("X-Frame-Options");
    resHeaders.delete("Frame-Options");

    if (contentType.includes("text/html")) {
      let html = await upstreamRes.text();
      html = stripAdsAndRedirects(html, TARGET_URL);
      return new Response(html, {
        status: upstreamRes.status,
        headers: resHeaders
      });
    }

    if (contentType.includes("javascript") && isBlockedUrl(upstreamUrl)) {
      return new Response("// Blocked", {
        status: 200,
        headers: { "Content-Type": "application/javascript" }
      });
    }

    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      headers: resHeaders
    });
  }
};

function stripAdsAndRedirects(html, baseUrl) {
  // Remove ad/tracker scripts & iframes
  html = html
    .replace(/<script[^>]*(googlesyndication|adsbygoogle|google-analytics|googletagmanager|doubleclick|criteo|taboola|outbrain)[^>]*>[\s\S]*?<\/script>/gi, "")
    .replace(/<iframe[^>]*(googlesyndication|doubleclick)[^>]*>[\s\S]*?<\/iframe>/gi, "")
    .replace(/<ins[^>]*adsbygoogle[^>]*>[\s\S]*?<\/ins>/gi, "")
    .replace(/<meta[^>]*http-equiv=["']?refresh["']?[^>]*>/gi, "");

  const guard = `
<style>
  .a-div-horizontal, .a-div-vertical, .a-div-placeholder, .a-div-box, [id*="google_ads"], .adsbygoogle {
    display: none !important;
  }
</style>
<base href="${baseUrl}">
<script>
(function () {
  const blocked = ${JSON.stringify(BLOCKED_PATTERNS)};
  const isBlocked = (u) => typeof u === "string" && blocked.some((p) => u.toLowerCase().includes(p));

  // Block ad/tracking fetch & XHR
  const origFetch = window.fetch;
  window.fetch = function (input, init) {
    const u = typeof input === "string" ? input : input && input.url;
    if (isBlocked(u)) return Promise.reject(new Error("Blocked"));
    return origFetch.apply(this, arguments);
  };

  const origOpen = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (method, u) {
    if (isBlocked(u)) return;
    return origOpen.apply(this, arguments);
  };

  // Block popup/redirect window.open calls
  window.open = function (u) {
    if (isBlocked(u)) return null;
    return null;
  };
})();
<\/script>`;

  if (html.includes("</head>")) {
    return html.replace("</head>", guard + "</head>");
  }
  return guard + html;
}

function getShellHTML(targetUrl) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Proxy View</title>
  <style>
    html, body, iframe { margin: 0; padding: 0; width: 100%; height: 100%; border: 0; display: block; }
  </style>
</head>
<body>
  <iframe
    src="/proxy/${encodeURIComponent(targetUrl)}"
    sandbox="allow-forms allow-modals allow-popups-to-escape-sandbox allow-presentation allow-same-origin allow-scripts allow-pointer-lock"
    allow="accelerometer; camera; encrypted-media; geolocation; gyroscope; hid; microphone; midi; clipboard-read; clipboard-write; xr-spatial-tracking; gamepad"
  ></iframe>
</body>
</html>`;
}
