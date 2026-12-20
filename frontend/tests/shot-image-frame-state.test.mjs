import test from "node:test";
import assert from "node:assert/strict";
import { IMAGE_FRAME_TARGETS, imageFrameTarget, imageFrameLabel, imageFramePromptType, imagePromptMatchesFrame,
  imageMediaFrameTarget, imageQueueFrameTarget, imageFramePromptBlockReason, imageFrameConfirmationKey,
  imageFrameReferenceScope, imageFrameReviewSelection, imageFrameVideoSlotAllowed, imageFramePositionKey,
  readImageFramePosition, resolveImageFramePosition, writeImageFramePosition, imageFrameCapabilityReason,
  imageFrameInputBlockReason, readImageFrameDirective, writeImageFrameDirective, imageFrameProductionStatus,
  approvedImageFirstSource,imageFrameSourceBlockReason } from "../src/features/generations/shot-image-frame-state.js";
import { hydrateShotImagePromptReferences, rememberShotImagePromptReferences } from "../src/features/generations/shot-image-edit-state.js";

globalThis.fetch = () => { throw new Error("TEST_EXTERNAL_CALL_FORBIDDEN"); };
const first = { id: "FIRST", shot_id: "S", prompt_type: "image", variant: "codex-image2", status: "已通过", revision: 2, references: ["first.png"], metadata: {} };
const last = { id: "LAST", shot_id: "S", prompt_type: "image-tail", variant: "codex-image2", status: "已通过", revision: 1, references: ["tail.png"], metadata: { frame_target: "last_frame" } };
const image = patch => ({ id: "M", media_type: "image", review_status: "已通过", role: "backup", file_path: "m.png", metadata: {}, ...patch });
const scope = { projectId: "P", episodeId: "E", sceneId: "SC", shotId: "S", mediaType: "image" };
const storage = () => { const values = new Map(); return { values, getItem: key => values.get(key) ?? null, setItem: (key,value) => values.set(key,value) }; };

test("formal first and tail contracts are separate; legacy absent values only default to first", () => {
  assert.deepEqual(IMAGE_FRAME_TARGETS.map(({id,promptType})=>[id,promptType]), [["first_frame","image"],["last_frame","image-tail"]]);
  assert.equal(imageFrameLabel("last_frame"), "尾帧");
  for (const legacy of [undefined,null,""]) assert.equal(imageFrameTarget(legacy),"first_frame");
  for (const invalid of ["tail","end","first_last",[],{}]) assert.equal(imageFrameTarget(invalid),"");
  assert.equal(imageFramePromptType("last_frame"),"image-tail");
  assert.equal(imageFramePromptType("unknown"),"");
});

test("old service capability cannot silently turn a tail request into a first-frame call", () => {
  assert.equal(imageFrameCapabilityReason("first_frame"), "");
  assert.match(imageFrameCapabilityReason("last_frame"), /尚未加载/);
  assert.equal(imageFrameCapabilityReason("last_frame",["first_frame","last_frame"]), "");
  assert.match(imageFrameInputBlockReason({target:"last_frame",advertisedTargets:["first_frame","last_frame"],editSourceMediaId:"M"}), /编辑底图/);
  assert.match(imageFrameInputBlockReason({target:"last_frame",advertisedTargets:["first_frame","last_frame"],generationReferenceIds:["PREF"]}), /补充上传/);
  assert.equal(imageFrameInputBlockReason({target:"first_frame",editSourceMediaId:"M",generationReferenceIds:["PREF"]}), "");
});

