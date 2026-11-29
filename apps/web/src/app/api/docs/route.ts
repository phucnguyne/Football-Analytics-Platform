export function GET() {
  return new Response(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Football Analytics Pro API</title>
  <link rel="stylesheet" href="/api/docs/swagger-ui.css">
  <link rel="stylesheet" href="/standalone.css">
</head>
<body>
  <header class="standalone-top">
    <span>FA <b>PRO</b></span>
    <div data-scroll-progress class="site-scroll-progress" aria-hidden="true"></div>
  </header>
  <main data-scroll-root class="docs-shell">
    <a href="/">← FA Pro</a>
    <h1>API documentation</h1>
    <div id="swagger-ui"></div>
  </main>
  <script defer src="/scroll-motion.js"></script>
  <script defer src="/api/docs/swagger-ui-bundle.js"></script>
  <script defer src="/api/docs/init.js"></script>
</body>
</html>`, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    },
  })
}
