
(() => {
  const $ = (id) => document.getElementById(id);

  const client = window.supabase.createClient(
    window.BAWH_SUPABASE_URL,
    window.BAWH_SUPABASE_PUBLISHABLE_KEY
  );

  const AVATAR_BUCKET = 'avatars';
  const MAX_AVATAR_SIZE = 3 * 1024 * 1024;

  let currentUser = null;
  let isSignup = false;
  let currentProfile = null;

  // =====================================
  // إعدادات المظهر
  // =====================================

  const THEME_KEY = 'bawh-theme';
  const themeSelect = $('theme-select');
  const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');

  function getSavedTheme() {
    try {
      return localStorage.getItem(THEME_KEY) || 'dark';
    } catch {
      return 'dark';
    }
  }

  function applyTheme() {
    const preference = getSavedTheme();

    const actualTheme = preference === 'system'
      ? (systemTheme.matches ? 'dark' : 'light')
      : preference;

    document.documentElement.dataset.theme = actualTheme;

    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) {
      themeColor.content = actualTheme === 'dark' ? '#050505' : '#f3f6fb';
    }

    if (themeSelect && themeSelect.value !== preference) {
      themeSelect.value = preference;
    }
  }

  function saveTheme(value) {
    if (!['dark', 'light', 'system'].includes(value)) return;

    try {
      localStorage.setItem(THEME_KEY, value);
    } catch (error) {
      console.error('theme storage:', error);
    }

    applyTheme();
    toast('تم تحديث مظهر بَوح');
  }

  applyTheme();

  themeSelect?.addEventListener('change', () => {
    saveTheme(themeSelect.value);
  });

  systemTheme.addEventListener?.('change', () => {
    if (getSavedTheme() === 'system') applyTheme();
  });

  // =====================================
  // أدوات مساعدة
  // =====================================

  const esc = (s = '') => String(s).replace(/[&<>"']/g, c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c]));

  const toast = (text) => {
    const el = $('toast');
    el.textContent = text;
    el.classList.add('show');
    setTimeout(() => el.classList.remove('show'), 2800);
  };

  const msg = (id, text) => {
    $(id).textContent = text;
  };

  const displayName = (profile) =>
    profile?.display_name ||
    (profile?.username ? '@' + profile.username : 'مستخدم بَوح');

  const defaultUsername = (user) =>
    'user_' + user.id.replace(/-/g, '').slice(0, 10).toLowerCase();

  const validUsername = (value) =>
    /^[a-z0-9_]{3,20}$/.test(value);

  function avatarMarkup(profile, className = 'post-avatar') {
    if (profile?.avatar_url) {
      return `<img class="${className}" src="${esc(profile.avatar_url)}" alt="" loading="lazy">`;
    }

    const initial = esc((displayName(profile).trim()[0] || 'ب'));

    return `<div class="${className} ${className}-fallback">${initial}</div>`;
  }

  // =====================================
  // إحصائيات الزوار
  // =====================================

  const VISITOR_ID_KEY = 'bawh-visitor-id';
  let temporaryVisitorId = null;

  function createVisitorId() {
    if (window.crypto?.randomUUID) {
      return window.crypto.randomUUID();
    }

    if (window.crypto?.getRandomValues) {
      const bytes = new Uint8Array(16);
      window.crypto.getRandomValues(bytes);

      return Array.from(bytes, byte =>
        byte.toString(16).padStart(2, '0')
      ).join('');
    }

    return 'visitor-' + Date.now() + '-' +
      Math.random().toString(36).slice(2);
  }

  function getVisitorId() {
    try {
      let visitorId = localStorage.getItem(VISITOR_ID_KEY);

      if (!visitorId) {
        visitorId = createVisitorId();
        localStorage.setItem(VISITOR_ID_KEY, visitorId);
      }

      return visitorId;
    } catch (error) {
      console.warn('visitor storage:', error);

      if (!temporaryVisitorId) {
        temporaryVisitorId = createVisitorId();
      }

      return temporaryVisitorId;
    }
  }

  async function registerSiteVisit() {
    const totalElement = $('visitor-total');
    const uniqueElement = $('visitor-unique');

    if (!totalElement || !uniqueElement) return;

    try {
      const visitorId = getVisitorId();

      const { data, error } = await client.rpc(
        'register_site_visit',
        {
          p_visitor_id: visitorId
        }
      );

      if (error) throw error;

      const stats = Array.isArray(data) ? data[0] : data;

      if (!stats) {
        throw new Error('لم يتم استلام بيانات الإحصائيات.');
      }

      totalElement.textContent =
        Number(stats.total_visits).toLocaleString('ar-SA');

      uniqueElement.textContent =
        Number(stats.unique_visitors).toLocaleString('ar-SA');

    } catch (error) {
      console.error('register site visit:', error);
    }
  }

  // =====================================
  // التنقل السفلي
  // =====================================

  const bottomNav = document.querySelector('.bottom-nav');

  function setActiveNav(item) {
    document.querySelectorAll('.bottom-nav-item').forEach(link => {
      link.classList.remove('active');
    });

    item?.classList.add('active');
  }

  bottomNav?.addEventListener('click', async (e) => {
    const link = e.target.closest('.bottom-nav-item');
    if (!link) return;

    const target = link.getAttribute('href');

    if (target === '#profile-panel') {
      e.preventDefault();

      if (!currentUser) {
        $('auth-dialog').showModal();
        toast('سجّل الدخول لعرض حسابك');
        return;
      }

      await openProfile();
      setActiveNav(link);
      return;
    }

    if (target === '#feed') {
      setActiveNav(link);
    } else if (target === '#write') {
      setActiveNav(link);
    } else if (target === '#notifications') {
      setActiveNav(link);
    }
  });

  // =====================================
  // الملفات الشخصية
  // =====================================

  async function getProfile(userId) {
    const { data, error } = await client.from('profiles')
      .select('id,username,display_name,bio,avatar_url')
      .eq('id', userId)
      .maybeSingle();

    if (error) console.error('getProfile:', error);

    return data;
  }

  async function ensureProfile(user) {
    let profile = await getProfile(user.id);
    if (profile) return profile;

    const metadataName = user.user_metadata?.display_name || '';

    const row = {
      id: user.id,
      username: defaultUsername(user),
      display_name: metadataName || 'مستخدم جديد',
      bio: ''
    };

    const { error } = await client.from('profiles')
      .upsert(row, { onConflict: 'id' });

    if (error) {
      console.error('ensureProfile:', error);
      return null;
    }

    return await getProfile(user.id);
  }

  async function refreshSession() {
    const { data } = await client.auth.getSession();

    currentUser = data.session?.user || null;
    currentProfile = currentUser
      ? await ensureProfile(currentUser)
      : null;

    await renderAccount();
    await loadFeed();
  }

  async function renderAccount() {
    const area = $('account-area');

    if (!currentUser) {
      area.innerHTML = `
        <button class="btn btn-outline" id="open-auth">
          دخول / حساب جديد
        </button>
      `;

      $('open-auth').onclick = () => $('auth-dialog').showModal();

      $('profile-panel').hidden = true;

      $('write-hint').textContent =
        'يلزم تسجيل الدخول حتى تتمكن من النشر.';

      return;
    }

    currentProfile = currentProfile || await getProfile(currentUser.id);

    const avatar = currentProfile?.avatar_url
      ? `<img class="account-avatar" src="${esc(currentProfile.avatar_url)}" alt="">`
      : `<span class="account-avatar account-avatar-fallback">${esc(displayName(currentProfile)[0] || 'ب')}</span>`;

    area.innerHTML = `
      <div class="account-user">
        ${avatar}
        <button class="btn btn-outline" id="profile-toggle">
          ${esc(displayName(currentProfile))}
        </button>
      </div>
      <button class="btn btn-outline" id="logout">خروج</button>
    `;

    $('profile-toggle').onclick = () => openProfile();

    $('logout').onclick = async () => {
      const { error } = await client.auth.signOut();

      if (error) toast('تعذر تسجيل الخروج');
      else toast('تم تسجيل الخروج');
    };

    $('profile-panel').hidden = true;

    $('write-hint').textContent =
      'شارك كلماتك مع مجتمع بَوح.';
  }

  async function openProfile() {
    if (!currentUser) {
      $('auth-dialog').showModal();
      return;
    }

    const profile = currentProfile || await getProfile(currentUser.id);

    currentProfile = profile;

    $('profile-panel').hidden = false;

    $('username').value =
      profile?.username || defaultUsername(currentUser);

    $('display-name').value = profile?.display_name || '';
    $('bio').value = profile?.bio || '';

    if (profile?.avatar_url) {
      $('avatar-preview').src = profile.avatar_url;
      $('avatar-preview').hidden = false;
      $('avatar-placeholder').hidden = true;
    } else {
      $('avatar-preview').hidden = true;
      $('avatar-placeholder').hidden = false;
    }

    $('avatar-file').value = '';

    $('profile-panel').scrollIntoView({
      behavior: 'smooth',
      block: 'start'
    });
  }

  // =====================================
  // رفع الصور الشخصية
  // =====================================

  async function uploadAvatar(file) {
    if (!file) return currentProfile?.avatar_url || null;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      throw new Error('اختر صورة بصيغة PNG أو JPG أو WEBP.');
    }

    if (file.size > MAX_AVATAR_SIZE) {
      throw new Error('حجم الصورة يجب ألا يتجاوز 3 ميجابايت.');
    }

    const extension =
      file.type === 'image/png' ? 'png' :
      file.type === 'image/webp' ? 'webp' : 'jpg';

    const path = `${currentUser.id}/${Date.now()}.${extension}`;

    const { error: uploadError } = await client.storage
      .from(AVATAR_BUCKET)
      .upload(path, file, {
        contentType: file.type,
        cacheControl: '3600',
        upsert: false
      });

    if (uploadError) throw uploadError;

    const { data } = client.storage
      .from(AVATAR_BUCKET)
      .getPublicUrl(path);

    return data.publicUrl;
  }

  // =====================================
  // تحميل المنشورات
  // =====================================

  async function loadFeed() {
    const list = $('feed-list');

    list.innerHTML =
      '<div class="loading">جارٍ تحميل المنشورات...</div>';

    const category = $('filter-category').value;

    let query = client.from('posts')
      .select('id,user_id,content,category,created_at')
      .order('created_at', { ascending: false })
      .limit(60);

    if (category !== 'الكل') {
      query = query.eq('category', category);
    }

    const { data: posts, error } = await query;

    if (error) {
      list.innerHTML =
        '<div class="empty">تعذر تحميل المنشورات. تحقق من إعدادات قاعدة البيانات.</div>';

      console.error('load posts:', error);
      return;
    }

    if (!posts?.length) {
      list.innerHTML =
        '<div class="empty">لا توجد منشورات بعد. كن أول من يكتب بَوحه.</div>';
      return;
    }

    const ids = [...new Set(posts.map(p => p.user_id))];
    const postIds = posts.map(p => p.id);

    const [
      { data: profiles, error: profileError },
      { data: likes },
      { data: comments }
    ] = await Promise.all([
      client.from('profiles')
        .select('id,username,display_name,avatar_url')
        .in('id', ids),

      client.from('likes')
        .select('post_id,user_id')
        .in('post_id', postIds),

      client.from('comments')
        .select('id,post_id,user_id,content,created_at')
        .in('post_id', postIds)
        .order('created_at', { ascending: true })
    ]);

    if (profileError) console.error('load profiles:', profileError);

    const pmap = new Map((profiles || []).map(p => [p.id, p]));
    const likeRows = likes || [];
    const commentRows = comments || [];

    list.innerHTML = posts.map(post => {
      const owner = pmap.get(post.user_id);

      const mine = likeRows.some(l =>
        l.post_id === post.id &&
        l.user_id === currentUser?.id
      );

      const postLikes =
        likeRows.filter(l => l.post_id === post.id).length;

      const postComments =
        commentRows.filter(c => c.post_id === post.id);

      const own = post.user_id === currentUser?.id;

      const date = new Date(post.created_at).toLocaleDateString(
        'ar-SA',
        {
          year: 'numeric',
          month: 'short',
          day: 'numeric'
        }
      );

      const handle = owner?.username
        ? `<div class="author-handle">@${esc(owner.username)}</div>`
        : '';

      return `
        <article class="post" id="post-${esc(post.id)}">

          <div class="post-top">
            <div class="post-author">
              ${avatarMarkup(owner)}
              <div>
                <div class="author">${esc(displayName(owner))}</div>
                ${handle}
                <div class="post-date">${esc(date)}</div>
              </div>
            </div>

            <span class="post-category">
              ${esc(post.category)}
            </span>
          </div>

          <div class="post-content">${esc(post.content)}</div>

          <div class="post-actions">
            <button class="action ${mine ? 'liked' : ''}" data-like="${esc(post.id)}">
              ${mine ? '♥' : '♡'} إعجاب (${postLikes})
            </button>

            <button class="action" data-comments="${esc(post.id)}">
              التعليقات (${postComments.length})
            </button>

            <button class="action" data-share="${esc(post.id)}">
              مشاركة
            </button>

            ${own ? `<button class="action post-menu" data-delete="${esc(post.id)}">حذف</button>` : ''}
          </div>

          <div class="comments" id="comments-${esc(post.id)}" hidden>
            ${postComments.map(c => `
              <div class="comment">
                <strong>${esc(displayName(pmap.get(c.user_id)))}</strong>:
                ${esc(c.content)}
              </div>
            `).join('')}

            ${currentUser ? `
              <form class="comment-form" data-comment-form="${esc(post.id)}">
                <input maxlength="800" required placeholder="اكتب تعليقًا...">
                <button class="btn btn-blue" type="submit">إرسال</button>
              </form>
            ` : '<p class="hint">سجّل الدخول لإضافة تعليق.</p>'}
          </div>

        </article>
      `;
    }).join('');
  }

  // =====================================
  // التفاعل مع المنشورات
  // =====================================

  $('feed-list').addEventListener('click', async e => {
    const like = e.target.closest('[data-like]')?.dataset.like;
    const comments = e.target.closest('[data-comments]')?.dataset.comments;
    const share = e.target.closest('[data-share]')?.dataset.share;
    const del = e.target.closest('[data-delete]')?.dataset.delete;

    if (like) {
      if (!currentUser) {
        toast('سجّل الدخول أولًا');
        return;
      }

      const { data: existing } = await client.from('likes')
        .select('id')
        .eq('post_id', like)
        .eq('user_id', currentUser.id)
        .maybeSingle();

      const result = existing
        ? await client.from('likes').delete().eq('id', existing.id)
        : await client.from('likes').insert({
            post_id: like,
            user_id: currentUser.id
          });

      if (result.error) {
        toast('تعذر تحديث الإعجاب');
      } else {
        await loadFeed();
      }
    }

    if (comments) {
      const el = $('comments-' + comments);
      el.hidden = !el.hidden;
    }

    if (share) {
      const url =
        location.origin + location.pathname + '#post-' + share;

      try {
        await navigator.clipboard.writeText(url);
        toast('تم نسخ رابط المنشور');
      } catch {
        toast(url);
      }
    }

    if (del && confirm('هل تريد حذف هذا المنشور؟')) {
      const { error } = await client.from('posts')
        .delete()
        .eq('id', del);

      if (error) {
        toast('تعذر حذف المنشور');
      } else {
        toast('تم حذف المنشور');
        await loadFeed();
      }
    }
  });

  // =====================================
  // التعليقات
  // =====================================

  $('feed-list').addEventListener('submit', async e => {
    const form = e.target.closest('[data-comment-form]');
    if (!form) return;

    e.preventDefault();

    if (!currentUser) return;

    const post_id = form.dataset.commentForm;
    const content = form.querySelector('input').value.trim();

    if (!content) return;

    const { error } = await client.from('comments').insert({
      post_id,
      user_id: currentUser.id,
      content
    });

    if (error) {
      toast('تعذر إرسال التعليق');
    } else {
      toast('تم إرسال التعليق');
      await loadFeed();

      const panel = $('comments-' + post_id);
      if (panel) panel.hidden = false;
    }
  });

  // =====================================
  // نشر البَوح
  // =====================================

  $('post-form').addEventListener('submit', async e => {
    e.preventDefault();

    if (!currentUser) {
      $('auth-dialog').showModal();
      toast('سجّل الدخول قبل النشر');
      return;
    }

    const content = $('post-content').value.trim();
    if (!content) return;

    const { error } = await client.from('posts').insert({
      user_id: currentUser.id,
      content,
      category: $('post-category').value
    });

    if (error) {
      toast('تعذر نشر البَوح');
      console.error(error);
    } else {
      $('post-content').value = '';
      toast('نُشر بَوحك بنجاح');
      await loadFeed();
    }
  });

  $('filter-category').addEventListener('change', loadFeed);

  // =====================================
  // معاينة الصورة الشخصية
  // =====================================

  $('avatar-file').addEventListener('change', () => {
    const file = $('avatar-file').files?.[0];
    if (!file) return;

    if (file.size > MAX_AVATAR_SIZE) {
      toast('حجم الصورة يجب ألا يتجاوز 3 ميجابايت.');
      $('avatar-file').value = '';
      return;
    }

    const previewUrl = URL.createObjectURL(file);

    $('avatar-preview').src = previewUrl;
    $('avatar-preview').hidden = false;
    $('avatar-placeholder').hidden = true;
  });

  // =====================================
  // حفظ الملف الشخصي
  // =====================================

  $('profile-form').addEventListener('submit', async e => {
    e.preventDefault();

    if (!currentUser) return;

    const username = $('username').value.trim().toLowerCase();
    const display_name =
      $('display-name').value.trim() || 'مستخدم جديد';

    const bio = $('bio').value.trim();

    if (!validUsername(username)) {
      toast('اسم المستخدم يجب أن يكون من 3 إلى 20 حرفًا إنجليزيًا صغيرًا أو رقمًا أو _.');
      return;
    }

    const button = $('profile-form')
      .querySelector('button[type="submit"]');

    button.disabled = true;
    button.textContent = 'جارٍ الحفظ...';

    try {
      let avatar_url = currentProfile?.avatar_url || null;

      const file = $('avatar-file').files?.[0];

      if (file) {
        avatar_url = await uploadAvatar(file);
      }

      const { data, error } = await client.from('profiles')
        .upsert({
          id: currentUser.id,
          username,
          display_name,
          bio,
          avatar_url
        }, { onConflict: 'id' })
        .select('id,username,display_name,bio,avatar_url')
        .single();

      if (error) {
        if (error.code === '23505') {
          throw new Error('اسم المستخدم مستخدم بالفعل. اختر اسمًا آخر.');
        }

        throw error;
      }

      currentProfile = data;

      toast('تم حفظ الملف الشخصي بنجاح');

      await renderAccount();
      await loadFeed();

      $('profile-panel').hidden = false;

      $('username').value = data.username || '';
      $('display-name').value = data.display_name || '';
      $('bio').value = data.bio || '';

      if (data.avatar_url) {
        $('avatar-preview').src = data.avatar_url;
        $('avatar-preview').hidden = false;
        $('avatar-placeholder').hidden = true;
      }

      $('avatar-file').value = '';

    } catch (error) {
      console.error('save profile:', error);
      toast(error.message || 'تعذر حفظ الملف الشخصي');

    } finally {
      button.disabled = false;
      button.textContent = 'حفظ التعديلات';
    }
  });

  // =====================================
  // تسجيل الدخول وإنشاء الحساب
  // =====================================

  $('open-auth').onclick = () => $('auth-dialog').showModal();

  $('close-auth').onclick = () => $('auth-dialog').close();

  $('toggle-auth').onclick = () => {
    isSignup = !isSignup;

    $('auth-title').textContent = isSignup
      ? 'إنشاء حساب جديد'
      : 'الدخول إلى بَوح';

    $('auth-submit').textContent = isSignup
      ? 'إنشاء الحساب'
      : 'تسجيل الدخول';

    $('signup-name-wrap').hidden = !isSignup;

    $('toggle-auth').textContent = isSignup
      ? 'لديك حساب؟ سجّل الدخول'
      : 'ليس لديك حساب؟ أنشئ حسابًا';

    msg('auth-message', '');
  };

  $('auth-form').addEventListener('submit', async e => {
    e.preventDefault();

    const email = $('auth-email').value.trim();
    const password = $('auth-password').value;

    msg('auth-message', 'جارٍ المعالجة...');

    let result;

    if (isSignup) {
      result = await client.auth.signUp({
        email,
        password,
        options: {
          data: {
            display_name:
              $('signup-name').value.trim() || 'مستخدم جديد'
          }
        }
      });

      if (!result.error && !result.data.session) {
        msg(
          'auth-message',
          'تم إنشاء الحساب. تحقق من بريدك الإلكتروني لتأكيده ثم سجّل الدخول.'
        );
        return;
      }

    } else {
      result = await client.auth.signInWithPassword({
        email,
        password
      });
    }

    if (result.error) {
      msg('auth-message', result.error.message);
      return;
    }

    $('auth-dialog').close();

    toast(isSignup ? 'تم إنشاء الحساب' : 'مرحبًا بعودتك');

    await refreshSession();
  });

  // =====================================
  // مراقبة تسجيل الدخول
  // =====================================

  client.auth.onAuthStateChange(() => {
    refreshSession().catch(error =>
      console.error('session refresh:', error)
    );
  });

  // تسجيل زيارة واحدة عند تحميل الصفحة
  registerSiteVisit();

  refreshSession().catch(error => {
    console.error('initial load:', error);
    toast('تعذر الاتصال. تحقق من إعدادات الاتصال.');
  });

})();