test("same shot/channel first and tail prompts coexist without fallback or mixed approvals", () => {
  const prompts = [first,last];
  assert.deepEqual(prompts.filter(p=>imagePromptMatchesFrame(p,"first_frame")),[first]);
  assert.deepEqual(prompts.filter(p=>imagePromptMatchesFrame(p,"last_frame")),[last]);
  assert.equal(imagePromptMatchesFrame(first,"last_frame"),false);
  assert.equal(imagePromptMatchesFrame({...last,metadata:{}},"last_frame"),false);
  assert.equal(imagePromptMatchesFrame({...first,metadata:{frame_target:"last_frame"}},"first_frame"),false);
  assert.match(imageFramePromptBlockReason({target:"last_frame",prompt:first}),/用途.*不一致/);
  assert.match(imageFramePromptBlockReason({target:"last_frame"}),/尾帧提示词/);
  assert.equal(imageFramePromptBlockReason({target:"last_frame",prompt:last}),"");
  assert.match(imageFramePromptBlockReason({target:"last_frame",prompt:last,directive:"20度"}),/缺少导演要求/);
  assert.match(imageFramePromptBlockReason({target:"last_frame",prompt:{...last,metadata:{...last.metadata,frame_director_extra:"10度"}},directive:"20度"}),/要求已变化/);
  assert.equal(imageFramePromptBlockReason({target:"last_frame",prompt:{...last,metadata:{...last.metadata,frame_director_extra:"20度"}},directive:"20度"}),"");
  assert.match(imageFramePromptBlockReason({target:"last_frame",prompt:{...last,status:"草稿"}}),/尚未通过/);
  assert.equal(first.status,"已通过"); assert.equal(last.status,"已通过");
});

test("media and job targets come from their persisted formal fields, not names or another picture", () => {
  assert.equal(imageMediaFrameTarget(image({metadata:{frame_target:"last_frame"}})),"last_frame");
  assert.equal(imageMediaFrameTarget(image({name:"尾帧",label:"尾图"})),"first_frame");
  assert.equal(imageMediaFrameTarget(image({metadata:{frame_target:"wrong"}})),"");
  assert.equal(imageMediaFrameTarget(image({metadata:[]})),"");
  assert.equal(imageMediaFrameTarget({media_type:"video",metadata:{frame_target:"last_frame"}}),"");
  assert.equal(imageQueueFrameTarget({job_type:"图片生成",payload:{frame_target:"last_frame"}}),"last_frame");
  assert.equal(imageQueueFrameTarget({job_type:"图片生成",payload:{}}),"first_frame");
});

test("director requirements survive target changes and refresh without crossing shots or first/tail purposes", () => {
  const saved=storage();
  assert.equal(writeImageFrameDirective(saved,scope,"last_frame","人左犬右；微侧20度。"),true);
  assert.equal(readImageFrameDirective(saved,scope,"last_frame"),"人左犬右；微侧20度。");
  assert.equal(readImageFrameDirective(saved,scope,"first_frame"),"");
  assert.equal(readImageFrameDirective(saved,{...scope,shotId:"OTHER"},"last_frame"),"");
  assert.equal(writeImageFrameDirective(saved,{},"last_frame","invalid"),false);
});

test("tail approval maps to an approved backup while preserving the original first main", () => {
  const original=image({id:"FIRST-MAIN",role:"main"});
  const tail=image({id:"TAIL-CANDIDATE",role:"candidate",review_status:"待审核",metadata:{frame_target:"last_frame"}});
  const before=JSON.stringify([original,tail]);
  assert.equal(imageFrameReviewSelection(tail,"main"),"backup");
  assert.equal(imageFrameReviewSelection(original,"main"),"main");
  assert.equal(imageFrameReviewSelection(tail,"backup"),"backup");
  assert.equal(JSON.stringify([original,tail]),before);
});

test("an approved backup tail has its own completed status without inheriting the first main or altering its role", () => {
  const first=image({role:"main"}), tail=image({metadata:{frame_target:"last_frame"},role:"backup"});
  assert.equal(imageFrameProductionStatus({target:"last_frame",media:[first]}),"待生成");
  assert.equal(imageFrameProductionStatus({target:"last_frame",media:[first,tail]}),"已通过");
  assert.equal(tail.role,"backup");
  assert.equal(imageFrameProductionStatus({target:"last_frame",media:[{...tail,review_status:"待审核"}]}),"待审核");
});

