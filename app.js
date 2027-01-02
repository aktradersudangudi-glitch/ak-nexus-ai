import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
const URL="https://gcafguwrtmnfiurjsafm.supabase.co";
const KEY="sb_publishable_hMAAt5G7G8Wiz5n2ch8htQ_yYssNKR5";
const BUSINESS="9cdc203b-8559-4b3c-bef6-30d462561cf3", BUCKET="stock-count-photos";
const $=id=>document.getElementById(id), say=(s,c="")=>{$("status").textContent=s;$("status").className="status "+c};
const AUTH_KEY="sb-gcafguwrtmnfiurjsafm-auth-token";
try{if(!window.localStorage.getItem(AUTH_KEY)){const oldSession=window.localStorage.getItem("ak-nexus-ai-owner-session");if(oldSession)window.localStorage.setItem(AUTH_KEY,oldSession);}}catch(e){}
const db=createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storage:window.localStorage,storageKey:AUTH_KEY}});let file=null,ocrFile=null,products=[],stream=null,scanActive=false;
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
 let authResult=await db.auth.getSession();
 let session=authResult.data?.session||null;
 let authError=authResult.error||null;
 // Recovery path: if Supabase SDK did not hydrate a session, restore it from
 // the same persisted token pair, then let Supabase validate/refresh it.
 if(!session){
  try{
   const raw=window.localStorage.getItem(AUTH_KEY);
   if(raw){
    const saved=JSON.parse(raw);
    const candidate=saved.currentSession||saved.session||saved;
    if(candidate?.access_token&&candidate?.refresh_token){
     const restored=await db.auth.setSession({access_token:candidate.access_token,refresh_token:candidate.refresh_token});
     if(!restored.error)session=restored.data?.session||null;
     else authError=restored.error;
    }
   }
  }catch(restoreError){authError=restoreError;}
 }
 const toolsBox=$("sessionTools");if(toolsBox)toolsBox.classList.toggle("hidden",!!session);
 if(authError&&!session)throw authError;
 $("login").classList.toggle("hidden",!!session);$("entry").classList.toggle("hidden",!session);
 if(!session){
  let storageState="unavailable",tokenState="not checked";
  try{
   const raw=window.localStorage.getItem(AUTH_KEY);
   storageState=raw?"present":"missing";
   if(raw){const parsed=JSON.parse(raw);const saved=parsed.currentSession||parsed.session||parsed;tokenState=(saved&&typeof saved==="object"&&(saved.refresh_token||saved.access_token))?"valid format":"unexpected format";}
  }catch(e){storageState="blocked/error";tokenState=String(e.message||e).slice(0,100);}
  const diagnostic="Session restore failed: localStorage="+storageState+"; token pair="+tokenState+".";
  const visibleDiagnostic=$("resetStatus");
  if(visibleDiagnostic)visibleDiagnostic.textContent=diagnostic;
  const loginBox=$("login");if(loginBox)loginBox.classList.remove("hidden");
  return;
 }
 const {data:b,error:be}=await db.from("branches").select("id,name").order("name");if(be)throw be;
 $("branch").innerHTML='<option value="">Select branch</option>'+(b||[]).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join("");
 const {data:p,error:pe}=await db.from("products").select("id,product_name,model,sku").order("product_name").limit(2000);if(pe)throw pe;products=p||[];
 $("product").innerHTML='<option value="">Select product</option>'+products.map(x=>'<option value="'+esc(x.id)+'">'+esc(x.product_name)+(x.model?' · '+esc(x.model):'')+'</option>').join("");
 $("stockDashboard").classList.remove("hidden");
 $("aiManager").classList.remove("hidden");
 $("aiBranch").innerHTML='<option value="">All Branches</option>'+(b||[]).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.name)+'</option>').join("");
 await refreshStockDashboard();
 await setupManagerUI();
 say("Logged in. Take a clear photo of the model label, then scan its serial barcode.","ok");
}

