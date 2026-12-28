import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
// Supabase Dashboard → Project Settings → API → anon/publishable key.
// NEVER use service_role or secret key in browser code.
const URL="https://gcafguwrtmnfiurjsafm.supabase.co";
const KEY="sb_publishable_hMAAt5G7G8Wiz5n2ch8htQ_yYssNKR5";
const BUSINESS="9cdc203b-8559-4b3c-bef6-30d462561cf3", BUCKET="stock-count-photos";
const $=id=>document.getElementById(id), say=(s,c="")=>{$("status").textContent=s;$("status").className="status "+c};
const ready=KEY!=="PASTE_YOUR_SUPABASE_ANON_OR_PUBLISHABLE_KEY_HERE";
const db=createClient(URL,KEY);let file=null;
$("photo").onchange=e=>{file=e.target.files?.[0]||null;if(file){$("preview").src=URL.createObjectURL(file);$("preview").style.display="block"}};
async function refresh(){const {data:{session}}=await db.auth.getSession();$("login").classList.toggle("hidden",!!session);$("entry").classList.toggle("hidden",!session);if(!session)return;
const {data:b,error:be}=await db.from("branches").select("id,name").order("name");if(be)throw be;
$("branch").innerHTML='<option value="">Select branch</option>'+(b||[]).map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join("");
const {data:p,error:pe}=await db.from("products").select("id,name").order("name").limit(1000);if(pe)throw pe;
$("product").innerHTML='<option value="">Select product</option>'+(p||[]).map(x=>`<option value="${x.id}">${esc(x.name)}</option>`).join("");
say("Logged in. Select branch, take photo, verify product and quantity, then save.","ok")}
function esc(s){return String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
$("loginBtn").onclick=async()=>{if(!ready)return say("Add Supabase anon/publishable key in app.js first.","err");const {error}=await db.auth.signInWithPassword({email:$("email").value.trim(),password:$("password").value});if(error)return say(error.message,"err");try{await refresh()}catch(e){say(e.message,"err")}};
$("logout").onclick=async()=>{await db.auth.signOut();await refresh();say("Logged out.")};
$("save").onclick=async()=>{try{const {data:{user}}=await db.auth.getUser();if(!user)throw Error("Please login again.");if(!$("branch").value)throw Error("Select a branch.");if(!file)throw Error("Take/select a product photo.");const n=Number($("qty").value);if(!Number.isInteger(n)||n<1)throw Error("Quantity must be a whole number above zero.");const ext=(file.name.split(".").pop()||"jpg").replace(/[^a-z0-9]/gi,"").toLowerCase();const path=`${BUSINESS}/${$("branch").value}/${crypto.randomUUID()}.${ext}`;say("Uploading photo…");let r=await db.storage.from(BUCKET).upload(path,file,{contentType:file.type||"image/jpeg"});if(r.error)throw r.error;say("Saving pending entry…");r=await db.from("stock_photo_entries").insert({business_id:BUSINESS,branch_id:$("branch").value,product_id:$("product").value||null,photo_path:path,detected_product_name:$("detected").value.trim()||null,quantity:n,status:"pending",created_by:user.id});if(r.error){await db.storage.from(BUCKET).remove([path]);throw r.error}say("Saved as PENDING. Stock balance has NOT changed. Confirm/review workflow is the next step.","ok");$("photo").value="";file=null;$("preview").style.display="none";$("detected").value="";$("qty").value="1";$("product").value=""}catch(e){say(e.message||String(e),"err")}};
if(!ready)say("Setup required: add the Supabase anon/publishable key in app.js. Do not use service_role key.");else refresh().catch(e=>say(e.message,"err"));