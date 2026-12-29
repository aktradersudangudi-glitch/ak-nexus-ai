import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
const URL="https://gcafguwrtmnfiurjsafm.supabase.co";
const KEY="sb_publishable_hMAAt5G7G8Wiz5n2ch8htQ_yYssNKR5";
const BUSINESS="9cdc203b-8559-4b3c-bef6-30d462561cf3", BUCKET="stock-count-photos";
const $=id=>document.getElementById(id), say=(s,c="")=>{$("status").textContent=s;$("status").className="status "+c};
const db=createClient(URL,KEY);let file=null,ocrFile=null,products=[],stream=null,scanActive=false;
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
function norm(s){return String(s||"").toUpperCase().replace(/[^A-Z0-9]/g,"")}
function chooseProduct(modelText){
 const q=norm(modelText);if(!q)return null;
 let best=null,score=0;
 for(const p of products){
  const fields=[p.model,p.sku,p.product_name].filter(Boolean).map(norm);
  for(const f of fields){
   if(!f||f.length<4)continue;
   let v=0;
   if(q===f)v=1000+f.length;
   else if(q.includes(f))v=500+f.length;
   else if(f.includes(q)&&q.length>=6)v=250+q.length;
   else{
    // OCR may insert spaces or confuse one character; compare model-like tokens.
    const tokens=(String(modelText).toUpperCase().match(/[A-Z0-9][A-Z0-9./_-]{3,}/g)||[]).map(norm);
    for(const t of tokens){if(t.length>=5&&(f.includes(t)||t.includes(f)))v=Math.max(v,150+Math.min(t.length,f.length))}
   }
   if(v>score){score=v;best=p}
  }
 }
 return score>=8?best:null;
}
async function load(){
 const {data:{session},error}=await db.auth.getSession();if(error)throw error;
 $("login").classList.toggle("hidden",!!session);$("entry").classList.toggle("hidden",!session);if(!session)return;
 const {data:b,error:be}=await db.from("branches").select("id,name").order("name");if(be)throw be;
 $("branch").innerHTML='<option value="">Select branch</option>'+(b||[]).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join("");
 const {data:p,error:pe}=await db.from("products").select("id,product_name,model,sku").order("product_name").limit(2000);if(pe)throw pe;products=p||[];
 $("product").innerHTML='<option value="">Select product</option>'+products.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.product_name)+(x.model?' · '+esc(x.model):'')+'</option>').join("");
 $("stockDashboard").classList.remove("hidden");
 $("aiManager").classList.remove("hidden");
 $("aiBranch").innerHTML='<option value="">All Branches</option>'+(b||[]).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join("");
 await refreshStockDashboard();
 say("Logged in. Take a clear photo of the model label, then scan its serial barcode.","ok");
}
async function refreshStockDashboard(){
 const box=$("stockRows");box.textContent="Loading entries…";
 try{
  const {data,error}=await db.from("stock_photo_entries").select("*").order("created_at",{ascending:false}).limit(300);
  if(error)throw error;
  const rows=data||[],pending=rows.filter(x=>String(x.status||"").toLowerCase()==="pending"),approved=rows.filter(x=>String(x.status||"").toLowerCase()==="confirmed");
  $("pendingCount").textContent=pending.length;$("pendingQty").textContent=pending.reduce((n,x)=>n+Number(x.quantity||0),0);
  $("approvedCount").textContent=approved.length;$("approvedQty").textContent=approved.reduce((n,x)=>n+Number(x.quantity||0),0);
  box.innerHTML=rows.length?rows.map(x=>{const p=products.find(y=>y.id===x.product_id),b=[...$("branch").options].find(y=>y.value===x.branch_id);return '<div style="border:1px solid #e2e8f0;border-radius:10px;padding:10px;margin:8px 0"><b>'+esc(p?.product_name||x.detected_product_name||"Product")+'</b><div>'+esc(b?.text||"Branch")+' · Qty: '+esc(x.quantity||0)+'</div><div class="small">'+esc(String(x.status||"unknown").toUpperCase())+(x.created_at?' · '+esc(new Date(x.created_at).toLocaleString()):"")+'</div></div>'}).join(""):"இன்னும் Stock Entry இல்லை.";
 }catch(e){box.textContent="Dashboard load failed: "+(e.message||e)}
}
async function makeSmallOcrImage(source){
 const bitmap=await createImageBitmap(source);
 const scale=Math.min(1,1280/Math.max(bitmap.width,bitmap.height));
 const canvas=document.createElement("canvas");canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
 const ctx=canvas.getContext("2d");if(!ctx){bitmap.close();throw new Error("Image processor unavailable");}
 ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
 return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error("Could not compress photo")),"image/jpeg",0.72));
}
window.setProductPhotoFile=async selectedFile=>{file=selectedFile||null;ocrFile=null;if(!file)return;$("modelStatus").textContent="Loading photo…";const reader=new FileReader();const previewUrl=await new Promise((resolve,reject)=>{reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error||new Error("Could not read photo file."));reader.readAsDataURL(file)});$("preview").src=previewUrl;$("preview").style.display="block";try{ocrFile=await makeSmallOcrImage(file);$("modelStatus").textContent="Photo added. Reading model number…";await readModel()}catch(error){$("modelStatus").textContent="Photo added. OCR preparation failed: "+(error.message||error)+". You can select the product manually."}};
$("photo").onchange=async e=>{await window.setProductPhotoFile(e.target.files?.[0]||null)};
$("cameraFile").onchange=async e=>{const captured=e.target.files?.[0]||null;if(captured){await window.setProductPhotoFile(captured);}else{$("modelStatus").textContent="Camera photo was not returned. Please tap Open Camera and choose Use Photo.";}};
async function readModel(){
 if(!file){$("modelStatus").textContent="First take/select a photo of the product label.";return}
 $("modelStatus").textContent="OCR is reading the label. Please wait…";
 try{
  const tesseract=await import("https://cdn.jsdelivr.net/npm/tesseract.js@5/+esm");
  const createWorker=tesseract.createWorker||tesseract.default?.createWorker;
  if(typeof createWorker!=="function")throw Error("OCR library did not load correctly.");
  const worker=await createWorker("eng");let data;try{data=(await worker.recognize(ocrFile||file)).data;}finally{await worker.terminate();}
  const raw=(data.text||"").replace(/\s+/g," ").trim();
  const found=chooseProduct(raw);
  if(found){$("product").value=found.id;$("match").textContent="✓ Automatically matched: "+found.product_name+(found.model?" · "+found.model:"");$("match").classList.remove("hidden");$("modelStatus").textContent="Model number found and product matched automatically."}
  else{$("modelStatus").textContent="Photo text read: "+(raw.slice(0,220)||"No readable text")+". Model match did not succeed. Check that the saved model number is in the Products Model field.";$("match").classList.add("hidden")}
 }catch(err){$("modelStatus").textContent="Could not run label OCR: "+(err.message||err)+". You can still choose the product manually."}
}
$("readModel").onclick=readModel;
$("toggleNewProduct").onclick=()=>{$("newProductBox").classList.toggle("hidden")};
$("createProduct").onclick=async()=>{
 try{
  const name=$("newProductName").value.trim(),model=$("newProductModel").value.trim(),sku=$("newProductSku").value.trim();
  if(!name||!model)throw Error("Product name and model number are required.");
  say("Adding product…");
  const payload={product_name:name,model:model,sku:sku||null};
  const {data,error}=await db.from("products").insert(payload).select("id,product_name,model,sku").single();
  if(error)throw error;
  products.push(data);products.sort((a,b)=>a.product_name.localeCompare(b.product_name));
  $("product").innerHTML='<option value="">Select product</option>'+products.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.product_name)+(x.model?' · '+esc(x.model):'')+'</option>').join("");
  $("product").value=data.id;$("match").textContent="✓ New product added: "+data.product_name+" · "+data.model;$("match").classList.remove("hidden");
  $("newProductName").value="";$("newProductModel").value="";$("newProductSku").value="";$("newProductBox").classList.add("hidden");
  say("New product added successfully.","ok");
 }catch(e){say("Product add failed: "+(e.message||e),"err")}
};
$("product").onchange=()=>{const p=products.find(x=>x.id===$("product").value);if(p){$("match").textContent="Selected: "+p.product_name;$("match").classList.remove("hidden")}};
let zxingControls=null;
async function stopScanner(){scanActive=false;if(zxingControls){try{zxingControls.stop()}catch(e){}zxingControls=null}if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}$("scanner").srcObject=null;$("scanner").style.display="none";$("stopScan").classList.add("hidden")}
$("scan").onclick=async()=>{
 try{
  if(!window.isSecureContext)throw Error("Open the HTTPS website in Chrome.");
  if(!navigator.mediaDevices?.getUserMedia)throw Error("Chrome camera access is unavailable. Check site camera permission.");
  const v=$("scanner");v.style.display="block";$("stopScan").classList.remove("hidden");say("Camera opening… If Chrome asks, tap Allow.");
  if("BarcodeDetector" in window){
   try{
    const supported=await BarcodeDetector.getSupportedFormats();
    if(supported.length){
     const detector=new BarcodeDetector({formats:supported});
     stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:"environment"}}});
     v.srcObject=stream;await v.play();scanActive=true;
     const tick=async()=>{if(!scanActive)return;try{const codes=await detector.detect(v);if(codes.length){const value=codes[0].rawValue;$("serial").value=value;await stopScanner();say("Barcode scanned: "+value,"ok");return}}catch(e){}requestAnimationFrame(tick)};requestAnimationFrame(tick);return;
    }
   }catch(e){if(stream){stream.getTracks().forEach(t=>t.stop());stream=null}}
  }
  const mod=await import("https://esm.sh/@zxing/browser@0.1.5");
  const Reader=mod.BrowserMultiFormatReader||mod.default?.BrowserMultiFormatReader;
  if(!Reader)throw Error("Barcode scanner library could not load.");
  const reader=new Reader();
  zxingControls=await reader.decodeFromConstraints({audio:false,video:{facingMode:{ideal:"environment"}}},v,(result,err,controls)=>{
   if(result){const value=result.getText();$("serial").value=value;stopScanner();say("Barcode scanned: "+value,"ok")}
  });
  scanActive=true;
 }catch(e){await stopScanner();say("Camera error: "+(e.message||e)+". Chrome address-bar lock icon → Site settings → Camera → Allow. Then reload the page.","err")}
};
$("stopScan").onclick=stopScanner;
$("loginBtn").onclick=async()=>{const {error}=await db.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});if(error)return say(error.message,"err");try{await load()}catch(e){say(e.message,"err")}};
$("refreshStock").onclick=refreshStockDashboard;
$("logout").onclick=async()=>{await stopScanner();await db.auth.signOut();await load();say("Logged out.")};
$("save").onclick=async()=>{
 try{
  const {data:{user}}=await db.auth.getUser();if(!user)throw Error("Please login again.");
  if(!$("branch").value)throw Error("Select a branch.");
  if(!$("product").value)throw Error("Product was not matched. Select the product from the list.");
  if(!file)throw Error("Take/select a clear product label photo.");
  const qty=Number($("qty").value);if(!Number.isInteger(qty)||qty<1)throw Error("Quantity must be a whole number above zero.");
  if(qty!==1)throw Error("Serial tracking currently records one serial number per entry. Set Quantity to 1 for each serialized product.");
  const serial=$("serial").value.trim();if(!serial)throw Error("Scan or enter the serial barcode number.");
  const product=products.find(x=>x.id===$("product").value);if(!product)throw Error("Selected product not found.");
  const ext=(file.name.split(".").pop()||"jpg").replace(/[^a-z0-9]/gi,"").toLowerCase();
  const path=BUSINESS+"/"+$("branch").value+"/"+crypto.randomUUID()+"."+ext;
  say("Uploading product photo…");let r=await db.storage.from(BUCKET).upload(path,file,{contentType:file.type||"image/jpeg"});if(r.error)throw r.error;
  say("Saving entry and updating live stock…");
  // One server-side transaction creates the confirmed entry, stock movement and serial.
  const details="Model: "+(product.model||product.product_name)+" | Serial: "+serial;
  r=await db.rpc("ak_nexus_save_stock_entry",{p_business_id:BUSINESS,p_branch_id:$("branch").value,p_product_id:product.id,p_photo_path:path,p_detected_product_name:details,p_quantity:qty,p_serial_number:serial});
  if(r.error){await db.storage.from(BUCKET).remove([path]);throw r.error}
  say("SUCCESS: Stock entry confirmed and live stock updated. Product: "+product.product_name+" | Serial: "+serial+" | Qty: "+qty,"ok");
  await refreshStockDashboard();
  $("photo").value="";file=null;$("preview").style.display="none";$("serial").value="";$("qty").value="1";$("product").value="";$("match").classList.add("hidden");$("modelStatus").textContent="Ready for next product.";
 }catch(e){say(e.message||String(e),"err")}
};