function money(v){return "₹"+Number(v||0).toLocaleString("en-IN",{maximumFractionDigits:2})}
function managerTab(id){
 document.querySelectorAll(".manager-panel").forEach(p=>p.classList.toggle("hidden",p.id!==id));
 const ai=$("aiManager");if(ai)ai.classList.toggle("hidden",id!=="managerHome");
 ["vyaparBridge","vyaparImport","stockDashboard"].forEach(x=>{const el=$(x);if(el)el.classList.toggle("hidden",id!=="managerStock");});
 document.querySelectorAll(".manager-nav button").forEach(b=>b.classList.toggle("active",b.dataset.tab===id));
 if(id==="managerDashboard")loadManagerDashboard();
 if(id==="managerSales")loadManagerSales();
}
document.querySelectorAll(".manager-nav button").forEach(b=>b.addEventListener("click",()=>managerTab(b.dataset.tab)));
async function loadManagerDashboard(){
 const status=$("mDashboardStatus");if(!status)return;status.textContent="Loading business totals…";
 const branch=$("managerBranch").value||null;
 const now=new Date(),today=now.toISOString().slice(0,10),month=today.slice(0,7);
 try{
  const read=async(table,dateCol)=>{let q=db.from(table).select("branch_id,"+dateCol+",total_amount");if(branch)q=q.eq("branch_id",branch);const {data,error}=await q.gte(dateCol,month+"-01").lte(dateCol,today);if(error)throw error;return data||[]};
  const [sales,purchases]=await Promise.all([read("ak_sales","sale_date"),read("ak_purchases","purchase_date")]);
  let eq=db.from("ak_expenses").select("branch_id,expense_date,amount").gte("expense_date",month+"-01").lte("expense_date",today);if(branch)eq=eq.eq("branch_id",branch);const {data:expenses,error:ee}=await eq;if(ee)throw ee;
  const sum=(rows,key)=>rows.reduce((n,x)=>n+Number(x[key]||0),0);
  $("mMonthSales").textContent=money(sum(sales,"total_amount"));$("mMonthPurchase").textContent=money(sum(purchases,"total_amount"));$("mMonthExpense").textContent=money(sum(expenses||[],"amount"));
  $("mTodaySales").textContent=money(sum(sales.filter(x=>x.sale_date===today),"total_amount"));
  status.textContent="Live totals · "+(branch?($("managerBranch").selectedOptions[0]?.text||"Selected branch"):"Both branches")+" · "+month+". Profit இன்னும் கணக்கிடப்படவில்லை; stock cost / opening stock சரிபார்க்க வேண்டும்.";
 }catch(e){status.textContent="Sales/Purchase/Expense database இன்னும் அமைக்கப்படவில்லை அல்லது access இல்லை: "+(e.message||e)+". SQL migration Supabase-ல் இயக்கப்பட்ட பிறகே live totals வரும்."}
}
async function loadManagerSales(){
 const status=$("mSalesStatus"), rowsBox=$("mSalesRows");
 if(!status||!rowsBox)return;
 status.textContent="Sales பதிவுகள் ஏற்றப்படுகின்றன…";
 const branch=$("managerBranch").value||null;
 const now=new Date(),today=now.toISOString().slice(0,10),month=today.slice(0,7);
 try{
  let q=db.from("ak_sales").select("id,branch_id,invoice_no,customer_name,sale_date,total_amount,payment_method,created_at").gte("sale_date",month+"-01").lte("sale_date",today).order("sale_date",{ascending:false}).order("created_at",{ascending:false}).limit(200);
  if(branch)q=q.eq("branch_id",branch);
  const {data,error}=await q;if(error)throw error;
  const sales=data||[];
  const total=sales.reduce((n,x)=>n+Number(x.total_amount||0),0);
  $("mSalesTotal").textContent=money(total);$("mSalesCount").textContent=String(sales.length);
  const branchNames=new Map([...$("mEntryBranch").options].map(o=>[o.value,o.text]));
  rowsBox.innerHTML=sales.length?'<table style="width:100%;border-collapse:collapse;font-size:13px"><thead><tr><th style="text-align:left;padding:8px">Date / Invoice</th><th style="text-align:left;padding:8px">Customer / Branch</th><th style="text-align:right;padding:8px">Amount</th></tr></thead><tbody>'+sales.map(x=>'<tr style="border-top:1px solid #334155"><td style="padding:8px">'+esc(x.sale_date)+'<br>'+esc(x.invoice_no||"No invoice")+'</td><td style="padding:8px">'+esc(x.customer_name||"Walk-in")+'<br>'+esc(branchNames.get(x.branch_id)||"Branch")+'</td><td style="padding:8px;text-align:right">'+money(x.total_amount)+'</td></tr>').join("")+'</tbody></table>':'<div class="status">இந்த மாதத்தில் Sales பதிவு இல்லை.</div>';
  status.textContent="இந்த மாத Sales · "+(branch?($("managerBranch").selectedOptions[0]?.text||"Selected branch"):"இரண்டு கிளைகளும்")+" · அதிகபட்சம் 200 பதிவுகள்.";
 }catch(e){status.textContent="Sales load failed: "+(e.message||e);}
}
async function setupManagerUI(){
 const sel=$("managerBranch"), entryBranch=$("mEntryBranch"), prod=$("mProduct");
 if(!sel||!entryBranch||!prod)return;
 const opts=[...$("branch").options].filter(x=>x.value).map(x=>'<option value="'+esc(x.value)+'">'+esc(x.text)+'</option>').join("");
 sel.innerHTML='<option value="">Rendu branch-um</option>'+opts;entryBranch.innerHTML=opts;
 prod.innerHTML='<option value="">Product select pannunga</option>'+products.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.product_name)+(p.model?' · '+esc(p.model):'')+'</option>').join("");
 $("mEntryDate").value=new Date().toISOString().slice(0,10);
 sel.onchange=()=>{loadManagerDashboard();if(document.getElementById("managerSales")&&!document.getElementById("managerSales").classList.contains("hidden"))loadManagerSales();};
 const refreshSales=document.getElementById("mRefreshSales");if(refreshSales)refreshSales.onclick=loadManagerSales;
 managerTab("managerHome");
 $("mEntryType").onchange=()=>{const expense=$("mEntryType").value==="expense";$("mProductWrap").classList.toggle("hidden",expense);$("mExpenseWrap").classList.toggle("hidden",!expense);$("mPayment").innerHTML=expense?'<option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option><option value="bank">Bank</option>':'<option value="cash">Cash</option><option value="upi">UPI</option><option value="card">Card</option><option value="bank">Bank</option><option value="credit">Credit</option>'};
 $("mSaveEntry").onclick=async()=>{
  const out=$("mEntryStatus"),btn=$("mSaveEntry");btn.disabled=true;out.textContent="Saving…";
  try{
   const type=$("mEntryType").value,bid=entryBranch.value,qty=Number($("mQty").value),rate=Number($("mRate").value),date=$("mEntryDate").value;
   if(!bid||!date)throw Error("Branch and date select pannunga.");
   let result;
   if(type==="expense"){
    const amount=Number($("mExpenseAmount").value);if(!amount||amount<=0)throw Error("Expense amount enter pannunga.");
    result=await db.from("ak_expenses").insert({business_id:BUSINESS,branch_id:bid,expense_date:date,category:$("mExpenseCategory").value.trim()||"Other",description:$("mExpenseDescription").value.trim()||$("mParty").value.trim(),amount,payment_method:$("mPayment").value});
   }else{
    const pid=prod.value;if(!pid||!Number.isFinite(qty)||qty<=0||!Number.isFinite(rate)||rate<0)throw Error("Product, quantity, amount correct-ah enter pannunga.");
    const args=type==="sale"?{p_business_id:BUSINESS,p_branch_id:bid,p_product_id:pid,p_quantity:qty,p_unit_price:rate,p_customer_name:$("mParty").value.trim()||null,p_payment_method:$("mPayment").value,p_sale_date:date}:{p_business_id:BUSINESS,p_branch_id:bid,p_product_id:pid,p_quantity:qty,p_unit_cost:rate,p_supplier_name:$("mParty").value.trim()||null,p_payment_method:$("mPayment").value,p_purchase_date:date};
    result=await db.rpc(type==="sale"?"ak_nexus_create_sale":"ak_nexus_create_purchase",args);
   }
   if(result.error)throw result.error;out.textContent="Entry saved successfully.";say("Business entry saved.","ok");loadManagerDashboard();
  }catch(e){out.textContent="Save failed: "+(e.message||e)+". Database migration / permission check தேவைப்படலாம்."}
  finally{btn.disabled=false}
 };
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
$("loginBtn").onclick=async(event)=>{event?.preventDefault();const button=$("loginBtn");const email=$("email").value.trim(),password=$("password").value;if(!email||!password){say("Email மற்றும் Password உள்ளிடுங்கள்.","err");return;}button.disabled=true;button.textContent="Logging in…";say("Supabase-ல் Login சரிபார்க்கப்படுகிறது…");try{const {data,error}=await db.auth.signInWithPassword({email,password});if(error)throw error;if(!data?.session)throw new Error("Login response வந்தது; ஆனால் session கிடைக்கவில்லை.");say("Login வெற்றி. Session சேமிக்கப்பட்டது. Business data ஏற்றப்படுகிறது…","ok");await load();const check=await db.auth.getSession();if(!check.data?.session)throw new Error("Session சேமிக்கப்படவில்லை. Browser site data / storage அனுமதியைச் சரிபார்க்க வேண்டும்.");}catch(e){say("LOGIN ERROR: "+(e?.message||String(e)),"err");}finally{button.disabled=false;button.textContent="Login";}};

