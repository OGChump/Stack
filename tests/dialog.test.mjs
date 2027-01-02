import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const dialog = read("components/StackDialog.tsx");
const app = read("components/StackApp.tsx");
const profile = read("app/profile/[id]/page.tsx");
const css = read("app/globals.css");

test("dialogs use the browser top layer and track keyboard viewport changes", () => {
  assert.match(dialog, /dialog\.showModal\(\)/);
  assert.match(dialog, /visualViewport/);
  assert.match(dialog, /addEventListener\("resize", syncViewport\)/);
  assert.match(dialog, /addEventListener\("scroll", syncViewport\)/);
  assert.match(dialog, /removeEventListener\("resize", syncViewport\)/);
  assert.match(dialog, /removeEventListener\("scroll", syncViewport\)/);
  assert.match(css, /height: var\(--stack-visual-height,/);
  assert.match(css, /env\(safe-area-inset-bottom, 0px\)/);
});

test("entry, note, profile and filter dialogs share the top-layer layout", () => {
  assert.equal((app.match(/<StackDialog\b/g) || []).length, 6);
  assert.match(app, /<StackDialog label="Edit profile"/);
  assert.match(profile, /<StackDialog\b/);
  assert.match(profile, /stack-dialog-body/);
  assert.doesNotMatch(app, /stack-mobile-scroll-panel/);
  assert.match(css, /\.stack-dialog-body\s*\{[^}]*min-height: 0;[^}]*overflow-y: auto;/s);
});

test("entry Save and Cancel and filter Apply are outside scrolling content", () => {
  const detail = app.slice(app.indexOf("function MediaItemDetailModal("), app.indexOf("function FriendReadOnlyBoardView("));
  const footer = detail.slice(detail.indexOf('className="stack-dialog-actions'));
  assert.match(footer, /onClick=\{saveEditing\}/);
  assert.match(footer, /onClick=\{cancelEditing\}/);
  assert.match(detail, /<\/div>\s*<\/div>\s*\{isEditing && onUpdate \? \(\s*<div className="stack-dialog-actions/);
  const filters = app.slice(app.indexOf('<StackDialog label="Filters"'), app.indexOf("<StackNavigation mobile"));
  assert.match(filters, /<\/div>\s*<div className="stack-dialog-actions/);
  assert.match(filters.slice(filters.indexOf("stack-dialog-actions")), /Apply/);
  assert.match(css, /\.stack-dialog-actions\s*\{\s*flex: 0 0 auto;/);
});
