(() => {
  const $ = (id) => document.getElementById(id);
  const client = window.supabase.createClient(
    window.BAWH_SUPABASE_URL,
    window.BAWH_SUPABASE_PUBLISHABLE_KEY
  );
  let currentUser = null;
  let isSignup = false;
  const esc = (s='') => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const toast = (msg) => { const el=$('toast'); el.textContent=msg; el.classList.add('show'); setTimeout(()=>el.classList.remove('show'),2600); };
  const msg = (id, text) => { $(id).textContent=text; };
  const displayName = (profile) => profile?.display_name || (profile?.username ? '@'+profile.username : 'مستخدم بَوح');

  async function getProfile(userId) {
    const {data,error}=await client.from('profiles').select('*').eq('id',userId).maybeSingle();
    if(error) console.error(error);
    return data;
  }
  async function refreshSession() {
    const {data}=await client.auth.getSession();
    currentUser=data.session?.user || null;
    await renderAccount();
    await loadFeed();
  }
  async function renderAccount() {
    const area=$('account-area');
    if(!currentUser) {
      area.innerHTML='<button class="btn btn-outline" id="open-auth">دخول / حساب جديد</button>';
      $('open-auth').onclick=()=> $('auth-dialog').showModal();
      $('profile-panel').hidden=true;
      $('write-hint').textContent='يلزم تسجيل الدخول حتى تتمكن من النشر.';
      return;
    }
    const p=await getProfile(currentUser.id);
    area.innerHTML=`<button class="btn btn-outline" id="profile-toggle">${esc(displayName(p))}</button> <button class="btn btn-outline" id="logout">خروج</button>`;
    $('profile-toggle').onclick=async()=>{ $('profile-panel').hidden=!$('profile-panel').hidden; $('display-name').value=p?.display_name||''; $('bio').value=p?.bio||''; };
    $('logout').onclick=async()=>{await client.auth.signOut();toast('تم تسجيل الخروج');};
    $('profile-panel').hidden=true;
    $('write-hint').textContent='شارك كلماتك مع مجتمع بَوح.';
  }

  async function loadFeed() {
    const list=$('feed-list');
    list.innerHTML='<div class="loading">جارٍ تحميل المنشورات...</div>';
    const category=$('filter-category').value;
    let query=client.from('posts').select('id,user_id,content,category,created_at').order('created_at',{ascending:false}).limit(60);
    if(category!=='الكل') query=query.eq('category',category);
    const {data:posts,error}=await query;
    if(error){list.innerHTML='<div class="empty">تعذر تحميل المنشورات. تحقق من إعدادات قاعدة البيانات.</div>';console.error(error);return;}
    if(!posts?.length){list.innerHTML='<div class="empty">لا توجد منشورات بعد. كن أول من يكتب بَوحه.</div>';return;}
    const ids=[...new Set(posts.map(p=>p.user_id))];
    const [{data:profiles},{data:likes},{data:comments}] = await Promise.all([
      client.from('profiles').select('id,username,display_name').in('id',ids),
      client.from('likes').select('post_id,user_id').in('post_id',posts.map(p=>p.id)),
      client.from('comments').select('id,post_id,user_id,content,created_at').in('post_id',posts.map(p=>p.id)).order('created_at',{ascending:true})
    ]);
    const pmap=new Map((profiles||[]).map(p=>[p.id,p]));
    const likeRows=likes||[], commentRows=comments||[];
    list.innerHTML=posts.map(post=>{
      const owner=pmap.get(post.user_id);
      const mine=likeRows.some(l=>l.post_id===post.id&&l.user_id===currentUser?.id);
      const postLikes=likeRows.filter(l=>l.post_id===post.id).length;
      const postComments=commentRows.filter(c=>c.post_id===post.id);
      const own=post.user_id===currentUser?.id;
      const date=new Date(post.created_at).toLocaleDateString('ar-SA',{year:'numeric',month:'short',day:'numeric'});
      return `<article class="post" id="post-${post.id}">
        <div class="post-top"><div><div class="author">${esc(displayName(owner))}</div><div class="post-date">${date}</div></div><span class="post-category">${esc(post.category)}</span></div>
        <div class="post-content">${esc(post.content)}</div>
        <div class="post-actions">
          <button class="action ${mine?'liked':''}" data-like="${post.id}">${mine?'♥':'♡'} إعجاب (${postLikes})</button>
          <button class="action" data-comments="${post.id}">التعليقات (${postComments.length})</button>
          <button class="action" data-share="${post.id}">مشاركة</button>
          ${own?`<button class="action post-menu" data-delete="${post.id}">حذف</button>`:''}
        </div>
        <div class="comments" id="comments-${post.id}" hidden>
          ${postComments.map(c=>`<div class="comment"><strong>${esc(displayName(pmap.get(c.user_id)))}</strong>: ${esc(c.content)}</div>`).join('')}
          ${currentUser?`<form class="comment-form" data-comment-form="${post.id}"><input maxlength="800" required placeholder="اكتب تعليقًا..."><button class="btn btn-gold" type="submit">إرسال</button></form>`:'<p class="hint">سجّل الدخول لإضافة تعليق.</p>'}
        </div>
      </article>`;
    }).join('');
  }

  $('feed-list').addEventListener('click',async e=>{
    const like=e.target.closest('[data-like]')?.dataset.like;
    const comments=e.target.closest('[data-comments]')?.dataset.comments;
    const share=e.target.closest('[data-share]')?.dataset.share;
    const del=e.target.closest('[data-delete]')?.dataset.delete;
    if(like){
      if(!currentUser){toast('سجّل الدخول أولًا');return;}
      const {data:existing}=await client.from('likes').select('id').eq('post_id',like).eq('user_id',currentUser.id).maybeSingle();
      const result=existing?await client.from('likes').delete().eq('id',existing.id):await client.from('likes').insert({post_id:like,user_id:currentUser.id});
      if(result.error)toast('تعذر تحديث الإعجاب'); else await loadFeed();
    }
    if(comments){const el=$('comments-'+comments);el.hidden=!el.hidden;}
    if(share){
      const url=location.origin+location.pathname+'#post-'+share;
      try{await navigator.clipboard.writeText(url);toast('تم نسخ رابط المنشور');}catch{toast(url);}
    }
    if(del && confirm('هل تريد حذف هذا المنشور؟')){
      const {error}=await client.from('posts').delete().eq('id',del);
      if(error)toast('تعذر حذف المنشور');else{toast('تم حذف المنشور');await loadFeed();}
    }
  });
  $('feed-list').addEventListener('submit',async e=>{
    const form=e.target.closest('[data-comment-form]'); if(!form)return;
    e.preventDefault(); if(!currentUser)return;
    const post_id=form.dataset.commentForm, content=form.querySelector('input').value.trim();
    if(!content)return;
    const {error}=await client.from('comments').insert({post_id,user_id:currentUser.id,content});
    if(error)toast('تعذر إرسال التعليق');else{toast('تم إرسال التعليق');await loadFeed();$('comments-'+post_id).hidden=false;}
  });
  $('post-form').addEventListener('submit',async e=>{
    e.preventDefault();
    if(!currentUser){$('auth-dialog').showModal();toast('سجّل الدخول قبل النشر');return;}
    const content=$('post-content').value.trim(); if(!content)return;
    const {error}=await client.from('posts').insert({user_id:currentUser.id,content,category:$('post-category').value});
    if(error){toast('تعذر نشر البَوح');console.error(error);}else{$('post-content').value='';toast('نُشر بَوحك بنجاح');await loadFeed();}
  });
  $('filter-category').addEventListener('change',loadFeed);
  $('profile-form').addEventListener('submit',async e=>{
    e.preventDefault();if(!currentUser)return;
    const {error}=await client.from('profiles').update({display_name:$('display-name').value.trim()||'مستخدم جديد',bio:$('bio').value.trim()}).eq('id',currentUser.id);
    if(error)toast('تعذر حفظ الملف الشخصي');else{toast('تم حفظ الملف الشخصي');await renderAccount();}
  });
  $('open-auth').onclick=()=> $('auth-dialog').showModal();
  $('close-auth').onclick=()=> $('auth-dialog').close();
  $('toggle-auth').onclick=()=>{
    isSignup=!isSignup;
    $('auth-title').textContent=isSignup?'إنشاء حساب جديد':'الدخول إلى بَوح';
    $('auth-submit').textContent=isSignup?'إنشاء الحساب':'تسجيل الدخول';
    $('signup-name-wrap').hidden=!isSignup;
    $('toggle-auth').textContent=isSignup?'لديك حساب؟ سجّل الدخول':'ليس لديك حساب؟ أنشئ حسابًا';
    msg('auth-message','');
  };
  $('auth-form').addEventListener('submit',async e=>{
    e.preventDefault(); const email=$('auth-email').value.trim(),password=$('auth-password').value;
    msg('auth-message','جارٍ المعالجة...');
    let result;
    if(isSignup){
      result=await client.auth.signUp({email,password,options:{data:{display_name:$('signup-name').value.trim()||'مستخدم جديد'}}});
      if(!result.error && !result.data.session){msg('auth-message','تم إنشاء الحساب. تحقق من بريدك الإلكتروني لتأكيده ثم سجّل الدخول.');return;}
    }else result=await client.auth.signInWithPassword({email,password});
    if(result.error){msg('auth-message',result.error.message);return;}
    $('auth-dialog').close();toast(isSignup?'تم إنشاء الحساب':'مرحبًا بعودتك');await refreshSession();
  });
  client.auth.onAuthStateChange(async()=>{await refreshSession();});
  refreshSession();
})();