$("forgotBtn").onclick=async()=>{const email=$("email").value.trim();if(!email){$("resetStatus").textContent="முதலில் Login Email-ஐ உள்ளிடுங்கள்.";return;} $("forgotBtn").disabled=true;$("resetStatus").textContent="Reset link அனுப்பப்படுகிறது…";try{const redirectTo=window.location.origin+window.location.pathname+"?reset=1";const {error}=await db.auth.resetPasswordForEmail(email,{redirectTo});if(error)throw error;$("resetStatus").textContent="Reset link உங்கள் Email-க்கு அனுப்பப்பட்டது. Inbox / Spam பார்க்கவும்."; }catch(e){$("resetStatus").textContent="Reset அனுப்ப முடியவில்லை: "+(e.message||e);}finally{$("forgotBtn").disabled=false;}};
$("updatePassword").onclick=async()=>{const password=$("newPassword").value;if(password.length<8){$("resetStatus").textContent="குறைந்தது 8 எழுத்துகள் கொண்ட password அமைக்கவும்.";return;}const {error}=await db.auth.updateUser({password});if(error){$("resetStatus").textContent="Password update failed: "+error.message;return;}$("resetBox").classList.add("hidden");$("resetStatus").textContent="புதிய password அமைக்கப்பட்டது. இப்போது Login செய்யலாம்.";await db.auth.signOut();};
db.auth.onAuthStateChange((event)=>{if(event==="PASSWORD_RECOVERY"){$("resetBox").classList.remove("hidden");$("login").classList.add("hidden");$("resetStatus").textContent="புதிய password அமைக்கவும்.";}});
(async()=>{
 const isRecovery=new URLSearchParams(window.location.search).get("reset")==="1"||window.location.hash.includes("type=recovery");
 if(!isRecovery)return;
 const {data:{session},error}=await db.auth.getSession();
 if(error){$("resetStatus").textContent="Reset session error: "+error.message;return;}
 if(session){$("resetBox").classList.remove("hidden");$("login").classList.add("hidden");$("resetStatus").textContent="புதிய password அமைக்கவும்.";}
 else{$("resetStatus").textContent="Reset link திறந்தது; ஆனால் recovery session கிடைக்கவில்லை. Email-ல் வந்த மிகச் சமீபத்திய link-ஐ மீண்டும் திறக்கவும்.";}
})();

