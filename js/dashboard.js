(() => {
  const cfg=window.NOVA_CONFIG||{},root=document.getElementById("main-content"),nav=document.getElementById("navigation");
  const ready=cfg.SUPABASE_URL&&cfg.SUPABASE_ANON_KEY&&window.supabase;
  const icon={"User management":"♙",Dashboard:"⌂",Paystubs:"▤","My paystubs":"▤",Profile:"◎","Login activity":"◷","Audit logs":"◫"};
  const safe=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const openPhoto=(src)=>{if(!src)return;let layer=document.getElementById("nova-photo-preview");if(!layer){layer=document.createElement("div");layer.id="nova-photo-preview";layer.innerHTML='<div class="nova-photo-backdrop" role="dialog" aria-modal="true" aria-label="Profile photo preview"><button type="button" class="nova-photo-close" aria-label="Close photo preview">×</button><img alt="Profile photo"></div>';const css=document.createElement("style");css.textContent="#nova-photo-preview{position:fixed;inset:0;z-index:100000}.nova-photo-backdrop{position:absolute;inset:0;background:rgba(10,20,32,.88);display:flex;align-items:center;justify-content:center;padding:28px}.nova-photo-backdrop img{max-width:min(92vw,850px);max-height:86vh;object-fit:contain;border-radius:14px;box-shadow:0 18px 60px #0008}.nova-photo-close{position:absolute;top:18px;right:22px;width:44px;height:44px;border:0;border-radius:50%;background:#fff;color:#172c43;font-size:30px;cursor:pointer}";document.head.appendChild(css);document.body.appendChild(layer);layer.addEventListener("click",e=>{if(e.target===layer||e.target.classList.contains("nova-photo-close"))layer.remove();});document.addEventListener("keydown",function escKey(e){if(e.key==="Escape"){layer.remove();document.removeEventListener("keydown",escKey);}});}layer.querySelector("img").src=src;};
  const setStats=items=>document.getElementById("stats").innerHTML=items.map(x=>'<article class="stat-card"><div class="stat-top"><span>'+x.label+'</span><span class="stat-icon">'+x.icon+'</span></div><div class="stat-value">'+x.value+'</div><div class="stat-note">'+x.note+'</div></article>').join("");
  const empty=(title,message)=>root.innerHTML='<div class="empty-state"><div class="empty-icon">▤</div><b>'+title+'</b><p>'+message+'</p></div>';
  const showError=e=>root.innerHTML='<div class="error-box">'+safe(e?.message||"Unable to load this section. Please try again.")+'</div>';
  document.getElementById("today").textContent=new Intl.DateTimeFormat(undefined,{weekday:"short",month:"short",day:"numeric",year:"numeric"}).format(new Date());
  document.getElementById("menu-toggle").addEventListener("click",()=>document.getElementById("sidebar").classList.toggle("open"));
  if(!ready){document.getElementById("greeting").textContent="Portal setup required";setStats([{label:"Account status",value:"Pending",icon:"◷",note:"Connect Supabase to continue"},{label:"Paystubs",value:"—",icon:"▤",note:"Not loaded"},{label:"Account",value:"—",icon:"◎",note:"Not loaded"}]);root.innerHTML='<div class="error-box">Supabase is not configured. Check js/config.js.</div>';return;}
  const db=window.supabase.createClient(cfg.SUPABASE_URL,cfg.SUPABASE_ANON_KEY);
  (async()=>{
    const {data:{session}}=await db.auth.getSession();if(!session){location.replace("/");return;}
    const {data:p,error}=await db.from("profiles").select("id,full_name,email,login_id,phone,role,is_active,created_at,avatar_url,job_title").eq("id",session.user.id).single();
    if(error||!p||!p.is_active){await db.auth.signOut();location.replace("/");return;}
    const role=p.role,isNurse=role==="nurse";
    document.getElementById("greeting").textContent="Welcome back, "+(p.full_name||"there");
    document.getElementById("role-label").textContent=role.replace("_"," ").toUpperCase()+" PORTAL";
    const avatar=document.getElementById("avatar");avatar.innerHTML=p.avatar_url?'<img src="'+safe(p.avatar_url)+'" alt="Profile photo">':(p.full_name||"NC").split(" ").map(s=>s[0]).slice(0,2).join("").toUpperCase();
    if(p.avatar_url){avatar.title="Open profile photo";avatar.style.cursor="pointer";avatar.addEventListener("click",()=>openPhoto(p.avatar_url));}
    const spotlight=document.getElementById("dashboard-profile");if(spotlight){spotlight.innerHTML=(p.avatar_url?'<button type="button" class="dashboard-photo-open" title="Open full-size profile photo"><img src="'+safe(p.avatar_url)+'" alt="Profile photo"></button>':'<div class="dashboard-photo-fallback">'+safe((p.full_name||"NC").split(" ").map(s=>s[0]).slice(0,2).join("").toUpperCase())+'</div>')+'<div class="dashboard-profile-copy"><b>'+safe(p.full_name||"Portal user")+'</b><span>'+safe(role.replace("_"," ")) +'</span><small>Nova Cares account</small></div>';const photoButton=spotlight.querySelector(".dashboard-photo-open");if(photoButton)photoButton.addEventListener("click",()=>openPhoto(p.avatar_url));}
    const menus=role==="super_admin"?["Dashboard","User management","Paystubs","Login activity","Audit logs","Profile"]:role==="admin"?["Dashboard","User management","Paystubs","Profile"]:["Dashboard","My paystubs","Profile"];
    nav.innerHTML=menus.map((m,i)=>'<a href="#" class="'+(i===0?"active":"")+'" data-menu="'+m+'"><span class="nav-icon">'+(icon[m]||"•")+'</span>'+m+'</a>').join("");
    document.getElementById("section-title").textContent=isNurse?"My paystubs":"Portal overview";
    document.getElementById("section-subtitle").textContent=isNurse?"Your weekly pay documents.":"Manage employee accounts and payroll documents.";
    let paystubCount=0,nurseCount=0;
    if(isNurse){
      const {count,error}=await db.from("paystub_documents").select("id",{count:"exact",head:true}).eq("candidate_id",p.id);
      if(error)throw new Error("Unable to load your paystub summary: "+error.message);
      paystubCount=count??0;
    }else{
      const {count,error}=await db.from("profiles").select("id",{count:"exact",head:true}).eq("role","nurse");
      if(error)throw new Error("Unable to load nurse account summary: "+error.message);
      nurseCount=count??0;
    }
    setStats([{label:isNurse?"Position / Designation":"Account role",value:isNurse?(p.job_title||"Nurse"):(role==="super_admin"?"Super Admin":"Admin"),icon:"◈",note:isNurse?"Your employee designation":"Access-controlled account"}]);
    async function renderPaystubs(){
      document.getElementById("section-title").textContent="My paystubs";document.getElementById("section-subtitle").textContent="View and securely download your weekly pay documents.";
      root.innerHTML='<div class="loading">Loading your paystubs…</div>';
      const {data,error}=await db.from("paystub_documents").select("id,original_filename,storage_path,description,created_at,pay_periods(week_label,period_start,period_end,pay_date)").eq("candidate_id",p.id).order("created_at",{ascending:false});
      if(error)throw error;const rows=data||[];
      if(!rows.length)return empty("No paystubs available yet","Your pay documents will appear here once Nova Cares uploads them.");
      root.innerHTML='<div class="facility-list">'+rows.map(r=>'<article class="facility-card"><h3>'+safe(r.original_filename)+'</h3><p>'+safe(r.pay_periods?.week_label||"Pay period")+'</p><p>'+safe(r.pay_periods?.period_start||"")+(r.pay_periods?.period_end?" – "+safe(r.pay_periods.period_end):"")+'</p><p>'+safe(r.description||"")+'</p><button class="preview-paystub" data-path="'+safe(r.storage_path)+'" style="margin:12px 8px 0 0;padding:9px 13px;border:0;border-radius:7px;background:#315f91;color:white;cursor:pointer">Preview</button><button class="download-paystub" data-path="'+safe(r.storage_path)+'" style="margin-top:12px;padding:9px 13px;border:0;border-radius:7px;background:#315f91;color:white;cursor:pointer">Download paystub</button></article>').join("")+'</div>';
      root.querySelectorAll(".preview-paystub,.download-paystub").forEach(btn=>btn.addEventListener("click",async()=>{btn.disabled=true;const preview=btn.classList.contains("preview-paystub"),tab=window.open("about:blank","_blank");try{const {data,error}=await db.storage.from("paystubs").createSignedUrl(btn.dataset.path,60,preview?{}:{download:true});if(error)throw error;if(tab)tab.location.href=data.signedUrl;else showError(new Error("Please allow pop-ups to open the PDF."));}catch(e){if(tab)tab.close();showError(e);}finally{btn.disabled=false;}}));
    }
    function renderProfile(){
      const canEdit=role==="super_admin"||role==="admin";
      document.getElementById("section-title").textContent="My profile";document.getElementById("section-subtitle").textContent=canEdit?"View and update your administrator account.":"Your account information.";
      root.innerHTML='<div class="facility-list"><article class="facility-card"><div class="profile-photo-large">'+(p.avatar_url?'<button type="button" class="profile-photo-open" title="Open full-size profile photo"><img src="'+safe(p.avatar_url)+'" alt="Profile photo"></button>':'<span>'+safe((p.full_name||"NC").split(" ").map(s=>s[0]).slice(0,2).join("").toUpperCase())+'</span>')+'</div><h3>Personal details</h3><p><b>Full name:</b> '+safe(p.full_name)+'</p><p><b>Email:</b> '+safe(p.email||session.user.email)+'</p><p><b>Phone:</b> '+safe(p.phone||"Not provided")+'</p></article><article class="facility-card"><h3>Portal access</h3><p><b>Login ID:</b> '+safe(p.login_id||p.email||"—")+'</p><p><b>Role:</b> '+safe(role.replace("_"," "))+'</p><p><b>Account status:</b> Active</p></article></div>'+(canEdit?'<article class="facility-card profile-edit-card"><h3>Edit your administrator account</h3><p class="profile-edit-note">Update your name, phone, profile photo, or password.</p><form id="self-profile-form" class="self-profile-form"><label>Full name<input name="full_name" required maxlength="120" value="'+safe(p.full_name||"")+'"></label><label>Phone number<input name="phone" type="tel" maxlength="30" value="'+safe(p.phone||"")+'"></label><label>Profile photo <span>JPG, PNG or WebP · max 5 MB</span><input name="avatar" type="file" accept="image/jpeg,image/png,image/webp"></label><label>New password <span>Leave blank to keep your current password</span><input name="password" type="password" minlength="10" maxlength="72" autocomplete="new-password" placeholder="At least 10 characters"></label><label>Confirm new password<input name="confirm_password" type="password" minlength="10" maxlength="72" autocomplete="new-password" placeholder="Re-enter new password"></label><button type="submit" class="profile-save-btn">Save profile changes</button><p id="profile-save-message" class="profile-save-message" role="status" aria-live="polite"></p></form></article>':'<p style="font-size:11px;color:#7a8998;margin-top:16px">To update your account details, please contact your Nova Cares administrator.</p>');
      const photoButton=root.querySelector(".profile-photo-open");if(photoButton)photoButton.addEventListener("click",()=>openPhoto(p.avatar_url));
      const profileForm=root.querySelector("#self-profile-form");if(profileForm)profileForm.addEventListener("submit",async e=>{
        e.preventDefault();const save=profileForm.querySelector("button[type=submit]"),msg=profileForm.querySelector("#profile-save-message"),fd=new FormData(profileForm),full_name=String(fd.get("full_name")||"").trim(),phone=String(fd.get("phone")||"").trim(),password=String(fd.get("password")||""),confirmPassword=String(fd.get("confirm_password")||""),photo=profileForm.elements.avatar.files[0];
        const report=(text,type="")=>{msg.textContent=text;msg.className="profile-save-message "+type;};
        if(!full_name){report("Please enter your full name.","error");return;}
        if(password&&(password.length<10||password.length>72)){report("Password must be between 10 and 72 characters.","error");return;}
        if(password!==confirmPassword){report("The passwords do not match.","error");return;}
        if(photo&&(!["image/jpeg","image/png","image/webp"].includes(photo.type)||photo.size>5*1024*1024)){report("Choose a JPG, PNG or WebP photo up to 5 MB.","error");return;}
        save.disabled=true;save.textContent="Saving…";report("");
        try{
          let avatar_url=p.avatar_url||null;
          if(photo){const ext=photo.type==="image/png"?"png":photo.type==="image/webp"?"webp":"jpg",path=p.id+"/"+crypto.randomUUID()+"."+ext;const {error:uploadError}=await db.storage.from("profile-photos").upload(path,photo,{contentType:photo.type,upsert:false});if(uploadError)throw uploadError;avatar_url=db.storage.from("profile-photos").getPublicUrl(path).data.publicUrl;}
          if(role==="admin"){const {data:sessionData}=await db.auth.getSession();const {data:edgeData,error:edgeError}=await db.functions.invoke("rapid-function",{body:{action:"self_update_profile",full_name,phone:phone||null,avatar_url},headers:{Authorization:"Bearer "+sessionData.session.access_token}});if(edgeError)throw edgeError;if(edgeData?.error)throw new Error(edgeData.error);}else{const {error:profileUpdateError}=await db.from("profiles").update({full_name,phone:phone||null,avatar_url,updated_at:new Date().toISOString()}).eq("id",p.id);if(profileUpdateError)throw profileUpdateError;}
          if(password){const {error:passwordError}=await db.auth.updateUser({password});if(passwordError)throw passwordError;}
          p.full_name=full_name;p.phone=phone||null;p.avatar_url=avatar_url;
          document.getElementById("greeting").textContent="Welcome back, "+full_name;
          const avatar=document.getElementById("avatar");avatar.innerHTML=avatar_url?'<img src="'+safe(avatar_url)+'" alt="Profile photo">':safe(full_name.split(" ").map(x=>x[0]).slice(0,2).join("").toUpperCase());
          const spotlight=document.getElementById("dashboard-profile");if(spotlight)spotlight.innerHTML=(avatar_url?'<button type="button" class="dashboard-photo-open" title="Open full-size profile photo"><img src="'+safe(avatar_url)+'" alt="Profile photo"></button>':'<div class="dashboard-photo-fallback">'+safe(full_name.split(" ").map(x=>x[0]).slice(0,2).join("").toUpperCase())+'</div>')+'<div class="dashboard-profile-copy"><b>'+safe(full_name)+'</b><span>'+safe(role.replace("_"," "))+'</span><small>Nova Cares account</small></div>';
          renderProfile();const freshMessage=root.querySelector("#profile-save-message");if(freshMessage){freshMessage.textContent=password?"Profile and password updated successfully.":"Profile updated successfully.";freshMessage.className="profile-save-message success";}
        }catch(err){report(err.message||"Unable to update your profile.","error");}
        finally{save.disabled=false;save.textContent="Save profile changes";}
      });
    }
    async function renderLoginActivity(){
      document.getElementById("section-title").textContent="Login activity";
      document.getElementById("section-subtitle").textContent="Successful sign-ins by user, time, network and device.";
      root.innerHTML='<div class="loading">Loading login activity…</div>';
      const {data,error}=await db.from("login_activity").select("id,user_id,event_type,ip_address,user_agent,approximate_location,created_at,profiles(full_name,email,role)").eq("event_type","login_success").order("created_at",{ascending:false}).limit(1000);
      if(error)throw error;
      const rows=data||[],totals=new Map();
      rows.forEach(r=>totals.set(r.user_id,(totals.get(r.user_id)||0)+1));
      const deviceLabel=ua=>{const s=String(ua||"");if(!s)return "Not available";const os=s.includes("Windows NT")?"Windows":s.includes("Mac OS X")?"macOS":s.includes("Android")?"Android":s.includes("iPhone")||s.includes("iPad")?"iOS":s.includes("Linux")?"Linux":"Unknown device";const browser=s.includes("Edg/")?"Edge":s.includes("Chrome/")?"Chrome":s.includes("Firefox/")?"Firefox":s.includes("Safari/")?"Safari":"Browser";const marker=browser==="Edge"?"Edg/":browser==="Chrome"?"Chrome/":browser==="Firefox"?"Firefox/":"";const ver=marker?(s.split(marker)[1]||"").split(/[ ;)]/)[0]:"";return os+" · "+browser+(ver?" "+ver:"");};
      const pageSize=10;let currentPage=1;
      const renderPage=()=>{
        const pageCount=Math.max(1,Math.ceil(rows.length/pageSize)),from=(currentPage-1)*pageSize,pageRows=rows.slice(from,from+pageSize);
        root.innerHTML='<div class="login-activity"><div class="login-summary"><div><h3>Login summary</h3><p>'+totals.size+' users · '+rows.length+' successful logins <span>(latest 1,000)</span></p></div><span class="login-summary-label">SUPER ADMIN</span></div><div class="login-table-scroll"><table class="login-activity-table"><thead><tr><th>User</th><th>Login time</th><th>IP address</th><th>Device / browser</th><th>Location</th><th>Logins</th></tr></thead><tbody>'+ (rows.length?pageRows.map(r=>'<tr><td class="login-user"><b>'+safe(r.profiles?.full_name||r.profiles?.email||"Archived account")+'</b><small>'+safe(r.profiles?.email||"")+'</small></td><td class="login-time">'+safe(new Date(r.created_at).toLocaleString())+'</td><td>'+safe(r.ip_address||"—")+'</td><td title="'+safe(r.user_agent||"")+'">'+safe(deviceLabel(r.user_agent))+'</td><td>'+safe(r.approximate_location||"—")+'</td><td class="login-count">'+totals.get(r.user_id)+'</td></tr>').join(""):'<tr><td colspan="6" class="login-empty">No login events recorded yet. New sign-ins will appear here.</td></tr>')+'</tbody></table></div>'+(rows.length>pageSize?'<div class="login-pagination"><span>Showing '+(from+1)+'–'+Math.min(from+pageSize,rows.length)+' of '+rows.length+'</span><div><button type="button" class="login-page-btn" data-page="prev" '+(currentPage===1?'disabled':'')+'>Previous</button><span class="login-page-number">Page '+currentPage+' of '+pageCount+'</span><button type="button" class="login-page-btn" data-page="next" '+(currentPage===pageCount?'disabled':'')+'>Next</button></div></div>':'')+'</div>';
        const prev=root.querySelector('[data-page="prev"]'),next=root.querySelector('[data-page="next"]');
        if(prev)prev.addEventListener("click",()=>{if(currentPage>1){currentPage--;renderPage();}});
        if(next)next.addEventListener("click",()=>{if(currentPage<pageCount){currentPage++;renderPage();}});
      };
      renderPage();
    }
    async function renderAuditLogs(){
      document.getElementById("section-title").textContent="Audit logs";
      document.getElementById("section-subtitle").textContent="Administrator actions and account changes.";
      const pageSize=50;
      let currentPage=1;
      root.innerHTML='<div class="loading">Loading audit logs…</div>';
      const detailText=value=>{try{return JSON.stringify(value||{},null,2)}catch(_){return "{}"}};
      root.innerHTML='<section class="audit-panel"><div class="audit-panel-head"><div><h3>Audit history</h3><p id="audit-range-label">Loading records…</p></div><span class="audit-count" id="audit-total-count">0 RECORDS</span></div><div class="audit-table-scroll"><table class="audit-table"><thead><tr><th>Administrator</th><th>Action</th><th>Record</th><th>Details</th><th>Date / time</th></tr></thead><tbody id="audit-table-body"><tr><td colspan="5" class="audit-empty">Loading audit logs…</td></tr></tbody></table></div><div class="audit-pagination"><span id="audit-page-info">Page 1</span><div><button type="button" class="audit-page-btn" id="audit-prev" disabled>Previous</button><button type="button" class="audit-page-btn" id="audit-next" disabled>Next</button></div></div></section>';
      const body=root.querySelector("#audit-table-body");
      const loadPage=async(page)=>{
        const from=(page-1)*pageSize;
        body.innerHTML='<tr><td colspan="5" class="audit-empty">Loading records…</td></tr>';
        const {data,error,count}=await db.from("audit_logs").select("id,actor_id,action,entity_type,entity_id,details,created_at,profiles(full_name,email,role)",{count:"exact"}).order("created_at",{ascending:false}).range(from,from+pageSize-1);
        if(error)throw error;
        const rows=data||[],total=count||0,totalPages=Math.max(1,Math.ceil(total/pageSize));
        currentPage=Math.min(page,totalPages);
        body.innerHTML=rows.length?rows.map(r=>'<tr><td class="audit-admin">'+safe(r.profiles?.full_name||r.profiles?.email||"System / archived user")+'<small>'+safe(r.profiles?.email||"")+'</small></td><td><span class="audit-action">'+safe(String(r.action||"—").replaceAll("_"," "))+'</span></td><td class="audit-record"><b>'+safe(r.entity_type||"—")+'</b><small>'+safe(r.entity_id||"")+'</small></td><td><code class="audit-details">'+safe(detailText(r.details))+'</code></td><td class="audit-date">'+safe(new Date(r.created_at).toLocaleString())+'</td></tr>').join(""):'<tr><td colspan="5" class="audit-empty">No audit events have been recorded yet.</td></tr>';
        root.querySelector("#audit-total-count").textContent=total+" RECORDS";
        root.querySelector("#audit-range-label").textContent=total?("Showing "+(from+1)+"–"+Math.min(from+rows.length,total)+" of "+total+" recorded actions"):"No recorded actions";
        root.querySelector("#audit-page-info").textContent="Page "+currentPage+" of "+totalPages;
        root.querySelector("#audit-prev").disabled=currentPage<=1;
        root.querySelector("#audit-next").disabled=currentPage>=totalPages;
      };
      root.querySelector("#audit-prev").addEventListener("click",()=>{if(currentPage>1)loadPage(currentPage-1).catch(e=>{body.innerHTML='<tr><td colspan="5" class="audit-empty">'+safe(e.message)+'</td></tr>';});});
      root.querySelector("#audit-next").addEventListener("click",()=>loadPage(currentPage+1).catch(e=>{body.innerHTML='<tr><td colspan="5" class="audit-empty">'+safe(e.message)+'</td></tr>'; }));
      await loadPage(1);
    }
    async function renderDashboard(){
      document.getElementById("section-title").textContent=isNurse?"My paystubs":"Portal overview";
      document.getElementById("section-subtitle").textContent=isNurse?"Your weekly pay documents.":"Manage employee accounts and payroll documents.";
      if(isNurse)return renderPaystubs();
      empty("Your management workspace is ready","Use User management to manage employee accounts and Paystubs to upload weekly statements.");
    }
    async function navigate(name){
      nav.querySelectorAll("a").forEach(n=>n.classList.toggle("active",n.dataset.menu===name));document.getElementById("sidebar").classList.remove("open");
      try{
        if(name==="User management"&&(role==="super_admin"||role==="admin")){location.href="/users.html";return;}
        if(name==="Paystubs"&&(role==="admin"||role==="super_admin")){location.href="/paystubs.html";return;}
        if(name==="My paystubs"||name==="Paystubs")return isNurse?await renderPaystubs():empty("Paystubs","Paystub management is available to authorized administrators.");
        if(name==="Profile")return renderProfile();
        if(name==="Dashboard")return await renderDashboard();
        if(name==="Login activity")return await renderLoginActivity();
        if(name==="Audit logs")return await renderAuditLogs();
      }catch(e){showError(e);}
    }
    nav.querySelectorAll("a").forEach(a=>a.addEventListener("click",e=>{e.preventDefault();navigate(a.dataset.menu);}));
    document.getElementById("logout").addEventListener("click",async()=>{await db.auth.signOut();location.replace("/");});
    await renderDashboard();

  })().catch(e=>{root.innerHTML='<div class="error-box">'+safe(e.message||"Unable to load portal data.")+'</div>';});
})();
