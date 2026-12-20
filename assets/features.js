/* Features for every book: search (words and verse references), bookmarks and notes, verse of the day,
   read aloud (voice and speed, the line being read marked, lock-screen controls).
   Uses the small API that app.js puts on window.HL. */
(function () {
	"use strict";
	const HL = window.HL;
	if (!HL) return;
	const { S, save, h, svg, ICON, dev, toast, getJSON, toc, chapter, bookById, verseUrl, toolMakers, homeExtras, routes, EN, T, iast, toEn, bTitle, cTitle, toAscii } = HL;
	const num = (x) => (EN() ? String(x) : dev(x));
	const label = (n) => (EN() ? toEn(String(n || "")).replace(/[०-९]/g, (d) => "०१२३४५६७८९".indexOf(d)) : n);
	const view = document.getElementById("view");
	const readable = () => HL.books().filter((b) => !b.link && !b.hidden && !b.no_search);
	document.getElementById("nav-search").hidden = false;
	document.getElementById("nav-saved").hidden = false;

	// ---------- text folding so "krishna", "kṛṣṇa" and "कृष्ण" can meet ----------
	const V = { "अ": "a", "आ": "a", "इ": "i", "ई": "i", "उ": "u", "ऊ": "u", "ऋ": "r", "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au" };
	const M = { "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "ृ": "r", "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o" };
	const C = { "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n", "च": "c", "छ": "ch", "ज": "j", "झ": "jh", "ञ": "n", "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
		"त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n", "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m", "य": "y", "र": "r", "ल": "l", "ळ": "l", "व": "v", "श": "s", "ष": "s", "स": "s", "ह": "h" };
	function roman(s) {
		// rough Devanagari -> Latin, only for matching (the shown text is never changed)
		let out = "";
		const a = Array.from(s.normalize("NFC").replace(/़/g, ""));
		for (let i = 0; i < a.length; i++) {
			const ch = a[i], nx = a[i + 1];
			if (C[ch]) out += C[ch] + (M[nx] || nx === "्" ? "" : "a");
			else if (M[ch]) out += M[ch];
			else if (V[ch]) out += V[ch];
			else if (ch === "ं" || ch === "ँ") out += "n";
			else if (ch === "ः" || ch === "्" || ch === "ऽ") out += "";
			else out += ch;
		}
		return out;
	}
	function fold(s) {
		return " " + roman(String(s)).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
			.replace(/[^a-z0-9\s]/g, " ")
			.replace(/ksh/g, "ks").replace(/sh/g, "s").replace(/ch/g, "c").replace(/w/g, "v").replace(/ph/g, "f")
			.replace(/ee/g, "i").replace(/oo/g, "u").replace(/(.)\1/g, "$1").replace(/ri/g, "r")
			.replace(/a/g, "").replace(/m(?=\s|$)/g, "n").replace(/\s+/g, " ") + " ";
	}
	const isDev = (s) => /[ऀ-ॿ]/.test(s);
	const plainDev = (s) => String(s).normalize("NFC").replace(/[‌‍।॥|]/g, "").replace(/\s+/g, " ");

	// ---------- search ----------
	// Each book has a prebuilt index (data/search/<book>.json, from tools/build_search.py): the same folded
	// spelling as fold() below, and the English meaning, per verse. The main books are searched by default;
	// the Puranas (far larger) when asked. Verses are loaded only for the results shown.
	const IDX = {};
	async function bookIndex(b) {
		if (!IDX[b.id]) IDX[b.id] = getJSON("data/search/" + b.id + ".json").then((d) => d.rows.map((r) => ({ b, n: r[0], id: r[1], lat: " " + r[2] + " ", en: r[3] ? " " + r[3] : "" }))).catch(() => Object.assign([], { failed: true }));
		return IDX[b.id];
	}
	const IDX_reset = (list) => list.forEach((b) => { delete IDX[b.id]; });   // try again next time (back online)
	// "2.47", "gita 2.47", "गीता २.४७", "bal 1.5", "chanakya 3": a reference, not words. Returns null when the query is words.
	async function verseRefs(q) {
		const m = toAscii(q).trim().match(/^(.*?)\s*(\d+)(?:\s*[.:,/।]\s*(\d+))?\s*[।॥|]*$/);
		if (!m) return null;
		const name = m[1].replace(/[.,:]+$/, "").trim(), n = m[2], v = m[3];
		if (!v && !name) return null;   // a lone number is more likely a word search ("108")
		let books = searchable(false).filter((b) => b.kind !== "prose");
		if (name) {
			const f = fold(name).trim();
			if (!f) return null;
			const named = searchable(true).filter((b) => [ b.id.replace(/-/g, " "), b.title, b.title_en || "", ...(b.aliases || []) ].some((t) => fold(t).includes(f)));
			if (!named.length) return null;   // words and a number: an ordinary search
			books = named;
		} else books.sort((a, b) => (b.id === "gita") - (a.id === "gita"));
		const found = [];
		for (const b of books.slice(0, 16)) {
			try {
				if (!v) {
					const t = await toc(b), c = t.chapters.find((x) => String(x.n) === n);
					if (c) found.push({ href: "#/" + b.id + "/" + c.n, where: bTitle(b) + " · " + HL.chapterTitle(b, c), text: "" });
					continue;
				}
				const r = await HL.findVerse(b, n, v);
				if (!r) continue;
				const it = r.it, [ vl ] = HL.verseLabel(b, it, r.ch.doc);
				found.push({ href: verseUrl(b, r.n, it.id), where: bTitle(b) + " · " + HL.chapterTitle(b, r.ch.meta) + (vl && vl !== "#" ? " · " + vl : ""),
					text: EN() ? (it.tr ? String(it.tr).split("\n")[0] : iast(firstLine(it))) : firstLine(it) });
			} catch (e) { /* offline and not kept */ }
		}
		return found;
	}
	const searchable = (all) => HL.books().filter((b) => !b.link && !b.hidden && (all || !b.no_search));
	// the matched word marked in a snippet, where it appears as typed (Devanagari, or an English word)
	function marked(text, q) {
		const t = String(text), qq = String(q || "").trim();
		if (!qq) return t;
		const i = isDev(qq) ? t.indexOf(qq) : t.toLowerCase().indexOf(qq.toLowerCase());
		if (i < 0) return t;
		return h("span", null, t.slice(0, i), h("mark", null, t.slice(i, i + qq.length)), t.slice(i + qq.length));
	}
	function snippet(text, q) {
		const s = String(text).replace(/\s+/g, " ");
		const i = q && isDev(q) ? plainDev(s).indexOf(plainDev(q)) : -1;
		if (i < 0) return s.length > 160 ? s.slice(0, 160) + "…" : s;
		const from = Math.max(0, i - 60);
		return (from ? "…" : "") + s.slice(from, from + 170) + (from + 170 < s.length ? "…" : "");
	}
	routes.search = async (r) => {
		document.title = T("Search · हिन्दी पुस्तकालय", "Search · Hindi Library");
		const en = EN();
		const q0 = r.n || "";
		const input = h("input", { type: "search", value: q0, placeholder: en ? "krishna, dharma, mind…" : "कृष्ण, krishna, dharma…", "aria-label": "Search all books", autocomplete: "off" });
		const status = h("p", { class: "note", role: "status" });
		const out = h("ol", { class: "results" });
		const form = h("form", { class: "searchbox", role: "search" }, input, h("button", { class: "chip", type: "submit" }, T("खोजें · Search", "Search")));
		form.addEventListener("submit", (e) => { e.preventDefault(); location.hash = "#/search/" + encodeURIComponent(input.value.trim()); });
		view.replaceChildren(h("section", { class: "hero" },
			h("p", { class: "eyebrow" }, h("a", { href: "#/" }, T("पुस्तकालय", "Library")), " · Search"),
			h("h1", null, T("खोजें · Search", "Search")),
			h("p", { class: "lede" }, en
				? "Search the verses, transliteration and English meanings of every book; the Puranas too, if you ask. Type a word in English letters, such as dharma, krishna or mind."
				: "हर ग्रंथ में खोजें; चाहें तो पुराणों में भी। Search every book; the Puranas too if you ask. Type in Devanagari (धर्म) or in English letters (dharma, krishna).")), form, status, out);
		if (!q0) { input.focus(); return; }
		// a verse reference such as 2.47, गीता २.४७ or "manas 1.5": open it straight away
		const refs = await verseRefs(q0);
		if (refs) {
			if (location.hash.indexOf("#/search/") !== 0) return;
			status.textContent = refs.length ? "" : T("यह श्लोक नहीं मिला। Verse not found.", "No verse with that number was found.");
			out.replaceChildren(...refs.map((x) => h("li", null, h("a", { href: x.href },
				h("span", { class: "rb" }, x.where),
				x.text ? h("span", { class: "rt" }, x.text) : null))));
			if (!refs.length) out.replaceChildren(h("li", { class: "empty" }, T("जैसे: 2.47 · गीता २.४७ · bal 1.5", "For example: 2.47 · gita 2.47 · chanakya 1.5")));
			return;
		}
		const all = /[?&]all=1/.test(location.hash);
		const dq = isDev(q0) ? fold(q0).trim() : null;
		const lq = fold(q0).trim();
		if (lq.length < 2) { status.textContent = "Type at least two letters."; return; }
		// English words in the meanings match as typed; Sanskrit and Hindi words through the folded spelling
		const eq = " " + q0.toLowerCase().trim();
		const list = searchable(all), hits = [];
		let shown = 0;
		const more = h("p", { class: "note" });
		view.append(more);
		let only = null;   // a book chosen from the filter chips
		const chips = h("p", { class: "result-books" });
		out.before(chips);
		const pool = () => (only ? hits.filter((x) => x.b.id === only) : hits);
		const drawChips = () => {
			const per = new Map();
			for (const x of hits) per.set(x.b, (per.get(x.b) || 0) + 1);
			if (per.size < 2) { chips.replaceChildren(); return; }
			const chip = (id, label, n) => { const c = h("button", { class: "chip", type: "button", "aria-pressed": String(only === id) }, label + " · " + n); c.addEventListener("click", async () => { only = id; shown = 0; out.replaceChildren(); drawChips(); await draw(); }); return c; };
			chips.replaceChildren(chip(null, T("सभी · All", "All"), hits.length), ...[ ...per ].sort((a, b) => b[1] - a[1]).map(([ b, n ]) => chip(b.id, bTitle(b), n)));
		};
		const draw = async () => {
			// the verse text for the results on screen, a chapter at a time (each chapter is cached)
			const next = pool().slice(shown, 200);
			shown += next.length;
			for (const x of next) {
				let ch = null, t = null;
				try { ch = await chapter(x.b, x.n); t = await toc(x.b); } catch (e) {
					// offline, and this chapter was never opened: the reference alone, to open when online
					out.append(h("li", null, h("a", { href: verseUrl(x.b, x.n, x.id) },
						h("span", { class: "rb" }, bTitle(x.b), " · ", num(x.n)),
						h("span", { class: "rt muted" }, T("यह अध्याय अभी इस फ़ोन पर नहीं है; इंटरनेट से खुलेगा।", "This chapter is not on this device yet; it opens when you are online.")))));
					continue;
				}
				const it = ch && ch.doc.items.find((i) => i.id === x.id);
				if (!it) continue;
				const c = t.chapters.find((cc) => String(cc.n) === String(x.n)) || {};
				const y = { b: x.b, n: x.n, c, ct: c.title || "", it };
				out.append(h("li", null, h("a", { href: verseUrl(x.b, x.n, x.id) },
					h("span", { class: "rb" }, bTitle(x.b), " · ", en ? cTitle(c) : y.ct, it.n ? " · " + label(it.n) : ""),
					h("span", { class: "rt" }, marked(en ? snippetEn(y, q0) : snippet(it.text || it.p || it.poem, q0), q0)))));
			}
		};
		out.replaceChildren();
		let done = 0;
		const missing = [];
		for (const b of list) {
			status.textContent = T("खोज रहे हैं… ", "Searching… ") + (++done) + "/" + list.length + " · " + hits.length + " results";
			const rows = await bookIndex(b);
			if (rows.failed) missing.push(b);
			for (const x of rows) { if (x.lat.includes(" " + (dq || lq)) || (!dq && x.en && x.en.includes(eq))) hits.push(x); }
			if (shown < 30 && hits.length > shown) await draw();
			if (location.hash.indexOf("#/search/") !== 0) return;   // the reader moved on
		}
		await draw();
		drawChips();
		status.textContent = hits.length ? hits.length + " results" + (hits.length > 200 ? " (showing the first 200)" : "") : "";
		if (missing.length) {
			view.append(h("p", { class: "ocr-note" }, T("इंटरनेट नहीं है, इसलिए इनमें नहीं खोजा जा सका: ", "Offline: these books could not be searched, because their search list is not on this device yet: "),
				missing.map((b) => bTitle(b)).join(", "), T("। एक बार इंटरनेट रहते खोजें, फिर ये बिना इंटरनेट भी खोजे जा सकेंगे।", ". Search once while online and they will work offline too.")));
			IDX_reset(missing);
		}
		if (!all) {
			const a2 = h("a", { href: "#/search/" + encodeURIComponent(q0) + "?all=1", class: "chip" }, T("पुराणों में भी खोजें · Search the Puranas too", "Search the Puranas too"));
			more.replaceChildren(a2, " ", en ? "(about 13 MB: best on Wi-Fi)" : "(लगभग 13 MB · Wi-Fi पर बेहतर)");
		}
		if (!hits.length) {
			out.replaceChildren(h("li", { class: "empty" }, en
				? "Nothing found for “" + q0 + "”. Try a shorter word, a different spelling (krishna or krsna), or a word from the English meaning."
				: "कुछ नहीं मिला · Nothing found for “" + q0 + "”. छोटा शब्द या दूसरी वर्तनी आज़माएँ · Try a shorter word or another spelling."));
		}
	};
	function snippetEn(x, q) {
		const it = x.it;
		const s = it.en && it.en.toLowerCase().includes(q.toLowerCase()) ? it.en : (it.tr || iast(it.text || it.p || it.poem || ""));
		const t = String(s).replace(/\s+/g, " ");
		return t.length > 170 ? t.slice(0, 170) + "…" : t;
	}

	// ---------- bookmarks and the reader's own notes on verses (kept on this device only) ----------
	S.marks = Array.isArray(S.marks) ? S.marks : [];
	S.notes = S.notes && typeof S.notes === "object" ? S.notes : {};
	const markKey = (b, n, id) => b.id + "/" + n + "/" + id;
	const isMarked = (k) => S.marks.some((m) => m.k === k);
	const firstLine = (it) => String(it.text || it.p || it.poem || it.hi || "").split("\n")[0].slice(0, 120);
	// the browser may refuse to keep anything (private mode, or storage turned off): then say so once
	let warnedNoSave = false;
	const noSaveText = () => T("यह ब्राउज़र साइट को कुछ सहेजने नहीं दे रहा (शायद प्राइवेट मोड), इसलिए बुकमार्क और टिप्पणियाँ यह टैब बंद होने तक ही रहेंगी।",
		"This browser is not letting the site keep anything (perhaps a private window), so bookmarks and notes last only until this tab is closed.");
	function keep() {
		const ok = save() && HL.canSave();
		if (!ok && !warnedNoSave) { warnedNoSave = true; setTimeout(() => toast(noSaveText()), 1900); }
		return ok;
	}
	toolMakers.push((b, n, it) => {
		const k = markKey(b, n, it.id);
		const btn = h("button", { class: "ibtn mark", "aria-pressed": String(isMarked(k)), title: T("बुकमार्क · Bookmark this verse", "Bookmark this verse"), "aria-label": "Bookmark this verse" }, svg(ICON.mark));
		btn.addEventListener("click", () => {
			if (isMarked(k)) S.marks = S.marks.filter((m) => m.k !== k);
			else S.marks.unshift({ k, b: b.id, n, id: it.id, vn: it.n || "", t: firstLine(it), at: Date.now() });
			keep();
			btn.setAttribute("aria-pressed", String(isMarked(k)));
			toast(isMarked(k) ? T("बुकमार्क लगा · Bookmarked", "Bookmarked") : T("बुकमार्क हटा · Removed", "Bookmark removed"));
		});
		return btn;
	});
	// a note button beside the bookmark, and the note itself under the verse
	const NOTE_ICON = '<path d="M5 19.5h4L19.5 9 15 4.5 4.5 15v4.5z"/><path d="m13 6.5 4.5 4.5"/>';
	const noteTool = (b, n, it) => {
		if (!(it.text || it.p || it.poem)) return null;
		const k = markKey(b, n, it.id);
		const btn = h("button", { class: "ibtn note-btn", "data-k": k, "aria-pressed": String(!!S.notes[k]), title: T("टिप्पणी · Note", "Write a note"), "aria-label": T("इस श्लोक पर टिप्पणी", "Note on this verse") }, svg(NOTE_ICON));
		btn.addEventListener("click", () => openNote(b, n, it, btn));
		return btn;
	};
	toolMakers.splice(toolMakers.length, 0, noteTool);
	function noteBox(k) {
		const N = S.notes[k];
		const box = h("div", { class: "vnote", "data-k": k, hidden: !N, lang: N && /[ऀ-ॿ]/.test(N.note) ? "hi" : null });
		if (N) box.append(h("span", { class: "vnote-lab" }, T("मेरी टिप्पणी", "My note")), h("p", null, N.note));
		return box;
	}
	HL.itemExtras.push((b, n, it) => (it.text || it.p || it.poem ? noteBox(markKey(b, n, it.id)) : null));
	// after a note is saved, every place that shows it is brought up to date
	function paintNote(k) {
		document.querySelectorAll('.vnote[data-k="' + CSS.escape(k) + '"]').forEach((el) => el.replaceWith(noteBox(k)));
		document.querySelectorAll('.note-btn[data-k="' + CSS.escape(k) + '"]').forEach((el) => el.setAttribute("aria-pressed", String(!!S.notes[k])));
		if (HL.reciting()) window.dispatchEvent(new Event("resize"));   // the one-verse reader fits the taller verse again
	}
	function openNote(b, n, it, from, after) {
		const k = markKey(b, n, it.id), N = S.notes[k];
		const scrim = h("div", { class: "scrim" });
		const close = () => { scrim.remove(); sheet.remove(); if (from && from.isConnected) from.focus(); };
		scrim.addEventListener("click", close);
		const ta = h("textarea", { rows: "5", maxlength: "2000", "aria-label": T("टिप्पणी · Note", "Note"), placeholder: T("इस श्लोक के बारे में अपनी बात लिखें…", "Write your thoughts on this verse…") });
		ta.value = N ? N.note : "";
		const ref = bTitle(b) + " · " + num(n) + (it.n ? "." + label(it.n) : "");
		const done = (note) => {
			if (note) S.notes[k] = { k, b: b.id, n, id: it.id, vn: it.n || "", t: firstLine(it), note, at: Date.now(), made: N ? N.made || N.at : Date.now() };
			else delete S.notes[k];
			keep(); close(); paintNote(k);
			toast(note ? T("टिप्पणी सहेजी · Note saved", "Note saved") : T("टिप्पणी हटाई · Note deleted", "Note deleted"));
			if (after) after();
		};
		const saveBtn = h("button", { class: "chip primary", type: "button", onclick: () => done(ta.value.trim()) }, T("सहेजें · Save", "Save"));
		const delBtn = N ? h("button", { class: "linkish", type: "button", onclick: () => { if (confirm(T("यह टिप्पणी हटाएँ?", "Delete this note?"))) done(""); } }, T("हटाएँ · Delete", "Delete")) : null;
		const sheet = h("div", { class: "sheet note-sheet", role: "dialog", "aria-modal": "true", "aria-label": T("टिप्पणी · Note", "Note") },
			h("h2", null, T("टिप्पणी · ", "Note · ") + ref),
			h("p", { class: "note-verse", lang: b.script === "hi" ? "hi" : "sa" }, EN() ? (it.tr ? String(it.tr).split("\n")[0] : iast(firstLine(it))) : firstLine(it)),
			ta,
			HL.canSave() ? h("p", { class: "sheet-help" }, T("केवल इसी फ़ोन/कंप्यूटर पर सहेजी जाती है; किसी को भेजी नहीं जाती।", "Kept on this device only; it is never sent anywhere.")) : h("p", { class: "sheet-help warn" }, noSaveText()),
			h("p", { class: "note-actions" }, saveBtn, " ", h("button", { class: "chip ghost", type: "button", onclick: close }, T("रद्द करें · Cancel", "Cancel")), " ", delBtn));
		sheet.addEventListener("keydown", (e) => {
			if (e.key === "Escape") close();
			if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) done(ta.value.trim());
		});
		document.body.append(scrim, sheet);
		ta.focus();
	}

	// the page of bookmarks and notes (#/saved): newest first, each opens its verse
	routes.saved = () => {
		document.title = T("बुकमार्क और टिप्पणियाँ · हिन्दी पुस्तकालय", "Bookmarks and notes · Hindi Library");
		const en = EN();
		const where = (b, m) => h("span", { class: "rb" }, bTitle(b), " · ", en ? (b.unit ? "Chapter " : "Part ") + m.n : (b.unit ? b.unit + " " : "") + dev(m.n), m.vn ? " · " + label(m.vn) : "");
		const text = (m) => h("span", { class: "rt" }, en ? iast(m.t) : m.t);
		const tabs = h("div", { class: "seg saved-tabs", role: "group", "aria-label": T("दिखाएँ", "Show") });
		const out = h("div");
		const sm = /[?&]show=(notes|marks)/.exec(location.hash);
		let which = sm ? sm[1] : "all";
		function paint() {
			const marks = S.marks.filter((m) => bookById(m.b));
			const notes = Object.values(S.notes).filter((m) => m && bookById(m.b)).sort((a, b) => (b.at || 0) - (a.at || 0));
			tabs.replaceChildren(...[ [ "all", T("सब", "All"), marks.length + notes.length ], [ "marks", T("बुकमार्क", "Bookmarks"), marks.length ], [ "notes", T("टिप्पणियाँ", "Notes"), notes.length ] ].map(([ v, l, c ]) => {
				const x = h("button", { type: "button", "aria-pressed": String(which === v) }, l + " · " + (en ? c : dev(c)));
				x.addEventListener("click", () => { which = v; paint(); });
				return x;
			}));
			const parts = [];
			if (which !== "marks") {
				parts.push(h("h2", { class: "shelf" }, T("टिप्पणियाँ · Notes", "Notes")));
				parts.push(notes.length ? h("ol", { class: "results saved-list notes-list" }, notes.map((m) => {
					const b = bookById(m.b);
					const edit = h("button", { class: "linkish", type: "button" }, T("बदलें · Edit", "Edit"));
					edit.addEventListener("click", async () => {
						let it = null;
						try { const ch = await chapter(b, m.n); it = ch && ch.doc.items.find((x) => x.id === m.id); } catch (e) { /* offline */ }
						openNote(b, m.n, it || { id: m.id, n: m.vn, text: m.t }, edit, paint);
					});
					const rm = h("button", { class: "linkish", type: "button" }, T("हटाएँ · Delete", "Delete"));
					rm.addEventListener("click", () => { if (confirm(T("यह टिप्पणी हटाएँ?", "Delete this note?"))) { delete S.notes[m.k]; keep(); paint(); } });
					return h("li", null, h("a", { href: verseUrl(b, m.n, m.id) }, where(b, m), text(m)),
						h("p", { class: "vnote-text" }, m.note),
						h("p", { class: "item-actions" }, edit, rm));
				})) : h("p", { class: "empty" }, en ? "No notes yet. While reading, tap the pencil next to a verse to write one." : "अभी कोई टिप्पणी नहीं। पढ़ते समय श्लोक के पास पेंसिल दबाकर लिखें · Tap the pencil next to a verse to write a note."));
			}
			if (which !== "notes") {
				parts.push(h("h2", { class: "shelf" }, T("बुकमार्क · Bookmarks", "Bookmarks")));
				parts.push(marks.length ? h("ol", { class: "results saved-list marks-list" }, marks.map((m) => {
					const b = bookById(m.b);
					const rm = h("button", { class: "linkish", type: "button" }, T("हटाएँ · Remove", "Remove"));
					rm.addEventListener("click", () => { S.marks = S.marks.filter((x) => x.k !== m.k); keep(); paint(); });
					return h("li", null, h("a", { href: verseUrl(b, m.n, m.id) }, where(b, m), text(m)), h("p", { class: "item-actions" }, rm));
				})) : h("p", { class: "empty" }, en ? "No bookmarks yet. While reading, tap the bookmark next to a verse to keep it here." : "अभी कोई बुकमार्क नहीं। पढ़ते समय श्लोक के पास बुकमार्क दबाएँ · Tap the bookmark next to a verse."));
			}
			out.replaceChildren(...parts);
		}
		// a copy to keep, and to bring back on another device or after clearing the browser
		const exp = h("button", { class: "chip", type: "button" }, T("कॉपी डाउनलोड करें · Download a copy", "Download a copy"));
		exp.addEventListener("click", () => {
			const data = JSON.stringify({ app: "hindi-library", v: 1, marks: S.marks, notes: S.notes }, null, 1);
			const a = h("a", { href: URL.createObjectURL(new Blob([ data ], { type: "application/json" })), download: "hindi-library-notes.json" });
			document.body.append(a); a.click(); a.remove();
		});
		const file = h("input", { type: "file", accept: "application/json,.json", hidden: true });
		file.addEventListener("change", async () => {
			try {
				const d = JSON.parse(await file.files[0].text());
				let added = 0;
				for (const m of d.marks || []) if (m && m.k && !isMarked(m.k)) { S.marks.push(m); added++; }
				for (const k in d.notes || {}) { const m = d.notes[k]; if (m && m.note && (!S.notes[k] || (S.notes[k].at || 0) < (m.at || 0))) { S.notes[k] = m; added++; } }
				keep(); paint(); toast(T(dev(added) + " जोड़े गए", added + " added"));
			} catch (e) { toast(T("यह फ़ाइल पढ़ी नहीं जा सकी", "That file could not be read")); }
			file.value = "";
		});
		const imp = h("button", { class: "chip ghost", type: "button", onclick: () => file.click() }, T("कॉपी से वापस लाएँ · Restore", "Restore from a copy"));
		paint();
		view.replaceChildren(h("section", { class: "hero" },
			h("p", { class: "eyebrow" }, h("a", { href: "#/" }, T("पुस्तकालय", "Library")), " · ", T("सहेजे", "Saved")),
			h("h1", null, T("बुकमार्क और टिप्पणियाँ", "Bookmarks and notes")),
			h("p", { class: "lede" }, T("ये केवल इसी फ़ोन/कंप्यूटर पर रहते हैं। Kept on this device only.", "Kept on this device only; nothing is sent anywhere.")),
			HL.canSave() ? null : h("p", { class: "ocr-note warn" }, noSaveText())),
			tabs, out, h("p", { class: "saved-io" }, exp, " ", imp, file));
	};

	// ---------- sharing a verse: the phone's share sheet, or the text and link copied; WhatsApp as well ----------
	function shareVerse(title, text, hash) {
		const url = location.origin + location.pathname + hash;
		const body = text + "\n\n" + title + "\n" + url;
		if (navigator.share) { navigator.share({ title, text: text + "\n\n" + title, url }).catch(() => {}); return; }
		const done = () => toast(T("कॉपी हो गया · Copied", "Copied: paste it anywhere"));
		if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(body).then(done, () => prompt("Copy:", body));
		else prompt("Copy:", body);
	}
	function shareRow(title, text, hash) {
		const url = location.origin + location.pathname + hash;
		const b1 = h("button", { class: "chip", type: "button" }, T("साझा करें · Share", "Share"));
		b1.addEventListener("click", () => shareVerse(title, text, hash));
		const wa = h("a", { class: "chip", href: "https://wa.me/?text=" + encodeURIComponent(text + "\n\n" + title + "\n" + url), target: "_blank", rel: "noopener" }, "WhatsApp");
		return h("p", { class: "share-row" }, b1, " ", wa);
	}
	HL.shareRow = shareRow;
	// a share button on every verse, beside save and read aloud
	const SHARE_ICON = '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.2 10.8 7.6-4.4M8.2 13.2l7.6 4.4"/>';
	toolMakers.push((b, n, it) => {
		const main = it.text || it.p || it.poem;
		if (!main) return null;
		const btn = h("button", { class: "ibtn share", title: T("साझा करें · Share", "Share this verse"), "aria-label": "Share this verse" }, svg(SHARE_ICON));
		btn.addEventListener("click", () => {
			const en = EN(), title = bTitle(b) + " " + (en ? String(n) : dev(n)) + (it.n ? "." + label(it.n) : "");
			shareVerse(title, en ? (it.tr || iast(main)) + (it.en ? "\n\n" + it.en : "") : main + (it.hi ? "\n\n" + it.hi : ""), verseUrl(b, n, it.id));
		});
		return btn;
	});

	// ---------- offline reading and install (sw.js) ----------
	if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "127.0.0.1" || location.hostname === "localhost")) { navigator.serviceWorker.register("sw.js").catch(() => {}); }
	// ---------- the Gita as a story: a separate, illustrated page (gita-katha.html) ----------
	homeExtras.push(async () => h("a", { class: "katha-card", href: "gita-katha.html" },
		h("span", { class: "katha-k" }, T("नया · कथा के रूप में", "New · told as a story")),
		h("b", null, T("गीता की कथा", "The Gita as a story")),
		h("span", null, T("कुरुक्षेत्र में अर्जुन धनुष रख देता है, और कृष्ण बोलना शुरू करते हैं। १३ दृश्य, हर एक अपने श्लोक के साथ।", "At Kurukshetra Arjuna lays down his bow, and Krishna begins to speak. 13 scenes, each with its verse.")),
		h("span", { class: "go", "aria-hidden": "true" }, "→")));

	// ---------- companion apps: the stotras and festivals that live in their own apps ----------
	homeExtras.push(async () => {
		const en = EN();
		const card = (href, t1, t2, d) => h("a", { class: "comp-card", href }, h("b", null, t1), h("span", null, t2), h("small", null, d));
		return h("section", { class: "companions" },
			h("p", { class: "eyebrow" }, T("साथी ऐप · Companion apps", "Companion apps")),
			h("div", { class: "comp-row" },
				card("https://tiwari91.github.io/stotra-reader/", T("स्तोत्र पाठ", "Stotra Reader"), "Hanuman Chalisa · Vishnu Sahasranama", en ? "Recite with a mala counter" : "माला के साथ पाठ"),
				card("https://tiwari91.github.io/utsav-sadhana/", T("उत्सव साधना", "Utsav Sadhana"), en ? "Festival-by-festival sadhana" : "त्योहार अनुसार साधना", en ? "Daily checklist, mantras, calendar" : "दैनिक सूची, मंत्र, पंचांग")));
	});

	// ---------- reading plans: a book in a set number of days, today's reading on the home page ----------
	const PLANS = [
		{ id: "gita18", book: "gita", days: 18, hi: "भगवद्गीता १८ दिन में", en: "Bhagavad Gita in 18 days" },
		{ id: "devi13", book: "devi-mahatmya", days: 13, hi: "दुर्गा सप्तशती १३ दिन में", en: "Devi Mahatmya in 13 days" },
		{ id: "bal12", book: "manas-bal", days: 12, hi: "बालकाण्ड १२ दिन में", en: "Balakanda in 12 days" },
		{ id: "chanakya15", book: "chanakya-niti", days: 15, hi: "चाणक्य नीति १५ दिन में", en: "Chanakya Niti in 15 days" },
		{ id: "kalki35", book: "kalki-purana", days: 35, hi: "कल्कि पुराण ३५ दिन में", en: "Kalki Purana in 35 days" }
	];
	const istDay = () => { const d = new Date(Date.now() + 5.5 * 3600e3); return Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 864e5); };
	homeExtras.push(async () => {
		const en = EN(), P = S.plan && PLANS.find((p) => p.id === S.plan.id), sec = h("section", { class: "plan-box" });
		if (!P) {
			const row = h("p", { class: "plan-pick" });
			for (const p of PLANS) {
				if (!bookById(p.book)) continue;
				const b = h("button", { class: "chip", type: "button" }, en ? p.en : p.hi);
				b.addEventListener("click", () => { S.plan = { id: p.id, start: istDay() }; save(); HL.route ? HL.route() : location.reload(); });
				row.append(b);
			}
			sec.append(h("p", { class: "eyebrow" }, T("पाठ योजना · Reading plan", "Reading plan")), h("p", { class: "note" }, T("रोज़ थोड़ा पढ़ें: एक योजना चुनें, आज का पाठ यहीं दिखेगा।", "Read a little every day: choose a plan and today's reading appears here.")), row);
			return sec;
		}
		const b = bookById(P.book), t = await toc(b), ch = t.chapters, nCh = ch.length;
		const day = Math.min(P.days, Math.max(1, istDay() - S.plan.start + 1));
		const upto = Math.ceil(nCh * day / P.days), from = Math.ceil(nCh * (day - 1) / P.days);   // today's chapters: [from, upto)
		const read = new Set((S.read && S.read[b.id]) || []), done = ch.filter((c) => read.has(String(c.n))).length;
		const today = ch.slice(from, upto), left = today.filter((c) => !read.has(String(c.n)));
		const behind = ch.slice(0, from).filter((c) => !read.has(String(c.n))).length;
		const stop = h("button", { class: "chip", type: "button" }, T("योजना बंद करें · Stop", "Stop plan"));
		stop.addEventListener("click", () => { delete S.plan; save(); HL.route ? HL.route() : location.reload(); });
		const link = (c) => h("a", { class: "chip plan-go", href: "#/" + b.id + "/" + c.n }, (en ? cTitle(c) : c.title) || String(c.n));
		const add = (...xs) => sec.append(...xs.filter(Boolean));
		add(
			h("p", { class: "eyebrow" }, (en ? P.en : P.hi) + " · " + T("दिन " + dev(day) + " / " + dev(P.days), "Day " + day + " of " + P.days)),
			h("p", { class: "plan-today" }, done >= nCh ? T("योजना पूरी हुई। बधाई! 🙏", "Plan complete. Well done! 🙏") : left.length ? T("आज का पाठ:", "Today's reading:") : T("आज का पाठ हो गया ✓", "Today's reading done ✓")),
			left.length && done < nCh ? h("p", { class: "plan-pick" }, ...left.map(link)) : null,
			behind ? h("p", { class: "note" }, T("पिछले दिनों के " + dev(behind) + " अध्याय बाकी हैं।", behind + " chapter" + (behind === 1 ? "" : "s") + " from earlier days still to read.")) : null,
			h("span", { class: "prog-bar plan-bar" }, h("i", { style: "width:" + Math.round(done / nCh * 100) + "%" })),
			h("p", { class: "note" }, T(dev(done) + " / " + dev(nCh) + " पढ़े · ", done + " of " + nCh + " read · "), stop));
		return sec;
	});

	// ---------- verse of the day (same for everyone on a date, by Indian time) ----------
	homeExtras.push(async () => {
		const b = bookById("gita");
		if (!b) return null;
		const t = await toc(b);
		const ist = new Date(Date.now() + 5.5 * 3600e3);
		const day = Math.floor(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) / 864e5);
		const total = t.chapters.reduce((a, c) => a + (c.count || 0), 0);
		let k = ((day * 337) % total + total) % total; // 337 is prime to 700, so every verse comes round
		let c = t.chapters[0];
		for (const x of t.chapters) { if (k < x.count) { c = x; break; } k -= x.count; }
		const ch = await chapter(b, c.n);
		const verses = ch.doc.items.filter((x) => x.text);
		const it = verses[Math.min(k, verses.length - 1)];
		if (!it) return null;
		if (EN()) return h("section", { class: "votd", lang: "en" },
			h("p", { class: "eyebrow" }, "Verse of the day"),
			h("p", { class: "tr-text votd-tr" }, it.tr || iast(it.text)),
			it.en ? h("p", { class: "votd-hi votd-en" }, it.en) : null,
			h("a", { href: verseUrl(b, c.n, it.id) }, "Bhagavad Gita " + c.n + "." + label(it.n || "") + " →"),
			shareRow("Bhagavad Gita " + c.n + "." + label(it.n || ""), (it.tr || iast(it.text)) + (it.en ? "\n\n" + it.en : ""), verseUrl(b, c.n, it.id)));
		return h("section", { class: "votd" },
			h("p", { class: "eyebrow" }, "आज का श्लोक"),
			HL.lines(it.text, "sa-text"),
			it.hi ? h("p", { class: "votd-hi", lang: "hi" }, it.hi) : null,
			h("a", { href: verseUrl(b, c.n, it.id) }, b.title + " " + dev(c.n) + "." + (it.n || "") + " →"),
			shareRow(b.title + " " + dev(c.n) + "." + (it.n || ""), it.text + (it.hi ? "\n\n" + it.hi : ""), verseUrl(b, c.n, it.id)));
	});

	// ---------- read aloud ----------
	// The device's own voice reads the verse, line by line: the line being read is marked and kept in view.
	// The voice and the speed are chosen in the settings sheet (Aa) and remembered. Play goes on verse after verse,
	// across chapters, until Stop; the phone's lock-screen buttons (Media Session) can pause it or skip a verse, and
	// the screen can be kept on while it plays (Wake Lock), because many phones stop the voice when the screen goes off.
	const synth = window.speechSynthesis;
	const canSpeak = !!(synth && window.SpeechSynthesisUtterance);
	const TTS = S.tts = Object.assign({ rate: 0.85, wake: true, meaning: false }, S.tts || {});
	const RATES = [ 0.6, 0.75, 0.85, 1, 1.2 ];
	let voices = [], voicesReady = false;
	const vlang = (v) => String(v.lang || "").replace("_", "-");
	const loadVoices = () => {
		try { voices = (canSpeak && synth.getVoices()) || []; } catch (e) { voices = []; }
		if (voices.length) voicesReady = true;
		document.dispatchEvent(new Event("hl:voices"));
	};
	if (canSpeak) {
		loadVoices();
		if ("onvoiceschanged" in synth) synth.addEventListener("voiceschanged", loadVoices);
		setTimeout(() => { voicesReady = true; loadVoices(); }, 1500);   // some browsers never announce their list
	}
	// voices that can read Devanagari: Hindi first in most browsers, Sanskrit, Marathi and Nepali where present
	const devVoices = () => voices.filter((v) => /^(sa|hi|mr|ne)\b/i.test(vlang(v)));
	const enVoices = () => voices.filter((v) => /^en\b/i.test(vlang(v)));
	const hasDevVoice = () => devVoices().length > 0;
	// the chosen voice, or the best one; when offline only the voices kept on the device can speak
	function voiceFor(en) {
		const online = navigator.onLine !== false;
		const list = (en ? enVoices() : devVoices()).filter((v) => online || v.localService);
		const want = en ? TTS.voiceEn : TTS.voice;
		const chosen = want && list.find((v) => v.voiceURI === want);
		if (chosen) return chosen;
		for (const re of en ? [ /^en-IN/i, /^en-GB/i, /^en/i ] : [ /^sa/i, /^hi/i, /./ ]) {
			const v = list.find((x) => re.test(vlang(x)));
			if (v) return v;
		}
		return null;
	}
	const plainLatin = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/'/g, "");
	const clean = (s) => String(s).replace(/[॥|]+\s*[०-९0-9.]*\s*[॥|]*/g, ". ").replace(/।/g, ",");
	// prose is read a sentence at a time: some voices stop after about 15 seconds of one long piece
	function pieces(s) {
		const out = [];
		for (const part of String(s).split(/\n+|(?<=[।.!?;])\s+/)) {
			let p = part.trim();
			while (p.length > 240) {
				let cut = p.lastIndexOf(",", 220);
				if (cut < 80) cut = p.lastIndexOf(" ", 220);
				if (cut < 80) cut = 220;
				out.push(p.slice(0, cut + 1).trim());
				p = p.slice(cut + 1).trim();
			}
			if (p) out.push(p);
		}
		return out;
	}
	// what to read for one verse, as short pieces, each with the element to mark while it is read
	function chunksFor(it, box) {
		const out = [], q = (sel) => (box ? box.querySelector(sel) : null);
		const addLines = (text, sel, en, map) => {
			const els = box ? Array.from(box.querySelectorAll(sel + " .ln")) : [];
			String(text).split("\n").forEach((t, i) => { if (t.trim()) out.push({ t: map ? map(t) : t, el: els[i] || q(sel), en }); });
		};
		const addProse = (text, el, en) => pieces(text).forEach((t) => out.push({ t, el, en }));
		const prose = it.p != null || it.poem != null;
		if (EN()) {
			// English mode: the English meaning, or else the transliteration said by an English voice
			if (it.en) addProse(it.en, q(".meaning.en"), true);
			else if (it.text) addLines(it.tr || iast(it.text), ".tr-text", true, plainLatin);
			else if (prose) addProse(plainLatin(iast(it.p || it.poem)), box, true);
			else if (it.hi) addProse(plainLatin(iast(it.hi)), box, true);
			return out;
		}
		if (it.text) {
			addLines(it.text, ".sa-text", false);
			if (TTS.meaning && it.hi) addProse(it.hi, q(".meaning:not(.en)"), false);
		} else if (prose) addProse(it.p || it.poem, box, false);
		else if (it.hi) addProse(it.hi, q(".meaning:not(.en)"), false);
		else if (it.en) addProse(it.en, q(".meaning.en"), true);
		return out;
	}
	const itemTitle = (b, n, it, doc) => {
		const vl = it.text ? HL.verseLabel(b, it, doc)[0] : "";
		return bTitle(b) + " · " + num(n) + (vl && vl !== "#" ? " · " + vl : "");
	};
	// for the narrow bar: the verse first, then the chapter ("श्लोक ४७ · अध्याय २")
	const itemShort = (b, n, it, doc) => {
		const vl = it.text ? HL.verseLabel(b, it, doc)[0] : "";
		return (vl && vl !== "#" ? vl + " · " : "") + (b.unit || b.purana ? T("अध्याय ", "Chapter ") : T("भाग ", "Part ")) + num(n);
	};

	// ----- the player: one source at a time (the one-verse reader, the whole chapter, or a single verse) -----
	const P = { on: false, src: null, q: [], k: 0, token: 0, done: null, at: 0, errors: 0, moving: false, carry: null, title: "" };
	const still = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
	const clearLine = () => document.querySelectorAll(".reading-line").forEach((x) => x.classList.remove("reading-line"));
	const clearVerse = () => document.querySelectorAll(".reading").forEach((x) => x.classList.remove("reading"));
	function keepInView(el) {
		const r = el.getBoundingClientRect(), barH = bar && !bar.hidden ? bar.offsetHeight : 0;
		const foot = document.querySelector(".recite .rc-foot") || (matchMedia("(max-width: 700px)").matches ? view.querySelector(".pager") : null);
		const bottom = innerHeight - barH - (foot ? foot.offsetHeight : 0) - 12;
		if (r.top < 70 || r.bottom > bottom) el.scrollIntoView({ block: r.height > bottom - 90 ? "start" : "center", behavior: still() ? "auto" : "smooth" });
	}
	function sayNext() {
		clearLine();
		if (!P.on) return;
		const c = P.q[P.k];
		if (!c) { const d = P.done; P.done = null; if (d) d(); return; }
		if (c.el && c.el.isConnected) { c.el.classList.add("reading-line"); keepInView(c.el); }
		const u = new SpeechSynthesisUtterance(clean(c.t));
		const v = voiceFor(c.en);
		if (v) { u.voice = v; u.lang = v.lang; } else u.lang = c.en ? "en-IN" : "hi-IN";
		u.rate = TTS.rate;
		const tok = ++P.token;
		const fin = () => { if (tok !== P.token) return; P.token++; P.k++; setTimeout(sayNext, 120); };
		u.onstart = () => { P.errors = 0; P.at = Date.now(); };
		u.onend = fin;
		u.onerror = (e) => {
			if (tok !== P.token || (e && (e.error === "interrupted" || e.error === "canceled"))) return;
			// a voice that keeps failing (no voice, or the browser refusing to speak) must not race through the book
			if (++P.errors >= 3) { pause(); toast(T("आवाज़ रुक गई। फिर से चलाने के लिए ▶ दबाएँ।", "The voice stopped. Tap ▶ to go on.")); return; }
			fin();
		};
		P.at = Date.now();
		try { synth.speak(u); } catch (e) { fin(); }
	}
	function playCurrent() {
		if (!P.on || !P.src) return;
		const cur = P.src.load();
		if (!cur) { stop(); return; }
		clearVerse();
		if (cur.mark) cur.mark.classList.add("reading");
		P.title = cur.title || "";
		P.short = cur.short || P.title;
		P.book = cur.book || "";
		try { synth.cancel(); } catch (e) { /* ignore */ }
		P.q = cur.chunks; P.k = 0;
		P.done = async () => {
			const ok = await move(1);
			if (!ok) { const k = P.src && P.src.kind; stop(); if (k !== "one") toast(T("ग्रंथ पूरा हुआ", "End of the book")); }
		};
		paintBar(); meta();
		P.token++;
		sayNext();
	}
	// to the next (1) or previous (-1) verse; "carry" means a new chapter page opens and starts itself
	async function move(d) {
		if (!P.src) return false;
		P.moving = true;
		let ok = false;
		try { ok = await P.src.advance(d); } catch (e) { ok = false; }
		P.moving = false;
		if (ok === "carry") return true;
		if (ok) { if (P.on) setTimeout(playCurrent, 250); else P.q = []; }
		return ok;
	}
	async function skip(d) {
		if (!P.src) return;
		P.token++;
		try { synth.cancel(); } catch (e) { /* ignore */ }
		clearLine();
		const ok = await move(d);
		if (!ok && P.on) { P.k = 0; sayNext(); }   // nothing before the first verse: read this one again
	}
	function start(src) {
		stop(true);
		P.src = src; P.on = true; P.errors = 0;
		hold();
		playCurrent();
		sync();
	}
	function pause() {
		if (!P.src) return;
		P.on = false; P.token++;
		try { synth.cancel(); } catch (e) { /* ignore */ }
		clearLine();
		release(true);
		sync();
	}
	function resume() {
		if (!P.src) return;
		P.on = true; P.errors = 0;
		hold();
		if (P.q.length && P.k < P.q.length) { P.token++; sayNext(); } else playCurrent();
		sync();
	}
	function stop(quiet) {
		const had = !!P.src;
		P.on = false; P.src = null; P.q = []; P.k = 0; P.token++; P.done = null;
		try { if (canSpeak) synth.cancel(); } catch (e) { /* ignore */ }
		clearLine(); clearVerse();
		release(false);
		if (had || !quiet) sync();
	}

	// ----- lock screen and screen-off: Media Session, a silent sound that holds it, and Wake Lock -----
	// Speech alone does not show on the lock screen; a silent looping sound lets the phone show play, pause and skip.
	const ms = navigator.mediaSession;
	let hum = null, lock = null;
	function silentWav() {
		const sr = 8000, n = sr, buf = new ArrayBuffer(44 + n * 2), d = new DataView(buf);
		const w = (o, str) => { for (let i = 0; i < str.length; i++) d.setUint8(o + i, str.charCodeAt(i)); };
		w(0, "RIFF"); d.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt "); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true);
		d.setUint32(24, sr, true); d.setUint32(28, sr * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); w(36, "data"); d.setUint32(40, n * 2, true);
		return URL.createObjectURL(new Blob([ buf ], { type: "audio/wav" }));
	}
	function meta() {
		if (!ms) return;
		try {
			if (window.MediaMetadata) ms.metadata = new MediaMetadata({ title: P.title, artist: P.book, album: T("हिन्दी पुस्तकालय", "Hindi Library"), artwork: [ { src: new URL("assets/icon.svg", location.href).href, sizes: "512x512", type: "image/svg+xml" } ] });
			ms.playbackState = P.src ? (P.on ? "playing" : "paused") : "none";
		} catch (e) { /* not supported */ }
	}
	function handlers(on) {
		if (!ms) return;
		const set = (a, f) => { try { ms.setActionHandler(a, on ? f : null); } catch (e) { /* not supported */ } };
		set("play", resume); set("pause", pause); set("stop", () => stop());
		set("nexttrack", () => skip(1)); set("previoustrack", () => skip(-1));
	}
	async function wake() {
		if (!TTS.wake || !("wakeLock" in navigator) || lock || document.visibilityState !== "visible") return;
		try { lock = await navigator.wakeLock.request("screen"); lock.addEventListener("release", () => { lock = null; }); } catch (e) { lock = null; }
	}
	function hold() {
		try {
			if (!hum) { hum = new Audio(silentWav()); hum.loop = true; hum.setAttribute("aria-hidden", "true"); }
			const pr = hum.play();
			if (pr && pr.catch) pr.catch(() => { /* not allowed: the voice still plays, only without lock-screen buttons */ });
		} catch (e) { /* no audio element */ }
		handlers(true); meta(); wake();
	}
	function release(paused) {
		try { if (hum) hum.pause(); } catch (e) { /* ignore */ }
		if (lock) { lock.release().catch(() => {}); lock = null; }
		if (!paused) handlers(false);
		meta();
	}
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState !== "visible" || !P.on) return;
		wake();
		// the browser may have stopped the voice while the screen was off or the tab hidden: go on from the same line
		try { if (synth.paused) synth.resume(); } catch (e) { /* ignore */ }
		setTimeout(() => { if (P.on && !synth.speaking && !synth.pending) { P.token++; sayNext(); } }, 400);
	});
	// a voice that falls silent without saying so (it happens on some phones) is started again on the same line
	setInterval(() => {
		if (!P.on || !canSpeak || document.visibilityState !== "visible") return;
		if (!synth.speaking && !synth.pending && Date.now() - P.at > 4000) { P.token++; sayNext(); }
	}, 3000);

	// ----- the bar shown while reading aloud: previous, pause, next, what is being read, speed, voice, stop -----
	const PAUSE_ICON = '<rect x="7" y="6" width="3.5" height="12" rx="1"/><rect x="13.5" y="6" width="3.5" height="12" rx="1"/>';
	let bar = null;
	const noVoiceText = () => T("इस फ़ोन/कंप्यूटर में हिन्दी आवाज़ नहीं है, इसलिए देवनागरी ठीक से नहीं पढ़ी जाएगी।", "This device has no Hindi voice, so the Devanagari may be skipped or misread.");
	function paintBar() {
		if (!bar) {
			const b = (cls, label, icon, f) => { const x = h("button", { class: "ibtn " + cls, type: "button", "aria-label": label, title: label }, svg(icon)); x.addEventListener("click", f); return x; };
			bar = h("div", { class: "tts-bar", role: "region", "aria-label": "Read aloud", hidden: true },
				h("div", { class: "tts-row" },
					b("tts-prev", T("पिछला श्लोक · Previous verse", "Previous verse"), ICON.prev, () => skip(-1)),
					b("tts-toggle", "Pause", PAUSE_ICON, () => (P.on ? pause() : resume())),
					b("tts-next", T("अगला श्लोक · Next verse", "Next verse"), ICON.next, () => skip(1)),
					h("span", { class: "tts-now", "aria-live": "polite" }),
					h("button", { class: "chip tts-rate", type: "button", title: T("गति · Speed", "Speed") }),
					b("tts-set", T("आवाज़ और गति · Voice and speed", "Voice and speed"), ICON.sliders, () => HL.openSettings("#listen-settings")),
					b("tts-stop", T("बंद करें · Stop", "Stop reading"), ICON.close, () => stop())),
				h("p", { class: "tts-warn", hidden: true }, h("span"), " ",
					h("button", { class: "linkish", type: "button", onclick: () => HL.openSettings("#listen-settings") }, T("हिन्दी आवाज़ कैसे जोड़ें", "How to add one"))));
			bar.querySelector(".tts-rate").addEventListener("click", () => {
				TTS.rate = RATES[(RATES.indexOf(TTS.rate) + 1) % RATES.length] || 0.85; save();
				// say the current line again at the new speed
				if (P.on) { P.token++; try { synth.cancel(); } catch (e) { /* ignore */ } setTimeout(sayNext, 80); }
				paintBar();
			});
			document.body.append(bar);
			window.addEventListener("resize", placeBar);
		}
		const show = !!P.src && P.src.kind !== "one";
		bar.hidden = !show;
		document.body.classList.toggle("tts-on", show);
		if (!show) return;
		const tg = bar.querySelector(".tts-toggle");
		tg.replaceChildren(svg(P.on ? PAUSE_ICON : ICON.play));
		tg.setAttribute("aria-label", P.on ? T("रोकें · Pause", "Pause") : T("चलाएँ · Play", "Play"));
		tg.title = tg.getAttribute("aria-label");
		const now = bar.querySelector(".tts-now");
		now.textContent = P.short || P.title;
		now.title = P.title;
		bar.querySelector(".tts-rate").textContent = String(TTS.rate).replace(/^0/, "0") + "×";
		const warn = bar.querySelector(".tts-warn");
		warn.hidden = EN() || !voicesReady || hasDevVoice();
		warn.firstChild.textContent = noVoiceText();
		placeBar();
	}
	function placeBar() {
		if (!bar || bar.hidden) return;
		const foot = document.querySelector(".recite .rc-foot") || (matchMedia("(max-width: 700px)").matches ? view.querySelector(".pager") : null);
		bar.style.bottom = (foot ? foot.offsetHeight : 0) + "px";
		document.body.style.setProperty("--tts-h", bar.offsetHeight + "px");
	}
	document.addEventListener("hl:voices", () => { if (bar && !bar.hidden) paintBar(); });
	// every play button shows whether it is the one playing
	function sync() {
		paintBar(); meta();
		const k = P.src && P.src.kind;
		document.querySelectorAll(".rc-play").forEach((x) => {
			const on = k === "rc" && P.on;
			x.setAttribute("aria-pressed", String(on));
			x.replaceChildren(svg(on ? PAUSE_ICON : ICON.play));
		});
		document.querySelectorAll(".chip.listen").forEach((x) => {
			const on = k === "chapter";
			x.setAttribute("aria-pressed", String(on));
			x.lastChild.textContent = on ? T(" रोकें", " Stop") : T(" पूरा अध्याय सुनें", " Listen to the chapter");
		});
		document.querySelectorAll(".ibtn.speak").forEach((x) => { if (k === "one" && P.src.btn === x) x.setAttribute("aria-pressed", "true"); else x.removeAttribute("aria-pressed"); });
	}

	// ----- sources -----
	// the one-verse reader: the verse on screen, then the next, across chapters
	const reciteSource = () => ({
		kind: "rc",
		load() {
			const R = HL.reciting();
			if (!R || !R.root.isConnected) return null;
			const box = R.root.querySelector(".rc-card > :first-child");
			return { chunks: chunksFor(R.it, box), title: itemTitle(R.b, R.n, R.it, R.doc), short: itemShort(R.b, R.n, R.it, R.doc), book: bTitle(R.b) };
		},
		async advance(d) {
			const R = HL.reciting();
			if (!R) return false;
			if (d > 0 ? R.last() : R.first()) return false;
			await R.go(d);
			return !!HL.reciting();
		},
	});
	// the whole-chapter page: each verse is marked and scrolled to; at the end the next chapter opens and goes on
	const chapterSource = (b, n, doc, items, i0) => ({
		kind: "chapter", b, i: i0,
		load() {
			const it = items[this.i];
			if (!it) return null;
			const el = document.getElementById("v-" + it.id);
			if (!el) return null;
			return { chunks: chunksFor(it, el), mark: el, title: itemTitle(b, n, it, doc), short: itemShort(b, n, it, doc), book: bTitle(b) };
		},
		async advance(d) {
			const j = this.i + d;
			if (j >= 0 && j < items.length) { this.i = j; return true; }
			if (d < 0) return false;
			const a = view.querySelector(".pager a.next");
			if (!a) return false;
			P.carry = { book: b.id };
			location.hash = a.getAttribute("href");
			return "carry";
		},
	});

	if (canSpeak) {
		// the speaker button on a verse: read just that verse
		toolMakers.push((b, n, it) => {
			const text = EN() ? it.en || it.tr || it.text || it.hi : it.text || it.hi || it.en;
			if (!text) return null;
			const btn = h("button", { class: "ibtn speak", title: T("सुनें · Read aloud", "Read aloud"), "aria-label": "Read aloud" }, svg(ICON.speak));
			btn.addEventListener("click", () => {
				if (P.src && P.src.kind === "one" && P.src.btn === btn) { stop(); return; }
				start({
					kind: "one", btn,
					load() {
						const box = btn.closest(".verse") || document.querySelector(".recite .rc-card > :first-child");
						return { chunks: chunksFor(it, box), title: bTitle(b), book: bTitle(b) };
					},
					async advance() { return false; },
				});
				if (!EN() && voicesReady && !hasDevVoice()) toast(noVoiceText());
			});
			return btn;
		});
		window.addEventListener("hashchange", () => { if (P.carry) { try { synth.cancel(); } catch (e) { /* ignore */ } clearLine(); } else stop(true); });
		// Play in the one-verse reader
		document.addEventListener("hl:recite", (e) => {
			const { top } = e.detail;
			if (!top) return;
			const on = !!(P.src && P.src.kind === "rc" && P.on);
			const btn = h("button", { class: "ibtn rc-play", "aria-pressed": String(on), "aria-label": T("सुनाते चलें · Play", "Play: read verse after verse"), title: T("सुनाते चलें · Play", "Play: read verse after verse") }, svg(on ? PAUSE_ICON : ICON.play));
			btn.addEventListener("click", () => {
				if (P.src && P.src.kind === "rc") { if (P.on) pause(); else resume(); return; }
				start(reciteSource());   // (the bar says so if there is no Hindi voice)
			});
			top.insertBefore(btn, top.querySelector(".aa"));
			if (P.src) placeBar();
		});
		// the verse on screen changed: a reader who taps Next while it plays hears the new verse
		let vt = null;
		document.addEventListener("hl:verse", () => {
			if (!P.src || P.moving) return;
			if (P.src.kind === "one") { stop(); return; }
			if (P.src.kind !== "rc") return;
			clearTimeout(vt);
			if (!P.on) { P.q = []; return; }
			try { synth.cancel(); } catch (e) { /* ignore */ }
			P.token++;
			vt = setTimeout(playCurrent, 250);
		});
		// Listen to the whole chapter
		document.addEventListener("hl:chapter", (e) => {
			const { b, n, doc, head, covered } = e.detail, en = EN();
			const items = doc.items.filter((it) => (en ? it.en || it.tr || it.text || it.p || it.poem : it.text || it.hi || it.p || it.poem));
			const carry = P.carry && P.carry.book === b.id;
			P.carry = null;
			if (covered || items.length < 2) { if (carry) stop(); return; }   // the one-verse reader has its own controls
			const btn = h("button", { class: "chip listen", type: "button", "aria-pressed": "false" }, svg(ICON.speak), T(" पूरा अध्याय सुनें", " Listen to the chapter"));
			btn.addEventListener("click", () => {
				if (P.src && P.src.kind === "chapter") { stop(); return; }
				// from the verse at the top of the screen, if the reader has scrolled down; else from the start
				const L = S.last[b.id];
				let i0 = 0;
				if (window.scrollY > 300 && L && String(L.n) === String(n) && L.id) i0 = Math.max(0, items.findIndex((x) => x.id === L.id));
				start(chapterSource(b, n, doc, items, i0));
			});
			const set = h("button", { class: "chip ghost", type: "button", onclick: () => HL.openSettings("#listen-settings") }, T("आवाज़ और गति", "Voice and speed"));
			head.append(h("p", { class: "listen-row" }, btn, " ", set));
			if (carry) start(chapterSource(b, n, doc, items, 0));
		});
	}

	// ----- the Listening part of the settings sheet -----
	HL.settingsExtras.push(({ seg }) => {
		const en = EN();
		const box = h("div", { class: "listen-set", id: "listen-settings" }, h("h3", null, T("सुनना · Listening", "Listening")));
		if (!canSpeak) {
			box.append(h("p", { class: "note" }, T("यह ब्राउज़र पढ़कर नहीं सुना सकता। Chrome, Edge या Safari में खोलें।", "This browser cannot read text aloud. Try Chrome, Edge or Safari.")));
			return box;
		}
		const sel = h("select", { "aria-label": T("आवाज़ · Voice", "Voice") });
		const warn = h("div", { class: "voice-help", hidden: true });
		const fill = () => {
			const list = en ? enVoices() : devVoices(), cur = en ? TTS.voiceEn : TTS.voice;
			sel.replaceChildren(h("option", { value: "" }, en ? "Automatic (the best English voice)" : "अपने-आप · Automatic (best Hindi voice)"),
				...list.map((v) => h("option", { value: v.voiceURI, selected: v.voiceURI === cur }, v.name + " · " + vlang(v) + (v.localService ? "" : T(" · इंटरनेट चाहिए", " · needs internet")))));
			const none = !en && voicesReady && !hasDevVoice();
			warn.hidden = !none;
			sel.disabled = !list.length;
		};
		sel.addEventListener("change", () => { if (en) TTS.voiceEn = sel.value || undefined; else TTS.voice = sel.value || undefined; save(); });
		document.addEventListener("hl:voices", fill);
		const test = h("button", { class: "chip", type: "button" }, T("▶ सुनकर देखें", "▶ Test"));
		test.addEventListener("click", () => {
			try { synth.cancel(); } catch (e) { /* ignore */ }
			const u = new SpeechSynthesisUtterance(en ? "Thy business is with the action only, never with its fruits." : "कर्मण्येवाधिकारस्ते मा फलेषु कदाचन");
			const v = voiceFor(en);
			if (v) { u.voice = v; u.lang = v.lang; } else u.lang = en ? "en-IN" : "hi-IN";
			u.rate = TTS.rate;
			synth.speak(u);
		});
		warn.append(
			h("p", null, h("b", null, T("इस फ़ोन/कंप्यूटर में हिन्दी आवाज़ नहीं है।", "No Hindi voice is installed on this device.")), " ",
				T("तब देवनागरी किसी दूसरी आवाज़ से पढ़ी जाती है, जो उसे छोड़ सकती है या ग़लत बोल सकती है। हिन्दी आवाज़ मुफ़्त जोड़ी जा सकती है:", "The verses are then read by another voice, which may skip the Devanagari or say it wrongly. A Hindi voice can be added for free:")),
			h("ul", null,
				h("li", null, "Android: Settings › Accessibility › Text-to-speech › Google › ", T("हिन्दी (भारत) डाउनलोड करें", "download Hindi (India)")),
				h("li", null, "iPhone / iPad: Settings › Accessibility › Spoken Content › Voices › Hindi (Lekha)"),
				h("li", null, "Mac: System Settings › Accessibility › Spoken Content › System voice › Manage Voices › Hindi"),
				h("li", null, "Windows: Settings › Time & language › Speech › Add voices › Hindi"),
				h("li", null, T("कंप्यूटर पर Chrome या Edge में इंटरनेट रहते ‘Google हिन्दी’ जैसी आवाज़ अपने-आप मिलती है।", "On a computer, Chrome and Edge also offer online Hindi voices (such as ‘Google हिन्दी’) while connected."))),
			h("p", null, T("आवाज़ जोड़ने के बाद यह पन्ना फिर से खोलें।", "After adding a voice, reload this page.")));
		fill();
		const rateIs = () => String(TTS.rate);
		box.append(
			h("div", { class: "row" }, h("span", null, en ? "Voice" : "आवाज़ · Voice"), h("div", { class: "voice-pick" }, sel, test)),
			warn,
			h("div", { class: "row" }, h("span", null, en ? "Speed" : "गति · Speed"),
				seg(RATES.map((r) => [ String(r), r + "×" ]), rateIs, (v) => { TTS.rate = +v; save(); paintBar(); })),
			en ? null : h("div", { class: "row" }, h("span", null, "क्या पढ़ें · What to read"),
				seg([ [ "verse", "केवल श्लोक · Verse" ], [ "meaning", "श्लोक + अर्थ · Verse + meaning" ] ], () => (TTS.meaning ? "meaning" : "verse"), (v) => { TTS.meaning = v === "meaning"; save(); })),
			"wakeLock" in navigator ? h("div", { class: "row" }, h("span", null, en ? "While playing" : "चलते समय · While playing"),
				seg([ [ "on", T("स्क्रीन जगी रहे · Keep screen on", "Keep the screen on") ], [ "off", T("बंद हो सकती है · Let it sleep", "Let it sleep") ] ], () => (TTS.wake ? "on" : "off"), (v) => { TTS.wake = v === "on"; save(); if (!TTS.wake && lock) { lock.release().catch(() => {}); lock = null; } else if (P.on) wake(); })) : null,
			h("p", { class: "sheet-help" }, T("स्क्रीन बंद होने पर कई फ़ोन आवाज़ रोक देते हैं; ‘स्क्रीन जगी रहे’ से पढ़ना चलता रहता है। चलते समय लॉक-स्क्रीन पर रोकें/अगला बटन भी मिलते हैं (जहाँ ब्राउज़र देता है)।",
				"Many phones stop the voice when the screen turns off; ‘Keep the screen on’ keeps it going. While it plays, the lock screen shows pause and next where the browser allows.")));
		return box;
	});
})();
