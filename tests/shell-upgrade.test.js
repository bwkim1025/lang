import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const code = readFileSync(new URL("../sw.js",import.meta.url),"utf8");
function setup(fail) {
  const handlers = {};
  const requested = [], removed = [];
  let advanced = false;
  const registration = { scope: "https://example.test/lang/" };
  runInNewContext(code, {
    URL, Request,
    self: { registration, clients: {claim(){}}, skipWaiting(){ advanced=true; },
      addEventListener(name,fn){handlers[name]=fn;} },
    caches: {
      async open(){ return {async addAll(items){
        requested.push(...items);
        if(fail) throw Error("quota");
      }}; },
      async keys(){return ["pronounce-shell-v7","pronounce-shell-v8","pronounce-shell-v10","pronounce-shell-v11","study:other:v8"];},
      async delete(name){removed.push(name);}
    }
  });
  const dispatch = name => {
    let result;
    handlers[name]({waitUntil(p){result = p;}});
    return result;
  };
  return { requested, removed, dispatch, advanced:()=>advanced };
}
test("the new language app reloads the complete shell before activation",async()=>{
  const app=setup(false);
  await app.dispatch("install");
  assert.equal(app.advanced(),true);
  assert.ok(app.requested.length>20);
  assert.ok(app.requested.every(q=>q.cache==="reload" && q.url.startsWith("https://example.test/lang/")));
  assert.ok(app.requested.some(q=>q.url.endsWith("/js/data.js")));
  await app.dispatch("activate");
  assert.deepEqual(app.removed,["pronounce-shell-v7","pronounce-shell-v8","pronounce-shell-v10"]);
});
test("an interrupted installation leaves the working version active",async()=>{
  const app=setup(true);
  await assert.rejects(app.dispatch("install"),/quota/);
  assert.equal(app.advanced(),false);
  assert.deepEqual(app.removed,[]);
});
