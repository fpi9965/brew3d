/* brew.3d store — vanilla JS, in-store checkout. Data: data/products.json, settings: config.js */
(function () {
  "use strict";
  var CFG = window.BREW3D_CONFIG || {};
  var CART_KEY = "brew3d_cart_v1";
  var SRC_KEY = "brew3d_src_v1";
  var SRC_LABELS = { tiktok: "تيك توك", snap: "سناب شات", snapchat: "سناب شات", x: "إكس", twitter: "إكس", ig: "إنستغرام", instagram: "إنستغرام" };
  function getSource() {
    var v = "";
    try {
      var q = new URLSearchParams(location.search);
      v = (q.get("src") || q.get("utm_source") || "").trim().slice(0, 32);
      if (v) sessionStorage.setItem(SRC_KEY, v);
      else v = sessionStorage.getItem(SRC_KEY) || "";
    } catch (e) {}
    return v;
  }
  function sourceLine() {
    var v = getSource();
    if (!v) return "";
    var label = SRC_LABELS[v.toLowerCase()] || v;
    return "\n(المصدر: " + label + ")";
  }
  function sourceLabel() {
    var v = getSource();
    if (!v) return "مباشر";
    return SRC_LABELS[v.toLowerCase()] || v;
  }

  var DATA = null, BY_SLUG = {}, filter = "all", cart = [];
  var lastFocus = null;

  function $(s, r) { return (r || document).querySelector(s); }
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "class") n.className = v;
      else if (k === "text") n.textContent = v;
      else if (k.slice(0, 2) === "on") n.addEventListener(k.slice(2), v);
      else n.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c) n.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return n;
  }
  function fmtPrice(p) {
    if (p === null || p === undefined || isNaN(p)) return null;
    return new Intl.NumberFormat("ar-SA-u-nu-latn", { maximumFractionDigits: 2 }).format(p) + " " + (CFG.currency || DATA.currency || "ر.س");
  }
  function priceNode(p, cls) {
    var f = fmtPrice(p);
    return el("span", { class: (cls || "price") + (f ? "" : " ask"), text: f || "السعر عند الطلب" });
  }
  function hideToast() { clearTimeout(toast._t); $("#toast").hidden = true; }
  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.hidden = true; }, 3800);
  }

  /* ---------- Orders (in-store checkout → Google Apps Script) ---------- */
  var ERR_SEND = "تعذّر إرسال الطلب، حاول مرة ثانية.";
  function newOrderId() { return "BREW-" + Math.floor(1000 + Math.random() * 9000); }
  function normalizeDigits(v) {
    return String(v || "").replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); });
  }
  function phoneDigits(v) { return normalizeDigits(v).replace(/\D/g, ""); }
  function validateCustomer(c) {
    if ((c.name || "").trim().length < 2) return "اكتب اسمك (حرفين على الأقل).";
    if (phoneDigits(c.phone).length < 9) return "اكتب رقم جوال صحيح (مثال: 05xxxxxxxx).";
    if ((c.city || "").trim().length < 2) return "اكتب اسم مدينتك.";
    return "";
  }
  function postOrder(payload) {
    var url = String(CFG.orderWebhookUrl || "").trim();
    if (!url) return Promise.reject(new Error("orderWebhookUrl is empty"));
    return fetch(url, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.text().then(function (t) {
        var j = null;
        try { j = JSON.parse(t); } catch (e) {}
        if (j && j.ok === false) throw new Error(j.error || "rejected");
        return j || { ok: true };
      }, function () { return { ok: true }; });
    });
  }
  function field(id, label, control) {
    return el("div", { class: "field" }, [el("label", { for: id, text: label }), control]);
  }
  function doneView(orderId, kind) {
    return el("div", { class: "order-done", role: "status", tabindex: "-1" }, [
      el("div", { class: "done-check", "aria-hidden": "true", text: "✓" }),
      el("h3", { class: "done-title", text: "تم استلام طلبك بنجاح" }),
      el("div", { class: "order-id", text: "رقم الطلب: " + orderId }),
      el("p", { class: "done-text", text: kind === "custom"
        ? "شكراً لك! بنتواصل معك قريباً على رقمك لتأكيد تفاصيل التصميم والسعر."
        : "شكراً لك! بنتواصل معك قريباً على رقمك لتأكيد السعر والتوصيل." }),
      el("button", { class: "btn primary", type: "button", text: "العودة للتصفح", onclick: function () { closeOverlays(); } })
    ]);
  }

  /* ---------- Cart ---------- */
  function loadCart() {
    try { cart = JSON.parse(localStorage.getItem(CART_KEY) || "[]"); } catch (e) { cart = []; }
    if (!Array.isArray(cart)) cart = [];
    cart = cart.filter(function (it) { return it && BY_SLUG[it.slug] && it.qty > 0; });
  }
  function saveCart() { try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch (e) {} updateBadge(); }
  function cartCount() { return cart.reduce(function (a, i) { return a + i.qty; }, 0); }
  function cartTotal() {
    if (!cart.length) return null;
    var t = 0;
    for (var i = 0; i < cart.length; i++) {
      var p = BY_SLUG[cart[i].slug].price;
      if (p === null || p === undefined) return null;
      t += p * cart[i].qty;
    }
    return t;
  }
  function updateBadge() {
    var n = cartCount(), b = $("#cartCount");
    b.textContent = n; b.hidden = n === 0;
    $("#cartBtn").setAttribute("aria-label", "السلة، " + n + " قطعة");
  }
  function addToCart(item) {
    var key = function (i) { return [i.slug, i.colour || "", i.text || "", i.notes || ""].join("|"); };
    var found = null;
    cart.forEach(function (c) { if (key(c) === key(item)) found = c; });
    if (found) found.qty = Math.min(99, found.qty + item.qty); else cart.push(item);
    saveCart();
  }

  /* ---------- Overlays ---------- */
  function openOverlay(id) {
    lastFocus = document.activeElement;
    hideToast();
    var o = $(id); o.hidden = false; document.body.classList.add("locked");
    var c = $(".close", o); if (c) c.focus();
  }
  function closeOverlays() {
    ["#modal", "#cart"].forEach(function (id) { $(id).hidden = true; });
    document.body.classList.remove("locked");
    if (location.hash.indexOf("#p=") === 0) history.replaceState(null, "", location.pathname + location.search);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  function trapTab(e) {
    var open = !$("#modal").hidden ? $("#modal") : (!$("#cart").hidden ? $("#cart") : null);
    if (!open || e.key !== "Tab") return;
    var f = open.querySelectorAll("button,input,textarea,a[href],[tabindex]:not([tabindex='-1'])");
    f = Array.prototype.filter.call(f, function (x) { return !x.disabled && x.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /* ---------- Rendering ---------- */
  function catName(id) { var c = DATA.categories.filter(function (x) { return x.id === id; })[0]; return c ? c.ar : id; }
  function img(src, alt, lazy) {
    return el("img", { src: src, alt: alt, width: 800, height: 800, loading: lazy ? "lazy" : null, decoding: "async" });
  }
  function renderFilters() {
    var box = $("#filters"); box.textContent = "";
    var all = [{ id: "all", ar: "الكل" }].concat(DATA.categories.filter(function (c) {
      return DATA.stock.some(function (p) { return p.categories.indexOf(c.id) > -1; });
    }));
    all.forEach(function (c) {
      box.appendChild(el("button", { class: "chip", type: "button", "aria-pressed": String(filter === c.id), text: c.ar,
        onclick: function () { filter = c.id; renderFilters(); renderGrid(); } }));
    });
  }
  function renderGrid() {
    var g = $("#grid"); g.textContent = "";
    var list = DATA.stock.filter(function (p) { return filter === "all" || p.categories.indexOf(filter) > -1; });
    $("#empty").hidden = list.length > 0;
    list.forEach(function (p) {
      var card = el("button", { class: "card", type: "button", "aria-label": p.name, onclick: function () { openProduct(p.slug); } }, [
        img(p.image, p.name, true),
        el("div", { class: "info" }, [
          el("h3", { text: p.name }),
          p.customisable ? el("span", { class: "tag", text: "بالاسم" }) : null,
          priceNode(p.price),
          el("span", { class: "go", text: "عرض واطلب ←" })
        ])
      ]);
      g.appendChild(card);
    });
  }
  function renderGallery() {
    var g = $("#gallery"); g.textContent = "";
    DATA.custom.forEach(function (c) {
      g.appendChild(el("button", { class: "g-item", type: "button", "aria-label": c.name, onclick: function () { openCustom(c.slug); } }, [
        img(c.image, c.name, true),
        el("span", { class: "ribbon", text: "نموذج من أعمالنا" }),
        el("div", { class: "cap", text: c.name })
      ]));
    });
  }

  /* ---------- Product modal ---------- */
  function openProduct(slug) {
    var p = BY_SLUG[slug]; if (!p) return;
    var st = { colour: p.colours && p.colours.length ? p.colours[0] : "", text: "", notes: "", qty: 1 };
    var body = $("#mBody"); body.textContent = ""; body.classList.remove("form-only");
    var errEl = el("div", { class: "err", role: "alert", hidden: true, text: "اكتب الاسم أو النص أولاً" });
    var qtyNum = el("span", { text: "1", "aria-live": "polite" });
    var setQty = function (d) { st.qty = Math.max(1, Math.min(99, st.qty + d)); qtyNum.textContent = st.qty; };

    var info = el("div", { class: "m-info" });
    info.appendChild(el("h2", { id: "mTitle", text: p.name }));
    var tags = el("div", { class: "row", style: "justify-content:flex-start;gap:6px" });
    p.categories.forEach(function (c) { tags.appendChild(el("span", { class: "tag", text: catName(c) })); });
    info.appendChild(tags);
    info.appendChild(el("p", { class: "desc", text: p.description }));
    if (p.colour_shown) info.appendChild(el("p", { class: "fine", text: "اللون في الصورة: " + p.colour_shown + " — تبي لون ثاني؟ اكتبه في الملاحظات." }));

    if (p.colours && p.colours.length) {
      var sw = el("div", { class: "swatches", role: "group", "aria-label": "اللون" });
      p.colours.forEach(function (c) {
        var b = el("button", { class: "sw", type: "button", "aria-pressed": String(c === st.colour), text: c, onclick: function () {
          st.colour = c; Array.prototype.forEach.call(sw.children, function (x) { x.setAttribute("aria-pressed", String(x.textContent === c)); });
        } });
        sw.appendChild(b);
      });
      info.appendChild(el("div", { class: "field" }, [el("span", { class: "lbl", text: "اللون" }), sw]));
    }
    if (p.customisable) {
      var inp = el("input", { type: "text", id: "fText", maxlength: "60", autocomplete: "off", placeholder: "اكتب هنا…", oninput: function () { st.text = inp.value.trim(); errEl.hidden = true; } });
      info.appendChild(el("div", { class: "field" }, [
        el("label", { for: "fText", text: (p.custom_label || "الاسم / النص") + " *" }), inp, errEl]));
    }
    var notes = el("textarea", { id: "fNotes", maxlength: "300", placeholder: "لون ثاني، مقاس، أي طلب خاص (اختياري)", oninput: function () { st.notes = notes.value.trim(); } });
    info.appendChild(el("div", { class: "field" }, [el("label", { for: "fNotes", text: "ملاحظات (اختياري)" }), notes]));

    info.appendChild(el("div", { class: "row" }, [
      el("div", { class: "qty", role: "group", "aria-label": "الكمية" }, [
        el("button", { type: "button", "aria-label": "زيادة", text: "+", onclick: function () { setQty(1); } }), qtyNum,
        el("button", { type: "button", "aria-label": "نقصان", text: "−", onclick: function () { setQty(-1); } })]),
      priceNode(p.price, "m-price")
    ]));

    var build = function () {
      if (p.customisable && !st.text) { errEl.hidden = false; $("#fText").focus(); return null; }
      return { slug: p.slug, colour: st.colour, text: st.text, notes: st.notes, qty: st.qty };
    };
    info.appendChild(el("div", { class: "actions" }, [
      el("button", { class: "btn primary block", type: "button", id: "addCart", text: "أضف إلى السلة", onclick: function () {
        var it = build(); if (!it) return; addToCart(it); toast("انضافت للسلة ✓"); } }),
      el("button", { class: "btn copper block", type: "button", id: "orderNow", text: "اطلب الآن", onclick: function () {
        var it = build(); if (!it) return;
        addToCart(it); toast("انضافت للسلة ✓");
        $("#modal").hidden = true;
        lastOrderDone = null;
        renderCart();
        openOverlay("#cart");
        var fm = $("#checkoutForm");
        if (fm) { fm.scrollIntoView({ block: "start", behavior: "smooth" }); var n = $("#cName"); if (n && !n.value) setTimeout(function () { try { n.focus({ preventScroll: true }); } catch (e) {} }, 250); }
      } })
    ]));
    info.appendChild(el("p", { class: "fine", text: "السعر والتوصيل نأكده معك بعد استلام الطلب. ما فيه دفع إلكتروني في الموقع." }));

    body.appendChild(el("div", { class: "m-img" }, [img(p.image, p.name, false)]));
    body.appendChild(info);
    history.replaceState(null, "", "#p=" + p.slug);
    openOverlay("#modal");
    $("#modal .sheet").scrollTop = 0;
  }
  function openCustom(slug) {
    var c = DATA.custom.filter(function (x) { return x.slug === slug; })[0]; if (!c) return;
    var body = $("#mBody"); body.textContent = ""; body.classList.remove("form-only");
    var info = el("div", { class: "m-info" }, [
      el("h2", { id: "mTitle", text: c.name }),
      el("div", {}, [el("span", { class: "tag", text: "نموذج من أعمالنا — للعرض فقط وليس للبيع" })]),
      el("p", { class: "desc", text: c.description }),
      el("p", { class: "desc", text: "تبي قطعة مثلها بشعارك أو اسمك؟ أرسل لنا فكرتك من نموذج طلب التصميم ونرد عليك بالتفاصيل والسعر." }),
      el("div", { class: "actions" }, [
        el("button", { class: "btn copper block", type: "button", id: "customOrder", text: "اطلب تصميم مثل هذا", onclick: function () { openCustomForm(c.name, c); } })
      ])
    ]);
    body.appendChild(el("div", { class: "m-img" }, [img(c.image, c.name, false)]));
    body.appendChild(info);
    openOverlay("#modal");
    $("#modal .sheet").scrollTop = 0;
  }

  /* ---------- Custom design request form ---------- */
  var customDraft = { name: "", phone: "", city: "", idea: "", qty: "" };
  function openCustomForm(refName, refItem) {
    var body = $("#mBody"); body.textContent = "";
    var hasImg = !!(refItem && refItem.image);
    body.classList.toggle("form-only", !hasImg);
    var info = el("div", { class: "m-info custom-form-wrap" });
    info.appendChild(el("h2", { id: "mTitle", text: "طلب تصميم خاص" }));
    info.appendChild(el("p", { class: "desc", text: "اكتب فكرتك (شعار، اسم، مناسبة…) وبياناتك، وبنتواصل معك على رقمك بالتفاصيل والسعر." }));
    if (refName) info.appendChild(el("div", {}, [el("span", { class: "ref-badge", text: "المرجع: " + refName })]));

    var form = el("form", { class: "checkout-form", id: "customForm", novalidate: true });
    var mk = function (id, type, key, ph, ac) {
      var a = { type: type, id: id, placeholder: ph, autocomplete: ac || "off" };
      if (type === "tel") { a.dir = "ltr"; a.inputmode = "tel"; }
      var n = el(type === "textarea" ? "textarea" : "input", a);
      n.value = customDraft[key];
      n.addEventListener("input", function () { customDraft[key] = n.value; err.hidden = true; });
      return n;
    };
    form.appendChild(field("kName", "الاسم *", mk("kName", "text", "name", "اسمك الكريم", "name")));
    form.appendChild(field("kPhone", "رقم الجوال *", mk("kPhone", "tel", "phone", "05xxxxxxxx", "tel")));
    form.appendChild(field("kCity", "المدينة *", mk("kCity", "text", "city", "الرياض، جدة، الدمام…", "address-level2")));
    form.appendChild(field("kIdea", "فكرة التصميم / الشعار / الاسم *", mk("kIdea", "textarea", "idea", "اكتب وصف الفكرة أو الشعار أو الاسم والألوان")));
    form.appendChild(field("kQty", "الكمية التقريبية (اختياري)", mk("kQty", "text", "qty", "مثال: 20")));
    var err = el("div", { class: "err form-err", role: "alert", hidden: true });
    form.appendChild(err);
    var btn = el("button", { class: "btn primary block", type: "submit", id: "customSubmit", text: "إرسال طلب التصميم" });
    form.appendChild(btn);
    form.appendChild(el("p", { class: "fine", text: "إذا عندك صورة للشعار، نطلبها منك لما نتواصل معك. ما فيه دفع إلكتروني في الموقع." }));

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (btn.disabled) return;
      var c = { name: customDraft.name.trim(), phone: customDraft.phone.trim(), city: customDraft.city.trim() };
      var idea = customDraft.idea.trim();
      var msg = validateCustomer(c) || (idea.length < 3 ? "اكتب فكرة التصميم أو الشعار أو الاسم." : "");
      if (msg) { err.textContent = msg; err.hidden = false; return; }
      var orderId = newOrderId();
      var summary = (refName ? "المرجع: " + refName + "\n" : "") + "الفكرة: " + idea +
        (customDraft.qty.trim() ? "\nالكمية التقريبية: " + customDraft.qty.trim() : "");
      var payload = {
        orderId: orderId,
        type: "custom",
        customerName: c.name,
        customerPhone: phoneDigits(c.phone),
        city: c.city,
        notes: "",
        customSummary: summary,
        source: sourceLabel()
      };
      btn.disabled = true; btn.textContent = "جاري إرسال الطلب…"; err.hidden = true;
      postOrder(payload).then(function (res) {
        customDraft = { name: "", phone: "", city: "", idea: "", qty: "" };
        var id = (res && res.orderId) ? String(res.orderId) : orderId;
        body.textContent = ""; body.classList.add("form-only");
        body.appendChild(doneView(id, "custom"));
        $("#modal .sheet").scrollTop = 0;
        var d = $(".order-done", body); if (d) d.focus();
      }).catch(function (ex) {
        if (window.console) console.error(ex);
        err.textContent = ERR_SEND; err.hidden = false;
        btn.disabled = false; btn.textContent = "إرسال طلب التصميم";
      });
    });
    info.appendChild(form);
    if (hasImg) body.appendChild(el("div", { class: "m-img" }, [img(refItem.image, refItem.name, false)]));
    body.appendChild(info);
    openOverlay("#modal");
    $("#modal .sheet").scrollTop = 0;
  }

  /* ---------- Cart drawer ---------- */
  var checkoutDraft = { name: "", phone: "", city: "", notes: "" };
  var lastOrderDone = null;
  var checkoutSending = false;

  function renderCart() {
    var b = $("#cartBody"), f = $("#cartFoot"); b.textContent = ""; f.textContent = "";
    $("#cTitle").textContent = "سلتك";

    if (lastOrderDone && !cart.length) {
      b.appendChild(doneView(lastOrderDone, "order"));
      f.hidden = true;
      return;
    }
    f.hidden = false;
    if (!cart.length) {
      b.appendChild(el("div", { class: "empty-cart" }, [el("img", { src: "img/logo.png", alt: "" }), el("p", { text: "السلة فاضية. أضف قطعك المفضلة وأكّد طلبك مباشرة من هنا." })]));
      return;
    }
    cart.forEach(function (it, idx) {
      var p = BY_SLUG[it.slug];
      var opts = [];
      if (it.colour) opts.push("اللون: " + it.colour);
      if (it.text) opts.push("الاسم/النص: " + it.text);
      if (it.notes) opts.push("ملاحظات: " + it.notes);
      var qn = el("span", { text: String(it.qty) });
      var chg = function (d) { it.qty = Math.max(1, Math.min(99, it.qty + d)); saveCart(); renderCart(); };
      b.appendChild(el("div", { class: "line" }, [
        img(p.image, p.name, true),
        el("div", {}, [
          el("h3", { text: p.name }),
          opts.length ? el("div", { class: "opts", text: opts.join(" · ") }) : null,
          el("div", { class: "ctrl" }, [
            el("div", { class: "qty", role: "group", "aria-label": "الكمية" }, [
              el("button", { type: "button", "aria-label": "زيادة", text: "+", onclick: function () { chg(1); } }), qn,
              el("button", { type: "button", "aria-label": "نقصان", text: "−", onclick: function () { chg(-1); } })]),
            priceNode(p.price),
            el("button", { class: "link", type: "button", text: "حذف", onclick: function () { cart.splice(idx, 1); saveCart(); renderCart(); } })
          ])
        ])
      ]));
    });

    var form = el("form", { class: "checkout-form", id: "checkoutForm", novalidate: true });
    form.appendChild(el("h3", { class: "checkout-title", text: "بيانات الطلب" }));
    var mk = function (id, type, key, ph, ac) {
      var a = { type: type, id: id, placeholder: ph, autocomplete: ac };
      if (type === "tel") { a.dir = "ltr"; a.inputmode = "tel"; }
      var n = el(type === "textarea" ? "textarea" : "input", a);
      n.value = checkoutDraft[key];
      n.addEventListener("input", function () { checkoutDraft[key] = n.value; err.hidden = true; });
      return n;
    };
    var err = el("div", { class: "err form-err", role: "alert", hidden: true });
    form.appendChild(field("cName", "الاسم *", mk("cName", "text", "name", "اسمك الكريم", "name")));
    form.appendChild(field("cPhone", "رقم الجوال *", mk("cPhone", "tel", "phone", "05xxxxxxxx", "tel")));
    form.appendChild(field("cCity", "المدينة *", mk("cCity", "text", "city", "الرياض، جدة، الدمام…", "address-level2")));
    form.appendChild(field("cNotes", "ملاحظات إضافية (اختياري)", mk("cNotes", "textarea", "notes", "أي ملاحظة على الطلب أو التوصيل", "off")));
    form.appendChild(err);
    b.appendChild(form);

    var t = cartTotal();
    f.appendChild(el("div", { class: "total" }, [el("span", { text: "الإجمالي" }), el("span", { text: t === null ? "السعر عند الطلب" : fmtPrice(t) })]));
    var btn = el("button", { class: "btn primary block", type: "submit", id: "cartSubmit", text: checkoutSending ? "جاري إرسال الطلب…" : "تأكيد الطلب" });
    if (checkoutSending) btn.disabled = true;
    btn.setAttribute("form", "checkoutForm");
    f.appendChild(btn);
    f.appendChild(el("button", { class: "link subtle", type: "button", text: "إفراغ السلة", onclick: function () {
      if (checkoutSending) return;
      cart = []; saveCart(); renderCart();
    } }));
    f.appendChild(el("p", { class: "fine center", text: "السعر والتوصيل نأكده معك بعد استلام الطلب. ما فيه دفع إلكتروني في الموقع." }));

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (checkoutSending || !cart.length) return;
      var c = { name: checkoutDraft.name.trim(), phone: checkoutDraft.phone.trim(), city: checkoutDraft.city.trim() };
      var msg = validateCustomer(c);
      if (msg) { err.textContent = msg; err.hidden = false; err.scrollIntoView({ block: "nearest" }); return; }
      var orderId = newOrderId();
      var payload = {
        orderId: orderId,
        type: "order",
        customerName: c.name,
        customerPhone: phoneDigits(c.phone),
        city: c.city,
        notes: checkoutDraft.notes.trim(),
        source: sourceLabel(),
        items: cart.map(function (it) {
          var p = BY_SLUG[it.slug];
          return { slug: it.slug, name: p.name, qty: it.qty, colour: it.colour || "", text: it.text || "", notes: it.notes || "" };
        })
      };
      checkoutSending = true;
      btn.disabled = true; btn.textContent = "جاري إرسال الطلب…"; err.hidden = true;
      postOrder(payload).then(function (res) {
        checkoutSending = false;
        cart = []; saveCart();
        checkoutDraft = { name: "", phone: "", city: "", notes: "" };
        lastOrderDone = (res && res.orderId) ? String(res.orderId) : orderId;
        renderCart();
        b.scrollTop = 0;
        var d = $(".order-done", b); if (d) d.focus();
      }).catch(function (ex) {
        checkoutSending = false;
        if (window.console) console.error(ex);
        var e2 = $("#checkoutForm .form-err") || err;
        e2.textContent = ERR_SEND; e2.hidden = false;
        var b2 = $("#cartSubmit") || btn;
        b2.disabled = false; b2.textContent = "تأكيد الطلب";
      });
    });
  }

  /* ---------- Init ---------- */
  function init(data) {
    DATA = data;
    DATA.stock.concat(DATA.custom).forEach(function (p) { BY_SLUG[p.slug] = p; });
    // الأسعار من JSON فقط للمنتجات المباعة
    loadCart(); updateBadge();
    renderFilters(); renderGrid(); renderGallery();
    $("#year").textContent = new Date().getFullYear();
    $("#cartBtn").addEventListener("click", function () { lastOrderDone = null; renderCart(); openOverlay("#cart"); });
    $("#customCta").addEventListener("click", function () { openCustomForm(""); });
    ["#modal", "#cart"].forEach(function (id) {
      var o = $(id);
      o.addEventListener("click", function (e) { if (e.target === o || e.target.hasAttribute("data-close")) closeOverlays(); });
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") closeOverlays(); trapTab(e); });
    getSource();
    var qp = "";
    try { qp = new URLSearchParams(location.search).get("p") || ""; } catch (e) {}
    var m = location.hash.match(/^#p=([\w-]+)/);
    var slug = qp || (m ? m[1] : "");
    if (slug && DATA.stock.some(function (p) { return p.slug === slug; })) openProduct(slug);
  }

  fetch(CFG.productsUrl || "data/products.json").then(function (r) {
    if (!r.ok) throw new Error(r.status); return r.json();
  }).then(init).catch(function (e) {
    var g = $("#grid");
    g.textContent = "تعذّر تحميل المنتجات. افتح الموقع عبر خادم (مثل GitHub Pages) وليس كملف مباشر.";
    if (window.console) console.error(e);
  });
})();
