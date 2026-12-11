/**
 * Expo web "single" export ignores custom tags from +html.tsx in the shipped
 * index.html. AdSense verification reads that file, so we inject the tag after export.
 */
const fs = require("fs");
const path = require("path");

const file = path.join(__dirname, "..", "dist", "index.html");
if (!fs.existsSync(file)) {
  console.error("inject-adsense: missing", file);
  process.exit(1);
}

let html = fs.readFileSync(file, "utf8");
if (!html.includes("ca-pub-6342089266816059")) {
  const snippet =
    '    <meta name="google-adsense-account" content="ca-pub-6342089266816059">\n' +
    '    <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6342089266816059" crossorigin="anonymous"></script>\n';
  if (!html.includes("<head>")) {
    console.error("inject-adsense: no <head> in index.html");
    process.exit(1);
  }
  // Put the tags at the top of <head> so the crawler sees them first.
  html = html.replace("<head>", `<head>\n${snippet}`);
  fs.writeFileSync(file, html);
  console.log("inject-adsense: wrote publisher tag into dist/index.html");
} else {
  console.log("inject-adsense: already present");
}

// Plain HTML page for the ads.txt / meta verification fallbacks AdSense offers.
const plain = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="google-adsense-account" content="ca-pub-6342089266816059">
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6342089266816059" crossorigin="anonymous"></script>
<title>Arfa Safety</title>
</head>
<body>
<h1>Arfa Safety</h1>
<p>Family safety for the school run and for Umrah. Publisher account ca-pub-6342089266816059.</p>
</body>
</html>
`;
fs.writeFileSync(path.join(__dirname, "..", "dist", "adsense.html"), plain);
console.log("inject-adsense: wrote dist/adsense.html");