test("tail production requires the current unique approved first main; needs-review or another shot cannot be a parent",()=>{
  const current=image({id:"FIRST-SOURCE",project_id:"P",episode_id:"E",scene_id:"SC",shot_id:"S",role:"main"});
  assert.equal(approvedImageFirstSource([current],scope),current);
  for(const patch of [{review_status:"需复核"},{review_status:"待审核"},{role:"backup"},{shot_id:"OTHER"},{episode_id:"OTHER"},{project_id:"OTHER"},{scene_id:"OTHER"},{missing:true},{metadata:{frame_target:"last_frame"}}])
    assert.equal(approvedImageFirstSource([{...current,...patch}],scope),null);
  assert.equal(approvedImageFirstSource([current,{...current,id:"SECOND-MAIN"}],scope),null);
  assert.match(imageFrameSourceBlockReason("last_frame",null),/先完成首帧返修/);
  assert.equal(imageFrameSourceBlockReason("first_frame",null),"");
  const tail={...last,metadata:{...last.metadata,approved_main_image_id:"FIRST-SOURCE"}};
  assert.equal(imageFramePromptBlockReason({target:"last_frame",prompt:tail,sourceMediaId:"FIRST-SOURCE"}),"");
  assert.match(imageFramePromptBlockReason({target:"last_frame",prompt:tail,sourceMediaId:"NEW-FIRST"}),/首帧主图与尾稿来源不一致/);
});

test("historical needs-review main never blocks the newly approved current first frame or mutates either record",()=>{
  const current=image({id:"NEW-APPROVED-FIRST",project_id:"P",episode_id:"E",scene_id:"SC",shot_id:"S",role:"main",
    asset_id:"SHOT-ASSET",asset_version_id:"AV-CURRENT-V5",updated_at:"earlier",metadata:{frame_target:"first_frame",edit_source_media_id:"OLD-NEEDS-REVIEW"}});
  const old={...current,id:"OLD-NEEDS-REVIEW",asset_version_id:"AV-HISTORICAL-V3",review_status:"需复核",updated_at:"later"};
  const before=JSON.stringify([old,current]);
  for(const media of [[old,current],[current,old]]){
    assert.equal(approvedImageFirstSource(media,scope),current);
    assert.equal(imageFrameSourceBlockReason("last_frame",approvedImageFirstSource(media,scope)?.id),"");
  }
  assert.equal(approvedImageFirstSource([old],scope),null,"needs-review alone never becomes a tail source");
  assert.equal(JSON.stringify([old,current]),before,"no approval, role, asset version or historical lineage mutation");
});

test("only eligible same-scope approved first mains participate in uniqueness, with no newest-record fallback",()=>{
  const current=image({id:"CURRENT",project_id:"P",episode_id:"E",scene_id:"SC",shot_id:"S",role:"main"});
  const invalid=[{review_status:"需复核"},{review_status:"待审核"},{review_status:"不通过"},{role:"backup"},
    {media_type:"video"},{deleted_at:"deleted"},{is_deleted:true},{missing:true},{selection:"rejected"},
    {file_path:""},{file_path:"  "},{file_path:null},{file_path:42},{metadata:{frame_target:"last_frame"}},
    {metadata:{frame_target:"unknown"}},{metadata:[]},{project_id:"OTHER"},{episode_id:"OTHER"},{scene_id:"OTHER"},{shot_id:"OTHER"}];
  for(const [index,patch] of invalid.entries()){
    const other={...current,id:`HISTORY-${index}`,...patch};
    assert.equal(approvedImageFirstSource([other],scope),null,JSON.stringify(patch));
    assert.equal(approvedImageFirstSource([other,current],scope),current,JSON.stringify(patch));
    assert.equal(approvedImageFirstSource([current,other],scope),current,JSON.stringify(patch));
  }
  const second={...current,id:"SECOND-APPROVED",updated_at:"newest"};
  const old={...current,id:"OLD",review_status:"需复核"};
  for(const media of [[current,second],[second,current],[old,current,second]])
    assert.equal(approvedImageFirstSource(media,scope),null,"multiple eligible approved mains remain ambiguous");
  assert.equal(approvedImageFirstSource([],scope),null);
  for(const key of ["projectId","episodeId","sceneId","shotId"])
    assert.equal(approvedImageFirstSource([current],{...scope,[key]:""}),null);
});

