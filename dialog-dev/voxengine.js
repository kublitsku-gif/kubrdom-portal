// Отдельное правило Dialog CRM. Не назначать на входящие номера.
require(Modules.OpenAI);
let d,call,ai,closed=false,connected=false,audio="",lines=[];
async function hook(action,extra){
 const r=await Net.httpRequestAsync(d.hook,{method:"POST",headers:["Content-Type: application/json","Authorization: Bearer "+d.token],postData:JSON.stringify(Object.assign({id:d.id,action},extra||{}))});
 if(r.code!==200)throw Error("Callback failed");
 return JSON.parse(r.text);
}
async function finish(){
 if(closed)return;
 closed=true;
 if(call)try{call.hangup()}catch(_){}
 if(ai)try{ai.close()}catch(_){}
 try{await hook("finish",{text:lines.join("\n").slice(0,16000),connected,audio})}finally{VoxEngine.terminate()}
}
VoxEngine.addEventListener(AppEvents.Started,async function(){
 try{
 d=JSON.parse(VoxEngine.customData());
 if(!/^https:\/\/dialog-crm-dev\.[a-z0-9-]+\.workers\.dev\/hook$/.test(d.hook)||!/^79\d{9}$/.test(d.number)){VoxEngine.terminate();return}
 const access=await hook("start");
 if(!access.token)throw Error("No session");
 ai=await OpenAI.createRealtimeAPIClient({apiKey:access.token,model:access.session.model,privacy:true,trace:false,onWebSocketClose:finish});
 const E=OpenAI.RealtimeAPIEvents;
 ai.addEventListener(E.InputAudioBufferSpeechStarted,()=>ai.clearMediaBuffer());
 ai.addEventListener(E.ResponseOutputAudioTranscriptDone,e=>{if(e.data.transcript)lines.push("ИИ: "+e.data.transcript)});
 ai.addEventListener(E.ConversationItemInputAudioTranscriptionCompleted,e=>{
   const text=e.data.transcript||"";
   if(text)lines.push("Клиент: "+text);
   if(/не звоните|не звонить|больше не звони|удалите мой номер/i.test(text))finish();
 });
 ai.addEventListener(E.Error,finish);
 const options=access.session;delete options.model;
 options.instructions+=" Когда разговор завершён или клиент отказывается, попрощайся и вызови end_call.";
 options.tools=[{type:"function",name:"end_call",description:"Завершение звонка по просьбе клиента или после прощания",parameters:{type:"object",properties:{}}}];
 ai.addEventListener(E.ResponseFunctionCallArgumentsDone,()=>setTimeout(finish,1500));
 ai.sessionUpdate({session:options});
 call=VoxEngine.callPSTN(d.number,d.caller);
 call.addEventListener(CallEvents.Failed,finish);
 call.addEventListener(CallEvents.Disconnected,finish);
 call.addEventListener(CallEvents.RecordStarted,e=>{audio=e.url||""});
 call.addEventListener(CallEvents.Connected,()=>{
   connected=true;
   if(d.record)call.record({stereo:true});
   call.sendMediaTo(ai);ai.sendMediaTo(call);
   ai.responseCreate({response:{}});
   setTimeout(finish,300000);
 });
 setTimeout(()=>{if(!connected)finish()},40000);
 }catch(_){if(d&&d.hook)finish();else VoxEngine.terminate()}
});