$("topLogout").onclick=async()=>{await db.auth.signOut();location.reload();};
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
 const button=$("aiAsk");
 if(button.dataset.busy==="1")return;
 const question=$("aiQuestion").value.trim();
 if(!question){addAiMessage("AK NEXUS AI","முதலில் உங்கள் கேள்வியை உள்ளிடுங்கள்.");$("aiQuestion").focus();return;}
 button.dataset.busy="1";
 addAiMessage("நீங்கள்",question,"user");$("aiQuestion").value="";button.disabled=true;button.textContent="AI பதில் தயாரிக்கிறது…";
 try{
  const {data,error}=await db.functions.invoke("ak-nexus-ai",{body:{question,branch_id:$("aiBranch").value||null}});
  if(error)throw error;
  if(data?.error)throw new Error(data.error);
  const answer=data?.answer||"பதில் கிடைக்கவில்லை.";addAiMessage("AK NEXUS AI",answer);speakAkAi(answer);
 }catch(e){addAiMessage("AI இணைப்பு",e.message||String(e));}
 finally{button.dataset.busy="0";button.disabled=false;button.textContent="Ask AK AI";}
}
let akRecognition=null,akVoiceWanted=false;
function cleanAkSpeechText(value){return String(value||"").replace(/```[\\s\\S]*?```/g," ").replace(/[*_#`~>|•·]+/g," ").replace(/[.,،؛:!?()[\\]{}"“”‘’–—-]+/g," ").replace(/(?:நட்சத்திரக்குறி|நட்சத்திர குறி|asterisk|கமா|comma|full stop|புள்ளிக்குறி|முற்றுப்புள்ளி)/gi," ").replace(/\\s+/g," ").trim();}\nfunction speakAkAi(text){
 if(!("speechSynthesis" in window))return;
 window.speechSynthesis.cancel();
 const spokenText=cleanAkSpeechText(text);
 const utterance=new SpeechSynthesisUtterance(spokenText);
 utterance.lang="ta-IN";utterance.rate=0.95;utterance.pitch=1;utterance.onstart=()=>{const s=$("aiVoiceStatus");if(s)s.textContent="AI தமிழில் பதில் சொல்கிறது…";};utterance.onend=()=>{const s=$("aiVoiceStatus");if(s)s.textContent="மீண்டும் பேசலாம்.";};
 const voices=window.speechSynthesis.getVoices();
 const tamilVoice=voices.find(v=>/^ta(-|$)/i.test(v.lang));
 if(tamilVoice)utterance.voice=tamilVoice;
 window.speechSynthesis.speak(utterance);
}
function startAkVoice(){
 const SpeechRecognition=window.SpeechRecognition||window.webkitSpeechRecognition;
 const status=$("aiVoiceStatus");
 if(!SpeechRecognition){status.textContent="இந்த Chrome-ல் Voice Input கிடைக்கவில்லை. Microphone permission / Chrome update பார்க்கவும்.";return;}
 if(akRecognition){try{akRecognition.stop()}catch(e){}}
 akRecognition=new SpeechRecognition();akRecognition.lang="ta-IN";akRecognition.interimResults=false;akRecognition.continuous=false;
 akRecognition.onstart=()=>{akVoiceWanted=true;status.textContent="கேட்கிறேன்… பேசுங்கள்.";};
 akRecognition.onresult=e=>{const heard=e.results?.[0]?.[0]?.transcript||"";$("aiQuestion").value=heard;if(!heard.trim()){status.textContent="பேச்சு தெளிவாக கேட்கவில்லை. மீண்டும் முயற்சிக்கவும்.";return;}status.textContent="கேள்வி புரிந்தது. AI-க்கு அனுப்புகிறேன்…";askAkAi().then(()=>{status.textContent="AI பதில் தயார். தமிழில் கேளுங்கள்.";}).catch(err=>{status.textContent="AI பதில் பெற முடியவில்லை: "+(err.message||err);});};
 akRecognition.onerror=e=>{akVoiceWanted=false;status.textContent="Voice error: "+e.error+". Microphone permission சரிபார்க்கவும்.";};
 akRecognition.onend=()=>{akVoiceWanted=false;if(status.textContent==="கேட்கிறேன்… பேசுங்கள்.")status.textContent="பேச்சு முடிந்தது.";};
 try{akRecognition.start()}catch(e){status.textContent="Microphone தொடங்க முடியவில்லை: "+e.message;}
}
$("aiVoice")?.addEventListener("click",startAkVoice);
$("aiStopVoice")?.addEventListener("click",()=>{try{akRecognition?.stop()}catch(e){};window.speechSynthesis?.cancel();$("aiVoiceStatus").textContent="Voice நிறுத்தப்பட்டது.";});
$("aiAsk").addEventListener("click",event=>{event.preventDefault();askAkAi().catch(error=>addAiMessage("AI இணைப்பு",error.message||String(error)));});
$("aiQuestion").addEventListener("keydown",e=>{if(e.key==="Enter")askAkAi()});
// Explicitly focus the AI question field on mobile taps.
const aiQuestion=$("aiQuestion");
if(aiQuestion){aiQuestion.disabled=false;aiQuestion.readOnly=false;aiQuestion.removeAttribute("readonly");aiQuestion.setAttribute("tabindex","0");aiQuestion.style.pointerEvents="auto";aiQuestion.style.userSelect="text";aiQuestion.style.webkitUserSelect="text";aiQuestion.addEventListener("pointerdown",()=>{aiQuestion.focus();});aiQuestion.addEventListener("touchend",()=>{aiQuestion.focus();},{passive:true});}


async function readVyaparReport(file, branchLabel) {
 if(!file) throw new Error(branchLabel+" report தேர்வு செய்யப்படவில்லை.");
 const XLSX = await import("https://cdn.jsdelivr.net/npm/xlsx@0.18.5/+esm");
 const bytes = await file.arrayBuffer();
 const wb = XLSX.read(bytes, {type:"array"});
 if(!wb.SheetNames?.length) throw new Error(branchLabel+": Excel sheet கிடைக்கவில்லை.");
 const sheet = wb.Sheets[wb.SheetNames[0]];
 const grid = XLSX.utils.sheet_to_json(sheet, {header:1, defval:"", raw:true});
 if(!grid.length) throw new Error(branchLabel+": Report காலியாக உள்ளது.");
 const normHead = v => String(v||"").toLowerCase().replace(/[^a-z0-9தமிழ்அஆஇஈஉஊஎஏஐஒஓகசடதநபமயரலவழளறனீுூெேைொோ்]/g,"");
 let headerRow=-1, nameCol=-1, qtyCol=-1, modelCol=-1;
 for(let i=0;i<Math.min(grid.length,15);i++){
  const h=grid[i].map(normHead);
  const n=h.findIndex(x=>/(itemname|productname|item|product|particulars|stockitem|பொருள்பொருள்பெயர்|பொருள்)/.test(x));
  const q=h.findIndex(x=>/(closingstock|closingqty|stockquantity|quantity|qty|availableqty|balanceqty|முடிவுஇருப்பு|இருப்பு|அளவு)/.test(x));
  if(n>=0 && q>=0){headerRow=i;nameCol=n;qtyCol=q;modelCol=h.findIndex(x=>/(model|modelno|sku|itemcode|hsn)/.test(x));break;}
 }
 if(headerRow<0) return {branch:branchLabel, file:file.name, error:"Header row / Product Name / Closing Stock column தானாக கண்டுபிடிக்க முடியவில்லை.", headers:grid.slice(0,8).map(r=>r.map(v=>String(v)).join(" | "))};
 const rows=[];
 for(const row of grid.slice(headerRow+1)){
  const name=String(row[nameCol]||"").trim();
  const qty=Number(String(row[qtyCol]??"").replace(/,/g,"").trim());
  if(name && Number.isFinite(qty)) rows.push({name,model:modelCol>=0?String(row[modelCol]||"").trim():"",qty});
 }
 return {branch:branchLabel,file:file.name,rows,rowCount:rows.length,totalQty:rows.reduce((s,x)=>s+x.qty,0),headers:grid[headerRow].map(v=>String(v))};
}
$("vyPreview").onclick=async()=>{
 const out=$("vyResult");const btn=$("vyPreview");btn.disabled=true;btn.textContent="Reading reports…";out.textContent="Excel / CSV files படிக்கப்படுகிறது…";
 try{
  const [u,t]=await Promise.all([
   readVyaparReport($("vyUdangudi").files[0],"Udangudi"),
   readVyaparReport($("vyTiruchendur").files[0],"Tiruchendur")
  ]);
  const reports=[u,t];
  if(reports.some(x=>x.error)){
   out.textContent=reports.map(x=>x.branch+": "+(x.error||"OK")+(x.headers?"\nமுதல் வரிசைகள்: "+x.headers.join("\n"):"")).join("\n\n");
   return;
  }
  const lines=reports.map(x=>x.branch+"\\nFile: "+x.file+"\\nProducts/rows: "+x.rowCount+"\\nTotal quantity: "+x.totalQty);
  const all=new Map();
  for(const report of reports) for(const row of report.rows){
   const key=(row.name+" "+row.model).toLowerCase().replace(/\\s+/g," ").trim();
   const v=all.get(key)||{name:row.name,model:row.model,u:0,t:0,rows:0};
   v[report.branch==="Udangudi"?"u":"t"]+=row.qty;v.rows++;all.set(key,v);
  }
  const items=[...all.values()];
  const negatives=reports.flatMap(x=>x.rows.filter(y=>y.qty<0).map(y=>x.branch+": "+y.name+" = "+y.qty));
  const dupes=items.filter(x=>x.rows>1);
  const linesOut=items.slice(0,18).map(x=>x.name+(x.model?" ("+x.model+")":"")+" | UDI: "+x.u+" | TCR: "+x.t+" | Total: "+(x.u+x.t));
  const delta=items.filter(x=>x.u!==0&&x.t!==0).filter(x=>x.u!==x.t).length;
  const csvRows=[["Product","Model","Udangudi Qty","Tiruchendur Qty","Combined Qty"],...items.map(x=>[x.name,x.model,x.u,x.t,x.u+x.t])];
  const csv=csvRows.map(row=>row.map(v=>'"'+String(v).replace(/"/g,'""')+'"').join(",")).join("\\n");
  const download=document.createElement("a");download.href=URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8"}));download.download="AK_NEXUS_Vyapar_Stock_Comparison.csv";download.textContent="⬇ Download comparison CSV";download.style.cssText="display:inline-block;margin-top:12px;padding:10px 12px;background:#1457d9;color:white;border-radius:9px;text-decoration:none;font-weight:700";
  out.textContent="READ-ONLY COMPARISON PREVIEW\\n\\n"+lines.join("\\n\\n")+"\\n\\nCombined distinct item keys: "+items.length+"\\nProducts with different branch quantities (both branches have stock): "+delta+"\\nNegative stock rows: "+negatives.length+"\\nPossible duplicate item-name/model rows: "+dupes.length+"\\n\\nFirst items:\\n"+(linesOut.join("\\n")||"No rows")+"\\n\\nNegative stock examples:\\n"+(negatives.slice(0,10).join("\\n")||"None")+
   "\\n\\nகுறிப்பு: இரு report-களின் Preview மட்டுமே. Product name/model match தானியங்கி ஒப்பீடு; ஒரே பொருளுக்கு பெயர் வேறுபட்டால் தனி item ஆகத் தோன்றலாம். Database-ல் சேமிக்கப்படவில்லை; Vyapar அல்லது AK NEXUS Stock மாற்றப்படவில்லை.";
  out.appendChild(document.createElement("br"));out.appendChild(download);
 }catch(e){out.textContent="Report read failed: "+(e.message||String(e))}
 finally{btn.disabled=false;btn.textContent="Preview Both Stock Reports"}
};
load().catch(e=>say(e.message||String(e),"err"));
