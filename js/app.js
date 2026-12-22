/* brew.3d store — vanilla JS, no backend. Data: data/products.json, settings: config.js */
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
  function toast(msg) {
    var t = $("#toast"); t.textContent = msg; t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.hidden = true; }, 3800);
  }

  /* ---------- WhatsApp ---------- */
  function waReady() { return /^\d{9,15}$/.test(String(CFG.whatsappNumber || "")); }
  function waUrl(text) { return "https://wa.me/" + CFG.whatsappNumber + "?text=" + encodeURIComponent(text); }
  function sendWhatsApp(text) {
    window.__lastWaUrl = waUrl(text);   // للاختبار
    window.__lastWaText = text;
    if (!waReady()) {
      toast("رقم الواتساب لم يُضبط بعد — عدّله في config.js");
      if (window.console) console.info("WhatsApp URL (placeholder number):", window.__lastWaUrl);
      return false;
    }
    window.open(window.__lastWaUrl, "_blank", "noopener");
    return true;
  }
  function lineText(it, p, n) {
    var parts = [];
    parts.push((n ? n + ". " : "▪️ ") + (n ? "" : "المنتج: ") + p.name);
    var pre = n ? "   - " : "▪️ ";
    if (it.colour) parts.push(pre + "اللون: " + it.colour);
    if (it.text) parts.push(pre + "الاسم/النص: " + it.text);
    parts.push(pre + "الكمية: " + it.qty);
    if (it.notes) parts.push(pre + "ملاحظات: " + it.notes);
    var pr = fmtPrice(p.price);
    if (pr) parts.push(pre + "السعر: " + pr);
    return parts.join("\n");
  }
  function orderOne(it) {
    var p = BY_SLUG[it.slug];
    return "السلام عليكم 👋\nأبي أطلب من brew.3d:\n\n" + lineText(it, p, 0) + "\n\nأرجو تأكيد السعر والتوصيل. شكراً" + sourceLine();
  }
  function orderCart() {
    var out = ["السلام عليكم 👋", "أبي أطلب من brew.3d:", ""];
    cart.forEach(function (it, i) { out.push(lineText(it, BY_SLUG[it.slug], i + 1)); });
    var t = cartTotal();
    out.push("");
    if (t !== null) out.push("الإجمالي: " + fmtPrice(t));
    out.push("أرجو تأكيد السعر والتوصيل. شكراً" + sourceLine());
    return out.join("\n");
  }
  function customMsg(ref) {
    var s = "السلام عليكم 👋\nأبي أطلب تصميم خاص من brew.3d.";
    if (ref) s += "\nعجبتني قطعة «" + ref + "» وأبي مثلها.";
    s += "\n\nالفكرة / الشعار / الاسم:\n(اكتب هنا وأرسل صورة الشعار إن وجدت)\n\nالكمية التقريبية: " + sourceLine();
    return s;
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
    var body = $("#mBody"); body.textContent = "";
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
      el("button", { class: "btn wa block", type: "button", id: "waOrder", text: "اطلب عبر واتساب", onclick: function () {
        var it = build(); if (it) sendWhatsApp(orderOne(it)); } }),
      el("button", { class: "btn ghost block", type: "button", id: "addCart", text: "أضف إلى السلة", onclick: function () {
        var it = build(); if (!it) return; addToCart(it); toast("انضافت للسلة ✓"); } })
    ]));
    info.appendChild(el("p", { class: "fine", text: "السعر والتوصيل نتفق عليهم في واتساب. ما فيه دفع في الموقع." }));

    body.appendChild(el("div", { class: "m-img" }, [img(p.image, p.name, false)]));
    body.appendChild(info);
    history.replaceState(null, "", "#p=" + p.slug);
    openOverlay("#modal");
    $("#modal .sheet").scrollTop = 0;
  }
  function openCustom(slug) {
    var c = DATA.custom.filter(function (x) { return x.slug === slug; })[0]; if (!c) return;
    var body = $("#mBody"); body.textContent = "";
    var info = el("div", { class: "m-info" }, [
      el("h2", { id: "mTitle", text: c.name }),
      el("div", {}, [el("span", { class: "tag", text: "نموذج من أعمالنا — للعرض فقط وليس للبيع" })]),
      el("p", { class: "desc", text: c.description }),
      el("p", { class: "desc", text: "تبي قطعة مثلها بشعارك أو اسمك؟ أرسل لنا فكرتك ونرد عليك بالتفاصيل والسعر." }),
      el("div", { class: "actions" }, [
        el("button", { class: "btn wa block", type: "button", id: "customOrder", text: "اطلب تصميمك", onclick: function () { sendWhatsApp(customMsg(c.name)); } })
      ])
    ]);
    body.appendChild(el("div", { class: "m-img" }, [img(c.image, c.name, false)]));
    body.appendChild(info);
    openOverlay("#modal");
    $("#modal .sheet").scrollTop = 0;
  }

  /* ---------- Cart drawer ---------- */
  function renderCart() {
    var b = $("#cartBody"), f = $("#cartFoot"); b.textContent = ""; f.textContent = "";
    if (!cart.length) {
      b.appendChild(el("div", { class: "empty-cart" }, [el("img", { src: "img/logo.png", alt: "" }), el("p", { text: "السلة فاضية. أضف قطعك المفضلة وأرسلها مرة وحدة عبر واتساب." })]));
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
    var t = cartTotal();
    f.appendChild(el("div", { class: "total" }, [el("span", { text: "الإجمالي" }), el("span", { text: t === null ? "السعر عند الطلب" : fmtPrice(t) })]));
    f.appendChild(el("button", { class: "btn wa block", type: "button", id: "cartSend", text: "أرسل الطلب عبر واتساب", onclick: function () { sendWhatsApp(orderCart()); } }));
    f.appendChild(el("button", { class: "link", type: "button", text: "إفراغ السلة", onclick: function () { cart = []; saveCart(); renderCart(); } }));
  }

  /* ---------- Init ---------- */
  function init(data) {
    DATA = data;
    DATA.stock.concat(DATA.custom).forEach(function (p) { BY_SLUG[p.slug] = p; });
    // الأسعار من JSON فقط للمنتجات المباعة
    loadCart(); updateBadge();
    renderFilters(); renderGrid(); renderGallery();
    $("#year").textContent = new Date().getFullYear();
    if (waReady()) { var w = $("#footWa"); w.href = "https://wa.me/" + CFG.whatsappNumber; w.hidden = false; }
    $("#cartBtn").addEventListener("click", function () { renderCart(); openOverlay("#cart"); });
    $("#customCta").addEventListener("click", function () { sendWhatsApp(customMsg("")); });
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
