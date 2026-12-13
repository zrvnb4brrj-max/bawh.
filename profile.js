
(() => {
  const $ = (id) => document.getElementById(id);

  const client = window.supabase.createClient(
    window.BAWH_SUPABASE_URL,
    window.BAWH_SUPABASE_PUBLISHABLE_KEY
  );

  const AVATAR_BUCKET = "avatars";
  const MAX_AVATAR_SIZE = 3 * 1024 * 1024;

  let currentUser = null;
  let currentProfile = null;

  function toast(message) {
    const element = $("toast");
    if (!element) return;

    element.textContent = message;
    element.classList.add("show");

    setTimeout(() => {
      element.classList.remove("show");
    }, 3000);
  }

  function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;"
    })[char]);
  }

  function applyTheme() {
    const saved = localStorage.getItem("bawh-theme") || "system";
    const isLight = saved === "light" ||
      (saved === "system" &&
       window.matchMedia("(prefers-color-scheme: light)").matches);

    document.documentElement.dataset.theme = isLight ? "light" : "dark";
  }

  applyTheme();

  window.matchMedia("(prefers-color-scheme: light)")
    .addEventListener("change", () => {
      if ((localStorage.getItem("bawh-theme") || "system") === "system") {
        applyTheme();
      }
    });

  function showAvatar(url) {
    const image = $("public-avatar");
    const fallback = $("public-avatar-fallback");

    if (url && image) {
      image.src = url;
      image.hidden = false;
      if (fallback) fallback.hidden = true;
    } else {
      if (image) image.hidden = true;
      if (fallback) fallback.hidden = false;
    }
  }

  function renderProfile(profile) {
    currentProfile = profile;

    const name = profile.display_name || profile.username || "مستخدم بَوح";

    $("public-name").textContent = name;
    $("public-username").textContent = profile.username
      ? "@" + profile.username
      : "";

    $("public-bio").textContent = profile.bio || "لم يكتب نبذة شخصية بعد.";

    if ($("public-avatar-fallback")) {
      $("public-avatar-fallback").textContent = name.charAt(0) || "ب";
    }

    showAvatar(profile.avatar_url);

    $("username").value = profile.username || "";
    $("display-name").value = profile.display_name || "";
    $("bio").value = profile.bio || "";

    const preview = $("avatar-preview");
    const placeholder = $("avatar-placeholder");

    if (profile.avatar_url && preview) {
      preview.src = profile.avatar_url;
      preview.hidden = false;
      if (placeholder) placeholder.hidden = true;
    } else {
      if (preview) preview.hidden = true;
      if (placeholder) placeholder.hidden = false;
    }
  }

  async function loadProfile() {
    const { data, error } = await client
      .from("profiles")
      .select("id,username,display_name,bio,avatar_url")
      .eq("id", currentUser.id)
      .maybeSingle();

    if (error) throw error;

    if (data) {
      renderProfile(data);
      return;
    }

    const newProfile = {
      id: currentUser.id,
      username: "user_" + currentUser.id.slice(0, 8),
      display_name: currentUser.user_metadata?.display_name || "",
      bio: ""
    };

    const { data: created, error: createError } = await client
      .from("profiles")
      .upsert(newProfile)
      .select("id,username,display_name,bio,avatar_url")
      .single();

    if (createError) throw createError;

    renderProfile(created);
  }

  async function loadPosts() {
    const container = $("profile-posts");

    const { data, error } = await client
      .from("posts")
      .select("id,content,category,created_at")
      .eq("user_id", currentUser.id)
      .order("created_at", { ascending: false });

    if (error) {
      container.textContent = "تعذر تحميل المنشورات.";
      return;
    }

    $("posts-count").textContent = data.length;

    if (!data.length) {
      container.innerHTML = '<p class="muted">ما نشرت أي بَوح حتى الآن.</p>';
      return;
    }

    container.innerHTML = data.map(post => `
      <article class="card post-card">
        <div class="post-content">${escapeHTML(post.content)}</div>
        <div class="post-meta">
          ${escapeHTML(post.category || "عام")}
          ·
          ${post.created_at
            ? new Date(post.created_at).toLocaleDateString("ar-SA")
            : ""}
        </div>
      </article>
    `).join("");
  }

  function setEditMode(show) {
    $("edit-profile-section").hidden = !show;
    $("public-profile").hidden = show;

    if (show) {
      $("edit-profile-section").scrollIntoView({
        behavior: "smooth",
        block: "start"
      });
    }
  }

  $("edit-profile-button").addEventListener("click", () => {
    setEditMode(true);
  });

  $("cancel-edit").addEventListener("click", () => {
    if (currentProfile) renderProfile(currentProfile);
    $("avatar-file").value = "";
    setEditMode(false);
  });

  $("avatar-file").addEventListener("change", () => {
    const file = $("avatar-file").files[0];
    if (!file) return;

    const allowed = ["image/png", "image/jpeg", "image/webp"];

    if (!allowed.includes(file.type)) {
      toast("اختر صورة PNG أو JPG أو WEBP.");
      $("avatar-file").value = "";
      return;
    }

    if (file.size > MAX_AVATAR_SIZE) {
      toast("حجم الصورة يجب ألا يتجاوز 3 ميجابايت.");
      $("avatar-file").value = "";
      return;
    }

    const preview = $("avatar-preview");
    const placeholder = $("avatar-placeholder");

    preview.src = URL.createObjectURL(file);
    preview.hidden = false;
    placeholder.hidden = true;
  });

  async function uploadAvatar(file) {
    if (!file) return currentProfile?.avatar_url || null;

    const extension = file.type === "image/jpeg"
      ? "jpg"
      : file.type.split("/")[1];

    const path = `${currentUser.id}/${Date.now()}.${extension}`;

    const { error } = await client.storage
      .from(AVATAR_BUCKET)
      .upload(path, file, {
        upsert: true,
        contentType: file.type
      });

    if (error) throw error;

    const { data } = client.storage
      .from(AVATAR_BUCKET)
      .getPublicUrl(path);

    return data.publicUrl;
  }

  $("profile-form").addEventListener("submit", async (event) => {
    event.preventDefault();

    const username = $("username").value.trim().toLowerCase();
    const displayName = $("display-name").value.trim();
    const bio = $("bio").value.trim();
    const file = $("avatar-file").files[0];

    if (!/^[a-z0-9_]{3,20}$/.test(username)) {
      toast("اسم المستخدم يجب أن يكون 3 إلى 20 حرفًا إنجليزيًا أو رقمًا أو _.");
      return;
    }

    if (file && (
      !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
      file.size > MAX_AVATAR_SIZE
    )) {
      toast("تحقق من نوع الصورة وحجمها.");
      return;
    }

    const submitButton = $("profile-form").querySelector('[type="submit"]');
    if (submitButton) submitButton.disabled = true;

    try {
      const avatarUrl = await uploadAvatar(file);

      const { data, error } = await client
        .from("profiles")
        .upsert({
          id: currentUser.id,
          username,
          display_name: displayName,
          bio,
          avatar_url: avatarUrl
        })
        .select("id,username,display_name,bio,avatar_url")
        .single();

      if (error) {
        if (error.code === "23505") {
          throw new Error("اسم المستخدم مستخدم بالفعل، اختر اسمًا آخر.");
        }
        throw error;
      }

      renderProfile(data);
      $("avatar-file").value = "";
      setEditMode(false);
      toast("تم تحديث ملفك الشخصي بنجاح.");
    } catch (error) {
      console.error(error);
      toast(error.message || "حدث خطأ أثناء حفظ التعديلات.");
    } finally {
      if (submitButton) submitButton.disabled = false;
    }
  });

  $("logout-button").addEventListener("click", async () => {
    const { error } = await client.auth.signOut();

    if (error) {
      toast("تعذر تسجيل الخروج.");
      return;
    }

    window.location.href = "index.html";
  });

  async function start() {
    const { data, error } = await client.auth.getSession();

    if (error || !data.session) {
      window.location.href = "index.html";
      return;
    }

    currentUser = data.session.user;

    try {
      await loadProfile();
      await loadPosts();

      // المتابعون والمتابَعون غير مفعّلين حتى الآن.
      document.querySelectorAll(".profile-stats > div").forEach((item, index) => {
        if (index > 0) item.hidden = true;
      });
    } catch (error) {
      console.error(error);
      toast("تعذر تحميل بيانات الحساب. حاول تحديث الصفحة.");
    }
  }

  start();
})();
