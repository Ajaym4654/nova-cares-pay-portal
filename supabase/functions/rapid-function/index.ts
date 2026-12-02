import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const allowedOrigins = new Set(["https://payrollnovacarestaffing.netlify.app","https://payment.novacarestaffing.com"]);
const corsFor = (req: Request) => {
 const origin = req.headers.get("Origin") || "";
 const headers: Record<string,string> = {"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Max-Age":"86400","Vary":"Origin"};
 if (allowedOrigins.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
 return headers;
};
const reply=(body:unknown,status=200,req:Request)=>new Response(JSON.stringify(body),{status,headers:{...corsFor(req),"Content-Type":"application/json"}});
Deno.serve(async req=>{
 const cors=corsFor(req);
 if(req.method==="OPTIONS")return new Response("ok",{headers:cors});
 if(req.method!=="POST")return reply({error:"Method not allowed."},405,req);
 const url=Deno.env.get("SUPABASE_URL"),key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 if(!url||!key)return reply({error:"Server configuration is incomplete."},500,req);
 const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
 if(!token)return reply({error:"Authentication required."},401,req);
 const db=createClient(url,key,{auth:{autoRefreshToken:false,persistSession:false}});
 const {data:auth,error:authErr}=await db.auth.getUser(token);
 if(authErr||!auth.user)return reply({error:"Session expired. Sign in again."},401,req);
 const {data:actor,error:actorErr}=await db.from("profiles").select("id,role,is_active").eq("id",auth.user.id).maybeSingle();
 if(actorErr||!actor?.is_active)return reply({error:"Active account required."},403,req);
 let input:{action?:string;user_id?:string;full_name?:string;email?:string;phone?:string;password?:string;job_title?:string;avatar_url?:string};

 try{input=await req.json();}catch{return reply({error:"Invalid request."},400,req);}
 if(input.action==="record_login"){
  if(!actor?.is_active)return reply({error:"Active account required."},403,req);
  // Capture the originating client IP from trusted proxy headers when available.
  const forwardedFor=req.headers.get("x-forwarded-for")||"";
  const ipAddress=(req.headers.get("cf-connecting-ip")||req.headers.get("true-client-ip")||forwardedFor.split(",")[0]||req.headers.get("x-real-ip")||"").trim().replace(/^for=/i,"").replace(/^["']|["']$/g,"");
  let approximateLocation:string|null=null;
  // IP geolocation is approximate (city/region/country), never precise GPS.
  if(ipAddress&&!/^(unknown|127\\.|10\\.|192\\.168\\.|172\\.(1[6-9]|2[0-9]|3[01])\\.|::1$|fc[0-9a-f]{2}:|fd[0-9a-f]{2}:)/i.test(ipAddress)){
   try{
    const geoResponse=await fetch("https://ipapi.co/"+encodeURIComponent(ipAddress)+"/json/",{headers:{"Accept":"application/json"},signal:AbortSignal.timeout(2500)});
    if(geoResponse.ok){
     const geo=await geoResponse.json();
     if(!geo.error){
      const parts=[geo.city,geo.region,geo.country_name].map((v:unknown)=>String(v||"").trim()).filter(Boolean);
      approximateLocation=parts.length?Array.from(new Set(parts)).join(", "):null;
     }
    }
   }catch(_){/* Keep login recording available if geolocation lookup is unavailable. */}
  }
  const {error}=await db.from("login_activity").insert({user_id:auth.user.id,event_type:"login_success",user_agent:req.headers.get("user-agent")||null,ip_address:ipAddress||null,approximate_location:approximateLocation});
  if(error)return reply({error:"Could not record login activity: "+error.message},500,req);
  return reply({success:true},200,req);
 }
 if(input.action!=="record_login"&&!["admin","super_admin"].includes(actor.role))return reply({error:"Administrator access required."},403,req);
 if(input.action==="self_update_profile"){
  const full_name=String(input.full_name||"").trim(),phone=String(input.phone||"").trim(),avatar_url=String(input.avatar_url||"").trim()||null;
  if(!full_name||full_name.length>120||phone.length>30)return reply({error:"Enter a valid name and phone number."},400,req);
  const {error}=await db.from("profiles").update({full_name,phone:phone||null,avatar_url,updated_at:new Date().toISOString()}).eq("id",actor.id);
  if(error)return reply({error:error.message},400,req);
  await db.auth.admin.updateUserById(actor.id,{user_metadata:{...auth.user.user_metadata,full_name}});
  return reply({success:true},200,req);
 }
 if(!input.user_id)return reply({error:"User ID is required."},400,req);
 const {data:target,error:targetErr}=await db.from("profiles").select("id,role,is_active,email,login_id").eq("id",input.user_id).maybeSingle();
 if(targetErr||!target)return reply({error:"Account not found."},404,req);
 const protectedEmail="ajaym4654@gmail.com";
 const isPrimarySuperAdmin=actor.role==="super_admin"&&String(auth.user.email||"").trim().toLowerCase()===protectedEmail;
 if(["delete","set_password","update_profile","promote_to_super_admin","demote_to_admin"].includes(input.action)){
  const {data:targetAuth}=await db.auth.admin.getUserById(target.id);
  const targetEmails=[target.email,target.login_id,targetAuth?.user?.email].map(value=>String(value||"").trim().toLowerCase());
  if(targetEmails.includes(protectedEmail))return reply({error:"This Primary Super Admin account is protected. Other administrators cannot delete it, change its password, or modify its account."},403,req);
 }
 if(["promote_to_super_admin","demote_to_admin"].includes(input.action)&&!isPrimarySuperAdmin)return reply({error:"Only the Primary Super Admin can change administrator roles."},403,req);
 if(actor.role==="admin"&&target.role!=="nurse")return reply({error:"Admins can manage Nurse / Employee accounts only."},403,req);
 if(actor.role==="super_admin"&&(!["admin","nurse","super_admin"].includes(target.role)||(target.role==="super_admin"&&!isPrimarySuperAdmin)))return reply({error:"Only the Primary Super Admin can manage other Super Admin accounts."},403,req);
 if(target.id===actor.id)return reply({error:"You cannot modify your own administrator account here."},403,req);
 if(input.action==="promote_to_super_admin"){
  if(actor.role!=="super_admin")return reply({error:"Only a Super Admin can promote another account."},403,req);
  if(!target.is_active||target.role!=="admin")return reply({error:"Only an active Admin account can be promoted."},400,req);
  const {error}=await db.from("profiles").update({role:"super_admin",updated_at:new Date().toISOString()}).eq("id",target.id);
  if(error)return reply({error:error.message},400,req);
  await db.from("audit_logs").insert({actor_id:actor.id,action:"admin_promoted_to_super_admin",entity_type:"profile",entity_id:target.id,details:{previous_role:"admin",new_role:"super_admin"}});
  return reply({success:true,role:"super_admin"},200,req);
 }
 if(input.action==="demote_to_admin"){
  if(!isPrimarySuperAdmin)return reply({error:"Only the Primary Super Admin can change administrator roles."},403,req);
  if(!target.is_active||target.role!=="super_admin")return reply({error:"Only an active Super Admin account can be changed to Admin."},400,req);
  const {error}=await db.from("profiles").update({role:"admin",updated_at:new Date().toISOString()}).eq("id",target.id);
  if(error)return reply({error:error.message},400,req);
  await db.from("audit_logs").insert({actor_id:actor.id,action:"super_admin_demoted_to_admin",entity_type:"profile",entity_id:target.id,details:{previous_role:"super_admin",new_role:"admin"}});
  return reply({success:true,role:"admin"},200,req);
 }
 if(input.action==="set_password"){
  const password=String(input.password||"");
  if(password.length<8||password.length>72)return reply({error:"Password must be between 8 and 72 characters."},400,req);
  const {error}=await db.auth.admin.updateUserById(target.id,{password});
  if(error)return reply({error:error.message},400,req);
  await db.from("audit_logs").insert({actor_id:actor.id,action:"user_password_changed",entity_type:"profile",entity_id:target.id,details:{}});
  return reply({success:true},200,req);
 }
 if(input.action==="update_profile"){
  const full_name=String(input.full_name||"").trim(),email=String(input.email||"").trim().toLowerCase(),phone=String(input.phone||"").trim(),job_title=String(input.job_title||"").trim().slice(0,40)||null;
  if(!full_name||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return reply({error:"Enter a valid name and email address."},400,req);
  const {data:old}=await db.from("profiles").select("full_name,email").eq("id",target.id).single();
  const {error:authUpdate}=await db.auth.admin.updateUserById(target.id,{email,email_confirm:true,user_metadata:{full_name}});
  if(authUpdate)return reply({error:authUpdate.message},400,req);
  const avatar_url=String(input.avatar_url||"").trim();
  const profileChanges:{full_name:string;email:string;login_id:string;phone:string|null;job_title:string|null;updated_at:string;avatar_url?:string}={full_name,email,login_id:email,phone:phone||null,job_title:target.role==="nurse"?job_title:null,updated_at:new Date().toISOString()};
  if(avatar_url)profileChanges.avatar_url=avatar_url;
  const {error:profileUpdate}=await db.from("profiles").update(profileChanges).eq("id",target.id);
  if(profileUpdate){await db.auth.admin.updateUserById(target.id,{email:old.email,email_confirm:true,user_metadata:{full_name:old.full_name}});return reply({error:profileUpdate.message},400,req);}
  await db.from("audit_logs").insert({actor_id:actor.id,action:"user_profile_updated",entity_type:"profile",entity_id:target.id,details:{email}});
  return reply({success:true},200,req);
 }
 if(input.action==="delete"){
  const {data:oldProfile,error:oldError}=await db.from("profiles").select("email,login_id").eq("id",target.id).single();
  if(oldError||!oldProfile)return reply({error:"Unable to load account details."},400,req);
  const archivedEmail="archived+"+target.id+"@accounts.novacares.invalid";
  const {error:profileError}=await db.from("profiles").update({is_active:false,email:archivedEmail,login_id:archivedEmail,updated_at:new Date().toISOString()}).eq("id",target.id);
  if(profileError)return reply({error:profileError.message},400,req);
  const {error:authUpdateError}=await db.auth.admin.updateUserById(target.id,{email:archivedEmail,email_confirm:true,ban_duration:"876000h"});
  if(authUpdateError){
   await db.from("profiles").update({email:oldProfile.email,login_id:oldProfile.login_id,is_active:true,updated_at:new Date().toISOString()}).eq("id",target.id);
   return reply({error:"Could not revoke and release this account email: "+authUpdateError.message},400,req);
  }
  await db.from("audit_logs").insert({actor_id:actor.id,action:"account_archived_email_released",entity_type:"profile",entity_id:target.id,details:{previous_email:oldProfile.email}});
  return reply({success:true,records_retained:true,email_released:true},200,req);
 }
 return reply({error:"Unknown action."},400,req);
});