import { test } from "node:test";
import assert from "node:assert/strict";
import { pickVoice, speak, clampSpeed } from "../js/speech.js";
test("a natural voice ranks ahead of a generic one in the requested language",()=>{
 const us={name:"Aria (Natural)", lang:"en-US"};
 const ja={name:"Kyoko Premium", lang:"ja-JP"};
 const all=[{name:"Google US English",lang:"en-US"},{name:"Google 日本語",lang:"ja-JP"}, us, ja];
 assert.equal(pickVoice(all,"en-US"),us);
 assert.equal(pickVoice(all,"ja-JP"),ja);
 assert.equal(pickVoice(all,"ko-KR"),null);
});
test("model playback preserves all four visible rates and the selected voice",()=>{
 for (const speed of [.65,.85,1,1.2]) {
   const voice={name:"Test Japanese",lang:"ja-JP"};
   let spoken;
   assert.equal(clampSpeed(speed),speed);
   const r=speak({synth:{speak:u=>{spoken=u}},Utterance:class {},text:"Test",lang:"ja-JP",rate:speed,voice});
   assert.equal(r.ok,true);
   assert.equal(spoken.voice,voice);
   assert.equal(spoken.rate,speed);
 }
});
