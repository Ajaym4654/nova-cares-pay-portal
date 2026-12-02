import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const allowedOrigins = new Set(["https://payrollnovacarestaffing.netlify.app","https://payroll.novacarestaffing.com"]);
const corsFor = (req: Request) => {
  const origin = req.headers.get("Origin") || "";
  const headers: Record<string,string> = {"Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Max-Age":"86400","Vary":"Origin"};
  if (allowedOrigins.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
};
const reply=(body:unknown,status=200,req:Request)=>new Response(JSON.stringify(body),{status,headers:{...corsFor(req),"Content-Type":"application/json"}});

Deno.serve(async req=>{
  const corsHeaders = corsFor(req);
  if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
  if(req.method!=="POST")return reply({error:"Method not allowed."},405,req);
  const supabaseUrl=Deno.env.get("SUPABASE_URL"),serviceRoleKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!supabaseUrl||!serviceRoleKey){console.error("Missing Edge Function environment configuration.");return reply({error:"Server configuration is incomplete."},500,req);}
  const token=(req.headers.get("Authorization")||"").replace(/^Bearer\s+/i,"");
  if(!token)return reply({error:"Authentication required."},401,req);
  const adminClient=createClient(supabaseUrl,serviceRoleKey,{auth:{autoRefreshToken:false,persistSession:false}},200,req);
  const {data:authData,error:authError}=await adminClient.auth.getUser(token);
  if(authError||!authData.user)return reply({error:"Your session could not be verified. Please sign out and sign in again."},401,req);
  const {data:actor,error:actorError}=await adminClient.from("profiles").select("id,role,is_active").eq("id",authData.user.id).maybeSingle();
  if(actorError){console.error("Administrator profile lookup failed:",actorError.message);return reply({error:"Could not verify your administrator profile.",details:actorError.message},500,req);}
  if(!actor||actor.is_active!==true||!["super_admin","admin"].includes(actor.role))return reply({error:"Only an active Admin or Super Admin can create accounts."},403,req);
  let input:{full_name?:string;email?:string;password?:string;phone?:string;role?:string;avatar_url?:string;job_title?:string};
  try{input=await req.json();}catch{return reply({error:"Invalid request body."},400,req);}
  const fullName=String(input.full_name||"").trim(),email=String(input.email||"").trim().toLowerCase(),password=String(input.password||""),phone=String(input.phone||"").trim();
  const role=input.role,avatarUrl=String(input.avatar_url||"").trim()||null,jobTitle=String(input.job_title||"").trim().slice(0,40)||null;
  if(actor.role==="admin"&&role!=="nurse")return reply({error:"Admins can create Nurse / Employee accounts only."},403,req);
  if(actor.role==="super_admin"&&!["super_admin","admin","nurse"].includes(role||""))return reply({error:"Choose Super Admin, Admin or Nurse / Employee."},400,req);
  if(actor.role!=="super_admin"&&role==="super_admin")return reply({error:"Only a Super Admin can create another Super Admin."},403,req);
  if(!fullName||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return reply({error:"Enter a valid full name and email address."},400,req);
  if(password.length<8||password.length>72)return reply({error:"Password must be between 8 and 72 characters."},400,req);
  // Release emails from legacy soft-deleted accounts before provisioning a new account.
  const {data:authUsers,error:listError}=await adminClient.auth.admin.listUsers({page:1,perPage:1000},200,req);
  if(listError)return reply({error:"Unable to verify whether this email is available: "+listError.message},500,req);
  const prior=authUsers.users.find(u=>(u.email||"").toLowerCase()===email);
  if(prior){
    const {data:priorProfile}=await adminClient.from("profiles").select("id,is_active,email,login_id").eq("id",prior.id).maybeSingle();
    if(priorProfile?.is_active)return reply({error:"A user with this email address is already registered."},409,req);
    const released="archived+"+prior.id+"@accounts.novacares.invalid";
    const {error:releaseError}=await adminClient.auth.admin.updateUserById(prior.id,{email:released,email_confirm:true,ban_duration:"876000h"},200,req);
    if(releaseError)return reply({error:"This email belongs to an older disabled account and could not be released: "+releaseError.message},409,req);
    if(priorProfile){
      const {error:archiveError}=await adminClient.from("profiles").update({email:released,login_id:released,is_active:false,updated_at:new Date().toISOString()},200,req).eq("id",prior.id);
      if(archiveError)return reply({error:"Email was released from authentication but old profile could not be archived: "+archiveError.message},500,req);
    }else{
      const {error:removeError}=await adminClient.auth.admin.deleteUser(prior.id);
      if(removeError)return reply({error:"Could not clean up an incomplete previous account: "+removeError.message},500,req);
    }
  }
  const {data:created,error:createError}=await adminClient.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{full_name:fullName}},200,req);
  if(createError||!created.user){console.error("Auth user creation failed:",createError?.message);return reply({error:createError?.message||"Unable to create account."},400,req);}
  const {error:profileError}=await adminClient.from("profiles").insert({id:created.user.id,login_id:email,email,full_name:fullName,phone:phone||null,avatar_url:avatarUrl,job_title:role==="nurse"?jobTitle:null,role,is_active:true,must_change_password:false,created_by:authData.user.id},200,req);
  if(profileError){console.error("Profile insert failed; rolling back auth user:",profileError.message);const {error:rollbackError}=await adminClient.auth.admin.deleteUser(created.user.id);if(rollbackError)console.error("Auth rollback failed:",rollbackError.message);return reply({error:profileError.message},400,req);}
  await adminClient.from("audit_logs").insert({actor_id:authData.user.id,action:"user_created",entity_type:"profile",entity_id:created.user.id,details:{email,role}},200,req);
  return reply({success:true,message:"Account created successfully. User can sign in immediately with the password you set."},200,req);
});