test("video slots exclude unreviewed tails and respect explicit purposes while retaining legacy manual choices", () => {
  const tail=image({metadata:{frame_target:"last_frame"}});
  assert.equal(imageFrameVideoSlotAllowed(tail,"last_frame"),true);
  assert.equal(imageFrameVideoSlotAllowed(tail,"first_frame"),false);
  assert.equal(imageFrameVideoSlotAllowed(image({metadata:{frame_target:"first_frame"}}),"last_frame"),false);
  for (const slot of ["first_frame","last_frame"]) assert.equal(imageFrameVideoSlotAllowed(image({}),slot),true);
  for (const patch of [{review_status:"待审核"},{review_status:"不通过"},{role:"rejected"},{missing:true},{deleted_at:"deleted"},{file_path:""}])
    assert.equal(imageFrameVideoSlotAllowed({...tail,...patch},"last_frame"),false);
});

test("frame choice persists in this tab through refresh and is isolated by project, episode, scene and shot", () => {
  const saved=storage();
  assert.equal(readImageFramePosition(saved,scope),"first_frame");
  assert.equal(writeImageFramePosition(saved,scope,"last_frame"),true);
  assert.equal(resolveImageFramePosition(saved,scope,null),"last_frame");
  for (const field of ["projectId","episodeId","sceneId","shotId","mediaType"]) {
    const other={...scope,[field]:"OTHER"};
    assert.notEqual(imageFramePositionKey(other),imageFramePositionKey(scope));
    assert.equal(resolveImageFramePosition(saved,other,{scopeKey:imageFramePositionKey(scope),target:"last_frame"}),"first_frame");
  }
  assert.equal(writeImageFramePosition(saved,{},"last_frame"),false);
  assert.equal(writeImageFramePosition(saved,scope,"unknown"),false);
  saved.setItem(imageFramePositionKey(scope),"unknown");
  assert.equal(readImageFramePosition(saved,scope),"first_frame");
});

test("confirmation and reference identities change when only the frame target changes", () => {
  assert.notEqual(imageFrameConfirmationKey("ordered-prompt-and-refs","first_frame"),imageFrameConfirmationKey("ordered-prompt-and-refs","last_frame"));
  assert.notEqual(imageFrameReferenceScope("P:E:SC:S:image","first_frame"),imageFrameReferenceScope("P:E:SC:S:image","last_frame"));
  assert.equal(imageFrameConfirmationKey("same","unknown"),"");
});

test("existing channel reference hydration supports distinct frame sessions without changing the v4 edit snapshot", () => {
  const base="P:E:SC:S:image", firstScope=imageFrameReferenceScope(base,"first_frame"), lastScope=imageFrameReferenceScope(base,"last_frame");
  const initial=hydrateShotImagePromptReferences(null,{scope:firstScope,channel:"codex-image2",prompt:first});
  const firstSession=rememberShotImagePromptReferences(initial.state,{scope:firstScope,channel:"codex-image2",references:["manual-first.png"]});
  const tailSession=hydrateShotImagePromptReferences(null,{scope:lastScope,channel:"codex-image2",prompt:last});
  assert.deepEqual(tailSession.references,["tail.png"]);
  assert.deepEqual(hydrateShotImagePromptReferences(firstSession,{scope:firstScope,channel:"codex-image2",prompt:first}).references,["manual-first.png"]);
  assert.deepEqual(hydrateShotImagePromptReferences(firstSession,{scope:lastScope,channel:"codex-image2",prompt:last}).references,["tail.png"]);
});
