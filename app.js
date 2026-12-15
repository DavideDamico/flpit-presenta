/* Flpit Italia — brochure interattiva per i ristoratori.
   Tutto resta sul dispositivo: preparazione, diario e listino (caricato da file, mai nel codice). */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nuovoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const pad = n => String(n).padStart(2, '0');
  const isoGiorno = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const durata = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };
  const numIt = (n, dec = 0) => n.toLocaleString('it-IT', { minimumFractionDigits: dec, maximumFractionDigits: dec });

  /* ---------------- Movimento ----------------
     Tocco 120 ms · Interfaccia 280 ms · Scena 640 ms · Cinema 1100 ms · Uscita 200 ms */
  const MOTO = { tocco: 120, ui: 280, scena: 640, cinema: 1100, uscita: 200,
    entra: 'cubic-bezier(.16,1,.3,1)', gira: 'cubic-bezier(.65,0,.35,1)', esce: 'cubic-bezier(.7,0,.84,0)' };
  const RIDOTTO = window.matchMedia('(prefers-reduced-motion: reduce)');
  // Tornando indietro la scena nuova si scopre sotto quella vecchia: le sue animazioni d'ingresso partono un po' dopo,
  // così si vedono. Regola: lo stato finale di ogni elemento sta nel CSS o nello stile inline, mai solo in fill:'forwards'.
  let ritardo = 0;
  function anima(el, kf, o = {}) {
    if (!el || !el.animate) return null;
    const opt = Object.assign({ duration: MOTO.scena, easing: MOTO.entra, fill: 'backwards' }, o);
    if (ritardo) opt.delay = (opt.delay || 0) + ritardo;
    if (RIDOTTO.matches) { opt.duration = 1; opt.delay = 0; if (opt.iterations === Infinity) return null; }
    try { return el.animate(kf, opt); } catch (e) { return null; }
  }
  const finito = a => a && a.finished ? a.finished.catch(() => {}) : Promise.resolve();
  const ferma = el => { if (el && el.getAnimations) el.getAnimations({ subtree: true }).forEach(a => a.cancel()); };
  const attendi = ms => new Promise(r => setTimeout(r, RIDOTTO.matches ? 0 : ms));
  const dopo = (fn, ms) => setTimeout(fn, RIDOTTO.matches ? 0 : ms + ritardo);

  /* ---------------- Memoria locale ---------------- */
  const K = { prep: 'fp-prep', diario: 'fp-diario', contatti: 'fp-contatti', listino: 'fp-listino', cambio: 'fp-cambio' };
  const leggi = (k, base) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? base : v; } catch (e) { return base; } };
  const scrivi = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { toast('Memoria del dispositivo piena'); return false; } };

  const prep = Object.assign({ nome: '', citta: '', tavoli: 0, percorso: 'completo', suoni: false }, leggi(K.prep, {}));
  prep.tavoli = 0; prep.percorso = 'completo'; // tavoli e percorso breve tolti dalla preparazione (Davide)

  function toast(t, ms = 2400) {
    const el = $('#toast'); el.textContent = t; el.hidden = false;
    anima(el, [{ opacity: 0, transform: 'translate(-50%,12px)' }, { opacity: 1, transform: 'translate(-50%,0)' }], { duration: MOTO.ui });
    clearTimeout(toast.t); toast.t = setTimeout(() => { el.hidden = true; }, ms);
  }

  /* ---------------- Suoni (Web Audio: niente ritardi su iPhone) ---------------- */
  // Un suono per ogni azione; dove ci sono più file se ne sceglie uno a caso (mai lo stesso due volte di fila)
  // e a ogni riproduzione la velocità cambia di ±5%, così non suonano mai identici.
  const SUONI = {
    passa: { f: ['passa-1', 'passa-2', 'passa-3'], vol: .22 },  // scena successiva
    torna: { f: ['torna-1', 'torna-2'], vol: .2 },              // scena precedente
    accende: { f: ['accende'], vol: .3 },                       // la lampada si accende
    giro: { f: ['giro'], vol: .32 },                            // la lampada gira
    appoggia: { f: ['appoggia-1', 'appoggia-2'], vol: .5 },     // la lampada tocca il tavolo
    rosso: { f: ['rosso'], vol: .28 },                          // segnale rosso: campanello di servizio
    chiama: { f: ['chiama'], vol: .35 },                        // scena 2: forchetta sul bicchiere
    chiamata: { f: ['chiamata'], vol: .16 },                    // scena 5: un tavolo chiama
    carta: { f: ['carta-1', 'carta-2'], vol: .4 },              // carta dei vantaggi girata
    colore: { f: ['colore'], vol: .28 },                        // colore scelto (nota diversa per colore)
    tocco: { f: ['tocco'], vol: .35 },                          // tocco su un dettaglio
    scelta: { f: ['scelta'], vol: .28 },                        // bundle scelto
    scompone: { f: ['scompone'], vol: .22 },                    // la lampada si scompone
    impila: { f: ['impila'], vol: .4 },                         // dischi che si impilano
    salva: { f: ['salva'], vol: .28 }                           // ordine confermato
  };
  const FILE_SUONI = [...new Set(Object.values(SUONI).flatMap(s => s.f))];
  let actx = null; const buffer = {}, ultimo = {};
  function sbloccaAudio() {
    if (!prep.suoni) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!actx) {
      actx = new AC();
      FILE_SUONI.forEach(n => fetch(`audio/${n}.wav`).then(r => r.arrayBuffer())
        .then(b => new Promise((ok, ko) => actx.decodeAudioData(b, ok, ko))).then(buf => { buffer[n] = buf; }).catch(() => {}));
    }
    if (actx.state === 'suspended') actx.resume();
  }
  function suona(k, opz = {}) {
    const def = SUONI[k];
    if (!prep.suoni || !actx || !def) return;
    let scelti = def.f.filter(n => buffer[n]);
    if (scelti.length > 1) scelti = scelti.filter(n => n !== ultimo[k]);
    if (!scelti.length) return;
    const n = scelti[Math.floor(Math.random() * scelti.length)]; ultimo[k] = n;
    const s = actx.createBufferSource(); s.buffer = buffer[n];
    s.playbackRate.value = (opz.rate || 1) * (0.95 + Math.random() * 0.1);
    const g = actx.createGain(); g.gain.value = def.vol * (opz.vol || 1) * (0.9 + Math.random() * 0.2);
    s.connect(g); g.connect(actx.destination); s.start();
  }
  function aggiornaIconaSuono() {
    $('#btn-suono use').setAttribute('href', prep.suoni ? '#i-suono' : '#i-muto');
    $('#btn-suono').classList.toggle('attivo', prep.suoni);
    $('#p-suoni').setAttribute('aria-checked', String(prep.suoni));
  }

  /* ---------------- Schermo sempre acceso ---------------- */
  let wakeLock = null;
  async function tieniAcceso() {
    try { if ('wakeLock' in navigator && !document.hidden && !$('#show').hidden) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) {}
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tieniAcceso(); });

  /* ---------------- Lampada ---------------- */
  function creaLampada(opz = {}) {
    const d = document.createElement('div');
    d.className = 'lampada' + (opz.cls ? ' ' + opz.cls : '');
    d.innerHTML = '<span class="alone"></span><span class="lid" data-parte="lid"></span><span class="cap capt" data-parte="capt"></span>' +
      '<span class="corpo" data-parte="body"><span class="batt" data-parte="batt"></span>' + (opz.nome ? '<span class="nome-stampa"></span>' : '') +
      '<span class="marchio">Flpit</span></span><span class="cap capb" data-parte="capb"></span><span class="rim"></span>';
    return d;
  }
  const L = {};
  $$('[data-lampada]').forEach(s => { const k = s.dataset.lampada; L[k] = creaLampada({ nome: k === 'nome' || k === 'hero' || k === 'fine', cls: k === 'nome' ? 'solo-nome' : '' }); s.appendChild(L[k]); });

  /* ---------------- Percorsi ---------------- */
  const TUTTE = ['benvenuto', 'domanda', 'funziona', 'sala', 'atmosfera', 'tecnica', 'stazione', 'nome', 'vantaggi', 'passo'];
  // parole scritte sopra le barre in alto (scelte da Davide); la prima e le ultime restano senza
  const ETICHETTE = { domanda: 'Disagio', funziona: 'Girala', sala: 'Tavoli', atmosfera: 'Colore', tecnica: 'Componenti', stazione: 'Ricarica', nome: 'Logo', vantaggi: 'Vantaggi' };
  const scenaEl = id => $(`.scena[data-scena="${id}"]`);
  const titoloScena = id => scenaEl(id).dataset.titolo;

  let pres = null; // presentazione in corso
  let percorso = TUTTE, idx = 0, inTransizione = false;

  function nuovaPresentazione(vetrina) {
    pres = { vetrina, scelte: { colore: null, bundle: consigliaBundle(prep.tavoli), logo: null }, visitate: new Set(), diario: null, tScena: Date.now() };
    if (!vetrina) iniziaDiario();
  }

  function avvia(vetrina) {
    nuovaPresentazione(vetrina);
    percorso = TUTTE;
    idx = 0;
    $('#prep').hidden = true; $('#show').hidden = false;
    $('#show').classList.toggle('vetrina', vetrina);
    $$('.scena').forEach(s => { s.classList.remove('attiva'); s.style.zIndex = ''; });
    aggiornaIconaSuono();
    sbloccaAudio(); tieniAcceso();
    mostra(0, 0);
  }

  function chiudiPresentazione() {
    if (!pres) return;
    segnaTempo();
    const id = percorso[idx]; if (SCENE[id] && SCENE[id].esce) SCENE[id].esce(scenaEl(id));
    $$('.scena').forEach(s => { ferma(s); s.classList.remove('attiva'); });
    pres = null;
    try { if (wakeLock) wakeLock.release(); } catch (e) {} wakeLock = null;
    $('#show').hidden = true; $('#prep').hidden = false;
    disegnaPrep(); window.scrollTo(0, 0);
  }

  function aggiornaBarra() {
    $('#avanzamento').innerHTML = percorso.map((id, k) => `<i class="${k < idx ? 'fatto' : k === idx ? 'ora' : ''}">${ETICHETTE[id] ? `<b>${ETICHETTE[id]}</b>` : ''}</i>`).join('');
    adattaEtichette();
    $('#btn-indietro').disabled = idx === 0;
    $('#btn-avanti').disabled = idx === percorso.length - 1;
  }

  // Le parole devono stare sopra la propria barra: se la più lunga non ci sta si rimpicciolisce il corpo;
  // sotto i 7px (telefono) si mostra solo la parola della scena in corso.
  function adattaEtichette() {
    const av = $('#avanzamento'); if (!av || !av.offsetWidth) return;
    av.classList.remove('stretta'); av.style.removeProperty('--et');
    let r = Infinity;
    $$('#avanzamento b').forEach(b => { r = Math.min(r, (b.parentElement.offsetWidth - 2) / b.scrollWidth); });
    if (r === Infinity) return;
    const corpo = Math.min(11, 10 * r);
    if (corpo < 7) av.classList.add('stretta'); else av.style.setProperty('--et', corpo.toFixed(1) + 'px');
  }
  window.addEventListener('resize', () => requestAnimationFrame(adattaEtichette));
  if (document.fonts) document.fonts.ready.then(adattaEtichette);

  function origineCerchio(el) {
    const l = el && el.querySelector('.lampada');
    const r = l && l.getBoundingClientRect();
    if (!r || !r.width) return '50% 50%';
    return `${Math.round(r.left + r.width / 2)}px ${Math.round(r.top + r.height / 2)}px`;
  }

  function mostra(n, dir) {
    if (n < 0 || n >= percorso.length || (inTransizione && dir !== 0)) return;
    const vecchiaId = percorso[idx], nuovaId = percorso[n];
    const vecchia = scenaEl(vecchiaId), nuova = scenaEl(nuovaId);
    if (dir !== 0) { segnaTempo(); if (SCENE[vecchiaId] && SCENE[vecchiaId].esce) SCENE[vecchiaId].esce(vecchia); }
    idx = n; pres.visitate.add(nuovaId); pres.tScena = Date.now();
    aggiornaBarra();
    nuova.classList.add('attiva');
    ritardo = dir < 0 && !RIDOTTO.matches ? 380 : 0;
    try { entraScena(nuova); } finally { ritardo = 0; }
    if (dir === 0 || vecchia === nuova) { if (vecchia !== nuova) vecchia.classList.remove('attiva'); return; }

    inTransizione = true;
    const o = origineCerchio(dir > 0 ? vecchia : nuova);
    const pieno = `circle(150% at ${o})`, vuoto = `circle(0% at ${o})`;
    let a;
    if (dir > 0) {
      nuova.style.zIndex = 2; vecchia.style.zIndex = 1;
      a = anima(nuova, [{ clipPath: vuoto, webkitClipPath: vuoto }, { clipPath: pieno, webkitClipPath: pieno }], { duration: 760, easing: MOTO.entra, fill: 'none' });
      anima(vecchia, [{ opacity: 1, transform: 'none' }, { opacity: .35, transform: 'scale(.97)' }], { duration: 760, fill: 'none' });
    } else {
      vecchia.style.zIndex = 2; nuova.style.zIndex = 1;
      a = anima(vecchia, [{ clipPath: pieno, webkitClipPath: pieno }, { clipPath: vuoto, webkitClipPath: vuoto }], { duration: 620, easing: MOTO.gira, fill: 'forwards' });
    }
    suona(dir > 0 ? 'passa' : 'torna');
    const chiudi = () => {
      if (!inTransizione) return;
      inTransizione = false;
      // solo la scena corrente resta visibile (anche se una transizione precedente è stata interrotta)
      $$('.scena.attiva').forEach(s => { if (s.dataset.scena !== percorso[idx]) { s.classList.remove('attiva'); ferma(s); } });
      vecchia.style.zIndex = ''; nuova.style.zIndex = '';
    };
    finito(a).then(chiudi); setTimeout(chiudi, 1000);
  }
  const vai = d => { if (pres && !pres.vetrina) mostra(idx + d, d); };

  // Ingresso comune: le righe del titolo salgono, poi il resto compare in cascata.
  function entraScena(el) {
    const id = el.dataset.scena;
    const righe = $$('.riga > span', el);
    righe.forEach((s, k) => anima(s, [{ transform: 'translateY(108%)' }, { transform: 'translateY(0)' }], { delay: 120 + k * 80 }));
    $$('[data-in]', el).forEach((s, k) => anima(s, [{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], { delay: 280 + righe.length * 60 + k * 70 }));
    if (SCENE[id] && SCENE[id].entra) SCENE[id].entra(el);
  }

  /* ---------------- Diario ---------------- */
  function iniziaDiario() {
    pres.diario = { id: nuovoId(), locale: prep.nome || 'Senza nome', citta: prep.citta, tavoli: prep.tavoli, percorso: prep.percorso,
      inizio: new Date().toISOString(), fine: null, scene: {}, conferma: false };
    pres.tScena = Date.now();
  }
  function segnaTempo() {
    if (!pres || !pres.diario) return;
    const id = percorso[idx];
    const ms = Math.min(Date.now() - pres.tScena, 10 * 60 * 1000);
    pres.diario.scene[id] = (pres.diario.scene[id] || 0) + ms;
    pres.tScena = Date.now();
    pres.diario.fine = new Date().toISOString();
    const elenco = leggi(K.diario, []).filter(d => d.id !== pres.diario.id);
    elenco.unshift(pres.diario);
    scrivi(K.diario, elenco.slice(0, 100));
  }

  /* =====================================================================
     SCENE
     ===================================================================== */
  const SCENE = {};

  /* 01 Benvenuto e vetrina */
  const FRASI_VETRINA = ['Gira la luce, il servizio arriva.', 'Luce d\'atmosfera su ogni tavolo.', 'Nessuna app, nessun Wi-Fi.', 'Il cliente la gira, il cameriere arriva.'];
  const COLORI_VETRINA = ['#ffc24a', '#fff1d6', '#4ad66b', '#3aa7ff', '#a65cff', '#ff6fb5'];
  let timerVetrina = null;
  SCENE.benvenuto = {
    entra(el) {
      const nome = (prep.nome || '').trim();
      $('.benv-titolo', el).innerHTML = pres.vetrina
        ? '<span class="riga"><span>Gira la luce,</span></span><span class="riga"><span><em>il servizio arriva.</em></span></span>'
        : `<span class="riga"><span>Benvenuti${nome ? ',' : ''}</span></span>${nome ? `<span class="riga"><span><em>${esc(nome)}</em></span></span>` : ''}`;
      $$('.benv-titolo .riga > span', el).forEach((s, k) => anima(s, [{ transform: 'translateY(108%)' }, { transform: 'none' }], { delay: 900 + k * 90 }));
      const l = L.hero; ferma(l); l.style.removeProperty('--c'); l.classList.remove('rossa'); l.gira = false;
      l.classList.add('spenta');
      stampaNome(l, nome);
      anima(l, [{ opacity: 0, transform: 'translateY(40px) scale(.94)' }, { opacity: 1, transform: 'none' }], { delay: 150, duration: MOTO.cinema });
      anima($('.logo.grande', el), [{ opacity: 0 }, { opacity: 1 }], { delay: 700, duration: MOTO.cinema });
      anima($('.bokeh', el), [{ opacity: 0 }, { opacity: 1 }], { delay: 400, duration: 2000 });
      dopo(() => { if (percorso[idx] === 'benvenuto') { l.classList.remove('spenta'); suona('accende'); } }, 350);
      $('#benv-frase').textContent = pres.vetrina ? FRASI_VETRINA[0] : (prep.citta || '').trim();
      anima($('#benv-frase'), [{ opacity: 0 }, { opacity: 1 }], { delay: 1300 });
      if (pres.vetrina) avviaVetrina();
    },
    esce() { clearInterval(timerVetrina); timerVetrina = null; }
  };
  function avviaVetrina() {
    clearInterval(timerVetrina);
    let k = 0;
    timerVetrina = setInterval(() => {
      k++;
      const f = $('#benv-frase'), l = L.hero;
      const a = anima(f, [{ opacity: 1 }, { opacity: 0 }], { duration: MOTO.ui, fill: 'forwards' });
      finito(a).then(() => { f.textContent = FRASI_VETRINA[k % FRASI_VETRINA.length]; if (a) a.cancel(); anima(f, [{ opacity: 0 }, { opacity: 1 }], { duration: MOTO.scena }); });
      if (l.gira) return; // durante il giro la luce resta rossa: niente cambi di colore
      if (k % 3 === 0) flipDimostrativo(l);
      else l.style.setProperty('--c', COLORI_VETRINA[k % COLORI_VETRINA.length]);
    }, 3400);
  }
  // Girata diventa rossa (la classe .rossa vince sul colore della vetrina), rigirata torna la luce di prima
  async function flipDimostrativo(l) {
    l.gira = true;
    suona('giro');
    await finito(anima(l, [{ transform: 'rotate(0)' }, { transform: 'rotate(180deg)' }], { duration: MOTO.cinema, easing: MOTO.gira, fill: 'forwards' }));
    l.classList.add('rossa'); suona('appoggia'); suona('rosso');
    await attendi(1600);
    await finito(anima(l, [{ transform: 'rotate(180deg)' }, { transform: 'rotate(360deg)' }], { duration: MOTO.cinema, easing: MOTO.gira, fill: 'forwards' }));
    l.classList.remove('rossa'); ferma(l); suona('appoggia');
    l.gira = false;
  }
  function tocco_benvenuto() {
    if (!pres) return;
    if (pres.vetrina) { // dalla vetrina alla presentazione vera
      clearInterval(timerVetrina); timerVetrina = null;
      pres.vetrina = false; $('#show').classList.remove('vetrina');
      percorso = TUTTE; idx = 0;
      iniziaDiario(); aggiornaBarra(); entraScena(scenaEl('benvenuto'));
      return;
    }
    vai(1);
  }

  /* 02 L'attesa: un ospite alza la mano; il cameriere passa nel corridoio guardando verso la cucina e non lo vede.
     Il giro del cameriere dura GIRO_ATTESA; l'ospite si sbraccia proprio mentre il cameriere gli passa accanto. */
  const GIRO_ATTESA = 6400;
  SCENE.domanda = {
    entra(el) {
      ferma($('.attesa', el));
      const pop = { opacity: 0, transform: 'scale(.6)' }, su = { opacity: 1, transform: 'none' };
      anima($('.a-tavolo', el), [{ opacity: 0, transform: 'scale(.92)' }, su], { delay: 250, duration: MOTO.cinema });
      anima($('.a-sfondo', el), [{ opacity: 0 }, { opacity: .45 }], { delay: 400, duration: MOTO.cinema });
      $$('.a-posto', el).forEach((p, k) => anima(p, [pop, su], { delay: 500 + k * 90, duration: 520 }));
      $$('.a-ospite', el).forEach((p, k) => anima(p, [pop, su], { delay: 800 + k * 110, duration: 520 }));
      anima($('.a-mano', el), [pop, su], { delay: 1300, duration: 520, easing: 'cubic-bezier(.34,1.56,.64,1)' });
      // il braccio va a destra e a sinistra; i segni di movimento si accendono dal lato verso cui va
      const SALUTO = 1000;
      anima($('.a-saluta', el), [{ transform: 'rotate(-18deg)' }, { transform: 'rotate(18deg)' }, { transform: 'rotate(-18deg)' }], { delay: 1800, duration: SALUTO, iterations: Infinity, easing: 'ease-in-out', fill: 'none' });
      anima($('.a-segno.sx', el), [{ opacity: .9 }, { opacity: 0 }, { opacity: 0 }, { opacity: .9 }], { delay: 1800, duration: SALUTO, iterations: Infinity, fill: 'none' });
      anima($('.a-segno.dx', el), [{ opacity: 0 }, { opacity: .9 }, { opacity: 0 }], { delay: 1800, duration: SALUTO, iterations: Infinity, fill: 'none' });
      anima($('.a-orologio', el), [pop, su], { delay: 1700, duration: 520 });
      anima($('.a-lancetta', el), [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }], { delay: 1700, duration: 3200, iterations: Infinity, easing: 'linear', fill: 'none' });
      // cameriere: disegnato già oltre l'ospite (è lo stato fermo con «Riduci movimento»); il giro parte da sopra la sala
      const inizio = 1500;
      anima($('.a-cameriere', el), [
        { transform: 'translate(0,-310px)', offset: 0 },
        { transform: 'translate(0,110px)', offset: .8 },
        { transform: 'translate(0,-310px)', offset: .8001 },
        { transform: 'translate(0,-310px)', offset: 1 }
      ], { delay: inizio, duration: GIRO_ATTESA, iterations: Infinity, easing: 'linear', fill: 'backwards' });
      // passa accanto all'ospite a circa il 44% del giro: lì il braccio si agita più forte e più in fretta
      const forte = [{ transform: 'rotate(0deg)', offset: 0 }, { transform: 'rotate(0deg)', offset: .3 }];
      for (let k = 0; k < 6; k++) forte.push({ transform: `rotate(${k % 2 ? 16 : -16}deg)`, offset: .33 + k * .035 });
      forte.push({ transform: 'rotate(0deg)', offset: .56 }, { transform: 'rotate(0deg)', offset: 1 });
      anima($('.a-agita', el), forte, { delay: inizio, duration: GIRO_ATTESA, iterations: Infinity, easing: 'ease-in-out', fill: 'none' });
      dopo(() => { if (percorso[idx] === 'domanda') suona('chiama'); }, 1300);
    },
    esce(el) { ferma($('.attesa', el)); }
  };

  /* 04 Come funziona: la lampada si gira col dito */
  // gen: numero del giro in corso. Un tocco durante un giro lo interrompe: il giro vecchio non deve più scrivere l'angolo finale.
  const flip = { rossa: false, rot: 0, trascina: null, anelli: [], toccata: false, spinta: null, gen: 0 };
  function angoloVisto() { // angolo che si vede adesso, anche a metà di un'animazione
    const t = getComputedStyle(L.flip).transform; if (!t || t === 'none') return 0;
    const m = new DOMMatrixReadOnly(t); return Math.atan2(m.b, m.a) * 180 / Math.PI;
  }
  function fermaGiro() { flip.gen++; const g = angoloVisto(); ferma(L.flip); flip.rot = g; L.flip.style.transform = `rotate(${g}deg)`; }
  function accendiPasso(n) { $$('.s-funziona .passi li').forEach(li => li.classList.toggle('acceso', +li.dataset.passo <= n)); }
  function impostaRossa(si, conEffetti) {
    const l = L.flip, el = scenaEl('funziona');
    if (flip.rossa === si) return;
    flip.rossa = si;
    l.classList.toggle('rossa', si);
    const badge = $('.badge-campanello', el);
    flip.anelli.forEach(a => a && a.cancel()); flip.anelli = [];
    ferma(badge);
    if (si) {
      accendiPasso(2);
      badge.style.opacity = 1; badge.style.transform = 'scale(1)';
      anima(badge, [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'scale(1)' }], { duration: MOTO.scena, easing: 'cubic-bezier(.34,1.56,.64,1)' });
      $$('.anelli i', el).forEach((r, k) => flip.anelli.push(anima(r, [{ opacity: .9, transform: 'scale(.5)' }, { opacity: 0, transform: 'scale(2.6)' }], { duration: 2200, delay: k * 700, iterations: Infinity, fill: 'none' })));
      if (conEffetti) { suona('rosso'); if (navigator.vibrate) navigator.vibrate(30); }
      const inv = $('#invito-vera');
      if (!flip.toccata) { flip.toccata = true; inv.style.opacity = 1; inv.style.transform = 'none'; anima(inv, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { delay: 900 }); }
    } else {
      accendiPasso(flip.toccata ? 1 : 0);
      badge.style.opacity = 0; badge.style.transform = 'scale(.6)';
      anima(badge, [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.6)' }], { duration: MOTO.uscita, easing: MOTO.esce });
    }
  }
  function ruota(gradi) { flip.rot = gradi; L.flip.style.transform = `rotate(${gradi}deg)`; const g = ((gradi % 360) + 360) % 360; impostaRossa(g > 90 && g < 270, true); }
  function completaGiro(verso) {
    const da = flip.rot, a = Math.round(verso / 180) * 180; // si ferma sempre dritta: 0° o 180°, mai storta
    const gen = ++flip.gen;
    const dur = Math.max(380, Math.abs(a - da) / 180 * MOTO.cinema);
    if (Math.abs(a - da) > 30) suona('giro');
    const an = anima(L.flip, [{ transform: `rotate(${da}deg)` }, { transform: `rotate(${a}deg)` }], { duration: dur, easing: MOTO.gira, fill: 'forwards' });
    const passi = Math.max(1, Math.round(dur / 16)); let k = 0;
    const tick = () => { if (gen !== flip.gen) return; k++; const g = da + (a - da) * (k / passi); const n = ((g % 360) + 360) % 360; impostaRossa(n > 90 && n < 270, true); if (k < passi) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    finito(an).then(() => {
      if (gen !== flip.gen) return; // giro interrotto da un nuovo tocco
      const fine = ((a % 360) + 360) % 360;
      if (an) an.cancel();
      flip.rot = fine; L.flip.style.transform = `rotate(${fine}deg)`;
      impostaRossa(fine === 180, true);
      anima(L.flip, [{ transform: `rotate(${fine}deg) scale(1)` }, { transform: `rotate(${fine}deg) scale(.97)` }, { transform: `rotate(${fine}deg) scale(1)` }], { duration: 260, easing: 'ease-out', fill: 'none' });
      suona('appoggia');
    });
  }
  (function () {
    const zona = $('#flip-zona');
    zona.addEventListener('pointerdown', e => {
      clearTimeout(flip.spinta); fermaGiro(); // parte dall'angolo che si vede, non da quello di partenza del giro interrotto
      flip.trascina = { y: e.clientY, x: e.clientX, da: flip.rot, mosso: false, alt: zona.getBoundingClientRect().height };
      try { zona.setPointerCapture(e.pointerId); } catch (er) {}
      if (!flip.toccata) accendiPasso(1);
    });
    zona.addEventListener('pointermove', e => {
      const t = flip.trascina; if (!t) return;
      const dy = e.clientY - t.y;
      if (Math.abs(dy) > 6) t.mosso = true;
      if (!t.mosso) return;
      const delta = Math.max(-180, Math.min(180, dy / (t.alt * .55) * 180));
      ruota(t.da + delta);
    });
    const fine = () => {
      const t = flip.trascina; if (!t) return;
      flip.trascina = null;
      const base = Math.round(t.da / 180) * 180; // posizione dritta più vicina
      if (!t.mosso) { completaGiro(base + 180); return; }
      const delta = flip.rot - base;
      completaGiro(Math.abs(delta) > 70 ? base + Math.sign(delta) * 180 : base);
    };
    zona.addEventListener('pointerup', fine);
    zona.addEventListener('pointercancel', fine);
  })();
  SCENE.funziona = {
    entra(el) {
      const badge = $('.badge-campanello', el), inv = $('#invito-vera');
      flip.gen++; ferma(L.flip); ferma(badge); flip.anelli.forEach(a => a && a.cancel()); flip.anelli = [];
      flip.rossa = false; L.flip.classList.remove('rossa'); flip.rot = 0; L.flip.style.transform = ''; flip.toccata = false;
      badge.style.opacity = ''; badge.style.transform = '';
      ferma(inv); inv.style.opacity = ''; inv.style.transform = ''; accendiPasso(-1);
      dopo(() => { if (percorso[idx] === 'funziona') accendiPasso(0); }, 700);
      anima(L.flip, [{ opacity: 0, transform: 'translateY(40px)' }, { opacity: 1, transform: 'none' }], { delay: 300 });
      // piccola spinta per far capire che si può trascinare
      clearTimeout(flip.spinta);
      flip.spinta = dopo(() => {
        if (percorso[idx] !== 'funziona' || flip.toccata || flip.trascina) return;
        anima(L.flip, [{ transform: 'rotate(0)' }, { transform: 'rotate(16deg)' }, { transform: 'rotate(0)' }], { duration: 900, easing: MOTO.gira, fill: 'none' });
      }, 2600);
    },
    esce() { flip.gen++; clearTimeout(flip.spinta); flip.anelli.forEach(a => a && a.cancel()); flip.anelli = []; }
  };

  /* 05 La sala in servizio */
  const sala = { modo: 'con', gen: 0, tavoli: [], pos: { x: 0, y: 0 }, coda: [], occupato: false, anim: null, timer: null };
  const TESTI_SALA = {
    con: 'Chi ha bisogno gira la lampada: il cameriere vede il rosso da lontano e va dritto al tavolo. Toccate un tavolo per provare.',
    senza: 'Senza segnale, il cameriere deve accorgersi da solo di chi lo cerca: i clienti si sbracciano e aspettano.'
  };
  function costruisciSala() {
    const box = $('#sala'); const r = box.getBoundingClientRect();
    $$('.tav', box).forEach(t => t.remove());
    const max = window.innerWidth < 600 ? 12 : 24;
    const n = Math.max(4, Math.min(prep.tavoli || 12, max));
    const cols = Math.ceil(Math.sqrt(n * (r.width / Math.max(1, r.height * .82))));
    const righe = Math.ceil(n / cols);
    const cw = r.width / cols, ch = (r.height * .82) / righe;
    const d = Math.min(cw, ch) * .52;
    sala.tavoli = [];
    for (let k = 0; k < n; k++) {
      const c = k % cols, rg = Math.floor(k / cols);
      const fila = rg === righe - 1 ? n - rg * cols : cols; // ultima fila centrata
      const offset = (cols - fila) * cw / 2;
      const x = offset + c * cw + cw / 2, y = r.height * .04 + rg * ch + ch / 2;
      const t = document.createElement('button');
      t.type = 'button'; t.className = 'tav'; t.style.cssText = `left:${x}px;top:${y}px;--d:${d}px`;
      t.setAttribute('aria-label', `Tavolo ${k + 1}`);
      t.innerHTML = '<i></i><span class="mano">!</span>';
      t.dataset.k = k; box.appendChild(t);
      sala.tavoli.push({ el: t, x, y, d, cw, ch });
    }
    // corridoi: righe orizzontali tra le file e colonne verticali tra i tavoli; il cameriere è largo quanto il corridoio
    const R = Math.max(10, Math.min(18, Math.min(cw, ch) * .24 - 1)), top = r.height * .04;
    sala.R = R; sala.w = r.width; sala.h = r.height;
    sala.corsie = [r.height * .94];
    for (let k = 0; k <= righe; k++) sala.corsie.push(Math.max(R + 2, top + k * ch));
    const fila = n - (righe - 1) * cols, off = (cols - fila) * cw / 2;
    sala.colonne = [R + 2, r.width - R - 2];
    for (let c = 1; c < cols; c++) sala.colonne.push(c * cw);
    for (let c = 0; c <= fila; c++) sala.colonne.push(off + c * cw);
    $('#cameriere').style.setProperty('--cam', `${Math.round(R * 2)}px`);
    sala.base = { x: r.width / 2, y: r.height * .94 };
    sala.pos = Object.assign({}, sala.base);
    ferma($('#cameriere'));
    $('#cameriere').style.transform = `translate(${sala.pos.x}px,${sala.pos.y}px)`;
  }
  function muoviCameriere(x, y, dur) {
    const c = $('#cameriere');
    const da = sala.pos; sala.pos = { x, y };
    if (sala.anim) sala.anim.cancel();
    c.style.transform = `translate(${x}px,${y}px)`;
    sala.anim = anima(c, [{ transform: `translate(${da.x}px,${da.y}px)` }, { transform: `translate(${x}px,${y}px)` }], { duration: dur, easing: MOTO.gira, fill: 'none' });
    return sala.anim ? finito(sala.anim) : Promise.resolve();
  }
  const distanza = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  // un tratto è libero se il cameriere non passa sopra nessun tavolo
  function trattoLibero(a, b) {
    const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
    return sala.tavoli.every(t => {
      const k = l2 ? Math.max(0, Math.min(1, ((t.x - a.x) * dx + (t.y - a.y) * dy) / l2)) : 0;
      return Math.hypot(a.x + k * dx - t.x, a.y + k * dy - t.y) >= t.d / 2 + sala.R - .5;
    });
  }
  function percorsoSala(a, b) {
    if (trattoLibero(a, b)) return [b];
    const ok = pts => { let p = a; for (const q of pts) { if (!trattoLibero(p, q)) return false; p = q; } return true; };
    const xs = sala.colonne.slice().sort((p, q) => (Math.abs(p - a.x) + Math.abs(p - b.x)) - (Math.abs(q - a.x) + Math.abs(q - b.x)));
    for (const x of xs) { const pts = [{ x, y: a.y }, { x, y: b.y }, b]; if (ok(pts)) return pts; }
    for (const y of sala.corsie) { const pts = [{ x: a.x, y }, { x: b.x, y }, b]; if (ok(pts)) return pts; }
    for (const y of sala.corsie) for (const x1 of xs) for (const x2 of xs) {
      const pts = [{ x: x1, y: a.y }, { x: x1, y }, { x: x2, y }, { x: x2, y: b.y }, b]; if (ok(pts)) return pts;
    }
    return [b];
  }
  async function vaiA(meta, gen, lento) {
    const mio = sala.mossa = (sala.mossa || 0) + 1; // un nuovo spostamento annulla quello in corso
    if (sala.anim && sala.anim.playState === 'running') { // riparte da dove si trova davvero, senza salti
      try { const m = new DOMMatrixReadOnly(getComputedStyle($('#cameriere')).transform); sala.pos = { x: m.m41, y: m.m42 }; } catch (e) {}
    }
    for (const p of percorsoSala(sala.pos, meta)) {
      if (gen !== sala.gen || mio !== sala.mossa) return;
      await muoviCameriere(p.x, p.y, (lento ? 300 : 160) + distanza(sala.pos, p) * (lento ? 3.2 : 2.2));
    }
  }
  async function servi(gen) {
    if (sala.occupato) return;
    sala.occupato = true;
    while (sala.coda.length && gen === sala.gen) {
      const t = sala.coda.shift();
      await vaiA({ x: t.x, y: t.y + t.ch / 2 }, gen); // si ferma nel corridoio sotto il tavolo
      if (gen !== sala.gen) break;
      await attendi(450);
      t.el.classList.remove('chiama');
    }
    sala.occupato = false;
    if (gen !== sala.gen) return;
    await attendi(900);
    if (gen === sala.gen && !sala.coda.length && !sala.occupato) vaiA(sala.base, gen);
  }
  function chiamaTavolo(t, gen) {
    if (sala.modo === 'con') {
      if (t.el.classList.contains('chiama')) return;
      t.el.classList.add('chiama'); sala.coda.push(t); suona('chiamata'); servi(gen);
    } else {
      t.el.classList.add('sbraccia');
      setTimeout(() => t.el.classList.remove('sbraccia'), 4200);
    }
  }
  async function vagaSenza(gen) {
    // senza segnale gira per la sala: si ferma solo ai lati dei tavoli, mai sopra
    while (gen === sala.gen && sala.modo === 'senza') {
      const t = sala.tavoli[Math.floor(Math.random() * sala.tavoli.length)], lato = Math.random() < .5 ? -1 : 1;
      const meta = Math.random() < .5 ? { x: t.x + lato * t.cw / 2, y: t.y } : { x: t.x, y: t.y + lato * t.ch / 2 };
      meta.x = Math.max(sala.R + 2, Math.min(sala.w - sala.R - 2, meta.x)); meta.y = Math.max(sala.R + 2, meta.y);
      if (!trattoLibero(meta, meta) || distanza(meta, sala.pos) < 20) { await attendi(30); continue; }
      await vaiA(meta, gen, true);
      await attendi(1200);
    }
  }
  function avviaSala() {
    const gen = ++sala.gen;
    sala.coda = []; sala.occupato = false;
    clearInterval(sala.timer);
    $('#sala').classList.toggle('senza', sala.modo === 'senza');
    $$('.tav', $('#sala')).forEach(t => t.classList.remove('chiama', 'sbraccia'));
    $('#sala-testo').textContent = TESTI_SALA[sala.modo];
    $$('#sala-modo button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.valore === sala.modo)));
    const casuale = () => {
      if (gen !== sala.gen) return;
      const liberi = sala.tavoli.filter(t => !t.el.classList.contains('chiama') && !t.el.classList.contains('sbraccia'));
      if (liberi.length && $$('.tav.chiama, .tav.sbraccia', $('#sala')).length < 2) chiamaTavolo(liberi[Math.floor(Math.random() * liberi.length)], gen);
    };
    setTimeout(casuale, 900);
    sala.timer = setInterval(casuale, 2800);
    if (sala.modo === 'senza') vagaSenza(gen);
    else vaiA(sala.base, gen);
  }
  $('#sala').addEventListener('click', e => {
    const b = e.target.closest('.tav'); if (!b) return;
    chiamaTavolo(sala.tavoli[+b.dataset.k], sala.gen);
  });
  $('#sala-modo').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || b.dataset.valore === sala.modo) return;
    sala.modo = b.dataset.valore;
    anima($('#sala-testo'), [{ opacity: 0 }, { opacity: 1 }], { duration: MOTO.ui });
    avviaSala();
  });
  SCENE.sala = {
    entra() { sala.modo = 'con'; requestAnimationFrame(() => { costruisciSala(); avviaSala(); }); },
    esce() { sala.gen++; clearInterval(sala.timer); if (sala.anim) sala.anim.cancel(); }
  };

  /* 09 Vantaggi (con le garanzie della vecchia «Perché Flpit»): carte che si girano; il quarto testo, se c'è, chiude il retro in evidenza */
  const VANTAGGI = [
    ['i-tempo', 'Meno attese', 'I clienti non devono cercare lo sguardo del cameriere: girano la lampada e basta.'],
    ['i-staff', 'Meno giri a vuoto', 'Lo staff vede a colpo d\'occhio chi ha bisogno e va dritto al tavolo giusto.'],
    ['i-tavolo', 'Tavoli che si liberano prima', 'Ordini e conto arrivano subito: il tavolo si libera prima.', 'Più tavoli serviti ogni giorno, più incasso.'],
    ['i-luce', 'Atmosfera curata', 'Una luce calda su ogni tavolo, nel colore che preferite.'],
    ['i-candela', 'Sostituisce candele e lumini', 'LED ricaricabile: si compra una volta, invece di ricomprare candele.'],
    ['i-nowifi', 'Nessuna app, nessun Wi-Fi', 'Funziona da sola: niente da installare, niente da collegare.'],
    // dalla vecchia scena «Perché Flpit» (unite da Davide; tolta «Progettata in Australia»)
    ['i-scudo', 'Garanzia di un anno e supporto', 'Basta una foto o un breve video del problema: Flpit sostituisce il pezzo. E avete una persona di riferimento in Italia, anche dopo l\'acquisto.'],
    ['i-camion', 'Circa 3 settimane, dogana inclusa', 'Dalla conferma dell\'ordine, logo compreso. La spedizione comprende già sdoganamento e dazi.'],
    ['i-megafono', 'Un post per voi', 'Dopo l\'acquisto Flpit pubblica un post dedicato al vostro locale sul suo profilo principale: quasi 10.000 follower e quasi 10 milioni di visualizzazioni.']
  ];
  $('#carte').innerHTML = VANTAGGI.map(v => `<button type="button" class="carta" data-no-swipe aria-label="${esc(v[1])}">
      <span class="faccia"><svg><use href="#${v[0]}"/></svg><b>${esc(v[1])}</b></span>
      <span class="faccia retro"><span>${esc(v[2])}${v[3] ? `<strong>${esc(v[3])}</strong>` : ''}</span></span></button>`).join('');
  $('#carte').addEventListener('click', e => { const c = e.target.closest('.carta'); if (c) { c.classList.toggle('girata'); suona('carta'); } });
  SCENE.vantaggi = {
    entra(el) {
      $$('.carta', el).forEach((c, k) => { c.classList.remove('girata'); anima(c, [{ opacity: 0, transform: 'translateY(26px) scale(.96)' }, { opacity: 1, transform: 'none' }], { delay: 420 + k * 80 }); });
    }
  };

  /* 07 Atmosfera: i 7 colori della stazione */
  const COLORI = [['Bianca', '#fff1d6'], ['Gialla', '#ffc24a'], ['Verde', '#4ad66b'], ['Azzurra', '#3aa7ff'], ['Viola', '#a65cff'], ['Rosa', '#ff6fb5']]; // il rosso resta solo il segnale di servizio (Davide)
  $('#colori').innerHTML = COLORI.map(([n, c]) => `<button type="button" style="--col:${c}" data-colore="${n}" aria-label="Luce ${n.toLowerCase()}" aria-pressed="false"></button>`).join('');
  function impostaColore(nome, suono) {
    const c = (COLORI.find(x => x[0] === nome) || COLORI[1])[1];
    const el = scenaEl('atmosfera');
    el.style.setProperty('--c', c); L.colore.style.setProperty('--c', c);
    $$('#colori button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.colore === nome)));
    if (pres) pres.scelte.colore = nome;
    if (suono) suona('colore', { rate: Math.pow(2, [0, 2, 4, 7, 9, 12, 14][Math.max(0, COLORI.findIndex(x => x[0] === nome))] / 12) });
  }
  function impostaLuce(v) { const i = v / 100; scenaEl('atmosfera').style.setProperty('--int', i); L.colore.style.setProperty('--int', i); }
  $('#colori').addEventListener('click', e => { const b = e.target.closest('[data-colore]'); if (b) impostaColore(b.dataset.colore, true); });
  $('#luminosita').addEventListener('input', e => impostaLuce(+e.target.value));
  SCENE.atmosfera = {
    entra() {
      impostaColore(pres.scelte.colore || 'Gialla', false); impostaLuce(+$('#luminosita').value);
      anima(L.colore, [{ opacity: 0, transform: 'translateY(30px)' }, { opacity: 1, transform: 'none' }], { delay: 300 });
    }
  };

  /* 08 Scheda tecnica: la lampada si scompone */
  const PARTI = {
    lid: 'Diffusore: chiude la lampada in alto.',
    capt: 'Cilindro in acciaio inox.',
    body: 'Corpo in acrilico satinato: diffonde la luce dei LED, in 7 colori e con luminosità regolabile.',
    batt: 'Batteria al litio ricaricabile: circa 24 ore di autonomia.',
    capb: 'Base in acciaio inox: si appoggia sulla stazione per ricaricarsi.'
  };
  // Esploso dall'alto in basso: diffusore, cilindro, acrilico, batteria (esce dall'acrilico), base. Valori in em della lampada.
  const SPOSTA = { lid: -3.5, capt: -2.2, corpo: -1, batt: 5.1, capb: 4.6, rim: 4.6 };
  // nella lampada esplosa la batteria sta fuori dal corpo (che taglia ciò che sporge), così può uscirne
  L.esploso.appendChild($('.batt', L.esploso));
  function posizionaEtichette() {
    // L'elenco è fuori dal flusso già nel CSS: spostarlo non muove la lampada, così le misure valgono anche al primo caricamento
    const box = $('#esploso'), et = $('.etichette', box), l = L.esploso;
    const rb = box.getBoundingClientRect(), rl = l.getBoundingClientRect();
    et.style.left = `${rl.right - rb.left + 22}px`;
    $$('li', et).forEach(li => {
      const p = $(`[data-parte="${li.dataset.parte}"]`, l); if (!p) return;
      const r = p.getBoundingClientRect();
      li.style.top = `${r.top + r.height / 2 - rb.top}px`; li.style.transform = 'translateY(-50%)';
    });
  }
  function contaNumeri(el) {
    $$('.conta', el).forEach(b => {
      const a = +b.dataset.a;
      if (RIDOTTO.matches) { b.textContent = a; return; }
      const t0 = performance.now(), dur = 950;
      const passo = t => { const p = Math.min(1, (t - t0) / dur); b.textContent = Math.round(a * (1 - Math.pow(1 - p, 4))); if (p < 1) requestAnimationFrame(passo); };
      b.textContent = '0'; setTimeout(() => requestAnimationFrame(passo), 500);
    });
  }
  $('#esploso').addEventListener('click', e => {
    const p = e.target.closest('[data-parte]'); if (!p || !PARTI[p.dataset.parte]) return;
    $('#parte-desc').textContent = PARTI[p.dataset.parte];
    $$('.etichette li').forEach(li => li.classList.toggle('scelta', li.dataset.parte === p.dataset.parte));
    anima($('#parte-desc'), [{ opacity: 0 }, { opacity: 1 }], { duration: MOTO.ui });
    suona('tocco');
  });
  SCENE.tecnica = {
    entra(el) {
      const l = L.esploso; ferma(l);
      $('#parte-desc').textContent = 'Toccate un pezzo della lampada.';
      $$('.etichette li', el).forEach(li => { li.classList.remove('scelta'); ferma(li); li.style.opacity = ''; });
      contaNumeri(el);
      // stato finale inline, l'animazione parte dallo stato chiuso
      const anims = Object.entries(SPOSTA).map(([k, em]) => {
        const p = $(`.${k}`, l); p.style.transform = `translateY(${em}em)`;
        return anima(p, [{ transform: 'none' }, { transform: `translateY(${em}em)` }], { duration: 900, delay: 700, easing: MOTO.gira });
      });
      // la batteria compare dentro l'acrilico e ne scivola fuori verso il basso
      $('.batt', l).style.opacity = 1;
      anima($('.batt', l), [{ opacity: 0 }, { opacity: 1 }], { delay: 800, duration: 400 });
      dopo(() => { if (percorso[idx] === 'tecnica') suona('scompone'); }, 650);
      Promise.all(anims.map(finito)).then(() => {
        if (percorso[idx] !== 'tecnica') return;
        posizionaEtichette();
        $$('.etichette li', el).forEach((li, k) => { li.style.opacity = 1; anima(li, [{ opacity: 0, transform: 'translate(-10px,-50%)' }, { opacity: 1, transform: 'translate(0,-50%)' }], { delay: k * 80 }); });
      });
    },
    esce(el) { ferma(L.esploso); $$('.etichette li', el).forEach(ferma); }
  };

  /* 09 Stazione e bundle */
  const BUNDLE = [10, 15, 20, 25];
  function consigliaBundle(t) {
    if (!(t > 0)) return []; // tavoli non noti: nessun bundle consigliato
    const out = []; let r = t;
    while (r > 25) { out.push(25); r -= 25; }
    if (r > 0) out.push(BUNDLE.find(b => b >= r));
    return out;
  }
  function disegnaBundle() {
    const cons = consigliaBundle(prep.tavoli);
    const scelto = pres.scelte.bundle;
    $('#bundle').innerHTML = BUNDLE.map(b => `<button type="button" data-b="${b}" class="${cons.includes(b) ? 'consigliato' : ''}" aria-pressed="${scelto.length === 1 && scelto[0] === b}"><b>${b}</b><small>lampade</small></button>`).join('');
    // la frase serve solo quando i tavoli superano una stazione (più di 25)
    $('#bundle-nota').textContent = cons.length > 1 ? `Per ${prep.tavoli} tavoli: ${cons.join(' + ')} lampade, con ${cons.length} stazioni.` : '';
    $('#bundle-nota').hidden = cons.length < 2;
  }
  $('#bundle').addEventListener('click', e => {
    const b = e.target.closest('[data-b]'); if (!b) return;
    const n = +b.dataset.b;
    pres.scelte.bundle = [n]; disegnaBundle(); suona('scelta');
    disegnaPila(n, 0);
  });
  // Pila vista dall'alto: 25 posti come la stazione, 5 per fila, si riempie dal basso. I posti vuoti si intravedono.
  const PER_FILA = 5, PASSO_PILA = 45;
  $('#piramide').innerHTML = Array.from({ length: 5 }, () => `<div>${'<i></i>'.repeat(PER_FILA)}</div>`).join('');
  const lampadeScelte = () => (pres.scelte.bundle.length === 1 ? pres.scelte.bundle[0] : 25);
  function disegnaPila(n, ritardoBase) {
    const dischi = $$('#piramide i');
    const prima = dischi.filter(d => d.classList.contains('on')).length;
    $('#pila-n').textContent = n;
    dischi.forEach((d, k) => {
      const on = k < n; if (on === d.classList.contains('on')) return;
      ferma(d); d.classList.toggle('on', on); // stato finale nella classe, l'animazione parte da quello vecchio
      if (on) anima(d, [{ opacity: 0, transform: 'translateY(-80%) scale(.9)' }, { opacity: 1, transform: 'none' }], { delay: ritardoBase + (k - prima) * PASSO_PILA, duration: 420 });
      else anima(d, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-40%) scale(.9)' }], { delay: (prima - 1 - k) * 25, duration: MOTO.ui, easing: MOTO.esce });
    });
    // un tocco per ogni fila che si completa, sempre un po' più acuto
    for (let r = Math.ceil(prima / PER_FILA); r < n / PER_FILA; r++) {
      const ultimo = r * PER_FILA + PER_FILA - 1;
      dopo(() => { if (percorso[idx] === 'stazione') suona('impila', { rate: [1, 1.12, 1.26, 1.33, 1.5][r] }); }, ritardoBase + (ultimo - prima) * PASSO_PILA + 260);
    }
    return ritardoBase + Math.max(0, n - prima) * PASSO_PILA + 420;
  }
  SCENE.stazione = {
    entra(el) {
      disegnaBundle();
      const foto = $('.foto-stazione', el);
      ferma(foto); foto.style.opacity = 1; // stato finale inline: se l'animazione si interrompe, la foto resta
      $$('#piramide i').forEach(d => { ferma(d); d.classList.remove('on'); });
      const fine = disegnaPila(lampadeScelte(), 500);
      anima(foto, [{ opacity: 0, transform: 'translateX(24px)' }, { opacity: 1, transform: 'none' }], { delay: Math.min(fine, 1400), duration: MOTO.cinema });
    },
    esce(el) { $$('#piramide i').forEach(ferma); ferma($('.foto-stazione', el)); }
  };

  // Nome del locale stampato sul corpo della lampada (scene Benvenuto, Il vostro nome, Adesso tocca a voi); senza nome resta solo il marchio
  function stampaNome(l, testo) {
    const st = $('.nome-stampa', l); if (!st) return;
    const n = (testo || '').trim();
    st.hidden = !n; st.textContent = n;
    l.classList.toggle('con-nome', !!n); // marchio Flpit piccolo in basso
    adattaNome(st);
  }
  // Il più grande corpo del testo che sta nella fascia dell'acrilico senza spezzare le parole (in em della lampada)
  function adattaNome(st) {
    if (!st || st.hidden || !st.textContent.trim() || st.querySelector('img')) return;
    const sta = () => st.scrollWidth <= st.clientWidth + 1 && st.scrollHeight <= st.clientHeight + 1;
    let lo = .36, hi = 1.3;
    st.style.fontSize = hi + 'em';
    if (!sta()) {
      for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; st.style.fontSize = m + 'em'; if (sta()) lo = m; else hi = m; }
      st.style.fontSize = lo + 'em';
    }
  }
  const riadattaNomi = () => $$('.lampada .nome-stampa').forEach(adattaNome);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(riadattaNomi); // misure giuste anche se il font arriva dopo

  /* 10 Il vostro nome sulla lampada (logo facoltativo) */
  // Logo (se caricato) o nome del locale sulla lampada l; vale anche per la lampada dell'ultima scena
  function disegnaNome(l = L.nome) {
    const st = $('.nome-stampa', l);
    if (pres.scelte.logo) {
      st.hidden = false; l.classList.add('con-nome');
      st.innerHTML = `<img src="${pres.scelte.logo}" alt="Logo del locale">`;
    } else {
      stampaNome(l, (prep.nome || '').trim() || 'Il vostro locale');
    }
    if (l === L.nome) $('#btn-togli-logo').hidden = !pres.scelte.logo;
  }
  $('#btn-foto-logo').addEventListener('click', () => $('#file-logo').click());
  $('#btn-togli-logo').addEventListener('click', () => { pres.scelte.logo = null; disegnaNome(); });
  $('#file-logo').addEventListener('change', e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const img = new Image(), url = URL.createObjectURL(f);
    img.onload = () => {
      const k = Math.min(1, 600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      pres.scelte.logo = c.toDataURL('image/jpeg', .85); URL.revokeObjectURL(url);
      disegnaNome();
      anima($('.nome-stampa', L.nome), [{ opacity: 0, filter: 'blur(6px)' }, { opacity: .85, filter: 'blur(0)' }], { duration: MOTO.cinema });
    };
    img.onerror = () => toast('Immagine non leggibile');
    img.src = url;
  });
  // Galleria: locali che usano già Flpit con la lampada personalizzata (foto in img/clienti/)
  const LOCALI = [
    ['mancinis', 'Mancini\'s', 'Ristorante italiano · Australia'],
    ['ferro', 'Ferro', 'Grill restaurant & bar · Bali'],
    ['grid-lounge', 'The Grid Lounge', 'Lounge bar'],
    ['shimara', 'Shimara', 'Lounge'],
    ['bocasu', 'Bo-Ca-Su', 'Caffetteria'],
    ['streets-of-kovai', 'Streets of Kovai', 'Ristorante']
  ];
  $('#galleria-nastro').innerHTML = LOCALI.map(l => `<figure class="locale">
      <div class="locale-foto"><img src="img/clienti/${l[0]}.jpg" alt="Lampada Flpit con il logo di ${esc(l[1])}" decoding="async"></div>
      <figcaption><b>${esc(l[1])}</b><span>${esc(l[2])}</span></figcaption></figure>`).join('');
  const galleriaAperta = () => !$('#galleria').hidden;
  function apriGalleria(da) {
    const g = $('#galleria'), n = $('#galleria-nastro');
    g.hidden = false; n.scrollLeft = 0; suona('carta');
    const r = da.getBoundingClientRect(); const o = `${Math.round(r.left + r.width / 2)}px ${Math.round(r.top + r.height / 2)}px`;
    anima(g, [{ clipPath: `circle(0% at ${o})`, webkitClipPath: `circle(0% at ${o})` }, { clipPath: `circle(150% at ${o})`, webkitClipPath: `circle(150% at ${o})` }], { duration: 700 });
    anima($('.galleria-testa', g), [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { delay: 260 });
    $$('.locale', g).forEach((f, k) => anima(f, [{ opacity: 0, transform: 'translateY(40px) scale(.96)' }, { opacity: 1, transform: 'none' }], { delay: 320 + k * 70, duration: MOTO.cinema }));
    anima($('.galleria-piede', g), [{ opacity: 0 }, { opacity: 1 }], { delay: 700 });
    // la manina accenna lo scorrimento verso sinistra
    anima($('.galleria-piede svg', g), [{ transform: 'translateX(0)' }, { transform: 'translateX(-10px)' }, { transform: 'translateX(0)' }], { delay: 1100, duration: 1200, iterations: 2, easing: 'ease-in-out', fill: 'none' });
    $('.chiudi-galleria', g).focus({ preventScroll: true });
  }
  function chiudiGalleria() {
    const g = $('#galleria'); if (g.hidden) return;
    const a = anima(g, [{ opacity: 1 }, { opacity: 0 }], { duration: MOTO.uscita, easing: MOTO.esce, fill: 'forwards' });
    finito(a).then(() => { ferma(g); g.hidden = true; $('#btn-galleria').focus({ preventScroll: true }); });
  }
  function scorriGalleria(dir) {
    const n = $('#galleria-nastro'), f = $('.locale', n); if (!f) return;
    const passo = f.getBoundingClientRect().width + (parseFloat(getComputedStyle(n).columnGap) || 0);
    n.scrollBy({ left: dir * passo, behavior: RIDOTTO.matches ? 'auto' : 'smooth' });
    suona('tocco');
  }
  $('#btn-galleria').addEventListener('click', e => apriGalleria(e.currentTarget));
  $('#galleria [data-chiudi]').addEventListener('click', chiudiGalleria);
  // Si scorre col dito (scorrimento nativo). Sul portatile anche trascinando col mouse.
  (function () {
    const n = $('#galleria-nastro'); let x0 = null, s0 = 0;
    n.addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') return; x0 = e.clientX; s0 = n.scrollLeft; n.classList.add('trascina'); n.setPointerCapture(e.pointerId); });
    n.addEventListener('pointermove', e => { if (x0 !== null) n.scrollLeft = s0 - (e.clientX - x0); });
    const fine = () => { if (x0 === null) return; x0 = null; n.classList.remove('trascina'); };
    n.addEventListener('pointerup', fine); n.addEventListener('pointercancel', fine);
    n.addEventListener('dragstart', e => e.preventDefault());
  })();

  SCENE.nome = {
    entra() {
      disegnaNome();
      anima(L.nome, [{ opacity: 0, transform: 'translateY(30px)' }, { opacity: 1, transform: 'none' }], { delay: 250 });
      anima($('.nome-stampa', L.nome), [{ opacity: 0, filter: 'blur(6px)' }, { opacity: .85, filter: 'blur(0)' }], { duration: MOTO.cinema, delay: 900 });
      anima(L.nome, [{ transform: 'translateY(0)' }, { transform: 'translateY(-8px)' }, { transform: 'translateY(0)' }], { duration: 4200, delay: 1400, iterations: Infinity, easing: 'ease-in-out', fill: 'none' });
    },
    esce() { ferma(L.nome); }
  };

  /* 10 Adesso tocca a voi: il cliente conferma che si procede con l'ordine (i dati li prende Davide con la sua app) */
  SCENE.passo = {
    entra(el) {
      const l = L.fine, btn = $('#btn-conferma');
      ferma(l); l.classList.remove('rossa'); el.classList.remove('confermato');
      btn.hidden = false; $('#conferma-grazie').hidden = true;
      disegnaNome(l); // lo stesso nome o logo della scena «Il vostro nome»
      anima(l, [{ opacity: 0, transform: 'translateY(30px)' }, { opacity: 1, transform: 'none' }], { delay: 300 });
      anima($('.nome-stampa', l), [{ opacity: 0 }, { opacity: .85 }], { duration: MOTO.cinema, delay: 800 });
      anima(btn, [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }], { delay: 900 });
      anima(l, [{ transform: 'translateY(0)' }, { transform: 'translateY(-8px)' }, { transform: 'translateY(0)' }], { duration: 4200, delay: 1400, iterations: Infinity, easing: 'ease-in-out', fill: 'none' });
    },
    esce() { ferma(L.fine); }
  };
  $('#btn-conferma').addEventListener('click', () => {
    const el = scenaEl('passo'), l = L.fine, grazie = $('#conferma-grazie');
    $('#btn-conferma').hidden = true; grazie.hidden = false; el.classList.add('confermato');
    ferma(l);
    anima(l, [{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }, { transform: 'scale(1)' }], { duration: 700, easing: 'cubic-bezier(.34,1.56,.64,1)', fill: 'none' });
    $$('.anelli-oro i', el).forEach((r, k) => anima(r, [{ opacity: .9, transform: 'scale(.5)' }, { opacity: 0, transform: 'scale(2.8)' }], { duration: 1600, delay: k * 260, fill: 'none' }));
    anima(grazie, [{ opacity: 0, transform: 'translateY(10px)' }, { opacity: 1, transform: 'none' }], { delay: 200 });
    suona('salva');
    if (pres && pres.diario) { pres.diario.conferma = true; segnaTempo(); }
  });

  /* =====================================================================
     NAVIGAZIONE E GESTI
     ===================================================================== */
  $('#btn-avanti').addEventListener('click', () => vai(1));
  $('#btn-indietro').addEventListener('click', () => vai(-1));
  document.addEventListener('keydown', e => {
    if ($('#show').hidden || /INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
    if (galleriaAperta()) {
      if (e.key === 'Escape') chiudiGalleria();
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); scorriGalleria(e.key === 'ArrowRight' ? 1 : -1); }
      return;
    }
    if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); if (percorso[idx] === 'benvenuto') tocco_benvenuto(); else vai(1); }
    if (e.key === 'ArrowLeft') vai(-1);
    if (e.key === 'Escape') chiudiFogli();
  });
  // Le scene cambiano solo con le frecce (niente trascinamento). Il tocco serve solo in vetrina, per avviare la presentazione.
  $('#palco').addEventListener('click', () => { if (pres && pres.vetrina) tocco_benvenuto(); });

  // Logo: pressione lunga per tornare alla preparazione
  (function () {
    const b = $('#btn-logo'); let t = null;
    b.addEventListener('pointerdown', () => { t = setTimeout(() => { t = null; chiudiPresentazione(); }, 800); });
    const annulla = () => { if (t) { clearTimeout(t); t = null; if (!pres || !pres.vetrina) toast('Tieni premuto il logo per uscire'); } };
    b.addEventListener('pointerup', annulla); b.addEventListener('pointerleave', () => { if (t) { clearTimeout(t); t = null; } });
    b.addEventListener('contextmenu', e => e.preventDefault());
  })();

  $('#btn-suono').addEventListener('click', () => { prep.suoni = !prep.suoni; scrivi(K.prep, prep); sbloccaAudio(); aggiornaIconaSuono(); });

  /* Fogli in basso: indice e preventivo */
  function apriFoglio(id) {
    const f = $('#' + id); f.hidden = false;
    anima(f, [{ opacity: 0 }, { opacity: 1 }], { duration: MOTO.ui });
    anima($('.foglio', f), [{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 420 });
  }
  function chiudiFogli() { $$('.foglio-fondo').forEach(f => { f.hidden = true; }); }
  $$('.foglio-fondo').forEach(f => f.addEventListener('click', e => { if (e.target === f || e.target.closest('[data-chiudi]')) f.hidden = true; }));

  $('#avanzamento').addEventListener('click', () => {
    if (!pres || pres.vetrina) return;
    const corrente = percorso[idx];
    $('#lista-indice').innerHTML = TUTTE.map((id, k) => `<li><button type="button" data-vai="${id}" ${id === corrente ? 'aria-current="step"' : ''}><span>${pad(k + 1)}</span>${esc(titoloScena(id))}</button></li>`).join('');
    apriFoglio('indice');
  });
  $('#lista-indice').addEventListener('click', e => {
    const b = e.target.closest('[data-vai]'); if (!b) return;
    chiudiFogli();
    const id = b.dataset.vai, corrente = percorso[idx];
    if (!percorso.includes(id)) { percorso = TUTTE; idx = TUTTE.indexOf(corrente); }
    const n = percorso.indexOf(id);
    if (n !== idx) mostra(n, n > idx ? 1 : -1);
  });

  /* Preventivo indicativo (solo con il listino privato caricato) */
  (function () {
    const t = $('#titolo-stazione'); let timer = null;
    t.addEventListener('pointerdown', () => { timer = setTimeout(() => { timer = null; apriPreventivo(); }, 700); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => t.addEventListener(ev, () => { clearTimeout(timer); timer = null; }));
    t.addEventListener('contextmenu', e => e.preventDefault());
  })();
  const prev = { lampade: 25, prezzo: 0, logo: false }; // il prezzo arriva solo dal listino privato (mai cifre nel codice pubblico)
  function apriPreventivo() {
    const ls = leggi(K.listino, null);
    if (!ls) { toast('Carica prima il listino nella preparazione'); return; }
    prev.lampade = pres.scelte.bundle.reduce((s, x) => s + x, 0) || 25;
    prev.prezzo = ls.prezzoLampadaUSD; prev.logo = false;
    disegnaPreventivo(); apriFoglio('preventivo');
  }
  function cambio() { const ls = leggi(K.listino, {}) || {}; return Object.assign({}, ls.cambio || {}, leggi(K.cambio, {})); }
  function disegnaPreventivo() {
    const ls = leggi(K.listino, null); if (!ls) return;
    const cb = cambio();
    const usdEur = +cb.USD_EUR || 0, audEur = +cb.AUD_EUR || 0;
    const stazioni = Math.max(1, Math.ceil(prev.lampade / 25));
    const prodotti = prev.lampade * prev.prezzo + stazioni * ls.stazioneUSD;
    const logoAud = prev.logo ? prev.lampade * ls.logoAUDperLampada : 0;
    const gratis = prev.prezzo >= ls.spedizioneGratisDaUSD;
    const sped = gratis ? [0, 0] : ls.spedizioneUSD;
    const eur = usd => usd * usdEur;
    const totMin = eur(prodotti + sped[0]) + logoAud * audEur, totMax = eur(prodotti + sped[1]) + logoAud * audEur;
    const perTavolo = totMin / Math.max(1, prep.tavoli);
    const tot = usdEur ? (Math.round(totMin) === Math.round(totMax) ? `€ ${numIt(totMin)}` : `€ ${numIt(totMin)}–${numIt(totMax)}`) : 'imposta il cambio';
    $('#prev-corpo').innerHTML = `<div class="prev-griglia">
      <div class="prev-riga"><span>Lampade</span><div class="stepper" data-prev="lampade"><button type="button" data-passo="-1" aria-label="Meno"><svg><use href="#i-meno"/></svg></button><output class="tab">${prev.lampade}</output><button type="button" data-passo="1" aria-label="Più"><svg><use href="#i-piu"/></svg></button></div></div>
      <div class="prev-riga"><span>Prezzo per lampada (USD)</span><div class="stepper" data-prev="prezzo"><button type="button" data-passo="-1" aria-label="Meno"><svg><use href="#i-meno"/></svg></button><output class="tab">${prev.prezzo}</output><button type="button" data-passo="1" aria-label="Più"><svg><use href="#i-piu"/></svg></button></div></div>
      <div class="prev-riga"><span>Logo personalizzato</span><button type="button" class="interruttore" data-prev-logo role="switch" aria-checked="${prev.logo}"><i></i></button></div>
      <div class="prev-tot">
        <div class="prev-riga"><span>Lampade e ${stazioni} ${stazioni > 1 ? 'stazioni' : 'stazione'}</span><span class="tab">${numIt(prodotti)} USD</span></div>
        ${prev.logo ? `<div class="prev-riga"><span>Logo</span><span class="tab">${numIt(logoAud, 2)} AUD</span></div>` : ''}
        <div class="prev-riga"><span>Spedizione</span><span>${gratis ? 'Gratuita' : `circa ${sped[0]}–${sped[1]} USD`}</span></div>
        <div class="prev-riga"><span>Totale indicativo</span><span class="grande">${tot}</span></div>
        ${usdEur && prep.tavoli ? `<p class="prev-nota">Circa € ${numIt(perTavolo)} a tavolo, una volta sola.</p>` : ''}
      </div>
      ${ls.consiglio ? `<p class="prev-consiglio">${esc(ls.consiglio)}</p>` : ''}
      <p class="prev-nota">${esc(ls.nota || 'Cifre indicative.')} Cambio: 1 USD = ${numIt(usdEur, 3)} €, 1 AUD = ${numIt(audEur, 3)} €${cb.data ? ` (${esc(cb.data)})` : ''}.</p>
    </div>`;
  }
  $('#prev-corpo').addEventListener('click', e => {
    const ls = leggi(K.listino, null); if (!ls) return;
    const st = e.target.closest('[data-passo]');
    if (st) {
      const k = st.closest('[data-prev]').dataset.prev, d = +st.dataset.passo;
      if (k === 'lampade') prev.lampade = Math.max(1, Math.min(500, prev.lampade + d * (prev.lampade >= 25 && d > 0 || prev.lampade > 25 ? 5 : 1)));
      if (k === 'prezzo') prev.prezzo = Math.max(ls.minimoUSD, Math.min(ls.prezzoLampadaUSD, prev.prezzo + d));
      disegnaPreventivo(); return;
    }
    if (e.target.closest('[data-prev-logo]')) { prev.logo = !prev.logo; disegnaPreventivo(); }
  });

  /* =====================================================================
     PREPARAZIONE
     ===================================================================== */
  function riempiPrep() {
    $('#p-nome').value = prep.nome; $('#p-citta').value = prep.citta;
    aggiornaIconaSuono();
  }
  function salvaPrep() { prep.nome = $('#p-nome').value.trim(); prep.citta = $('#p-citta').value.trim(); scrivi(K.prep, prep); }
  $('#p-nome').addEventListener('change', salvaPrep); $('#p-citta').addEventListener('change', salvaPrep);
  $('#p-suoni').addEventListener('click', () => { prep.suoni = !prep.suoni; scrivi(K.prep, prep); sbloccaAudio(); aggiornaIconaSuono(); if (prep.suoni) setTimeout(() => suona('accende'), 400); });
  $('#form-prep').addEventListener('submit', e => { e.preventDefault(); salvaPrep(); avvia(false); });
  $('#btn-vetrina').addEventListener('click', () => { salvaPrep(); avvia(true); });

  // Listino privato
  $('#btn-listino').addEventListener('click', () => $('#file-listino').click());
  $('#file-listino').addEventListener('change', async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      const ok = d && d.tipo === 'listino-flpit' && ['prezzoLampadaUSD', 'minimoUSD', 'stazioneUSD', 'logoAUDperLampada', 'spedizioneGratisDaUSD'].every(k => typeof d[k] === 'number') && Array.isArray(d.spedizioneUSD);
      if (!ok) throw new Error('il file non è un listino Flpit');
      scrivi(K.listino, d); localStorage.removeItem(K.cambio); toast('Listino caricato'); disegnaPrep();
    } catch (err) { toast('Caricamento non riuscito: ' + err.message, 3600); }
  });
  $('#info-listino').addEventListener('change', e => {
    const k = e.target.dataset.cambio; if (!k) return;
    const v = parseFloat(String(e.target.value).replace(',', '.'));
    if (!(v > 0)) { toast('Scrivi un cambio valido, es. 0,86'); return; }
    const cb = leggi(K.cambio, {}); cb[k] = v; cb.data = new Date().toLocaleDateString('it-IT'); scrivi(K.cambio, cb); toast('Cambio aggiornato');
  });

  // Diario
  let confermaSvuota = false;
  $('#diario').addEventListener('click', e => {
    const v = e.target.closest('[data-apri-diario]');
    if (v) { const t = $(`#tempi-${v.dataset.apriDiario}`); if (t) t.hidden = !t.hidden; return; }
    if (e.target.closest('[data-svuota]')) {
      if (!confermaSvuota) { confermaSvuota = true; e.target.textContent = 'Tocca di nuovo per svuotare'; setTimeout(() => { confermaSvuota = false; disegnaPrep(); }, 3000); return; }
      scrivi(K.diario, []); confermaSvuota = false; disegnaPrep();
    }
  });

  function disegnaPrep() {
    riempiPrep();
    // diario
    const diario = leggi(K.diario, []);
    $('#diario').innerHTML = diario.length ? diario.slice(0, 20).map(d => {
      const tot = Object.values(d.scene).reduce((s, x) => s + x, 0);
      const max = Math.max(1, ...Object.values(d.scene));
      const tempi = TUTTE.filter(id => d.scene[id]).map(id => `<div><span>${esc(titoloScena(id))}</span><i style="width:${Math.round(d.scene[id] / max * 100)}%"></i><span class="tab">${durata(d.scene[id])}</span></div>`).join('');
      return `<div class="voce"><button type="button" class="voce-testa" data-apri-diario="${d.id}" style="text-align:left">
          <b>${esc(d.locale)}</b><small>${new Date(d.inizio).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small>
          ${d.conferma ? '<span class="pill-ok">Sì all\'ordine</span>' : d.contatto ? '<span class="pill-ok">Contatto</span>' : ''}<span class="dx tab">${durata(tot)}</span></button>
        <div class="tempi" id="tempi-${d.id}" hidden>${tempi || '<span>Nessuna scena registrata</span>'}</div></div>`;
    }).join('') + '<button type="button" class="btn-link" data-svuota>Svuota il diario</button>'
      : '<p class="prep-nota">Ancora nessuna presentazione. Qui vedrai quanto tempo resti su ogni scena.</p>';
    // listino
    const ls = leggi(K.listino, null), cb = cambio();
    $('#info-listino').innerHTML = ls
      ? `Listino caricato (aggiornato ${esc(ls.aggiornato || '—')}). Cambio usato: <label>1 USD = <input data-cambio="USD_EUR" inputmode="decimal" value="${esc(String(cb.USD_EUR || '').replace('.', ','))}" style="width:5em"> €</label> · <label>1 AUD = <input data-cambio="AUD_EUR" inputmode="decimal" value="${esc(String(cb.AUD_EUR || '').replace('.', ','))}" style="width:5em"> €</label>`
      : 'Nessun listino. Senza listino il preventivo nascosto non si apre.';
    $('#btn-listino').textContent = ls ? 'Sostituisci il listino' : 'Carica il listino';
  }

  /* ---------------- Offline ---------------- */
  async function controllaOffline(tentativi = 0) {
    const el = $('#stato-offline');
    if (!('serviceWorker' in navigator) || !window.caches) { el.textContent = 'Offline non disponibile qui'; return; }
    try {
      const pronti = await Promise.all(['app.js', 'audio/salva.wav', 'img/stazione.jpg'].map(u => caches.match(u, { ignoreSearch: true })));
      if (pronti.every(Boolean)) { el.textContent = 'Pronta offline'; el.classList.add('ok'); return; }
    } catch (e) {}
    el.textContent = 'Salvo per l\'offline…'; el.classList.remove('ok');
    if (tentativi < 40) setTimeout(() => controllaOffline(tentativi + 1), 3000);
  }
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').then(() => controllaOffline()).catch(() => { $('#stato-offline').textContent = 'Offline non disponibile qui'; });
  } else { $('#stato-offline').textContent = 'Offline non disponibile qui'; }

  window.addEventListener('resize', () => {
    if (!pres) return;
    riadattaNomi();
    const id = percorso[idx];
    if (id === 'sala') { costruisciSala(); avviaSala(); }
    if (id === 'tecnica') posizionaEtichette();
  });

  disegnaPrep();
  window.__fp = { consigliaBundle, disegnaPreventivo, sala, trattoLibero, prev, get pres() { return pres; } };
})();
