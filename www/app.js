/* CableBox - a 2010s cable/satellite box emulator for Fire TV (or any browser). */
(function () {
  "use strict";

  // ------------------------------------------------------------------ storage
  var PREFIX = "cablebox.";
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem(PREFIX + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem(PREFIX + k, JSON.stringify(v)); } catch (e) {} }
  };

  var STYLES = {
    sat: {
      name: "Blue Satellite", sub: "DirecTV-style · early 2010s HD guide", brand: "SATELLITE HD",
      boot: "SATELLITE HD", bootSub: "Welcome! Your receiver is starting up.",
      steps: ["Checking satellite signal...", "Downloading guide data...", "Almost ready..."],
      sigTitle: "Searching for satellite signal...", sigSub: "This channel is not available right now. Try another channel."
    },
    cable: {
      name: "Digital Cable", sub: "Comcast X1-style · mid 2010s", brand: "DIGITAL CABLE",
      boot: "D I G I T A L", bootSub: "Getting things ready for you",
      steps: ["Connecting...", "Loading your guide...", "Almost there..."],
      sigTitle: "This channel is temporarily unavailable", sigSub: "We're working to restore it. Please try another channel."
    },
    dish: {
      name: "DISH", sub: "Hopper-era menus & guide · 2014–2019", brand: "DISH", logo: "img/dish-logo.webp",
      boot: "DISH", bootSub: "Your receiver is acquiring satellite information",
      steps: ["Acquiring satellite signal...", "Downloading program guide...", "Starting live TV..."],
      sigTitle: "Acquiring signal", sigSub: "Signal for this channel is unavailable. Press CH+ / CH- to change channels.",
      guideSlots: 5, guideRows: 8, tileMenu: true
    }
  };
  // where the video goes (in 1280x720 stage pixels) when it shrinks to a mini-TV
  var PIP = {
    sat: { guide: [866, 26, 384, 216] },
    cable: { guide: [30, 26, 384, 216] },
    dish: { guide: [964, 74, 304, 171], menu: [470, 34, 340, 191] }
  };
  function logoHtml(st, cls) { return st.logo ? '<img class="' + (cls || "logo-img") + '" src="' + st.logo + '" alt="">' : esc(st.brand); }

  // ------------------------------------------------------------------ state
  var savedStyle = store.get("style", null);
  if (savedStyle === "hopper") savedStyle = "dish";   // the old "Satellite DVR" style became DISH
  var S = {
    style: savedStyle,
    effect: store.get("effect", "interrupt"),
    user: normalizeChannels(store.get("channels", null) || window.DEFAULT_CHANNELS || []),   // your own channels
    channels: [],           // your channels + free live channels, in channel-number order
    freeSel: store.get("freeSel", "both"),
    idx: 0, prevIdx: 0,
    mode: "watch",          // watch | guide | menu | picker | editor | boot
    tuneGen: 0,
    videoMode: store.get("videoMode", "auto")   // auto | sd | hd  (see Menu > Video Mode)
  };
  // the old "fuzzy static" choice now shows the Signal Loss screen instead (asked for in v1.7)
  if (S.effect === "static" && !store.get("effectV2", false)) { S.effect = "signal"; store.set("effect", "signal"); }
  store.set("effectV2", true);
  // v1.9: the "Channels Interrupted" message box replaces the Signal Loss screen as the default
  if (S.effect === "signal" && !store.get("effectV3", false)) { S.effect = "interrupt"; store.set("effect", "interrupt"); }
  store.set("effectV3", true);
  var EFFECTS = { interrupt: "Interrupted Message", signal: "Signal Loss Screen", digital: "Digital (Black)", static: "Analog Static" };
  if (!EFFECTS[S.effect]) S.effect = "interrupt";
  function msgEffect() { return S.effect === "signal" || S.effect === "interrupt"; }
  var VIDEO_MODES = { auto: "Auto (HD)", sd: "SD (backup)", hd: "HD" };
  if (!VIDEO_MODES[S.videoMode]) S.videoMode = "auto";
  // Older Fire Sticks (Fire OS 5) decode YouTube's streamed video but never show it, so on those we ask
  // YouTube for a plain SD video file instead (the Fire TV app adds that to the YouTube player page).
  function useHost() { return !!(window.AndroidTV && AndroidTV.ytLoad) && S.videoMode !== "sd"; }
  function useSD() {
    if (useHost()) return false;
    if (S.videoMode === "sd") return true;
    if (S.videoMode === "hd") return false;
    return !!(window.AndroidTV && AndroidTV.sdk && AndroidTV.sdk() < 25);
  }
  var durations = store.get("durations", {});
  var titles = store.get("titles", {});

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var el = {
    stage: $("#stage"), player: $("#player"), h5: $("#h5"), stat: $("#static"), cover: $("#cover"),
    signal: $("#signal"), num: $("#numentry"), banner: $("#banner"), guide: $("#guide"),
    menu: $("#menu"), picker: $("#picker"), editor: $("#editor"), boot: $("#boot"), toast: $("#toast"), stats: $("#stats")
  };

  // ------------------------------------------------------------------ helpers
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function now() { return Date.now() / 1000; }
  function fmtTime(t, ampm) {
    var d = new Date(t * 1000), h = d.getHours(), m = d.getMinutes();
    var s = ((h % 12) || 12) + ":" + (m < 10 ? "0" : "") + m;
    return ampm === false ? s : s + (h < 12 ? "a" : "p");
  }
  function parseYouTubeId(s) {
    s = String(s || "").trim();
    var m = s.match(/(?:v=|youtu\.be\/|embed\/|shorts\/|live\/)([A-Za-z0-9_-]{11})/);
    if (m) return m[1];
    if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
    return null;
  }
  function parseListId(s) {
    s = String(s || "").trim();
    var m = s.match(/[?&]list=([A-Za-z0-9_-]+)/);
    if (m) return m[1];
    m = s.match(/channel\/(UC[A-Za-z0-9_-]{22})/);
    if (m) return "UU" + m[1].slice(2);
    if (/^UC[A-Za-z0-9_-]{22}$/.test(s)) return "UU" + s.slice(2);
    return s;
  }
  function parseChannelId(s) {
    s = String(s || "").trim();
    var m = s.match(/(UC[A-Za-z0-9_-]{22})/);
    return m ? m[1] : s;
  }

  function normalizeChannels(list) {
    var out = [];
    (list || []).forEach(function (c) {
      if (!c) return;
      var ch = {
        num: parseInt(c.num, 10) || 0, call: String(c.call || "").toUpperCase().slice(0, 6) || "CH",
        name: c.name || "Channel", type: c.type || "videos", block: c.block || "",
        list: c.list || "", channel: c.channel || "", videos: []
      };
      if (ch.type === "videos" || ch.type === "mp4") {
        (c.videos || []).forEach(function (v) {
          if (typeof v === "string") v = ch.type === "mp4" ? { url: v } : { id: v };
          var it = { title: v.title || "", dur: +v.dur || 0 };
          if (ch.type === "mp4") { it.url = v.url || v.id; if (!it.url) return; }
          else { it.id = parseYouTubeId(v.id || v.url); if (!it.id) return; }
          ch.videos.push(it);
        });
      }
      out.push(ch);
    });
    out.sort(function (a, b) { return a.num - b.num; });
    return out;
  }
  function saveChannels() { store.set("channels", S.user); rebuildChannels(); }

  // ------------------------------------------------------------------ free live channels (Pluto TV, Samsung TV Plus)
  // The Fire TV app downloads the channel lists and their real TV schedules; they play in Android's own video player.
  var FREE_SEL = { both: "Pluto TV + Samsung TV Plus", pluto: "Pluto TV only", samsung: "Samsung TV Plus only", off: "Off" };
  if (!FREE_SEL[S.freeSel]) S.freeSel = "both";
  var free = [], freeInfo = "";
  function hasFree() { return !!(window.AndroidTV && AndroidTV.freeChannels); }
  function callSign(n) {
    var w = n.replace(/^Pluto TV\s*/i, "").replace(/[^A-Za-z0-9 ]/g, " ").trim().split(/\s+/).filter(Boolean);
    if (!w.length) return "FREE";
    if (w.length === 1) return w[0].slice(0, 4).toUpperCase();
    if (/^[A-Z0-9]{2,4}$/.test(w[0])) return (w[0] + w[1].charAt(0)).slice(0, 5).toUpperCase();
    return w.map(function (x) { return x.charAt(0); }).join("").slice(0, 4).toUpperCase();
  }
  function buildFree() {
    free = []; freeInfo = "";
    if (!hasFree()) return;
    var d = null; try { d = JSON.parse(AndroidTV.freeChannels() || "null"); } catch (e) {}
    if (!d || !d.lists) { freeInfo = "not downloaded yet"; return; }
    d.lists.forEach(function (l) {
      freeInfo += (freeInfo ? ", " : "") + l.src + " " + l.ch.length;
      if (S.freeSel !== "both" && S.freeSel !== l.key) return;
      l.ch.forEach(function (c, i) {
        free.push({ num: l.base + i, call: callSign(c.name), name: c.name, type: "iptv", url: c.url, logo: c.logo, src: l.src,
          progs: (c.p || []).map(function (p) { return { title: p[2], start: p[0], end: p[1] }; }) });
      });
    });
    freeInfo += " (updated " + fmtTime(d.t) + ")";
  }
  // returns true if the channel being watched is no longer in the list
  function rebuildChannels() {
    var cur = S.channels[S.idx], num = cur ? cur.num : null, mine = {};
    S.user.forEach(function (c) { mine[c.num] = 1; });
    S.channels = S.user.concat(free.filter(function (c) { return !mine[c.num]; }));
    S.channels.sort(function (x, y) { return x.num - y.num; });
    var i = S.channels.findIndex(function (c) { return c.num === num; });
    if (S.prevIdx >= S.channels.length) S.prevIdx = 0;
    if (i >= 0) { S.idx = i; return false; }
    S.idx = Math.min(S.idx, Math.max(0, S.channels.length - 1));
    return num != null;
  }
  window.onFreeChannels = function () {
    var had = free.length;
    buildFree(); rebuildChannels();
    if (S.mode === "guide") renderGuide();
    if (!had && free.length) toast(free.length + " free channels added - channel 1000 and up");
  };

  // ------------------------------------------------------------------ schedule
  function itemKey(it) { return it.id || it.url; }
  function itemDur(it) { return durations[itemKey(it)] || it.dur || 300; }
  function itemTitle(it) { return it.title || titles[itemKey(it)] || "Untitled Program"; }

  // where a "videos"/"mp4" channel is in its loop at time t
  function scheduleAt(ch, t) {
    var items = ch.videos; if (!items || !items.length) return null;
    var total = 0, i; for (i = 0; i < items.length; i++) total += itemDur(items[i]);
    var p = ((t + ch.num * 7919) % total + total) % total;
    for (i = 0; i < items.length; i++) { var d = itemDur(items[i]); if (p < d) break; p -= d; }
    if (i >= items.length) { i = 0; p = 0; }
    return { i: i, offset: p, start: t - p, end: t - p + itemDur(items[i]) };
  }
  function programsBetween(ch, t0, t1) {
    if (ch.type === "iptv") {
      var ps = ch.progs.filter(function (p) { return p.end > t0 && p.start < t1; });
      return ps.length ? ps : [{ title: ch.name, start: Math.floor(t0 / 1800) * 1800, end: t1 + 3600 }];
    }
    if (ch.type === "live") return [{ title: "LIVE: " + ch.name, start: t0 - 3600, end: t1 + 3600, live: true }];
    if (ch.type === "playlist") return [{ title: ch.block || (ch.name + " Marathon"), start: Math.floor(t0 / 3600) * 3600, end: Math.floor(t0 / 3600) * 3600 + 7200 * 4 }];
    var s = scheduleAt(ch, t0); if (!s) return [{ title: "No programming", start: t0, end: t1 }];
    var out = [], i = s.i, start = s.start, guard = 0;
    while (start < t1 && guard++ < 400) {
      var it = ch.videos[i], d = itemDur(it);
      out.push({ title: itemTitle(it), start: start, end: start + d, i: i });
      start += d; i = (i + 1) % ch.videos.length;
    }
    // merge runs of short programs into one "block" like a real guide listing
    var merged = [];
    out.forEach(function (p) {
      var short = p.end - p.start < 900, last = merged[merged.length - 1];
      if (short && last && last.block) { last.end = p.end; return; }
      if (short) merged.push({ title: ch.block || ch.name, start: p.start, end: p.end, block: true });
      else merged.push(p);
    });
    return merged;
  }
  function currentProgram(ch) {
    var t = now();
    if (ch.type === "iptv") {
      for (var k = 0; k < ch.progs.length; k++) if (ch.progs[k].start <= t && ch.progs[k].end > t) return ch.progs[k];
      return { title: ch.name, start: Math.floor(t / 1800) * 1800, end: Math.floor(t / 1800) * 1800 + 1800 };
    }
    if (ch.type === "live") return { title: S.liveTitle && S.liveTitleFor === ch ? S.liveTitle : "LIVE: " + ch.name, start: Math.floor(t / 1800) * 1800, end: Math.floor(t / 1800) * 1800 + 1800, live: true };
    if (ch.type === "playlist") return { title: S.listTitle && S.listTitleFor === ch ? S.listTitle : ch.name, start: Math.floor(t / 1800) * 1800, end: Math.floor(t / 1800) * 1800 + 1800 };
    if (S.playing && S.playing.ch === ch) { var it = ch.videos[S.playing.i]; return { title: itemTitle(it), start: S.playing.start, end: S.playing.start + itemDur(it) }; }
    var s = scheduleAt(ch, t); if (!s) return { title: "No programming", start: t, end: t + 1800 };
    return { title: itemTitle(ch.videos[s.i]), start: s.start, end: s.end };
  }

  // ------------------------------------------------------------------ scaling
  var view = { sc: 1, x: 0, y: 0 };
  function fit() {
    var sc = Math.min(window.innerWidth / 1280, window.innerHeight / 720);
    view = { sc: sc, x: (window.innerWidth - 1280 * sc) / 2, y: (window.innerHeight - 720 * sc) / 2 };
    el.stage.style.transform = "translate(" + view.x + "px," + view.y + "px) scale(" + sc + ")";
    placePlayer();
  }
  // The video is positioned in real screen pixels (never inside a CSS transform).
  // where: null = full screen, or "guide" / "menu" for the mini-TV spot of the current style.
  function setPip(where) { S.pip = where || null; placePlayer(); }
  function placePlayer() {
    var r = S.pip && PIP[S.style] && PIP[S.style][S.pip];
    var box = r || [0, 0, 1280, 720];
    var p = el.player.style;
    p.left = Math.round(view.x + box[0] * view.sc) + "px";
    p.top = Math.round(view.y + box[1] * view.sc) + "px";
    p.width = Math.round(box[2] * view.sc) + "px";
    p.height = Math.round(box[3] * view.sc) + "px";
    el.player.classList.toggle("pip", !!r);
    // Android's own player (free channels): behind the page full screen, or in front of it as the mini-TV
    if (nat.on || host.on) AndroidTV.nrect(parseInt(p.left, 10), parseInt(p.top, 10), r ? parseInt(p.width, 10) : 0, parseInt(p.height, 10), !!r);
  }
  var nat = { on: false, playing: false, last: null };
  window.onNative = function (s) {
    nat.last = s;
    if (!nat.on) return;
    nat.playing = s.st === "playing";
    if (s.st === "playing") { endCover(); hide(el.signal); refreshBanner(); }
    else if (s.st === "error" || s.st === "ended") showSignal();
  };
  window.addEventListener("resize", fit);

  // ------------------------------------------------------------------ player
  var yt = null, ytApiReady = false, ytKind = null, pendingTune = false, coverTimer = null, tuneTimer = null;
  var liveCache = {}, liveWaiters = {};
  window.onLiveResolved = function (cid, vid) { var f = liveWaiters[cid]; delete liveWaiters[cid]; if (f) f(vid || null); };
  window.onYouTubeIframeAPIReady = function () { ytApiReady = true; if (pendingTune) { pendingTune = false; loadChannel(); } };

  // ---- HD YouTube player: runs as its own page in the Fire TV app, controlled from here.
  // Acts like a YT.Player so the rest of the app doesn't need to know the difference.
  var host = { on: false, p: null };
  function HostPlayer(url, opts, gen) {
    this.opts = opts; this.gen = gen; this.s = { st: -1, t: 0, dur: 0, at: Date.now() };
    host.on = true; host.p = this;
    AndroidTV.ytLoad(url); placePlayer();
  }
  HostPlayer.prototype = {
    call: function (m, a) { if (host.p === this) AndroidTV.ytCall(m, JSON.stringify(a || [])); },
    playVideo: function () { this.call("playVideo"); }, pauseVideo: function () { this.call("pauseVideo"); },
    stopVideo: function () { this.call("stopVideo"); }, mute: function () { this.call("mute"); }, unMute: function () { this.call("unMute"); },
    seekTo: function (t, k) { this.call("seekTo", [t, k !== false]); },
    loadVideoById: function (o) { this.s.st = 3; this.s.vid = o && o.videoId; this.call("loadVideoById", [o]); },
    nextVideo: function () { this.call("nextVideo"); }, playVideoAt: function (i) { this.call("playVideoAt", [i]); },
    getPlayerState: function () { return this.s.st; },
    getCurrentTime: function () { return (this.s.t || 0) + (this.s.st === 1 ? (Date.now() - this.s.at) / 1000 : 0); },
    getDuration: function () { return this.s.dur || 0; },
    getVideoData: function () { return { video_id: this.s.vid, title: this.s.title }; },
    getPlaylist: function () { return this.s.pl ? new Array(this.s.pl) : null; },
    destroy: function () { if (host.p === this) { host.p = null; host.on = false; AndroidTV.ytStop(); } }
  };
  window.onYtHost = function (m) {
    var p = host.p; if (!p) return;
    var mine = p.gen === S.tuneGen;
    if (m.ready) { if (mine) { if (p.opts.onReady) p.opts.onReady(p); else p.playVideo(); } return; }
    if (m.err !== undefined) { if (mine) onYTError(m.err); return; }
    var old = p.s.st; m.at = Date.now(); p.s = m;
    if (mine && m.st !== old) onYTState(m.st);
  };
  function qs(o) { return Object.keys(o).map(function (k) { return encodeURIComponent(k) + "=" + encodeURIComponent(o[k]); }).join("&"); }

  function destroyYT() {
    if (yt) { try { yt.destroy(); } catch (e) {} yt = null; }
    var holder = $("#yt"); if (!holder) { holder = document.createElement("div"); holder.id = "yt"; el.player.insertBefore(holder, el.h5); }
    ytKind = null;
  }
  function stopAll() {
    if (nat.on) { nat.on = false; nat.playing = false; AndroidTV.nstop(); }
    try { el.h5.pause(); el.h5.removeAttribute("src"); el.h5.load(); } catch (e) {}
    if (yt && yt.stopVideo) { try { yt.stopVideo(); } catch (e) {} }
  }
  function makeYT(kind, opts, gen) {
    destroyYT();
    var vars = { autoplay: 1, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3, modestbranding: 1, rel: 0, playsinline: 1, cc_load_policy: 0, origin: location.origin };
    for (var k in opts.vars || {}) vars[k] = opts.vars[k];
    if (kind !== "live" && useSD()) vars.cbsd = 1;   // live streams only exist as streamed video
    ytKind = kind;
    if (useHost()) {
      delete vars.origin; if (vars.start == null) delete vars.start;
      yt = new HostPlayer("https://www.youtube.com/embed/" + encodeURIComponent(opts.videoId) + "?" + qs(vars), opts, gen);
      return;
    }
    yt = new YT.Player("yt", {
      width: "100%", height: "100%", videoId: opts.videoId, playerVars: vars,
      events: {
        onReady: function (e) { if (gen !== S.tuneGen) return; if (opts.onReady) opts.onReady(e.target); else e.target.playVideo(); },
        onStateChange: function (e) { if (gen === S.tuneGen) onYTState(e.data); },
        onError: function (e) { if (gen === S.tuneGen) onYTError(e.data); }
      }
    });
  }

  function tuneTo(i, opts) {
    opts = opts || {};
    if (!S.channels.length) return;
    i = (i + S.channels.length) % S.channels.length;
    if (i !== S.idx) S.prevIdx = S.idx;
    S.idx = i; S.tuneGen++; S.playing = null; S.liveTitle = null; S.listTitle = null;
    store.set("lastChannel", S.channels[i].num);
    hide(el.signal);
    if (!S.pip) startCover();
    if (S.mode === "watch") showBanner();
    clearTimeout(tuneTimer);
    // short delay so quick channel surfing doesn't load every channel (just like a real box)
    tuneTimer = setTimeout(loadChannel, opts.immediate ? 0 : 450);
  }

  function loadChannel() {
    var ch = S.channels[S.idx], gen = S.tuneGen;
    if (!ch) return;
    stopAll(); relay.src = null;
    el.player.classList.toggle("mp4", ch.type === "mp4");
    if (ch.type === "mp4") { destroyYT(); return playMp4(ch, gen); }
    if (ch.type === "iptv") {
      destroyYT(); el.player.classList.remove("mp4");
      nat.on = true; nat.playing = false; AndroidTV.nplay(ch.url); placePlayer();
      return;
    }
    if (!ytApiReady || !window.YT || !YT.Player) { pendingTune = true; return; }

    if (ch.type === "live") {
      var direct = parseYouTubeId(ch.channel), cid = parseChannelId(ch.channel), cached = liveCache[cid];
      if (direct) makeYT("live", { videoId: direct }, gen);
      else if (cached && now() - cached.t < 600) makeYT("live", { videoId: cached.v }, gen);
      else if (window.AndroidTV && AndroidTV.resolveLive) {
        // the Fire TV app looks up which video the channel is streaming live right now
        liveWaiters[cid] = function (vid) {
          if (gen !== S.tuneGen) return;
          if (!vid) return showSignal();
          liveCache[cid] = { v: vid, t: now() };
          makeYT("live", { videoId: vid }, gen);
        };
        AndroidTV.resolveLive(cid);
      } else makeYT("live", { videoId: "live_stream", vars: { channel: cid } }, gen);
    } else if (ch.type === "playlist") {
      var list = parseListId(ch.list), slot = Math.floor(now() / 1800) + ch.num;
      S.listSlot = slot; S.listFixed = false;
      makeYT("list", { videoId: "videoseries", vars: { listType: "playlist", list: list, index: slot % 20, start: Math.floor((now() % 1800) / 3) } }, gen);
    } else {
      var s = scheduleAt(ch, now());
      if (!s) return showSignal();
      playVideoItem(ch, s.i, s.offset, s.start, gen);
    }
  }

  function playVideoItem(ch, i, offset, start, gen) {
    var it = ch.videos[i];
    S.playing = { ch: ch, i: i, start: start, offset: offset, learned: false };
    if (yt && ytKind === "video" && yt.loadVideoById) {
      try { yt.loadVideoById({ videoId: it.id, startSeconds: Math.floor(offset) }); return; } catch (e) {}
    }
    makeYT("video", { videoId: it.id, vars: { start: Math.floor(offset) } }, gen);
  }
  function playNext() {
    var ch = S.channels[S.idx]; if (!S.playing || S.playing.ch !== ch) return loadChannel();
    var i = (S.playing.i + 1) % ch.videos.length;
    if (ch.type === "mp4") { S.playing = { ch: ch, i: i, start: now(), offset: 0 }; return startMp4(ch.videos[i], 0, S.tuneGen); }
    playVideoItem(ch, i, 0, now(), S.tuneGen);
  }

  function onYTState(st) {
    if (st === 1) { // playing
      endCover(); hide(el.signal);
      var ch = S.channels[S.idx], data = {};
      try { data = yt.getVideoData() || {}; } catch (e) {}
      if (ytKind === "video" && S.playing && !S.playing.learned) {
        S.playing.learned = true;
        var it = ch.videos[S.playing.i], key = itemKey(it), d = yt.getDuration();
        if (d > 0 && Math.abs(d - itemDur(it)) > 2) { durations[key] = d; store.set("durations", durations); }
        if (data.title && !it.title && titles[key] !== data.title) { titles[key] = data.title; store.set("titles", titles); }
        if (d > 0 && S.playing.offset > d) { yt.seekTo(S.playing.offset % d, true); }
      } else if (ytKind === "live") { S.liveTitle = data.title; S.liveTitleFor = ch; }
      else if (ytKind === "list") {
        S.listTitle = data.title; S.listTitleFor = ch;
        try { var pl = yt.getPlaylist(); if (pl && pl.length && S.listSlot % 20 >= pl.length && !S.listFixed) { S.listFixed = true; yt.playVideoAt(S.listSlot % pl.length); } } catch (e) {}
      }
      refreshBanner();
    } else if (st === 0) { // ended
      if (ytKind === "video") playNext();
      else if (ytKind === "live") showSignal();
    }
  }
  function onYTError() {
    var ch = S.channels[S.idx];
    if (ytKind === "video" && ch.videos.length > 1) { setTimeout(playNext, 800); return; }
    showSignal();
  }

  function playMp4(ch, gen) {
    var s = scheduleAt(ch, now()); if (!s) return showSignal();
    S.playing = { ch: ch, i: s.i, start: s.start, offset: s.offset };
    startMp4(ch.videos[s.i], s.offset, gen);
  }
  function startMp4(it, offset, gen) {
    var v = el.h5;
    v.onloadedmetadata = function () {
      if (gen !== S.tuneGen) return;
      if (v.duration && isFinite(v.duration)) {
        if (Math.abs(v.duration - itemDur(it)) > 2) { durations[itemKey(it)] = v.duration; store.set("durations", durations); }
        v.currentTime = offset % v.duration;
      }
    };
    v.onplaying = function () { if (gen === S.tuneGen) { endCover(); hide(el.signal); refreshBanner(); } };
    v.onended = function () { if (gen === S.tuneGen) playNext(); };
    v.onerror = function () { if (gen === S.tuneGen) showSignal(); };
    v.src = it.url; v.play().catch(function () {});
  }

  // ------------------------------------------------------------------ channel-change effects
  var staticRAF = null;
  function startCover() {
    clearTimeout(coverTimer);
    if (S.effect === "static") { el.stat.style.display = "block"; el.cover.style.display = "none"; runStatic(); }
    else if (msgEffect()) { el.cover.style.display = "block"; el.stat.style.display = "none"; showLoss(); lossCover = true; }
    else { el.cover.style.display = "block"; el.stat.style.display = "none"; }
    coverTimer = setTimeout(function () { endCover(); if (!isPlaying()) showSignal(); }, 12000);
  }
  var lossCover = false;
  function endCover() {
    clearTimeout(coverTimer);
    if (lossCover) { lossCover = false; hide(el.signal); }
    el.cover.style.display = "none"; el.stat.style.display = "none";
    if (staticRAF) { cancelAnimationFrame(staticRAF); staticRAF = null; }
  }
  function runStatic() {
    var c = el.stat.getContext("2d"), img = c.createImageData(320, 180), d = img.data;
    (function frame() {
      for (var i = 0; i < d.length; i += 4) { var v = Math.random() * 255 | 0; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
      c.putImageData(img, 0, 0);
      staticRAF = requestAnimationFrame(frame);
    })();
  }
  function isPlaying() {
    var ch = S.channels[S.idx];
    if (ch && ch.type === "iptv") return nat.playing;
    if (ch && ch.type === "mp4") return !el.h5.paused;
    if (relay.src) return !el.h5.paused;
    try { return yt && yt.getPlayerState && yt.getPlayerState() === 1; } catch (e) { return false; }
  }
  function showSignal() {
    endCover();
    var st = STYLES[S.style] || STYLES.sat;
    if (msgEffect()) return showLoss();
    el.signal.classList.remove("loss", "intr");
    $(".sig-title").textContent = st.sigTitle; $(".sig-sub").textContent = st.sigSub;
    if (!S.pip) show(el.signal);
  }
  // "Signal Loss" screen, in the style of a 2010s satellite receiver error screen
  function showLoss() {
    var st = STYLES[S.style] || STYLES.sat, l = $("#loss");
    if (l.dataset.style !== S.style) {
      $(".ls-logo", l).innerHTML = logoHtml(st);
      $(".ls-title", l).textContent = "015 - " + (S.style === "dish" ? "DISH " : "") + "Signal Loss";
      l.dataset.style = S.style;
    }
    $(".ls-clock", l).textContent = fmtTime(now());
    el.signal.classList.remove("loss", "intr");
    el.signal.classList.add(S.effect === "interrupt" ? "intr" : "loss");
    if (!S.pip) show(el.signal);
  }
  setInterval(function () { if (el.signal.classList.contains("loss") && !el.signal.classList.contains("hidden")) $(".ls-clock").textContent = fmtTime(now()); }, 5000);

  // ------------------------------------------------------------------ corner logo (shown the whole time you're watching)
  var bug = $("#bug");
  setInterval(function () {
    var st = STYLES[S.style] || STYLES.sat;
    if (bug.dataset.style !== S.style) { bug.innerHTML = logoHtml(st); bug.dataset.style = S.style; }
    var on = S.mode === "watch" && !S.pip && el.signal.classList.contains("hidden");
    bug.classList.toggle("hidden", !on);
  }, 300);

  // ------------------------------------------------------------------ banner
  var bannerTimer = null;
  function showBanner(ms) {
    refreshBanner(); show(el.banner);
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(function () { hide(el.banner); }, ms || 5000);
  }
  function refreshBanner() {
    var ch = S.channels[S.idx]; if (!ch) return;
    var p = currentProgram(ch), t = now(), st = STYLES[S.style] || STYLES.sat;
    $(".b-num").textContent = ch.num;
    $(".b-call").textContent = ch.call;
    $(".b-name").textContent = ch.name;
    $(".b-title").textContent = p.title;
    $(".b-time").textContent = p.live ? "LIVE" : fmtTime(p.start) + " – " + fmtTime(p.end);
    var pct = Math.max(0, Math.min(100, (t - p.start) / (p.end - p.start) * 100));
    $(".b-prog-fill").style.width = pct + "%";
    $(".b-clock").textContent = fmtTime(t);
    var b = $(".b-brand");
    if (b.dataset.style !== S.style) { b.innerHTML = logoHtml(st); b.dataset.style = S.style; }
  }
  setInterval(function () { if (!el.banner.classList.contains("hidden")) refreshBanner(); }, 1000);

  // ------------------------------------------------------------------ number entry (keyboards / remotes with digits)
  var numBuf = "", numTimer = null;
  function digit(d) {
    numBuf = (numBuf + d).slice(-4); el.num.textContent = numBuf; show(el.num);
    clearTimeout(numTimer);
    numTimer = setTimeout(function () {
      hide(el.num);
      var n = parseInt(numBuf, 10); numBuf = "";
      var i = S.channels.findIndex(function (c) { return c.num === n; });
      if (i >= 0) { if (S.mode === "guide") closeGuide(); tuneTo(i); } else toast("Channel " + n + " is not available");
    }, 1500);
  }

  // ------------------------------------------------------------------ guide
  var G = { row: 0, top: 0, shift: 0 };
  var GW = 5400, ROWS = 7;
  var DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  function guideDims() {
    var st = STYLES[S.style] || STYLES.sat;
    GW = (st.guideSlots || 3) * 1800; ROWS = st.guideRows || 7;
  }
  function openGuide() {
    S.mode = "guide"; hide(el.banner); hide(el.signal); endCover();
    G.row = S.idx; G.shift = 0;
    var st = STYLES[S.style] || STYLES.sat;
    $(".g-logo").innerHTML = st.logo ? logoHtml(st) : "";
    setPip("guide");
    show(el.guide); renderGuide();
  }
  function closeGuide() {
    hide(el.guide); setPip(null); S.mode = "watch";
    if (!isPlaying()) startCover();
  }
  function renderGuide() {
    guideDims();
    var st = STYLES[S.style] || STYLES.sat, t = now(), slots = GW / 1800;
    var ws = Math.floor(t / 1800) * 1800 + G.shift * 1800, we = ws + GW;
    if (G.row < G.top) G.top = G.row;
    if (G.row >= G.top + ROWS) G.top = G.row - ROWS + 1;
    var d = new Date(ws * 1000), today = new Date().toDateString() === d.toDateString();
    var dayLabel = st.logo && today ? "TODAY" : DAYS[d.getDay()] + " " + (d.getMonth() + 1) + "/" + d.getDate();
    var head = '<div class="gh-day">' + dayLabel + '</div><div class="gh-times">';
    for (var k = 0; k < slots; k++) head += '<div class="gh-t" style="left:' + (k / slots * 100) + '%">' + fmtTime(ws + k * 1800) + "</div>";
    $(".g-head").innerHTML = head + "</div>";

    var focusT = G.shift > 0 ? ws : t, rows = "", sel = null;
    for (var r = G.top; r < Math.min(S.channels.length, G.top + ROWS); r++) {
      var ch = S.channels[r], progs = programsBetween(ch, ws, we), cells = "";
      progs.forEach(function (p) {
        var a = Math.max(p.start, ws), b = Math.min(p.end, we); if (b <= a) return;
        var isSel = r === G.row && p.start <= focusT && p.end > focusT;
        if (isSel) sel = { p: p, ch: ch };
        cells += '<div class="g-p' + (isSel ? " sel" : "") + (p.start < ws && !p.live ? " cont-l" : "") + '" style="left:' + ((a - ws) / GW * 100) + "%;width:" + ((b - a) / GW * 100) + '%"><span>' + esc(p.title) + "</span></div>";
      });
      if (G.shift === 0) cells += '<div class="g-now" style="left:' + ((t - ws) / GW * 100) + '%"></div>';
      rows += '<div class="g-row' + (r === G.row ? " focus" : "") + '"><div class="g-ch"><span class="gc-logo">' + (ch.logo ? '<img src="' + esc(ch.logo) + '" alt="">' : esc(ch.call)) +
        '</span><span class="gc-meta"><span class="gc-num">' + ch.num + '</span><span class="gc-call">' + esc(ch.call) + '</span><span class="gc-hd">HD</span></span></div><div class="g-progs">' + cells + "</div></div>";
    }
    $(".g-rows").innerHTML = rows;
    $(".g-brand").textContent = st.brand + "  ·  GUIDE";
    var nd = new Date();
    $(".g-info-clock").textContent = DAYS[nd.getDay()] + " " + (nd.getMonth() + 1) + "/" + nd.getDate() + "  |  " + fmtTime(t);
    var fc = S.channels[G.row];
    if (sel) {
      $(".g-info-title").textContent = sel.p.title;
      $(".g-info-time").textContent = sel.p.live ? "Live now" : fmtTime(sel.p.start) + " – " + fmtTime(sel.p.end);
    } else { $(".g-info-title").textContent = fc ? fc.name : ""; $(".g-info-time").textContent = ""; }
    $(".g-info-sub").textContent = fc ? fc.name + (fc.src ? "  ·  Free on " + fc.src : "") : "";
    $(".g-info-chan").textContent = fc ? fc.num + "  " + fc.call + (st.logo ? "" : "  ·  " + fc.name) : "";
  }
  setInterval(function () { if (S.mode === "guide") renderGuide(); }, 15000);

  function guideKey(k) {
    var n = S.channels.length;
    if (k === "up") G.row = (G.row - 1 + n) % n;
    else if (k === "down") G.row = (G.row + 1) % n;
    else if (k === "chup") G.row = Math.max(0, G.row - ROWS);
    else if (k === "chdown") G.row = Math.min(n - 1, G.row + ROWS);
    else if (k === "right") G.shift = Math.min(G.shift + 1, 10);
    else if (k === "left") G.shift = Math.max(G.shift - 1, 0);
    else if (k === "enter") { var i = G.row; closeGuide(); if (i !== S.idx) tuneTo(i, { immediate: true }); else showBanner(); return; }
    else if (k === "back" || k === "guide") { closeGuide(); return; }
    else if (k === "menu") { closeGuide(); openMenu(); return; }
    renderGuide();
  }

  // ------------------------------------------------------------------ generic focus list (menus, forms)
  var F = { items: [], i: 0, root: null, onBack: null, cols: 0 };
  function setFocusList(root, onBack, startAt, cols) {
    F.root = root; F.onBack = onBack; F.cols = cols || 0;
    F.items = Array.prototype.slice.call(root.querySelectorAll(".f"));
    F.i = Math.min(startAt || 0, F.items.length - 1); paintFocus();
  }
  function paintFocus() {
    F.items.forEach(function (x, j) { x.classList.toggle("focus", j === F.i); });
    var cur = F.items[F.i]; if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: "nearest" });
  }
  function focusKey(k) {
    var cur = F.items[F.i], n = F.items.length;
    if (F.cols && (k === "up" || k === "down")) {   // tile grid: up/down jump a whole row
      var j = F.i + (k === "down" ? F.cols : -F.cols);
      if (j >= 0 && j < n) { F.i = j; paintFocus(); }
    } else if (k === "up" || k === "left") { F.i = (F.i - 1 + F.items.length) % F.items.length; paintFocus(); }
    else if (k === "down" || k === "right") { F.i = (F.i + 1) % F.items.length; paintFocus(); }
    else if (k === "enter" && cur) {
      if (cur.matches("input,textarea")) { cur.focus(); }
      else cur.click();
    } else if (k === "back" && F.onBack) F.onBack();
  }

  // ------------------------------------------------------------------ menu
  function openMenu(startAt) {
    S.mode = "menu"; hide(el.banner);
    var st = STYLES[S.style] || STYLES.sat;
    // [label, value, action, tile icon, short tile label]
    var items = [
      ["Guide", "", function () { closeMenu(); openGuide(); }, "📺", "Guide"],
      ["Cable Style", st.name, function () { closeMenu(); openPicker(); }, "🎨", "TV Style"],
      ["Channel Change", EFFECTS[S.effect], function () {
        var ks = Object.keys(EFFECTS); S.effect = ks[(ks.indexOf(S.effect) + 1) % ks.length]; store.set("effect", S.effect); openMenu(2);
      }, "⚙️", "Channel Change"],
      ["Free Channels", FREE_SEL[S.freeSel], function () {
        var ks = Object.keys(FREE_SEL); S.freeSel = ks[(ks.indexOf(S.freeSel) + 1) % ks.length]; store.set("freeSel", S.freeSel);
        buildFree(); var gone = rebuildChannels(); openMenu(menuIndex("Free Channels"));
        if (gone) tuneTo(S.idx, { immediate: true });
        if (S.freeSel !== "off" && !free.length) { toast("Downloading free channels..."); AndroidTV.loadFree(true); }
      }, "📡", "Free TV"],
      ["Edit Channels", S.user.length + " channels", function () { closeMenu(); openChannelList(); }, "✏️", "Edit Channels"],
      ["Load Channels From URL", "", function () { closeMenu(); openUrlLoader(); }, "🌐", "Load Channels"],
      ["Reset Channels to Default", "", function () {
        S.user = normalizeChannels(window.DEFAULT_CHANNELS); saveChannels(); closeMenu(); toast("Channels reset"); tuneTo(0, { immediate: true });
      }, "↩️", "Reset Channels"],
      ["Video Mode", VIDEO_MODES[S.videoMode], function () {
        var ks = Object.keys(VIDEO_MODES); setVideoMode(ks[(ks.indexOf(S.videoMode) + 1) % ks.length]); openMenu(menuIndex("Video Mode"));
      }, "🎬", "Video Mode"],
      ["Video Info", S.showStats ? "On" : "Off", function () { closeMenu(); toggleStats(); }, "ℹ️", "Video Info"],
      ["Exit Retro Dish", "", exitApp, "⏻", "Exit"]
    ];
    if (!(window.AndroidTV && AndroidTV.hdTest)) items = items.filter(function (it) { return it[0] !== "HD Test"; });
    if (!hasFree()) items = items.filter(function (it) { return it[0] !== "Free Channels"; });
    if (window.AndroidTV && AndroidTV.checkUpdate) {
      items.splice(items.length - 1, 0, ["Check for Updates", "v" + AndroidTV.version(), function () { closeMenu(); AndroidTV.checkUpdate(); }, "🔄", "Updates"]);
    }
    lastMenu = items.map(function (it) { return it[0]; });
    var p = $(".panel", el.menu), tiles = !!st.tileMenu;
    el.menu.classList.toggle("dishmenu", tiles);
    if (tiles) {
      var ch = S.channels[S.idx], prog = ch ? currentProgram(ch) : null, d = new Date();
      p.innerHTML = '<div class="dm-top">' + logoHtml(st, "dm-logo") +
        '<div class="dm-now">' + (ch ? "<b>" + ch.num + " " + esc(ch.call) + "</b><br>" + esc(prog.title) : "") + "</div></div>" +
        '<div class="dm-bar"><span>MAIN MENU</span><span class="dm-date">' + DAYS[d.getDay()] + " " + ("0" + (d.getMonth() + 1)).slice(-2) + "/" + ("0" + d.getDate()).slice(-2) + "  " + fmtTime(now()).replace(/([ap])$/, " $1m").toUpperCase() + "</span></div>" +
        '<div class="dm-panel"><div class="dm-tiles">' + items.map(function (it, j) {
          return '<div class="dm-tile f dm-c' + (j % 8) + '" data-j="' + j + '"><span class="dm-ico">' + it[3] + '</span><span class="dm-lbl">' + esc(it[4]) + "</span>" +
            (it[1] && (j === 2 || it[0] === "Video Mode" || it[0] === "Free Channels") ? '<span class="dm-val">' + esc(it[1]) + "</span>" : "") + "</div>";
        }).join("") + '</div><div class="dm-help">◀ ▶ ▲ ▼ to move · OK to select · BACK to return to live TV</div></div>';
      setPip("menu");
    } else {
      p.innerHTML = "<h1>Menu</h1>" + items.map(function (it, j) {
        return '<div class="m-item f" data-j="' + j + '"><span>' + esc(it[0]) + '</span><span class="m-val">' + esc(it[1]) + "</span></div>";
      }).join("");
    }
    Array.prototype.forEach.call(p.querySelectorAll(".f"), function (node) { node.onclick = function () { items[+node.dataset.j][2](); }; });
    show(el.menu); setFocusList(p, closeMenu, typeof startAt === "number" ? startAt : 0, tiles ? 4 : 0);
  }
  var lastMenu = [];
  function menuIndex(label) { for (var i = 0; i < lastMenu.length; i++) if (lastMenu[i] === label) return i; return 0; }
  function closeMenu() { hide(el.menu); if (S.pip === "menu") setPip(null); S.mode = "watch"; }

  // ------------------------------------------------------------------ style picker
  function openPicker(first) {
    S.mode = "picker"; hide(el.banner);
    var keys = ["sat", "cable", "dish"];
    var p = $(".panel", el.picker);
    p.innerHTML = "<h1>Choose Your TV Provider Style</h1><h2>You can change this any time from the Menu</h2><div class=\"pk-cards\">" +
      keys.map(function (k) {
        return '<div class="pk-card f ' + k + '" data-k="' + k + '"><div class="pk-mock">' + (STYLES[k].logo ? '<img class="mk-logo" src="' + STYLES[k].logo + '">' : "") + '<div class="mk-bar"></div></div><div class="pk-name">' + STYLES[k].name + '</div><div class="pk-sub">' + STYLES[k].sub + "</div></div>";
      }).join("") + '</div><div class="pk-hint">◀ ▶ to choose · OK to select</div>';
    Array.prototype.forEach.call(p.querySelectorAll(".pk-card"), function (node) {
      node.onclick = function () {
        setStyle(node.dataset.k); hide(el.picker); S.mode = "watch";
        if (first) boot(); else showBanner();
      };
    });
    show(el.picker);
    setFocusList(p, first ? null : function () { hide(el.picker); S.mode = "watch"; }, Math.max(0, keys.indexOf(S.style)));
  }
  function setStyle(k) {
    S.style = k; store.set("style", k);
    document.body.className = document.body.className.replace(/\btheme-\w+/g, "").trim() + " theme-" + k;
  }

  // ------------------------------------------------------------------ boot screen
  function boot() {
    var st = STYLES[S.style] || STYLES.sat;
    S.mode = "boot";
    el.boot.innerHTML = '<div class="bt-logo">' + (st.logo ? logoHtml(st) : esc(st.boot)) + '</div><div class="bt-sub">' + esc(st.bootSub) + '</div><div class="bt-bar"><div class="bt-fill"></div></div><div class="bt-step"></div>';
    show(el.boot);
    var fill = $(".bt-fill", el.boot), step = $(".bt-step", el.boot), n = 0;
    step.textContent = st.steps[0];
    setTimeout(function () { fill.style.width = "100%"; }, 50);
    var iv = setInterval(function () { n++; if (st.steps[n]) step.textContent = st.steps[n]; }, 800);
    setTimeout(function () {
      clearInterval(iv); hide(el.boot); S.mode = "watch";
      var last = store.get("lastChannel", null);
      var i = S.channels.findIndex(function (c) { return c.num === last; });
      tuneTo(i >= 0 ? i : 0, { immediate: true });
    }, 2500);
  }

  // ------------------------------------------------------------------ channel editor
  function openChannelList(startAt) {
    S.mode = "editor"; hide(el.banner);
    var p = $(".panel", el.editor);
    p.innerHTML = "<h1>Edit Channels</h1><h2>Pick a channel to change it, or add a new one</h2><div class=\"m-list\">" +
      '<div class="m-item f" data-a="add"><span>+ Add New Channel</span></div>' +
      S.user.map(function (c, j) {
        return '<div class="m-item f" data-j="' + j + '"><span>' + c.num + "  " + esc(c.call) + "  ·  " + esc(c.name) + '</span><span class="m-val">' + c.type + "</span></div>";
      }).join("") +
      '<div class="m-item f" data-a="json"><span>Edit All as Text (JSON)</span></div>' +
      '<div class="m-item f" data-a="done"><span>Done</span></div></div>';
    Array.prototype.forEach.call(p.querySelectorAll(".m-item"), function (node) {
      node.onclick = function () {
        if (node.dataset.a === "add") openChannelForm(-1);
        else if (node.dataset.a === "json") openJsonEditor();
        else if (node.dataset.a === "done") closeEditor();
        else openChannelForm(+node.dataset.j);
      };
    });
    show(el.editor); setFocusList(p, closeEditor, startAt || 0);
  }
  function closeEditor() { hide(el.editor); S.mode = "watch"; if (document.activeElement) document.activeElement.blur(); }

  var TYPES = ["videos", "playlist", "live", "mp4"];
  var TYPE_HELP = {
    videos: "YouTube links or video IDs, one per line. They loop on a schedule like real TV.",
    playlist: "A YouTube playlist link or ID (PL...). A channel link /channel/UC... plays its uploads.",
    live: "A YouTube channel ID (UC...) or /channel/ link. Plays whatever it is streaming live.",
    mp4: "Direct video file links (.mp4 / .webm), one per line."
  };
  function openChannelForm(j) {
    var isNew = j < 0;
    var c = isNew ? { num: (S.user.length ? S.user[S.user.length - 1].num + 1 : 100), call: "NEW", name: "My Channel", type: "videos", videos: [] } : S.user[j];
    var type = c.type;
    var p = $(".panel", el.editor);
    function srcText() {
      if (type === "videos") return (c.videos || []).map(function (v) { return v.id ? "https://youtu.be/" + v.id + (v.title ? "  " + v.title : "") : ""; }).join("\n");
      if (type === "mp4") return (c.videos || []).map(function (v) { return v.url || ""; }).join("\n");
      if (type === "playlist") return c.list || "";
      return c.channel || "";
    }
    function render() {
      var multi = type === "videos" || type === "mp4";
      p.innerHTML = "<h1>" + (isNew ? "Add Channel" : "Edit Channel " + c.num) + "</h1>" +
        '<div class="f-row"><div><div class="f-label">Number</div><input class="f-input f" id="cf-num" type="number" value="' + c.num + '"></div>' +
        '<div><div class="f-label">Call Sign</div><input class="f-input f" id="cf-call" maxlength="6" value="' + esc(c.call) + '"></div></div>' +
        '<div class="f-label">Channel Name</div><input class="f-input f" id="cf-name" value="' + esc(c.name) + '">' +
        '<div class="m-item f" id="cf-type"><span>Type</span><span class="m-val">◀ ' + type + " ▶</span></div>" +
        '<div class="f-label">Source</div>' + (multi ? '<textarea class="f-input f" id="cf-src">' + esc(srcText()) + "</textarea>" : '<input class="f-input f" id="cf-src" value="' + esc(srcText()) + '">') +
        '<div class="f-help">' + TYPE_HELP[type] + "</div>" +
        '<div class="f-btns"><div class="m-item f" id="cf-save">Save</div>' + (isNew ? "" : '<div class="m-item f" id="cf-del">Delete</div>') + '<div class="m-item f" id="cf-cancel">Cancel</div></div>';
      $("#cf-type").onclick = function () { keep(); type = TYPES[(TYPES.indexOf(type) + 1) % TYPES.length]; render(); setFocusList(p, back, 3); };
      $("#cf-save").onclick = save;
      $("#cf-cancel").onclick = back;
      if (!isNew) $("#cf-del").onclick = function () { S.user.splice(j, 1); saveChannels(); toast("Channel deleted"); openChannelList(); };
    }
    function keep() { c = Object.assign({}, c, { num: $("#cf-num").value, call: $("#cf-call").value, name: $("#cf-name").value }); }
    function back() { openChannelList(isNew ? 0 : j + 1); }
    function save() {
      var raw = $("#cf-src").value, nc = { num: $("#cf-num").value, call: $("#cf-call").value, name: $("#cf-name").value, type: type, block: c.block };
      if (type === "videos") nc.videos = raw.split(/\n+/).map(function (l) { var id = parseYouTubeId(l.split(/\s+/)[0]); var t = l.replace(/^\S+\s*/, "").trim(); var old = (c.videos || []).filter(function (v) { return v.id === id; })[0]; return id ? { id: id, title: t || (old && old.title) || "", dur: old && old.dur } : null; }).filter(Boolean);
      else if (type === "mp4") nc.videos = raw.split(/\n+/).map(function (l) { return l.trim(); }).filter(Boolean).map(function (u) { return { url: u }; });
      else if (type === "playlist") nc.list = parseListId(raw);
      else nc.channel = parseChannelId(raw);
      var n = normalizeChannels([nc])[0];
      if (!n.num) return toast("Enter a channel number");
      if ((type === "videos" || type === "mp4") && !n.videos.length) return toast("Add at least one video");
      if (isNew) S.user.push(n); else S.user[j] = n;
      S.user = normalizeChannels(S.user); saveChannels();
      toast("Channel " + n.num + " saved");
      var ni = S.channels.findIndex(function (x) { return x.num === n.num; });
      closeEditor(); tuneTo(ni, { immediate: true });
    }
    render(); setFocusList(p, back, 0);
  }

  function openJsonEditor() {
    var p = $(".panel", el.editor);
    p.innerHTML = "<h1>Edit Channels (JSON)</h1>" +
      '<textarea class="f-input f" id="cj" style="height:420px;width:1000px">' + esc(JSON.stringify(S.user, null, 1)) + "</textarea>" +
      '<div class="f-btns"><div class="m-item f" id="cj-save">Save</div><div class="m-item f" id="cj-cancel">Cancel</div></div>';
    $("#cj-save").onclick = function () {
      try { var list = JSON.parse($("#cj").value); if (!Array.isArray(list)) throw 0; S.user = normalizeChannels(list); saveChannels(); toast("Saved " + S.user.length + " channels"); closeEditor(); tuneTo(0, { immediate: true }); }
      catch (e) { toast("That text isn't valid channel JSON"); }
    };
    $("#cj-cancel").onclick = function () { openChannelList(); };
    setFocusList(p, function () { openChannelList(); }, 1);
  }

  function openUrlLoader() {
    S.mode = "editor"; hide(el.banner);
    var p = $(".panel", el.editor);
    p.innerHTML = "<h1>Load Channels From URL</h1><h2>Link to a channels JSON file (e.g. a GitHub Gist \"Raw\" link)</h2>" +
      '<input class="f-input f" id="cu" value="' + esc(store.get("channelUrl", "")) + '" placeholder="https://...">' +
      '<div class="f-btns"><div class="m-item f" id="cu-go">Load</div><div class="m-item f" id="cu-cancel">Cancel</div></div>';
    $("#cu-go").onclick = function () {
      var url = $("#cu").value.trim(); if (!url) return toast("Enter a URL first");
      store.set("channelUrl", url); toast("Loading...");
      fetch(url, { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (list) {
        if (list && list.channels) list = list.channels;
        if (!Array.isArray(list)) throw 0;
        S.user = normalizeChannels(list); saveChannels(); toast("Loaded " + S.user.length + " channels"); closeEditor(); tuneTo(0, { immediate: true });
      }).catch(function () { toast("Couldn't load channels from that link"); });
    };
    $("#cu-cancel").onclick = closeEditor;
    show(el.editor); setFocusList(p, closeEditor, 0);
  }

  // ------------------------------------------------------------------ video info (stats sent from inside the YouTube player by the Fire TV app)
  var lastStats = null, statsAt = 0;
  window.addEventListener("message", function (e) {
    if (e.data && e.data.cbStats) { lastStats = e.data.cbStats; statsAt = Date.now(); maybeRelay(lastStats); if (S.showStats) paintStats(); }
  });

  // ---- SD relay: older Fire Sticks never draw video that plays inside the YouTube player frame,
  // but they do draw video in our own page (like channel 999). So once YouTube has picked a plain
  // video file, we play that file in our own <video> and pause YouTube's copy.
  var relay = { src: null };
  function expectedVideoId() {
    var ch = S.channels[S.idx];
    if (ytKind === "video" && S.playing && S.playing.ch === ch) return ch.videos[S.playing.i].id;
    try { return yt.getVideoData().video_id; } catch (e) { return null; }
  }
  function maybeRelay(s) {
    if (!useSD()) return (relay.why = "SD is off");
    if (!yt || (ytKind !== "video" && ytKind !== "list")) return (relay.why = "not a video channel (" + ytKind + ")");
    if (!s.src) return (relay.why = "YouTube has no video file yet");
    if (/^blob:/.test(s.src)) return (relay.why = "YouTube is still streaming (SD fix not applied)");
    if (s.src === relay.src) return (relay.why = "relaying");
    if (s.paused) return (relay.why = "YouTube copy paused before relay");
    if (s.vid && s.vid !== expectedVideoId()) return (relay.why = "waiting for new video");
    relay.why = "relay started"; startRelay(s.src, s.t || 0);
  }
  function startRelay(src, t) {
    var gen = S.tuneGen, v = el.h5;
    relay.src = src;
    try { yt.mute(); yt.stopVideo(); } catch (e) {}   // stop (not pause) YouTube's copy so it stops using memory
    el.player.classList.add("mp4");
    v.onloadedmetadata = function () { if (gen === S.tuneGen) { try { v.currentTime = t; } catch (e) {} } };
    v.onplaying = function () { if (gen === S.tuneGen) { endCover(); hide(el.signal); refreshBanner(); } };
    v.onended = function () {
      if (gen !== S.tuneGen) return;
      if (ytKind === "list") { try { yt.nextVideo(); yt.playVideo(); } catch (e) {} } else playNext();
    };
    v.onerror = function () {   // could not play the file ourselves: go back to YouTube's own player
      relay.err = (v.error && v.error.code) || "?";
      if (gen !== S.tuneGen) return;
      el.player.classList.remove("mp4");
      try { yt.unMute(); yt.playVideo(); } catch (e) {}
    };
    v.src = src;
    var pr = v.play(); if (pr && pr.catch) pr.catch(function () {});
  }
  // HD Test: the Fire TV app opens YouTube's player as its own full-screen page, where it can stream HD.
  function hdTest() {
    closeMenu();
    var ch = S.channels[S.idx], vid = null, t = 0;
    if (ch && ch.type !== "mp4") { vid = expectedVideoId(); try { t = relay.src ? el.h5.currentTime : yt.getCurrentTime(); } catch (e) {} }
    if (!vid) return toast("HD Test needs a YouTube channel");
    try { el.h5.pause(); yt.pauseVideo(); } catch (e) {}
    S.hdTest = true;
    AndroidTV.hdTest(vid, Math.floor(t || 0));
  }
  window.hdTestClosed = function () {
    if (!S.hdTest) return; S.hdTest = false;
    tuneTo(S.idx, { immediate: true });
  };
  function setVideoMode(m, quiet) {
    S.videoMode = m; store.set("videoMode", m);
    if (!quiet) { toast("Video Mode: " + VIDEO_MODES[m] + (useSD() ? " (SD)" : " (HD)")); destroyYT(); tuneTo(S.idx, { immediate: true }); }
  }
  function vis(n) { return n.classList.contains("hidden") ? "off" : "ON"; }
  function toggleStats() { S.showStats = !S.showStats; el.stats.classList.toggle("hidden", !S.showStats); paintStats(); }
  function paintStats() {
    var s = lastStats, lines = [];
    var ch = S.channels[S.idx];
    lines.push("Channel " + (ch ? ch.num + " " + ch.call : "-") + " · player: " + (ch && (ch.type === "mp4" || ch.type === "iptv") ? ch.type : (ytKind || "none")) + " · app " + (window.AndroidTV && AndroidTV.version ? "v" + AndroidTV.version() : "browser"));
    if (host.on && host.p) lines.push("HD YouTube player: state " + host.p.s.st + " · picture " + (host.p.s.w ? host.p.s.w + "×" + host.p.s.h : "none yet") + " · t" + Math.round(host.p.getCurrentTime()));
    if (hasFree()) lines.push("Free channels: " + (freeInfo || "none") + (AndroidTV.freeError() ? " · problem: " + AndroidTV.freeError().slice(0, 120) : "") + (nat.on ? " · Android player: " + AndroidTV.ninfo() : ""));
    var crash = window.AndroidTV && AndroidTV.lastCrash ? AndroidTV.lastCrash() : "";
    if (crash) lines.push("Last unexpected close: " + crash.split("\n")[0].slice(0, 140));
    if (window.AndroidTV && AndroidTV.device) lines.push("Device: " + AndroidTV.device() + " · " + (navigator.userAgent.match(/Chrome\/[\d.]+/) || ["?"])[0]);
    var pr = el.player.getBoundingClientRect(), hv = el.h5;
    lines.push("SD relay: " + (relay.why || "-") + (relay.err ? " · own player ERROR " + relay.err : "") + " · own player: " + (hv.currentSrc ? (hv.videoWidth + "×" + hv.videoHeight + " t" + Math.round(hv.currentTime) + (hv.paused ? " paused" : " playing") + " net" + hv.networkState + " ready" + hv.readyState) : "empty") + " · shown " + getComputedStyle(hv).display);
    if (lastStats) lines.push("YouTube copy: " + (lastStats.src ? lastStats.src.slice(0, 22) : "no file") + " · " + lastStats.w + "×" + lastStats.h + (lastStats.paused ? " paused" : " playing") + " t" + Math.round(lastStats.t || 0));
    lines.push("Video Mode: " + VIDEO_MODES[S.videoMode] + (useSD() ? " → SD" : " → HD") + " · cover " + (el.cover.style.display === "block" ? "ON" : "off") + " · static " + (el.stat.style.display === "block" ? "ON" : "off") + " · signal " + vis(el.signal) + " · box " + Math.round(pr.width) + "×" + Math.round(pr.height));
    if (ch && (ch.type === "mp4" || relay.src)) { var v = el.h5; if (relay.src) lines.push("Playing YouTube's SD file in the app's own player"); s = { w: v.videoWidth, h: v.videoHeight, t: Math.round(v.currentTime), ready: v.readyState, paused: v.paused,
      frames: v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality().totalVideoFrames : (v.webkitDecodedFrameCount), dropped: v.getVideoPlaybackQuality ? v.getVideoPlaybackQuality().droppedVideoFrames : null }; statsAt = Date.now(); }
    if (!s || Date.now() - statsAt > 5000) lines.push("No stats from the video yet" + (window.AndroidTV ? "" : " (only available in the Fire TV app)"));
    else {
      lines.push("Picture: " + (s.w ? s.w + "×" + s.h : "NONE (0×0)") + " · frames decoded: " + (s.frames == null ? "?" : s.frames) + " · dropped: " + (s.dropped == null ? "?" : s.dropped));
      lines.push("Time " + s.t + "s · ready " + s.ready + (s.paused ? " · paused" : "") + (s.w && s.frames > 0 ? "  ✔ video is decoding" : "  ✖ video is NOT decoding"));
    }
    el.stats.innerHTML = lines.map(esc).join("<br>");
  }
  setInterval(function () { if (S.showStats) paintStats(); }, 2000);

  // ------------------------------------------------------------------ misc UI
  function show(n) { n.classList.remove("hidden"); }
  function hide(n) { n.classList.add("hidden"); }
  var toastTimer = null;
  function toast(msg) { el.toast.textContent = msg; show(el.toast); clearTimeout(toastTimer); toastTimer = setTimeout(function () { hide(el.toast); }, 2500); }
  function exitApp() {
    if (window.AndroidTV && AndroidTV.exit) AndroidTV.exit();
    else { closeMenu(); toast("Close this browser tab to exit"); }
  }
  function togglePause() {
    var ch = S.channels[S.idx];
    if (ch && ch.type === "iptv") { AndroidTV.npause(); return; }
    if (ch && (ch.type === "mp4" || relay.src)) { if (el.h5.paused) el.h5.play(); else el.h5.pause(); return; }
    try { if (yt.getPlayerState() === 1) yt.pauseVideo(); else yt.playVideo(); } catch (e) {}
  }

  // ------------------------------------------------------------------ input
  function keyName(e) {
    var k = e.key, c = e.keyCode;
    if (k === "ArrowUp" || c === 38) return "up";
    if (k === "ArrowDown" || c === 40) return "down";
    if (k === "ArrowLeft" || c === 37) return "left";
    if (k === "ArrowRight" || c === 39) return "right";
    if (k === "Enter" || c === 13 || c === 23) return "enter";
    if (k === "Escape" || k === "Backspace" || k === "GoBack" || k === "BrowserBack" || c === 4 || c === 27 || c === 8) return "back";
    if (k === "ContextMenu" || c === 82 || c === 93 || k === "m") return "menu";
    if (k === "PageUp" || k === "ChannelUp" || k === "MediaFastForward" || k === "MediaTrackNext" || c === 427 || c === 228 || c === 417) return "chup";
    if (k === "PageDown" || k === "ChannelDown" || k === "MediaRewind" || k === "MediaTrackPrevious" || c === 428 || c === 227 || c === 412) return "chdown";
    if (k === "MediaPlayPause" || k === " " || c === 179 || c === 85) return "playpause";
    if (k === "g" || k === "Guide" || c === 458) return "guide";
    if (k === "i" || k === "Info" || c === 457) return "info";
    if (/^[0-9]$/.test(k)) return "d" + k;
    return null;
  }

  function handle(k) {
    if (!k) return false;
    if (S.mode === "boot") return true;
    if (k.charAt(0) === "d" && k.length === 2 && (S.mode === "watch" || S.mode === "guide")) { digit(k.charAt(1)); return true; }
    if (S.mode === "guide") { guideKey(k); return true; }
    if (S.mode === "menu" || S.mode === "picker" || S.mode === "editor") { if (k === "menu" && S.mode === "menu") closeMenu(); else focusKey(k); return true; }
    // watching TV
    switch (k) {
      case "up": case "chup": tuneTo(S.idx + 1); break;
      case "down": case "chdown": tuneTo(S.idx - 1); break;
      case "left": tuneTo(S.prevIdx); break;               // "Last" / "Prev" channel
      case "right": case "info": showBanner(7000); break;
      case "enter": case "guide": openGuide(); break;
      case "menu": case "back": openMenu(); break;
      case "playpause": togglePause(); break;
    }
    return true;
  }

  document.addEventListener("keydown", function (e) {
    var a = document.activeElement;
    if (a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA")) {
      // typing in a field: Esc/Back leaves the field, Enter leaves single-line fields
      if (e.key === "Escape" || e.keyCode === 4 || (e.key === "Enter" && a.tagName === "INPUT")) { a.blur(); e.preventDefault(); }
      return;
    }
    var k = keyName(e);
    if (k && handle(k)) e.preventDefault();
  });

  // Called by the Fire TV app for remote buttons the web page can't see on its own (Back, Menu, media keys)
  window.tvKey = function (k) {
    var a = document.activeElement;
    if (k === "back" && a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA")) { a.blur(); return true; }
    return handle(k);
  };

  // debug helper (open dev tools and type cableboxDebug())
  window.cableboxDebug = function () {
    var r = { mode: S.mode, channel: S.channels[S.idx] && S.channels[S.idx].num, kind: ytKind };
    try { r.state = yt.getPlayerState(); r.time = yt.getCurrentTime(); r.title = (yt.getVideoData() || {}).title; } catch (e) {}
    return r;
  };

  // ------------------------------------------------------------------ start
  fit();
  if (!window.AndroidTV) document.body.classList.add("in-browser");
  setVideoMode(S.videoMode, true);
  buildFree(); rebuildChannels();
  if (hasFree()) { AndroidTV.loadFree(false); setInterval(function () { AndroidTV.loadFree(false); }, 3600 * 1000); }
  if (S.style && STYLES[S.style]) { setStyle(S.style); boot(); }
  else { setStyle("sat"); openPicker(true); }
})();
