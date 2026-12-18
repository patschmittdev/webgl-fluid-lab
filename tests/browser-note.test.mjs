import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const page = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const match = /<p id="browser-note" hidden>([^<]+)<\/p>\s*<script>([\s\S]*?)<\/script>/.exec(page);

// Runs the page's own inline script against a stub navigator and document.
function noteShown(userAgent) {
  const note = { hidden: true };
  const document = { getElementById: (id) => (id === "browser-note" ? note : null) };
  vm.runInNewContext(match[2], { navigator: { userAgent }, document });
  return !note.hidden;
}

test("the page carries a hidden Firefox note and the script that shows it", () => {
  assert.ok(match, "index.html should keep the note, hidden, followed by its script");
  assert.match(match[1], /Firefox/);
});

test("the note shows in Firefox on desktop and Android", () => {
  assert.equal(noteShown("Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:146.0) Gecko/20100101 Firefox/146.0"), true);
  assert.equal(noteShown("Mozilla/5.0 (Android 15; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0"), true);
});

test("the note stays hidden in Chromium browsers, Safari and Firefox on iOS", () => {
  const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
  assert.equal(noteShown(chrome), false);
  assert.equal(noteShown(`${chrome} Edg/143.0.0.0`), false);
  assert.equal(noteShown("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15"), false);
  // Firefox on iOS uses WebKit, not Gecko, and its user agent says FxiOS.
  assert.equal(noteShown("Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/146.0 Mobile/15E148 Safari/605.1.15"), false);
});
