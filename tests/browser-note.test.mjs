import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const page = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../assets/app.js", import.meta.url), "utf8");
const inline = /<script>([\s\S]*?)<\/script>/.exec(page)[1];
const fallback = app.slice(app.indexOf("function showWebGLUnavailable("), app.indexOf("function bootstrap("));

function startup(userAgent) {
  let onError;
  const elements = {
    "browser-note": { hidden: true, remove() { delete elements["browser-note"]; } },
    "paint-hint": { hidden: false },
    "lab-app": { addEventListener(name, fn) { if (name === "error") onError = fn; } },
  };
  const children = [];
  const panel = {
    set innerHTML(html) {
      this.html = html;
      delete elements["browser-note"];
    },
    append: node => children.push(node),
    classList: { remove() {} },
  };
  const context = {
    navigator: { userAgent },
    document: { getElementById: id => elements[id], createElement: () => ({}) },
    root: { replaceChildren() {} },
    dismissHint: () => { elements["paint-hint"].hidden = true; },
    showPanel: { classList: { add() {} } },
    panel,
  };
  vm.runInNewContext(inline + "\n" + fallback, context);
  return { elements, panel, children, failModule: () => onError?.(), failWebGL: context.showWebGLUnavailable };
}

const firefox = ["Mozilla/5.0 (Windows NT 10.0) Gecko/20100101 Firefox/146.0", "Mozilla/5.0 (Android 15; Mobile) Gecko/146.0 Firefox/146.0"];

test("successful startup never shows a Firefox warning", () => {
  assert.match(page, /id="browser-note" hidden/);
  assert.match(page, /href="https:\/\/github.com\/patschmittdev\/webgl-fluid-lab\/issues\/7"/);
  assert.match(page, /id="lab-app" src="\.\/assets\/app.js"/);
  for (const ua of firefox) {
    const { elements } = startup(ua);
    assert.equal(elements["browser-note"].hidden, true);
    assert.equal(elements["paint-hint"].hidden, false);
  }
});

test("the Firefox hint survives a failed WebGL start alongside the original error", () => {
  for (const ua of firefox) {
    const { elements, panel, children, failWebGL } = startup(ua);
    const note = elements["browser-note"];
    failWebGL("<driver message>");
    assert.match(panel.html, /WebGL unavailable/);
    assert.doesNotMatch(panel.html, /<driver message>/);
    assert.equal(children[0].textContent, "<driver message>");
    assert.equal(children[1], note);
    assert.equal(note.hidden, false);
    assert.equal(elements["paint-hint"].hidden, true);
  }
});

test("Firefox still gets advice if the app module cannot load", () => {
  const { elements, failModule } = startup(firefox[0]);
  failModule();
  assert.equal(elements["browser-note"].hidden, false);
  assert.equal(elements["paint-hint"].hidden, true);
});

test("Chromium, Safari and Firefox on iOS keep the ordinary startup error", () => {
  for (const ua of ["Chrome/143.0", "Chrome/143.0 Edg/143.0", "Version/18.2 Safari/605.1.15", "FxiOS/146.0 Mobile/15E148 Safari/605.1.15"]) {
    const { elements, children, failModule, failWebGL } = startup(ua);
    failModule();
    assert.equal(elements["browser-note"], undefined);
    failWebGL("No WebGL2");
    assert.equal(children.length, 1);
    assert.equal(children[0].textContent, "No WebGL2");
  }
});
