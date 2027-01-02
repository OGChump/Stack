import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { installedViewportBounds } from "../lib/stackViewport.ts";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const full = {
  innerWidth: 390, clientWidth: 390, visualWidth: 390,
  innerHeight: 844, clientHeight: 844, visualHeight: 844,
  offsetTop: 0, offsetLeft: 0, scale: 1,
};

test("Home Screen bounds use the smallest valid viewport when WebKit disagrees", () => {
  assert.deepEqual(installedViewportBounds({...full, clientHeight: 790}), {width:390,height:790,top:0,left:0});
  assert.equal(installedViewportBounds({...full, visualHeight: 0, clientHeight: 800}).height, 800);
  assert.equal(installedViewportBounds({...full, visualWidth: 375}).width, 375);
});
test("Home Screen bounds handle the real keyboard viewport and stale offset", () => {
  const shrunk = {...full, visualHeight: 430, offsetTop: 290};
  assert.deepEqual(installedViewportBounds(shrunk,{typing:true,restingHeight:844}),{width:390,height:430,top:290,left:0});
  assert.equal(installedViewportBounds({...full, offsetTop:65}).top,0);
});
test("a keyboard with a stale full height still leaves a conservative form area", () => {
  const bounds = installedViewportBounds(full,{typing:true,restingHeight:844});
  assert.equal(bounds.height,472);
  assert.equal(installedViewportBounds({...full, innerWidth:844,clientWidth:844,visualWidth:844,innerHeight:390,clientHeight:390,visualHeight:390},{typing:true,restingHeight:390}).height,195);
  assert.equal(installedViewportBounds(full,{typing:false,restingHeight:844}).height,844);
});
test("pinch zoom does not trigger the keyboard height estimate", () => {
  assert.deepEqual(installedViewportBounds({...full, visualHeight:650,visualWidth:300,offsetTop:80,offsetLeft:30,scale:1.3},{typing:true,restingHeight:844}),{width:300,height:650,top:80,left:30});
});
test("installed edits have one Save button and Cancel after the scrolling body", () => {
  const app=read("components/StackApp.tsx");
  const css=read("app/globals.css");
  const detail=app.slice(app.indexOf("function MediaItemDetailModal("),app.indexOf("function FriendReadOnlyBoardView("));
  const actions=detail.slice(detail.indexOf('className="stack-dialog-actions'));
  assert.equal(detail.match(/onClick=\{saveEditing\}/g)?.length,1);
  assert.match(actions,/onClick=\{saveEditing\}/);
  assert.match(actions,/onClick=\{cancelEditing\}/);
  assert.doesNotMatch(css,/data-stack-typing[^{}]*stack-dialog-actions\s*\{[^}]*display:\s*none/);
  assert.match(css,/data-stack-ios-app="1"\]\[open\]\s*\{[^}]*max\(56px/s);
});
test("updates are user-initiated and blocked while the library has unsaved edits", () => {
  const pwa=read("components/StackPwa.tsx");
  const app=read("components/StackApp.tsx");
  assert.match(pwa,/registration\.update\(/);
  assert.match(pwa,/visibilitychange/);
  assert.doesNotMatch(pwa,/location\.(reload|replace)\(/);
  const refresh=app.slice(app.indexOf('className="stack-installed-refresh'),app.indexOf('className="stack-settings-tabs'));
  assert.match(refresh,/savePendingCountRef\.current > 0/);
  assert.match(refresh,/cloudDirtyRef\.current/);
  assert.match(refresh,/window\.confirm/);
  assert.match(refresh,/_stack_refresh/);
});