function addAiMessage(label, content, cls="") {
 const wrap=document.createElement("div");wrap.style.cssText="margin:8px 0;padding:9px;border-radius:10px;background:"+(cls==="user"?"#e8f0ff":"#ecfdf5");
 const head=document.createElement("b");head.textContent=label;head.style.display="block";
 const body=document.createElement("div");body.style.whiteSpace="pre-wrap";body.textContent=content;
 wrap.append(head,body);$("aiMessages").append(wrap);$("aiMessages").scrollTop=$("aiMessages").scrollHeight;
}
async function askAkAi(){
 const question=$("aiQuestion").value.trim();if(!question)return;
 addAiMessage("நீங்கள்",question,"user");$("aiQuestion").value="";$("aiAsk").disabled=true;$("aiAsk").textContent="AI பதில் தயாரிக்கிறது…";
 try{
  const {data,error}=await db.functions.invoke("ak-nexus-ai",{body:{question,branch_id:$("aiBranch").value||null}});
  if(error)throw error;
  if(data?.error)throw new Error(data.error);
  addAiMessage("AK NEXUS AI",data?.answer||"பதில் கிடைக்கவில்லை.");
 }catch(e){addAiMessage("AI இணைப்பு",e.message||String(e));}
 finally{$("aiAsk").disabled=false;$("aiAsk").textContent="Ask AK AI";}
}
$("aiAsk").onclick=askAkAi;
$("aiQuestion").addEventListener("keydown",e=>{if(e.key==="Enter")askAkAi()});

load().catch(e=>say(e.message||String(e),"err"));
