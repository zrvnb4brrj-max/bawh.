
(() => {
  'use strict';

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
  let previewObjectUrl = null;
  let profileIsOpen = false;

  // =====================================
  // أدوات مساعدة
  // =====================================

  const esc = (value = '') => String(value).replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[char]));

  function toast(text) {
    const el = $('toast');
    if (!el) return;

    el.textContent = text;
    el.classList.add('show');

    setTimeout(() => {
      el.classList.remove('show');
    }, 2800);
  }

  function msg(id, text) {
    const el = $(id);
    if (el) el.textContent = text;
  }

  const displayName = (profile) =>
    profile?.display_name ||
    (profile?.username ? '@' + profile.username : 'مستخدم بَوح');

  const defaultUsername = (user) =>
    'user_' + user.id.replace(/-/g, '').slice(0, 10).toLowerCase();

  const validUsername = (value) =>
    /^[a-z0-9_]{3,20}$/.test(value);

  function formatDate(date) {
    if (!date) return '';

    return new Date(date).toLocaleDateString('ar-SA', {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
  }

  function avatarMarkup(profile, className = 'post-avatar') {
    if (profile?.avatar_url) {
      return `
        <img
          class="${className}"
          src="${esc(profile.avatar_url)}"
          alt=""
          loading="lazy"
        >
      `;
    }

    const initial = esc(
      (displayName(profile).trim()[0] || 'ب')
    );

    return `
      <div class="${className} ${className}-fallback">
        ${initial}
      </div>
    `;
  }

  function showAuth() {
    const dialog = $('auth-dialog');

    if (dialog && !dialog.open) {
      dialog.showModal();
    }
  }

  // =====================================
  // إعدادات المظهر
  // =====================================

  const THEME_KEY = 'bawh-theme';
  const themeSelect = $('theme-select');
  const systemTheme = window.matchMedia(
    '(prefers-color-scheme: dark)'
  );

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

    const themeColor = document.querySelector(
      'meta[name="theme-color"]'
    );

    if (themeColor) {
      themeColor.content =
        actualTheme === 'dark' ? '#050505' : '#f3f6fb';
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
    if (getSavedTheme() === 'system') {
      applyTheme();
    }
  });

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
      const { data, error } = await client.rpc(
        'register_site_visit',
        {
          p_visitor_id: getVisitorId()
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

  function closeProfileView() {
    const panel = $('profile-panel');

    if (panel) panel.hidden = true;

    profileIsOpen = false;
  }

  bottomNav?.addEventListener('click', async (event) => {
    const link = event.target.closest('.bottom-nav-item');
    if (!link) return;

    const target = link.getAttribute('href');

    if (target === '#profile-panel') {
      event.preventDefault();

      if (!currentUser) {
        showAuth();
        toast('سجّل الدخول لعرض حسابك');
        return;
      }

      await openProfile();
      setActiveNav(link);
      return;
    }

    if (
      target === '#feed' ||
      target === '#write' ||
      target === '#notifications'
    ) {
      closeProfileView();
      setActiveNav(link);
    }
  });

  // =====================================
  // الملفات الشخصية
  // =====================================

  async function getProfile(userId) {
    const { data, error } = await client
      .from('profiles')
      .select('id,username,display_name,bio,avatar_url')
      .eq('id', userId)
      .maybeSingle();

    if (error) {
      console.error('getProfile:', error);
    }

    return data;
  }

  async function ensureProfile(user) {
    let profile = await getProfile(user.id);

    if (profile) return profile;

    const metadataName =
      user.user_metadata?.display_name || '';

    const row = {
      id: user.id,
      username: defaultUsername(user),
      display_name: metadataName || 'مستخدم جديد',
      bio: ''
    };

    const { error } = await client
      .from('profiles')
      .upsert(row, { onConflict: 'id' });

    if (error) {
      console.error('ensureProfile:', error);
      return null;
    }

    return await getProfile(user.id);
  }

  // =====================================
  // تحديث بيانات الحساب في الشريط العلوي
  // =====================================

  async function renderAccount() {
    const area = $('account-area');
    if (!area) return;

    if (!currentUser) {
      area.innerHTML = `
        <button class="btn btn-outline" id="open-auth">
          دخول / حساب جديد
        </button>
      `;

      const panel = $('profile-panel');
      if (panel) panel.hidden = true;

      profileIsOpen = false;

      const hint = $('write-hint');
      if (hint) {
        hint.textContent =
          'يلزم تسجيل الدخول حتى تتمكن من النشر.';
      }

      return;
    }

    currentProfile =
      currentProfile || await getProfile(currentUser.id);

    const avatar = currentProfile?.avatar_url
      ? `
        <img
          class="account-avatar"
          src="${esc(currentProfile.avatar_url)}"
          alt=""
        >
      `
      : `
        <span class="account-avatar account-avatar-fallback">
          ${esc(displayName(currentProfile)[0] || 'ب')}
        </span>
      `;

    area.innerHTML = `
      <div class="account-user">
        ${avatar}

        <button class="btn btn-outline" id="profile-toggle">
          ${esc(displayName(currentProfile))}
        </button>
      </div>

      <button class="btn btn-outline" id="logout">
        خروج
      </button>
    `;

    $('profile-toggle')?.addEventListener('click', () => {
      openProfile();
    });

    $('logout')?.addEventListener('click', async () => {
      const { error } = await client.auth.signOut();

      if (error) {
        toast('تعذر تسجيل الخروج');
      } else {
        toast('تم تسجيل الخروج');
      }
    });

    const hint = $('write-hint');

    if (hint) {
      hint.textContent = 'شارك كلماتك مع مجتمع بَوح.';
    }
  }

  // =====================================
  // عرض بيانات الحساب
  // =====================================

  function renderPublicAvatar(profile) {
    const avatar = $('public-avatar');

    if (!avatar) return;

    const fallback = document.querySelector(
      '#public-avatar-wrap .public-avatar-fallback'
    );

    if (profile?.avatar_url) {
      if (avatar.tagName === 'IMG') {
        avatar.src = profile.avatar_url;
        avatar.alt = displayName(profile);
        avatar.hidden = false;
      } else {
        avatar.textContent = '';
        avatar.style.backgroundImage =
          `url("${profile.avatar_url}")`;
      }

      if (fallback) fallback.hidden = true;

    } else {
      if (avatar.tagName === 'IMG') {
        avatar.removeAttribute('src');
        avatar.hidden = true;
      } else {
        avatar.textContent =
          displayName(profile).trim()[0] || 'ب';
      }

      if (fallback) {
        fallback.hidden = false;
        fallback.textContent =
          displayName(profile).trim()[0] || 'ب';
      }
    }
  }

  function renderPublicProfile(profile) {
    const name = $('public-name');
    const username = $('public-username');
    const bio = $('public-bio');

    if (name) {
      name.textContent = displayName(profile);
    }

    if (username) {
      username.textContent = profile?.username
        ? '@' + profile.username
        : '';
    }

    if (bio) {
      bio.textContent =
        profile?.bio || 'لم يضف نبذة شخصية بعد.';
    }

    renderPublicAvatar(profile);
  }

  // =====================================
  // تحميل منشورات الحساب
  // =====================================

  async function loadProfilePosts() {
    if (!currentUser) return;

    const list = $('profile-posts');

    const postCountElement = $('profile-post-count');
    const likeCountElement = $('profile-like-count');

    if (!list) return;

    list.innerHTML =
      '<div class="loading">جارٍ تحميل منشوراتك...</div>';

    const { data: posts, error } = await client
      .from('posts')
      .select('id,user_id,content,category,created_at')
      .eq('user_id', currentUser.id)
      .order('created_at', { ascending: false });

    if (error) {
      console.error('load profile posts:', error);

      list.innerHTML =
        '<div class="empty">تعذر تحميل منشورات الحساب.</div>';

      return;
    }

    const userPosts = posts || [];

    if (postCountElement) {
      postCountElement.textContent =
        userPosts.length.toLocaleString('ar-SA');
    }

    let totalLikes = 0;

    if (userPosts.length) {
      const postIds = userPosts.map(post => post.id);

      const { data: likes, error: likesError } = await client
        .from('likes')
        .select('id,post_id')
        .in('post_id', postIds);

      if (likesError) {
        console.error('profile likes:', likesError);
      } else {
        totalLikes = (likes || []).length;
      }
    }

    if (likeCountElement) {
      likeCountElement.textContent =
        totalLikes.toLocaleString('ar-SA');
    }

    if (!userPosts.length) {
      list.innerHTML = `
        <div class="empty">
          لم تنشر أي بَوح حتى الآن.
          <br>
          ابدأ بكتابة أول منشور لك.
        </div>
      `;

      return;
    }

    list.innerHTML = userPosts.map(post => `
      <article class="post-card" id="profile-post-${esc(post.id)}">

        <div class="post-top">
          <div class="post-author">
            ${avatarMarkup(currentProfile)}

            <div>
              <div class="author">
                ${esc(displayName(currentProfile))}
              </div>

              <div class="author-handle">
                @${esc(currentProfile?.username || '')}
              </div>
            </div>
          </div>

          <span class="post-category">
            ${esc(post.category || 'عام')}
          </span>
        </div>

        <div class="post-content">
          ${esc(post.content)}
        </div>

        <div class="post-meta">
          ${esc(formatDate(post.created_at))}
        </div>

      </article>
    `).join('');
  }

  // =====================================
  // فتح صفحة الحساب
  // =====================================

  async function openProfile() {
    if (!currentUser) {
      showAuth();
      return;
    }

    currentProfile =
      currentProfile || await getProfile(currentUser.id);

    const panel = $('profile-panel');

    if (!panel) {
      toast('تعذر العثور على صفحة الحساب.');
      return;
    }

    panel.hidden = false;
    profileIsOpen = true;

    renderPublicProfile(currentProfile);

    const editSection = $('edit-profile-section');

    if (editSection) {
      editSection.hidden = true;
    }

    const username = $('username');
    const display = $('display-name');
    const bio = $('bio');

    if (username) {
      username.value =
        currentProfile?.username || defaultUsername(currentUser);
    }

    if (display) {
      display.value = currentProfile?.display_name || '';
    }

    if (bio) {
      bio.value = currentProfile?.bio || '';
    }

    const preview = $('avatar-preview');
    const placeholder = $('avatar-placeholder');
    const fileInput = $('avatar-file');

    if (fileInput) fileInput.value = '';

    if (preview && placeholder) {
      if (currentProfile?.avatar_url) {
        preview.src = currentProfile.avatar_url;
        preview.hidden = false;
        placeholder.hidden = true;
      } else {
        preview.removeAttribute('src');
        preview.hidden = true;
        placeholder.hidden = false;
      }
    }

    await loadProfilePosts();

    panel.scrollIntoView({
      behavior: 'smooth',
      block: 'start'
    });
  }

  // =====================================
  // تعديل الحساب وإلغاء التعديل
  // =====================================

  $('edit-profile-btn')?.addEventListener('click', () => {
    if (!currentUser) return;

    const section = $('edit-profile-section');
    if (!section) return;

    section.hidden = false;

    section.scrollIntoView({
      behavior: 'smooth',
      block: 'center'
    });
  });

  $('cancel-profile-edit')?.addEventListener('click', () => {
    const section = $('edit-profile-section');

    if (section) section.hidden = true;

    if (currentProfile) {
      const username = $('username');
      const display = $('display-name');
      const bio = $('bio');
      const preview = $('avatar-preview');
      const placeholder = $('avatar-placeholder');
      const fileInput = $('avatar-file');

      if (username) username.value =
        currentProfile.username || '';

      if (display) display.value =
        currentProfile.display_name || '';

      if (bio) bio.value =
        currentProfile.bio || '';

      if (fileInput) fileInput.value = '';

      if (preview && placeholder) {
        if (currentProfile.avatar_url) {
          preview.src = currentProfile.avatar_url;
          preview.hidden = false;
          placeholder.hidden = true;
        } else {
          preview.removeAttribute('src');
          preview.hidden = true;
          placeholder.hidden = false;
        }
      }
    }

    toast('تم إلغاء التعديلات');
  });

  // =====================================
  // رفع الصور الشخصية
  // =====================================

  async function uploadAvatar(file) {
    if (!file) {
      return currentProfile?.avatar_url || null;
    }

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      throw new Error(
        'اختر صورة بصيغة PNG أو JPG أو WEBP.'
      );
    }

    if (file.size > MAX_AVATAR_SIZE) {
      throw new Error(
        'حجم الصورة يجب ألا يتجاوز 3 ميجابايت.'
      );
    }

    const extension =
      file.type === 'image/png' ? 'png' :
      file.type === 'image/webp' ? 'webp' : 'jpg';

    const path =
      `${currentUser.id}/${Date.now()}.${extension}`;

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
  // معاينة الصورة الشخصية
  // =====================================

  $('avatar-file')?.addEventListener('change', () => {
    const file = $('avatar-file').files?.[0];

    if (!file) return;

    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      toast('صيغة الصورة غير مدعومة.');
      $('avatar-file').value = '';
      return;
    }

    if (file.size > MAX_AVATAR_SIZE) {
      toast('حجم الصورة يجب ألا يتجاوز 3 ميجابايت.');
      $('avatar-file').value = '';
      return;
    }

    const preview = $('avatar-preview');
    const placeholder = $('avatar-placeholder');

    if (!preview || !placeholder) return;

    if (previewObjectUrl) {
      URL.revokeObjectURL(previewObjectUrl);
    }

    previewObjectUrl = URL.createObjectURL(file);

    preview.src = previewObjectUrl;
    preview.hidden = false;
    placeholder.hidden = true;
  });

  // =====================================
  // حفظ الملف الشخصي
  // =====================================

  $('profile-form')?.addEventListener('submit', async event => {
    event.preventDefault();

    if (!currentUser) return;

    const username = $('username').value.trim().toLowerCase();

    const display_name =
      $('display-name').value.trim() || 'مستخدم جديد';

    const bio = $('bio').value.trim();

    if (!validUsername(username)) {
      toast(
        'اسم المستخدم يجب أن يكون من 3 إلى 20 حرفًا إنجليزيًا صغيرًا أو رقمًا أو _.'
      );
      return;
    }

    const button = $('profile-form')
      .querySelector('button[type="submit"]');

    if (button) {
      button.disabled = true;
      button.textContent = 'جارٍ الحفظ...';
    }

    try {
      let avatar_url =
        currentProfile?.avatar_url || null;

      const file = $('avatar-file')?.files?.[0];

      if (file) {
        avatar_url = await uploadAvatar(file);
      }

      const { data, error } = await client
        .from('profiles')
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
          throw new Error(
            'اسم المستخدم مستخدم بالفعل. اختر اسمًا آخر.'
          );
        }

        throw error;
      }

      currentProfile = data;

      renderPublicProfile(data);

      await renderAccount();
      await loadProfilePosts();
      await loadFeed();

      const editSection = $('edit-profile-section');

      if (editSection) {
        editSection.hidden = true;
      }

      if ($('avatar-file')) {
        $('avatar-file').value = '';
      }

      if (previewObjectUrl) {
        URL.revokeObjectURL(previewObjectUrl);
        previewObjectUrl = null;
      }

      toast('تم حفظ الملف الشخصي بنجاح');

    } catch (error) {
      console.error('save profile:', error);
      toast(error.message || 'تعذر حفظ الملف الشخصي');

    } finally {
      if (button) {
        button.disabled = false;
        button.textContent = 'حفظ التعديلات';
      }
    }
  });

  // =====================================
  // تحميل المنشورات الرئيسية
  // =====================================

  async function loadFeed() {
    const list = $('feed-list');
    if (!list) return;

    list.innerHTML =
      '<div class="loading">جارٍ تحميل المنشورات...</div>';

    const category = $('filter-category')?.value || 'الكل';

    let query = client
      .from('posts')
      .select('id,user_id,content,category,created_at')
      .order('created_at', { ascending: false })
      .limit(60);

    if (category !== 'الكل') {
      query = query.eq('category', category);
    }

    const { data: posts, error } = await query;

    if (error) {
      list.innerHTML = `
        <div class="empty">
          تعذر تحميل المنشورات. تحقق من إعدادات قاعدة البيانات.
        </div>
      `;

      console.error('load posts:', error);
      return;
    }

    if (!posts?.length) {
      list.innerHTML = `
        <div class="empty">
          لا توجد منشورات بعد. كن أول من يكتب بَوحه.
        </div>
      `;

      return;
    }

    const userIds = [
      ...new Set([
        ...posts.map(post => post.user_id)
      ])
    ];

    const postIds = posts.map(post => post.id);

    const [
      { data: profiles, error: profileError },
      { data: likes, error: likesError },
      { data: comments, error: commentsError }
    ] = await Promise.all([
      client.from('profiles')
        .select('id,username,display_name,avatar_url')
        .in('id', userIds),

      client.from('likes')
        .select('post_id,user_id')
        .in('post_id', postIds),

      client.from('comments')
        .select('id,post_id,user_id,content,created_at')
        .in('post_id', postIds)
        .order('created_at', { ascending: true })
    ]);

    if (profileError) console.error('load profiles:', profileError);
    if (likesError) console.error('load likes:', likesError);
    if (commentsError) console.error('load comments:', commentsError);

    const commentUserIds = [
      ...new Set((comments || []).map(comment => comment.user_id))
    ];

    const missingIds = commentUserIds.filter(
      id => !userIds.includes(id)
    );

    let commentProfiles = [];

    if (missingIds.length) {
      const { data } = await client.from('profiles')
        .select('id,username,display_name,avatar_url')
        .in('id', missingIds);

      commentProfiles = data || [];
    }

    const allProfiles = [
      ...(profiles || []),
      ...commentProfiles
    ];

    const profileMap = new Map(
      allProfiles.map(profile => [profile.id, profile])
    );

    const likeRows = likes || [];
    const commentRows = comments || [];

    list.innerHTML = posts.map(post => {
      const owner = profileMap.get(post.user_id);

      const mine = likeRows.some(like =>
        like.post_id === post.id &&
        like.user_id === currentUser?.id
      );

      const postLikes = likeRows.filter(
        like => like.post_id === post.id
      ).length;

      const postComments = commentRows.filter(
        comment => comment.post_id === post.id
      );

      const own = post.user_id === currentUser?.id;

      const handle = owner?.username
        ? `<div class="author-handle">@${esc(owner.username)}</div>`
        : '';

      return `
        <article class="post" id="post-${esc(post.id)}">

          <div class="post-top">
            <div class="post-author">
              ${avatarMarkup(owner)}

              <div>
                <div class="author">
                  ${esc(displayName(owner))}
                </div>

                ${handle}

                <div class="post-date">
                  ${esc(formatDate(post.created_at))}
                </div>
              </div>
            </div>

            <span class="post-category">
              ${esc(post.category || 'عام')}
            </span>
          </div>

          <div class="post-content">${esc(post.content)}</div>

          <div class="post-actions">

            <button
              class="action ${mine ? 'liked' : ''}"
              data-like="${esc(post.id)}"
            >
              ${mine ? '♥' : '♡'} إعجاب (${postLikes})
            </button>

            <button
              class="action"
              data-comments="${esc(post.id)}"
            >
              التعليقات (${postComments.length})
            </button>

            <button
              class="action"
              data-share="${esc(post.id)}"
            >
              مشاركة
            </button>

            ${own ? `
              <button
                class="action post-menu"
                data-delete="${esc(post.id)}"
              >
                حذف
              </button>
            ` : ''}

          </div>

          <div
            class="comments"
            id="comments-${esc(post.id)}"
            hidden
          >
            ${postComments.map(comment => `
              <div class="comment">
                <strong>
                  ${esc(displayName(profileMap.get(comment.user_id)))}
                </strong>:
                ${esc(comment.content)}
              </div>
            `).join('')}

            ${currentUser ? `
              <form
                class="comment-form"
                data-comment-form="${esc(post.id)}"
              >
                <input
                  maxlength="800"
                  required
                  placeholder="اكتب تعليقًا..."
                >

                <button class="btn btn-blue" type="submit">
                  إرسال
                </button>
              </form>
            ` : `
              <p class="hint">
                سجّل الدخول لإضافة تعليق.
              </p>
            `}
          </div>

        </article>
      `;
    }).join('');
  }

  // =====================================
  // التفاعل مع المنشورات
  // =====================================

  $('feed-list')?.addEventListener('click', async event => {
    const like = event.target.closest('[data-like]')?.dataset.like;
    const comments = event.target.closest('[data-comments]')?.dataset.comments;
    const share = event.target.closest('[data-share]')?.dataset.share;
    const del = event.target.closest('[data-delete]')?.dataset.delete;

    if (like) {
      if (!currentUser) {
        showAuth();
        toast('سجّل الدخول أولًا');
        return;
      }

      const { data: existing, error: checkError } = await client
        .from('likes')
        .select('id')
        .eq('post_id', like)
        .eq('user_id', currentUser.id)
        .maybeSingle();

      if (checkError) {
        toast('تعذر التحقق من الإعجاب');
        return;
      }

      const result = existing
        ? await client.from('likes')
            .delete()
            .eq('id', existing.id)
        : await client.from('likes')
            .insert({
              post_id: like,
              user_id: currentUser.id
            });

      if (result.error) {
        toast('تعذر تحديث الإعجاب');
      } else {
        await loadFeed();

        if (profileIsOpen) {
          await loadProfilePosts();
        }
      }
    }

    if (comments) {
      const panel = $('comments-' + comments);

      if (panel) {
        panel.hidden = !panel.hidden;
      }
    }

    if (share) {
      const url =
        location.origin +
        location.pathname +
        '#post-' + share;

      try {
        await navigator.clipboard.writeText(url);
        toast('تم نسخ رابط المنشور');
      } catch {
        toast(url);
      }
    }

    if (del && confirm('هل تريد حذف هذا المنشور؟')) {
      const { error } = await client
        .from('posts')
        .delete()
        .eq('id', del);

      if (error) {
        toast('تعذر حذف المنشور');
      } else {
        toast('تم حذف المنشور');
        await loadFeed();

        if (profileIsOpen) {
          await loadProfilePosts();
        }
      }
    }
  });

  // =====================================
  // التعليقات
  // =====================================

  $('feed-list')?.addEventListener('submit', async event => {
    const form = event.target.closest('[data-comment-form]');
    if (!form) return;

    event.preventDefault();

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

      if (panel) {
        panel.hidden = false;
      }
    }
  });

  // =====================================
  // نشر البَوح
  // =====================================

  $('post-form')?.addEventListener('submit', async event => {
    event.preventDefault();

    if (!currentUser) {
      showAuth();
      toast('سجّل الدخول قبل النشر');
      return;
    }

    const content = $('post-content')?.value.trim();

    if (!content) return;

    const { error } = await client.from('posts').insert({
      user_id: currentUser.id,
      content,
      category: $('post-category')?.value || 'عام'
    });

    if (error) {
      toast('تعذر نشر البَوح');
      console.error(error);
    } else {
      $('post-content').value = '';

      toast('نُشر بَوحك بنجاح');

      await loadFeed();

      if (profileIsOpen) {
        await loadProfilePosts();
      }
    }
  });

  $('filter-category')?.addEventListener('change', loadFeed);

  // =====================================
  // تسجيل الدخول وإنشاء الحساب
  // =====================================

  document.addEventListener('click', event => {
    if (event.target.closest('#open-auth')) {
      showAuth();
    }
  });

  $('close-auth')?.addEventListener('click', () => {
    $('auth-dialog')?.close();
  });

  $('toggle-auth')?.addEventListener('click', () => {
    isSignup = !isSignup;

    const title = $('auth-title');
    const submit = $('auth-submit');
    const signupWrap = $('signup-name-wrap');
    const toggle = $('toggle-auth');

    if (title) {
      title.textContent = isSignup
        ? 'إنشاء حساب جديد'
        : 'الدخول إلى بَوح';
    }

    if (submit) {
      submit.textContent = isSignup
        ? 'إنشاء الحساب'
        : 'تسجيل الدخول';
    }

    if (signupWrap) {
      signupWrap.hidden = !isSignup;
    }

    if (toggle) {
      toggle.textContent = isSignup
        ? 'لديك حساب؟ سجّل الدخول'
        : 'ليس لديك حساب؟ أنشئ حسابًا';
    }

    msg('auth-message', '');
  });

  $('auth-form')?.addEventListener('submit', async event => {
    event.preventDefault();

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
              $('signup-name')?.value.trim() || 'مستخدم جديد'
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

    $('auth-dialog')?.close();

    toast(isSignup ? 'تم إنشاء الحساب' : 'مرحبًا بعودتك');

    await refreshSession();
  });

  // =====================================
  // تحديث الجلسة
  // =====================================

  async function refreshSession() {
    const { data, error } = await client.auth.getSession();

    if (error) {
      console.error('get session:', error);
      return;
    }

    currentUser = data.session?.user || null;

    currentProfile = currentUser
      ? await ensureProfile(currentUser)
      : null;

    if (!currentUser) {
      closeProfileView();
    }

    await renderAccount();
    await loadFeed();

    if (currentUser && profileIsOpen) {
      await openProfile();
    }
  }

  client.auth.onAuthStateChange(() => {
    setTimeout(() => {
      refreshSession().catch(error => {
        console.error('session refresh:', error);
      });
    }, 0);
  });

  // =====================================
  // تشغيل الموقع
  // =====================================

  registerSiteVisit();

  refreshSession().catch(error => {
    console.error('initial load:', error);
    toast('تعذر الاتصال. تحقق من إعدادات الاتصال.');
  });

})();
