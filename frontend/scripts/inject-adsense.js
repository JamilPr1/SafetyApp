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
if (html.includes("ca-pub-6342089266816059")) {
  console.log("inject-adsense: already present");
  process.exit(0);
}

const snippet =
  '    <meta name="google-adsense-account" content="ca-pub-6342089266816059" />\n' +
  '    <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6342089266816059" crossorigin="anonymous"></script>\n';

if (!html.includes("</head>")) {
  console.error("inject-adsense: no </head> in index.html");
  process.exit(1);
}

fs.writeFileSync(file, html.replace("</head>", `${snippet}</head>`));
console.log("inject-adsense: wrote publisher tag into dist/index.html");
