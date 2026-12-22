// ChannelZoon — לוגיקת האתר (Vanilla JS + Supabase)
(function () {
  "use strict";

  var CATEGORIES = [
    "ספרים", "חדשות", "ספורט", "מוזיקה", "גיימינג", "סרטים וסדרות",
    "הומור", "לימודים", "טכנולוגיה", "אוכל", "בישול", "כושר ובריאות", "אחר",
  ];

  var cfg = window.CHANNELZOON_CONFIG || {};
  var configured = Boolean(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  var supabase = configured
    ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
    : null;

  var state = {
    channels: [],        // מאושרים (לתצוגה ציבורית)
    category: "הכל",
    search: "",
    sort: "new",
    isAdmin: false,
    imageBlob: null,     // תמונה מעובדת (ריבוע, JPEG) לפני העלאה
  };

  function $(sel) { return document.querySelector(sel); }
  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  function setStatus(node, msg, kind) {
    node.textContent = msg || "";
    node.className = "status" + (kind ? " " + kind : "");
  }

  // ---------- מצב כהה ----------
  var themeBtn = $("#theme-btn");
  function applyTheme(dark) {
    document.documentElement.classList.toggle("dark", dark);
    themeBtn.textContent = dark ? "☀️ מצב בהיר" : "🌙 מצב כהה";
    localStorage.setItem("cz-theme", dark ? "dark" : "light");
  }
  applyTheme(localStorage.getItem("cz-theme") === "dark");
  themeBtn.addEventListener("click", function () {
    applyTheme(!document.documentElement.classList.contains("dark"));
  });

  // ---------- ניווט בין מסכים ----------
  function showView(name) {
    ["browse", "submit", "admin", "updates", "top", "stats", "faq", "contact"].forEach(function (v) {
      $("#view-" + v).hidden = v !== name;
    });
    $("#view-channel").hidden = true;
    if (name === "browse") history.replaceState(null, "", location.pathname);
    document.querySelectorAll(".nav-btn").forEach(function (btn) {
      btn.classList.toggle("active", btn.dataset.nav === name);
    });
    if (name === "admin") refreshAdmin();
    if (name === "updates") loadUpdates();
    if (name === "top") renderTop();
    if (name === "stats") renderStats();
  }
  document.querySelectorAll("[data-nav]").forEach(function (node) {
    node.addEventListener("click", function (e) {
      e.preventDefault();
      showView(node.dataset.nav);
    });
  });

  // ---------- קטגוריות ----------
  function renderCategories() {
    var box = $("#categories");
    box.innerHTML = "";
    ["הכל"].concat(CATEGORIES).forEach(function (cat) {
      var count = cat === "הכל"
        ? state.channels.length
        : state.channels.filter(function (c) { return c.category === cat; }).length;
      var chip = el("button", "chip" + (state.category === cat ? " active" : ""));
      chip.appendChild(document.createTextNode(cat + " "));
      chip.appendChild(el("span", "count", "(" + count + ")"));
      chip.addEventListener("click", function () {
        state.category = cat;
        renderCategories();
        renderChannels();
      });
      box.appendChild(chip);
    });
  }

  var submitCategory = $("#submit-category");
  CATEGORIES.forEach(function (cat) {
    var opt = el("option", null, cat);
    opt.value = cat;
    submitCategory.appendChild(opt);
  });

  // ---------- כרטיס ערוץ ----------
  function avatarNode(channel, large) {
    var avatar = el("div", "avatar" + (large ? " avatar-lg" : ""));
    if (channel.image_url) {
      var img = document.createElement("img");
      img.src = channel.image_url;
      img.alt = channel.name;
      img.loading = "lazy";
      avatar.appendChild(img);
    } else {
      avatar.textContent = (channel.name || "?").trim().charAt(0).toUpperCase();
    }
    return avatar;
  }

  function copyButton(url) {
    var btn = el("button", "btn", "העתקת קישור");
    btn.addEventListener("click", function () {
      function done() {
        btn.textContent = "הקישור הועתק! ✓";
        setTimeout(function () { btn.textContent = "העתקת קישור"; }, 2000);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(done, function () { fallbackCopy(url); done(); });
      } else {
        fallbackCopy(url);
        done();
      }
    });
    return btn;
  }
  function fallbackCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand("copy"); } catch (e) { /* ignore */ }
    document.body.removeChild(ta);
  }

  function channelCard(channel) {
    var card = el("article", "card");
    if (state.topIds && state.topIds.indexOf(channel.id) !== -1) {
      card.appendChild(el("span", "top-badge", "🏆 TOP 5 · #" + (state.topIds.indexOf(channel.id) + 1)));
    }
    if (channel.created_at && (Date.now() - new Date(channel.created_at).getTime()) < 1 * 86400000) {
      card.appendChild(el("span", "new-badge", "NEW"));
    }
    var head = el("div", "card-head");
    head.appendChild(avatarNode(channel));
    var titles = el("div");
    titles.appendChild(el("h3", null, channel.name));
    titles.appendChild(el("span", "cat", channel.category + (channel.featured ? " · ⭐ מומלץ" : "")));
    head.appendChild(titles);
    card.appendChild(head);
    card.appendChild(el("p", null, channel.description));
    var meta = el("div", "card-meta");
    var avg = channel.rating_count ? (channel.rating_sum / channel.rating_count).toFixed(1) : null;
    meta.appendChild(el("span", null, avg ? "⭐ " + avg + " (" + channel.rating_count + ")" : "⭐ עדיין אין דירוג"));
    card.appendChild(meta);
    var stars = el("div", "stars");
    var myRating = Number(localStorage.getItem("cz-rating-" + channel.id) || 0);
    for (var i = 1; i <= 5; i++) {
      (function (n) {
        var star = el("button", "star" + (n <= myRating ? " on" : ""), "★");
        star.title = "דירוג " + n;
        star.addEventListener("click", function () {
          localStorage.setItem("cz-rating-" + channel.id, n);
          Array.prototype.forEach.call(stars.children, function (b, idx) {
            b.classList.toggle("on", idx < n);
          });
          if (!supabase) return;
          var rid = localStorage.getItem("cz-rating-id-" + channel.id);
          var insertNew = function () {
            return supabase.from("ratings").insert({ channel_id: channel.id, stars: n }).select("id").single()
              .then(function (res) {
                if (res.data) localStorage.setItem("cz-rating-id-" + channel.id, res.data.id);
              });
          };
          var op = rid
            ? supabase.rpc("update_rating", { rid: rid, new_stars: n })
                .then(function (res) { if (res.error) return insertNew(); })
            : insertNew();
          op.then(function () { return supabase.rpc("recalc_rating", { cid: channel.id }); })
            .then(loadChannels);
        });
        stars.appendChild(star);
      })(i);
    }
    card.appendChild(stars);
    var commentsBox = el("div", "comments");
    commentsBox.hidden = true;
    var commentsBtn = el("button", "btn btn-ghost", "💬 תגובות");
    commentsBtn.addEventListener("click", function () {
      commentsBox.hidden = !commentsBox.hidden;
      if (!commentsBox.hidden && !commentsBox.dataset.loaded) loadComments(channel, commentsBox);
    });
    card.appendChild(commentsBtn);
    card.appendChild(commentsBox);

    var actions = el("div", "card-actions");
    var join = el("a", "btn btn-join", "הצטרפות לערוץ");
    join.href = channel.url;
    join.target = "_blank";
    join.rel = "noopener noreferrer";
    join.addEventListener("click", function () {
      if (supabase) supabase.rpc("increment_clicks", { cid: channel.id }).then(function () {});
    });
    actions.appendChild(join);
    var share = el("a", "btn", "שיתוף בוואטסאפ");
    share.href = "https://wa.me/?text=" + encodeURIComponent("מצאתי ערוץ מעולה: " + channel.name + "\n" + channel.url + "\nעוד ערוצים ב-ChannelZoon: https://channelzoon-s7nd.vercel.app");
    share.target = "_blank";
    share.rel = "noopener noreferrer";
    actions.appendChild(share);
    if (state.topIds && state.topIds.indexOf(channel.id) !== -1) {
      var topShare = el("a", "btn btn-gold", "🏆 שיתוף הטופ");
      topShare.href = "https://wa.me/?text=" + encodeURIComponent("🏆 הערוץ שלנו TOP 5 · #" + (state.topIds.indexOf(channel.id) + 1) + " ב-ChannelZoon!! ⭐\n" + channel.name + "\n" + location.origin + location.pathname + "#channel=" + channel.id);
      topShare.target = "_blank";
      topShare.rel = "noopener noreferrer";
      actions.appendChild(topShare);
    }
    actions.appendChild(copyButton(channel.url));
    var pageBtn = el("button", "btn", "עמוד הערוץ");
    pageBtn.addEventListener("click", function () { openChannelPage(channel); });
    actions.appendChild(pageBtn);
    var reportBtn = el("button", "btn btn-ghost", "🚩 דיווח");
    reportBtn.addEventListener("click", function () {
      var reason = window.prompt("למה אתם מדווחים על הערוץ הזה?");
      if (!reason || !supabase) return;
      supabase.from("reports").insert({ channel_id: channel.id, reason: reason.slice(0, 300) })
        .then(function (res) {
          window.alert(res.error ? "הדיווח נכשל, נסו שוב." : "הדיווח נשלח למנהל, תודה!");
        });
    });
    actions.appendChild(reportBtn);
    card.appendChild(actions);
    return card;
  }

  function openChannelPage(channel, fromRandom) {
    $("#channel-dice").hidden = !fromRandom;
    location.hash = "channel=" + channel.id;
    ["browse", "submit", "admin", "updates", "top", "stats", "faq", "contact"].forEach(function (v) { $("#view-" + v).hidden = true; });
    $("#view-channel").hidden = false;
    var page = $("#channel-page");
    page.innerHTML = "";
    page.appendChild(channelCard(channel));
    var link = location.origin + location.pathname + "#channel=" + channel.id;
    $("#channel-share").href = "https://wa.me/?text=" + encodeURIComponent(channel.name + "\n" + link);
    $("#channel-copy").onclick = function () {
      if (navigator.clipboard) navigator.clipboard.writeText(link);
      $("#channel-copy").textContent = "הקישור הועתק! ✓";
      setTimeout(function () { $("#channel-copy").textContent = "העתקת קישור לעמוד"; }, 2000);
    };
    $("#owner-form").hidden = true;
    $("#claim-form").hidden = true;
    $("#claim-status").textContent = "";
    $("#claim-form").onsubmit = function (e) {
      e.preventDefault();
      var code = $("#claim-code").value.trim();
      var file = $("#claim-image").files[0];
      if (!/^\d{6}$/.test(code)) { $("#claim-status").textContent = "הקוד חייב להיות 6 ספרות."; return; }
      if (!file) { $("#claim-status").textContent = "צריך להעלות צילום הוכחה."; return; }
      var path = "claims/" + Date.now() + "-" + Math.random().toString(36).slice(2, 10) + ".jpg";
      supabase.storage.from("channel-images").upload(path, file)
        .then(function (res) {
          if (res.error) throw res.error;
          var url = supabase.storage.from("channel-images").getPublicUrl(path).data.publicUrl;
          return supabase.from("claims").insert({ channel_id: channel.id, code: code, image_url: url });
        })
        .then(function (res) {
          $("#claim-status").textContent = res.error ? "השליחה נכשלה, נסו שוב." : "נשלח לאישור המנהל! 🎉";
        })
        .catch(function () { $("#claim-status").textContent = "השליחה נכשלה, נסו שוב."; });
    };
    $("#owner-name").value = channel.name;
    $("#owner-desc").value = channel.description;
    $("#owner-status").textContent = "";
    $("#channel-owner").onclick = function () {
      $("#owner-form").hidden = !$("#owner-form").hidden;
      if (!$("#owner-form").hidden) $("#claim-form").hidden = true;
    };
    $("#channel-claim").onclick = function () {
      $("#claim-form").hidden = !$("#claim-form").hidden;
      if (!$("#claim-form").hidden) $("#owner-form").hidden = true;
    };
    $("#owner-form").onsubmit = function (e) {
      e.preventDefault();
      var imgFile = $("#owner-image").files[0];
      var imgPromise = Promise.resolve(null);
      if (imgFile) {
        var ipath = Date.now() + "-" + Math.random().toString(36).slice(2, 10) + ".jpg";
        imgPromise = supabase.storage.from("channel-images").upload(ipath, imgFile)
          .then(function (r) {
            if (r.error) throw r.error;
            return supabase.storage.from("channel-images").getPublicUrl(ipath).data.publicUrl;
          });
      }
      imgPromise.then(function (imgUrl) {
        return supabase.rpc("owner_update_channel", {
          cid: channel.id, code: $("#owner-code").value.trim(),
          new_name: $("#owner-name").value.trim(), new_desc: $("#owner-desc").value.trim(),
          new_image: imgUrl
        });
      }).then(function (res) {
        if (res.error || res.data !== true) {
          $("#owner-status").textContent = "הקוד לא נכון ❌";
        } else {
          $("#owner-status").textContent = "נשמר! 🎉";
          loadChannels();
        }
      });
    };
    window.scrollTo(0, 0);
  }

  function loadComments(channel, box) {
    box.dataset.loaded = "1";
    box.innerHTML = "";
    var list = el("div", "comments-list");
    box.appendChild(list);
    var nameInput = el("input", "comment-name");
    nameInput.placeholder = "השם שלך";
    nameInput.maxLength = 40;
    var textInput = el("input", "comment-text");
    textInput.placeholder = "כתוב תגובה…";
    textInput.maxLength = 300;
    var send = el("button", "btn btn-primary", "שליחה");
    send.addEventListener("click", function () {
      var name = state.isAdmin ? "מנהל" : (nameInput.value.trim() || "אנונימי");
      var text = textInput.value.trim();
      if (!text || !supabase) return;
      send.disabled = true;
      supabase.from("comments").insert({ channel_id: channel.id, name: name, text: text, is_admin: state.isAdmin })
        .then(function (res) {
          if (res.error) throw res.error;
          textInput.value = "";
          delete box.dataset.loaded;
          loadComments(channel, box);
        })
        .catch(function () { send.disabled = false; });
    });
    var form = el("div", "comment-form");
    form.appendChild(nameInput);
    form.appendChild(textInput);
    form.appendChild(send);
    box.appendChild(form);
    if (!supabase) return;
    supabase.from("comments").select("id,name,text,is_admin,created_at").eq("channel_id", channel.id)
      .order("created_at", { ascending: true })
      .then(function (res) {
        if (res.error) throw res.error;
        (res.data || []).forEach(function (cm) {
          var row = el("div", "comment");
          row.appendChild(el("strong", null, cm.name));
          if (cm.is_admin) {
            var badge = el("span", "verified-badge");
            badge.title = "מנהל מאומת";
            badge.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16"><circle cx="12" cy="12" r="10" fill="#1d9bf0"/><path d="M8 12.5l2.5 2.5L16 9.5" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
            row.appendChild(badge);
          }
          row.appendChild(document.createTextNode(": "));
          row.appendChild(document.createTextNode(cm.text));
          list.appendChild(row);
        });
        if (!(res.data || []).length) list.appendChild(el("p", "muted", "עדיין אין תגובות, היו ראשונים!"));
      })
      .catch(function () { list.appendChild(el("p", "muted", "לא הצלחנו לטעון תגובות.")); });
  }

  function renderChannels() {
    var q = state.search.trim().toLowerCase();
    var searching = q.length > 0 || state.category !== "הכל";
    var featured = state.channels.filter(function (c) { return c.featured; });
    var fGrid = $("#featured-grid");
    fGrid.innerHTML = "";
    featured.forEach(function (c) { fGrid.appendChild(channelCard(c)); });
    $("#featured-section").hidden = searching || featured.length === 0;
    var dailyGrid = $("#daily-grid");
    dailyGrid.innerHTML = "";
    var daily = state.channels.filter(function (c) { return c.daily; })[0];
    if (daily) dailyGrid.appendChild(channelCard(daily));
    $("#daily-section").hidden = searching || !daily;
    var grid = $("#channel-grid");
    grid.innerHTML = "";
    var visible = state.channels.filter(function (c) {
      if (state.category !== "הכל" && c.category !== state.category) return false;
      if (!q) return true;
      return (c.name + " " + c.description + " " + c.category).toLowerCase().indexOf(q) !== -1;
    });
    if (state.sort === "rating") {
      visible.sort(function (x, y) {
        var ax = x.rating_count ? x.rating_sum / x.rating_count : 0;
        var ay = y.rating_count ? y.rating_sum / y.rating_count : 0;
        return ay - ax;
      });
    } else if (state.sort === "popular") {
      visible.sort(function (x, y) { return (y.clicks || 0) - (x.clicks || 0); });
    }
    visible.forEach(function (c) { grid.appendChild(channelCard(c)); });
    $("#empty-state").hidden = visible.length !== 0;
  }

  $("#sort").addEventListener("change", function (e) {
    state.sort = e.target.value;
    renderChannels();
  });

  $("#search").addEventListener("input", function (e) {
    state.search = e.target.value;
    renderChannels();
  });

  // ---------- טעינת ערוצים מאושרים ----------
  function loadChannels() {
    var status = $("#browse-status");
    if (!configured) {
      setStatus(status, "האתר לא מחובר עדיין למסד הנתונים (ראו הודעה למעלה).", "error");
      renderCategories();
      renderChannels();
      return Promise.resolve();
    }
    setStatus(status, "טוען ערוצים…");
    return supabase
      .from("channels")
      .select("id,name,url,description,category,image_url,featured,daily,clicks,rating_sum,rating_count,created_at")
      .eq("status", "approved")
      .order("created_at", { ascending: false })
      .then(function (res) {
        if (res.error) throw res.error;
        state.channels = res.data || [];
        state.topIds = state.channels.slice().sort(function (x, y) {
          var ax = x.rating_count ? x.rating_sum / x.rating_count : 0;
          var ay = y.rating_count ? y.rating_sum / y.rating_count : 0;
          return ay - ax || (y.clicks || 0) - (x.clicks || 0);
        }).slice(0, 5).map(function (c) { return c.id; });
        setStatus(status, "");
        renderCategories();
        renderChannels();
      })
      .catch(function (err) {
        console.error(err);
        setStatus(status, "אופס, לא הצלחנו לטעון את הערוצים. נסו לרענן.", "error");
      });
  }

  // ---------- תמונה: חיתוך לריבוע והקטנה ----------
  function processImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        var size = Math.min(img.naturalWidth, img.naturalHeight);
        var out = Math.min(size, 512);
        var canvas = document.createElement("canvas");
        canvas.width = out;
        canvas.height = out;
        var ctx = canvas.getContext("2d");
        ctx.drawImage(
          img,
          (img.naturalWidth - size) / 2, (img.naturalHeight - size) / 2, size, size,
          0, 0, out, out
        );
        canvas.toBlob(function (blob) {
          if (blob) resolve(blob); else reject(new Error("image"));
        }, "image/jpeg", 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error("image")); };
      img.src = url;
    });
  }

  var imageInput = $("#image-input");
  imageInput.addEventListener("change", function () {
    var file = imageInput.files && imageInput.files[0];
    var preview = $("#image-preview");
    if (!file) return;
    processImage(file).then(function (blob) {
      state.imageBlob = blob;
      preview.innerHTML = "";
      var img = document.createElement("img");
      img.src = URL.createObjectURL(blob);
      img.alt = "תצוגה מקדימה";
      preview.appendChild(img);
      preview.hidden = false;
      $("#image-clear").hidden = false;
    }).catch(function () {
      setStatus($("#submit-status"), "התמונה לא נקראה, נסו קובץ אחר.", "error");
      imageInput.value = "";
    });
  });
  $("#image-clear").addEventListener("click", function () {
    state.imageBlob = null;
    imageInput.value = "";
    $("#image-preview").hidden = true;
    $("#image-clear").hidden = true;
  });

  // ---------- הוספת ערוץ ----------
  $("#submit-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var status = $("#submit-status");
    var btn = $("#submit-btn");
    if (!configured) {
      setStatus(status, "האתר לא מחובר עדיין למסד הנתונים — אי אפשר לשלוח כרגע.", "error");
      return;
    }
    var form = e.target;
    var fields = form.elements;
    var name = fields.namedItem("name").value.trim();
    var url = fields.namedItem("url").value.trim();
    var category = fields.namedItem("category").value;
    var description = fields.namedItem("description").value.trim();
    var ownerCode = fields.namedItem("owner_code").value.trim();

    if (name.length < 2) return setStatus(status, "שם הערוץ קצר מדי.", "error");
    if (!/^https?:\/\/.+\..+/.test(url)) return setStatus(status, "הקישור לא נראה תקין — צריך קישור מלא שמתחיל ב־https://", "error");
    if (ownerCode.length < 4) return setStatus(status, "הקוד הסודי קצר מדי (לפחות 4 תווים).", "error");
    if (description.length < 10) return setStatus(status, "התיאור קצר מדי (לפחות 10 תווים).", "error");

    btn.disabled = true;
    setStatus(status, "שולח…");

    var imageUrlPromise = Promise.resolve(null);
    if (state.imageBlob) {
      var path = Date.now() + "-" + Math.random().toString(36).slice(2, 10) + ".jpg";
      imageUrlPromise = supabase.storage
        .from("channel-images")
        .upload(path, state.imageBlob, { contentType: "image/jpeg" })
        .then(function (res) {
          if (res.error) throw res.error;
          return supabase.storage.from("channel-images").getPublicUrl(path).data.publicUrl;
        });
    }

    imageUrlPromise
      .then(function (imageUrl) {
        return supabase.from("channels").insert({
          name: name, url: url, category: category,
          description: description, image_url: imageUrl, status: "pending", owner_code: ownerCode,
        });
      })
      .then(function (res) {
        if (res.error) {
          if (res.error.code === "23505") {
            throw new Error("הערוץ הזה כבר נמצא באתר (אותו קישור).");
          }
          throw res.error;
        }
        form.reset();
        $("#image-clear").click();
        setStatus(status, "הערוץ הוגש! 🎉 הוא יופיע באתר אחרי אישור.", "success");
      })
      .catch(function (err) {
        console.error(err);
        setStatus(status, err.message || "משהו השתבש בשליחה, נסו שוב.", "error");
      })
      .finally(function () { btn.disabled = false; });
  });

  // ---------- ניהול (אדמין) ----------
  function adminItem(channel, isPending) {
    var item = el("div", "admin-item");
    item.appendChild(avatarNode(channel));
    var info = el("div", "info");
    info.appendChild(el("strong", null, channel.name + " · " + channel.category));
    info.appendChild(el("p", null, channel.description));
    var link = el("a", "url", channel.url);
    link.href = channel.url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    info.appendChild(link);
    item.appendChild(info);

    var actions = el("div", "actions");
    if (isPending) {
      var approve = el("button", "btn btn-join", "אישור ✓");
      approve.addEventListener("click", function () { decide(channel, "approve", approve); });
      var reject = el("button", "btn btn-danger", "דחייה ✗");
      reject.addEventListener("click", function () { decide(channel, "delete", reject); });
      actions.appendChild(approve);
      actions.appendChild(reject);
    } else {
      info.appendChild(el("p", null, "👥 " + (channel.clicks || 0) + " הצטרפויות · ⭐ " + (channel.rating_count ? (channel.rating_sum / channel.rating_count).toFixed(1) + " (" + channel.rating_count + ")" : "אין דירוג")));
      var setRating = el("button", "btn", "שינוי דירוג ⭐");
      setRating.addEventListener("click", function () {
        var v = window.prompt("דירוג חדש בין 1 ל-5 (או 0 למחיקת הדירוג):", channel.rating_count ? (channel.rating_sum / channel.rating_count).toFixed(1) : "");
        if (v === null) return;
        var n = Number(v);
        if (isNaN(n) || n < 0 || n > 5) { window.alert("נא להכניס מספר בין 0 ל-5"); return; }
        var upd = n === 0 ? { rating_sum: 0, rating_count: 0 } : { rating_sum: Math.round(n * 10), rating_count: 10 };
        supabase.from("channels").update(upd).eq("id", channel.id).then(function () {
          return Promise.all([refreshAdmin(), loadChannels()]);
        });
      });
      actions.appendChild(setRating);
      var dailyBtn = el("button", "btn", channel.daily ? "🌟 ערוץ היום ✓" : "קביעה כערוץ היום 🌟");
      dailyBtn.addEventListener("click", function () { setDaily(channel, dailyBtn); });
      actions.appendChild(dailyBtn);
      var feat = el("button", "btn", channel.featured ? "⭐ מומלץ ✓" : "סימון כמומלץ ⭐");
      feat.addEventListener("click", function () { toggleFeatured(channel, feat); });
      actions.appendChild(feat);
      var remove = el("button", "btn btn-danger", "הסרה מהאתר");
      remove.addEventListener("click", function () {
        if (window.confirm("להסיר את ״" + channel.name + "״ מהאתר?")) {
          decide(channel, "delete", remove);
        }
      });
      actions.appendChild(remove);
    }
    item.appendChild(actions);
    return item;
  }

  function setDaily(channel, btn) {
    var status = $("#admin-status");
    btn.disabled = true;
    supabase.from("channels").update({ daily: false }).eq("daily", true)
      .then(function () {
        if (channel.daily) return { error: null };
        return supabase.from("channels").update({ daily: true }).eq("id", channel.id);
      })
      .then(function (res) {
        if (res && res.error) throw res.error;
        setStatus(status, channel.daily ? "ערוץ היום בוטל." : "נקבע כערוץ היום 🌟", "success");
        return Promise.all([refreshAdmin(), loadChannels()]);
      }).catch(function (err) {
        console.error(err);
        btn.disabled = false;
        setStatus(status, "הפעולה נכשלה: " + (err.message || err), "error");
      });
  }

  function toggleFeatured(channel, btn) {
    var status = $("#admin-status");
    btn.disabled = true;
    supabase.from("channels").update({ featured: !channel.featured }).eq("id", channel.id)
      .then(function (res) {
        if (res.error) throw res.error;
        setStatus(status, channel.featured ? "הוסר מהמומלצים." : "נוסף למומלצים ⭐", "success");
        return Promise.all([refreshAdmin(), loadChannels()]);
      }).catch(function (err) {
        console.error(err);
        btn.disabled = false;
        setStatus(status, "הפעולה נכשלה: " + (err.message || err), "error");
      });
  }

  function decide(channel, action, btn) {
    var status = $("#admin-status");
    btn.disabled = true;
    var query = action === "approve"
      ? supabase.from("channels").update({ status: "approved" }).eq("id", channel.id)
      : supabase.from("channels").delete().eq("id", channel.id);
    query.then(function (res) {
      if (res.error) throw res.error;
      setStatus(status, action === "approve" ? "הערוץ אושר ומופיע באתר ✓" : "הערוץ הוסר.", "success");
      return Promise.all([refreshAdmin(), loadChannels()]);
    }).catch(function (err) {
      console.error(err);
      btn.disabled = false;
      setStatus(status, "הפעולה נכשלה: " + (err.message || err), "error");
    });
  }

  function refreshAdmin() {
    if (!configured) return Promise.resolve();
    return supabase.auth.getSession().then(function (res) {
      var session = res.data && res.data.session;
      state.isAdmin = Boolean(session);
      $("#login-form").hidden = Boolean(session);
      $("#admin-panel").hidden = !session;
      if (!session) return;
      $("#admin-user").textContent = "מחובר כ־" + (session.user.email || "");
      return supabase
        .from("channels")
        .select("id,name,url,description,category,image_url,status,featured,created_at")
        .order("created_at", { ascending: false })
        .then(function (r) {
          if (r.error) throw r.error;
          state.allChannels = r.data;
          var pending = r.data.filter(function (c) { return c.status === "pending"; });
          var approved = r.data.filter(function (c) { return c.status === "approved"; });
          $("#pending-count").textContent = pending.length;
          $("#approved-count").textContent = approved.length;
          var pending = r.data.filter(function (c) { return c.status !== "approved"; });
          var adminBtn = document.querySelector('[data-nav="admin"]');
          adminBtn.textContent = "🔐 ניהול" + (pending.length ? " (" + pending.length + " ממתינים!)" : "");
          var totalClicks = approved.reduce(function (sum, c) { return sum + (c.clicks || 0); }, 0);
          $("#admin-stats").textContent = "📊 ערוצים מאושרים: " + approved.length + " · ממתינים: " + pending.length + " · סך הצטרפויות: " + totalClicks;
          var pList = $("#pending-list");
          pList.innerHTML = "";
          pending.forEach(function (c) { pList.appendChild(adminItem(c, true)); });
          $("#pending-empty").hidden = pending.length !== 0;
          var aList = $("#approved-list");
          aList.innerHTML = "";
          approved.forEach(function (c) { aList.appendChild(adminItem(c, false)); });
          return supabase.from("comments").select("id,channel_id,name,text,created_at")
            .order("created_at", { ascending: false }).limit(50)
            .then(function (cr) {
              var box = $("#admin-comments");
              box.innerHTML = "";
              (cr.data || []).forEach(function (cm) {
                var row = el("div", "admin-item");
                var info = el("div", "info");
                var ch = r.data.filter(function (c) { return c.id === cm.channel_id; })[0];
                info.appendChild(el("strong", null, (ch ? ch.name : "ערוץ") + " · " + cm.name));
                info.appendChild(el("p", null, cm.text));
                row.appendChild(info);
                var del = el("button", "btn btn-danger", "מחיקת תגובה");
                del.addEventListener("click", function () {
                  supabase.from("comments").delete().eq("id", cm.id).then(refreshAdmin);
                });
                row.appendChild(del);
                box.appendChild(row);
              });
              if (!(cr.data || []).length) box.appendChild(el("p", "empty", "אין תגובות עדיין."));
              return supabase.from("reports").select("id,channel_id,reason,created_at")
                .order("created_at", { ascending: false }).limit(50)
                .then(function (rr) {
                  var rbox = $("#admin-reports");
                  rbox.innerHTML = "";
                  (rr.data || []).forEach(function (rp) {
                    var row = el("div", "admin-item");
                    var info = el("div", "info");
                    var ch = r.data.filter(function (c) { return c.id === rp.channel_id; })[0];
                    info.appendChild(el("strong", null, ch ? ch.name : "ערוץ"));
                    info.appendChild(el("p", null, rp.reason));
                    row.appendChild(info);
                    var del = el("button", "btn btn-danger", "סגירת דיווח");
                    del.addEventListener("click", function () {
                      supabase.from("reports").delete().eq("id", rp.id).then(refreshAdmin);
                    });
                    row.appendChild(del);
                    rbox.appendChild(row);
                  });
                  if (!(rr.data || []).length) rbox.appendChild(el("p", "empty", "אין דיווחים."));
                  return supabase.from("claims").select("id,channel_id,code,image_url,created_at")
                    .order("created_at", { ascending: false }).limit(50)
                    .then(function (cr) {
                      var cbox = $("#admin-claims");
                      cbox.innerHTML = "";
                      (cr.data || []).forEach(function (cl) {
                        var ch = (state.allChannels || []).find(function (c) { return c.id === cl.channel_id; });
                        var row = el("div", "admin-item");
                        var info = el("div", "info");
                        info.appendChild(el("strong", null, ch ? ch.name : cl.channel_id));
                        var img = el("img", "claim-img"); img.src = cl.image_url; img.alt = "הוכחה";
                        info.appendChild(img);
                        row.appendChild(info);
                        var ok = el("button", "btn btn-join", "אישור ✓");
                        ok.addEventListener("click", function () {
                          supabase.from("channels").update({ owner_code: cl.code }).eq("id", cl.channel_id)
                            .then(function () { return supabase.from("claims").delete().eq("id", cl.id); })
                            .then(refreshAdmin);
                        });
                        var no = el("button", "btn btn-danger", "דחייה");
                        no.addEventListener("click", function () {
                          supabase.from("claims").delete().eq("id", cl.id).then(refreshAdmin);
                        });
                        row.appendChild(ok); row.appendChild(no);
                        cbox.appendChild(row);
                      });
                      if (!(cr.data || []).length) cbox.appendChild(el("p", "empty", "אין בקשות בעלות."));
                    })
                    .then(function () { return supabase.from("messages").select("id,name,text,created_at")
                    .order("created_at", { ascending: false }).limit(50)
                    .then(function (mr) {
                      var mbox = $("#admin-messages");
                      mbox.innerHTML = "";
                      (mr.data || []).forEach(function (ms) {
                        var row = el("div", "admin-item");
                        var info = el("div", "info");
                        info.appendChild(el("strong", null, ms.name));
                        info.appendChild(el("p", null, ms.text));
                        row.appendChild(info);
                        var del = el("button", "btn btn-danger", "מחיקה");
                        del.addEventListener("click", function () {
                          supabase.from("messages").delete().eq("id", ms.id).then(refreshAdmin);
                        });
                        row.appendChild(del);
                        mbox.appendChild(row);
                      });
                      if (!(mr.data || []).length) mbox.appendChild(el("p", "empty", "אין פניות."));
                    })
                    .then(function () { return supabase.from("ratings").select("id,channel_id,stars,created_at")
                    .order("created_at", { ascending: false }).limit(50)
                    .then(function (tr) {
                      var tbox = $("#admin-ratings");
                      tbox.innerHTML = "";
                      (tr.data || []).forEach(function (rt) {
                        var row = el("div", "admin-item");
                        var info = el("div", "info");
                        var ch = r.data.filter(function (c) { return c.id === rt.channel_id; })[0];
                        info.appendChild(el("strong", null, (ch ? ch.name : "ערוץ") + " · " + "★".repeat(rt.stars) + " (" + rt.stars + ")"));
                        row.appendChild(info);
                        var edit = el("button", "btn", "שינוי דירוג");
                        edit.addEventListener("click", function () {
                          var v = window.prompt("דירוג חדש בין 1 ל-5:", rt.stars);
                          if (v === null) return;
                          var n = Number(v);
                          if (!(n >= 1 && n <= 5)) { window.alert("נא להכניס מספר בין 1 ל-5"); return; }
                          supabase.from("ratings").update({ stars: n }).eq("id", rt.id)
                            .then(function () { return supabase.rpc("recalc_rating", { cid: rt.channel_id }); })
                            .then(function () { return Promise.all([refreshAdmin(), loadChannels()]); });
                        });
                        var del = el("button", "btn btn-danger", "מחיקת דירוג");
                        del.addEventListener("click", function () {
                          supabase.from("ratings").delete().eq("id", rt.id)
                            .then(function () { return supabase.rpc("recalc_rating", { cid: rt.channel_id }); })
                            .then(function () { return Promise.all([refreshAdmin(), loadChannels()]); });
                        });
                        row.appendChild(edit);
                        row.appendChild(del);
                        tbox.appendChild(row);
                      });
                      if (!(tr.data || []).length) tbox.appendChild(el("p", "empty", "אין דירוגים עדיין."));
                    }); }); });
                });
            });
        });
    }).catch(function (err) {
      console.error(err);
      setStatus($("#admin-status"), "שגיאה בטעינת הניהול: " + (err.message || err), "error");
    });
  }

  $("#login-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var status = $("#login-status");
    if (!configured) {
      setStatus(status, "האתר לא מחובר עדיין למסד הנתונים.", "error");
      return;
    }
    setStatus(status, "מתחבר…");
    supabase.auth.signInWithPassword({
      email: e.target.email.value.trim(),
      password: e.target.password.value,
    }).then(function (res) {
      if (res.error) throw res.error;
      setStatus(status, "");
      refreshAdmin();
    }).catch(function (err) {
      setStatus(status, "ההתחברות נכשלה — בדקו מייל וסיסמה.", "error");
      console.error(err);
    });
  });

  $("#logout-btn").addEventListener("click", function () {
    supabase.auth.signOut().then(refreshAdmin);
  });

  $("#menu-btn").addEventListener("click", function () {
    $("#drawer").hidden = !$("#drawer").hidden;
  });
  document.querySelectorAll("#drawer .drawer-item").forEach(function (b) {
    b.addEventListener("click", function () { $("#drawer").hidden = true; });
  });

  function loadUpdates() {
    $("#update-form").hidden = !state.isAdmin;
    var list = $("#updates-list");
    list.innerHTML = "";
    if (!supabase) return;
    supabase.from("updates").select("id,text,image_url,created_at")
      .order("created_at", { ascending: false }).limit(50)
      .gte("created_at", new Date(Date.now() - 86400000).toISOString())
      .then(function (res) {
        state.updates = res.data || [];
        (res.data || []).forEach(function (u, idx) {
          var card = el("article", "card update-card");
          if (u.image_url) {
            var img = el("img", "update-img");
            img.src = u.image_url;
            img.alt = "";
            card.appendChild(img);
          }
          card.appendChild(el("p", null, u.text));
          card.appendChild(el("span", "muted", new Date(u.created_at).toLocaleString("he-IL")));
          card.addEventListener("click", function () { openStatus(idx); });
          if (state.isAdmin) {
            var del = el("button", "btn btn-danger", "מחיקה");
            del.addEventListener("click", function () {
              supabase.from("updates").delete().eq("id", u.id).then(loadUpdates);
            });
            card.appendChild(del);
          }
          list.appendChild(card);
        });
        if (!(res.data || []).length) list.appendChild(el("p", "empty", "עדיין אין עדכונים."));
      });
  }

  var statusTimer = null;
  function openStatus(idx) {
    var updates = state.updates || [];
    if (!updates.length) return;
    state.statusIdx = Math.max(0, Math.min(idx, updates.length - 1));
    var u = updates[state.statusIdx];
    $("#status-viewer").hidden = false;
    var bars = $("#status-bars");
    bars.innerHTML = "";
    updates.forEach(function (_, i) {
      var bar = el("div", "status-bar" + (i < state.statusIdx ? " done" : i === state.statusIdx ? " active" : ""));
      bar.appendChild(el("span"));
      bars.appendChild(bar);
    });
    var img = $("#status-img");
    img.hidden = !u.image_url;
    if (u.image_url) img.src = u.image_url;
    $("#status-text").textContent = u.text;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(function () {
      if (state.statusIdx < updates.length - 1) openStatus(state.statusIdx + 1);
      else closeStatus();
    }, 5000);
  }
  function closeStatus() {
    $("#status-viewer").hidden = true;
    clearTimeout(statusTimer);
  }
  $("#status-close").addEventListener("click", closeStatus);
  $("#status-next").addEventListener("click", function () { openStatus((state.statusIdx || 0) + 1); });
  $("#status-prev").addEventListener("click", function () { openStatus((state.statusIdx || 0) - 1); });

  $("#update-send").addEventListener("click", function () {
    var text = $("#update-text").value.trim();
    var file = $("#update-image").files[0];
    var status = $("#update-status");
    if (!text && !file) { status.textContent = "כתוב משהו או בחר תמונה."; return; }
    $("#update-send").disabled = true;
    var upload = file
      ? supabase.storage.from("channel-images").upload("updates/" + Date.now() + "-" + file.name, file)
          .then(function (res) {
            if (res.error) throw res.error;
            return supabase.storage.from("channel-images").getPublicUrl(res.data.path).data.publicUrl;
          })
      : Promise.resolve(null);
    upload.then(function (url) {
      return supabase.from("updates").insert({ text: text, image_url: url });
    }).then(function (res) {
      if (res && res.error) throw res.error;
      $("#update-text").value = "";
      $("#update-image").value = "";
      status.textContent = "פורסם! 🎉";
      loadUpdates();
    }).catch(function (err) {
      status.textContent = "שגיאה: " + (err.message || err);
    }).then(function () { $("#update-send").disabled = false; });
  });

  function renderTop() {
    var list = $("#top-list");
    list.innerHTML = "";
    var sorted = state.channels.slice().sort(function (x, y) {
      var ax = x.rating_count ? x.rating_sum / x.rating_count : 0;
      var ay = y.rating_count ? y.rating_sum / y.rating_count : 0;
      return ay - ax || (y.clicks || 0) - (x.clicks || 0);
    }).slice(0, 5);
    sorted.forEach(function (c, i) {
      var wrap = el("div", "top-wrap");
      wrap.appendChild(el("div", "top-rank", ["🥇", "🥈", "🥉", "4️⃣", "5️⃣"][i]));
      wrap.appendChild(channelCard(c));
      list.appendChild(wrap);
    });
  }

  function renderStats() {
    var box = $("#site-stats");
    box.innerHTML = "";
    function stat(label, value) {
      var card = el("div", "card stat-card");
      card.appendChild(el("h3", null, String(value)));
      card.appendChild(el("p", null, label));
      box.appendChild(card);
    }
    stat("ערוצים באתר", state.channels.length);
    stat("הצטרפויות דרך האתר", state.channels.reduce(function (s2, c) { return s2 + (c.clicks || 0); }, 0));
    stat("דירוגים", state.channels.reduce(function (s2, c) { return s2 + (c.rating_count || 0); }, 0));
    if (supabase) {
      supabase.from("comments").select("id", { count: "exact", head: true }).then(function (res) {
        stat("תגובות", res.count || 0);
      });
    }
  }

  $("#random-btn").addEventListener("click", function () {
    if (!state.channels.length) return;
    var c = state.channels[Math.floor(Math.random() * state.channels.length)];
    openChannelPage(c, true);
  });
  $("#channel-dice").addEventListener("click", function () {
    if (!state.channels.length) return;
    var c = state.channels[Math.floor(Math.random() * state.channels.length)];
    openChannelPage(c, true);
  });

  $("#contact-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var name = $("#contact-name").value.trim() || "אנונימי";
    var text = $("#contact-text").value.trim();
    if (!text || !supabase) return;
    supabase.from("messages").insert({ name: name, text: text }).then(function (res) {
      $("#contact-status").textContent = res.error ? "השליחה נכשלה, נסו שוב." : "נשלח למנהל! 🎉";
      if (!res.error) $("#contact-text").value = "";
    });
  });

  // ---------- התחלה ----------
  if (!configured) $("#setup-banner").hidden = false;
  renderCategories();
  if (supabase) {
    supabase.auth.getSession().then(function (res) {
      state.isAdmin = Boolean(res.data && res.data.session);
    });
    supabase.auth.onAuthStateChange(function (event, session) {
      state.isAdmin = Boolean(session);
    });
  }
  $("#channel-back").addEventListener("click", function () { showView("browse"); });
  loadChannels().then(function () {
    var m = location.hash.match(/channel=([0-9a-f-]{36})/i);
    if (m) {
      var ch = state.channels.filter(function (c) { return c.id === m[1]; })[0];
      if (ch) openChannelPage(ch);
    }
  });
})();
